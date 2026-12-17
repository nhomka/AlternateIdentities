/**
 * Client-side room state: one WebSocket per room screen. The server is the
 * source of truth; this store mirrors its latest snapshot and adds only
 * local UI state (pending messages, unread counts, the open channel).
 */
import type {
  Ballot,
  Channel,
  ChatMessage,
  ClientMessage,
  ErrorCode,
  PersonaDraft,
  PublicRoom,
  RevealData,
  ServerMessage,
  Takeover,
} from "@ai/shared";
import { randomId } from "@ai/shared";
import { PartySocket } from "partysocket";
import { create } from "zustand";
import { uploadAvatar } from "./api";
import { getDeviceToken } from "./device";

export type ConnectionStatus = "connecting" | "open" | "reconnecting";
/** Terminal states: the socket is closed for good and the UI should explain why. */
export type EndReason = "room_not_found" | "kicked" | "banned" | "left";

/** A message you sent that the server hasn't echoed back yet. */
export interface PendingMessage {
  clientMsgId: string;
  channelId: string;
  text: string;
  failed: boolean;
}

/** How long a typing indicator stays up without a new typing event. */
export const TYPING_TTL_MS = 4000;
const TYPING_SEND_INTERVAL_MS = 1500;
/** Errors that mean "your last message didn't go through". */
const POST_ERRORS: ErrorCode[] = ["rate_limited", "invalid_text", "unknown_channel", "removed", "room_limit"];

export interface Activity {
  id: number;
  kind: "message" | "newChat";
  channelId: string;
}

interface RoomStore {
  code: string | null;
  status: ConnectionStatus;
  room: PublicRoom | null;
  selfId: string | null;
  /** Your own persona during play (never anyone else's). */
  selfPersonaId: string | null;
  /** Your persona draft during setup. */
  draft: PersonaDraft | null;
  lastError: { code: ErrorCode; message: string; at: number } | null;
  ended: EndReason | null;
  avatarUploadFailed: boolean;

  // --- chat (playing) ---
  channels: Channel[];
  messages: Record<string, ChatMessage[]>;
  pending: PendingMessage[];
  /** channelId → personaId → expiry time. */
  typing: Record<string, Record<string, number>>;
  unread: Record<string, number>;
  /** The channel on screen, or null (e.g. the chat list on phones). */
  activeChannelId: string | null;
  /**
   * The latest thing that happened in a chat you're not looking at: someone wrote there, or
   * started a private chat with you. Shown as a toast on phones (ADR 0008 §2). `id` changes each time.
   */
  activity: Activity | null;

  // --- game loop ---
  /** Your own ballot for the current round, as the server holds it (null = not voted yet). */
  /** Your ballot, or your saved picks (`submitted: false`) for the current vote (ADR 0005). */
  myVote: { round: number; guesses: Ballot; submitted: boolean } | null;
  /** The URL of the drawing you sent in the running drawing round (only ever your own). */
  myDrawingUrl: string | null;
  /** Announcement cards waiting to be shown, oldest first (vote opened, your results). */
  takeovers: Takeover[];
  /**
   * The latest non-blocking announcement (a prompt, or a new round): shown as a
   * banner that never takes focus (ADR 0004 §5). `id` changes with each one.
   */
  banner: { id: number; takeover: Takeover } | null;
  /** Everything revealed at the end (finished games only). */
  reveal: RevealData | null;
  revealFlipped: string[];
  flipReveal(personaIds: string[]): void;

  connect(code: string): void;
  disconnect(): void;
  send(msg: ClientMessage): void;
  /**
   * Joins with a name, then uploads the photo once the server confirms the join
   * (uploads require membership). Lives in the store, not the form, because the
   * form unmounts the moment the join succeeds.
   */
  join(name: string, photo: Blob | null): void;
  clearError(): void;
  markLeft(): void;

  sendText(channelId: string, text: string): void;
  retry(clientMsgId: string): void;
  discard(clientMsgId: string): void;
  notifyTyping(channelId: string): void;
  /** Opens a side chat with these personas (reuses an existing one with the same members). */
  openSideChat(memberPersonaIds: string[]): void;
  setActiveChannel(channelId: string | null): void;
  dismissActivity(): void;
  dismissTakeover(): void;
  dismissBanner(): void;
}

let socket: PartySocket | null = null;
let photoAfterJoin: Blob | null = null;
let sideChatReq: string | null = null;
let activitySeq = 0;
const lastTypingSent = new Map<string, number>();

// Which reveal cards you've flipped, remembered per room on this device (a reload keeps them).
// Only your own viewing progress: persona ids you already know from the reveal, nothing secret.
const flippedKey = (code: string) => `ai.revealFlipped.${code}`;
function loadFlipped(code: string | null): string[] {
  if (!code) return [];
  try {
    const raw = JSON.parse(localStorage.getItem(flippedKey(code)) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function saveFlipped(code: string | null, ids: string[]): void {
  if (!code) return;
  try {
    localStorage.setItem(flippedKey(code), JSON.stringify(ids));
  } catch {
    // Storage full or blocked: flips just won't survive a reload.
  }
}

function newId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

const emptyChat = {
  channels: [] as Channel[],
  messages: {} as Record<string, ChatMessage[]>,
  pending: [] as PendingMessage[],
  typing: {} as Record<string, Record<string, number>>,
  unread: {} as Record<string, number>,
  activeChannelId: null as string | null,
  activity: null as Activity | null,
  myVote: null as { round: number; guesses: Ballot; submitted: boolean } | null,
  myDrawingUrl: null as string | null,
  takeovers: [] as Takeover[],
  banner: null as { id: number; takeover: Takeover } | null,
  reveal: null as RevealData | null,
  /** Reveal cards this player has flipped. Kept here so "View chats" and back doesn't reset them. */
  revealFlipped: [] as string[],
};

export const useRoom = create<RoomStore>((set, get) => ({
  code: null,
  status: "connecting",
  room: null,
  selfId: null,
  selfPersonaId: null,
  draft: null,
  lastError: null,
  ended: null,
  avatarUploadFailed: false,
  ...emptyChat,

  connect(code) {
    if (socket && get().code === code) return;
    get().disconnect();
    set({
      code,
      status: "connecting",
      room: null,
      selfId: null,
      selfPersonaId: null,
      draft: null,
      lastError: null,
      ended: null,
      ...emptyChat,
    });

    const ws = new PartySocket({
      host: location.host,
      party: "room",
      room: code,
      query: { token: getDeviceToken() },
    });
    socket = ws;

    ws.addEventListener("open", () => set({ status: "open" }));
    ws.addEventListener("close", () => {
      // partysocket reuses one connection id for every reconnect. If the old socket
      // is still half-open on the server (phone slept, network changed), the new one
      // would collide with it, so each attempt gets a fresh id.
      if (socket === ws) ws.updateProperties({ id: randomId() });
      if (socket === ws && !get().ended) set({ status: "reconnecting" });
    });
    ws.addEventListener("message", (event: MessageEvent) => {
      if (socket !== ws || typeof event.data !== "string") return;
      handle(JSON.parse(event.data) as ServerMessage);
    });

    function handle(msg: ServerMessage) {
      switch (msg.type) {
        case "room": {
          const justJoined = get().selfId === null && msg.selfId !== null;
          const g = msg.room.game;
          // A ballot belongs to one round's vote: drop it once that vote is over.
          const vote = get().myVote;
          if (vote && (!g || g.round !== vote.round || g.stage !== "voting")) set({ myVote: null });
          // Your drawing belongs to one drawing round: drop it once that round is over.
          if (get().myDrawingUrl && !g?.minigame) set({ myDrawingUrl: null });
          // Banners (prompts, round starts) belong to the chat stage: drop one once chat closes.
          if (get().banner && g?.stage !== "chat") set({ banner: null });
          set({
            room: msg.room,
            selfId: msg.selfId,
            selfPersonaId: msg.selfPersonaId,
            draft: msg.draft,
            status: "open",
          });
          if (justJoined && photoAfterJoin) {
            const photo = photoAfterJoin;
            photoAfterJoin = null;
            uploadAvatar(code, photo).catch(() => set({ avatarUploadFailed: true }));
          }
          break;
        }
        case "chat": {
          const messages: Record<string, ChatMessage[]> = {};
          for (const c of msg.channels) messages[c.id] = [];
          for (const m of msg.messages) messages[m.channelId]?.push(m);
          const s = get();
          const active =
            s.activeChannelId && msg.channels.some((c) => c.id === s.activeChannelId)
              ? s.activeChannelId
              : null;
          set({
            channels: msg.channels,
            messages,
            // A snapshot can't tell us which pending messages made it: let the sender decide.
            pending: s.pending.map((p) => ({ ...p, failed: true })),
            typing: {},
            activeChannelId: active,
          });
          break;
        }
        case "message": {
          const m = msg.message;
          set((s) => {
            const fromSelf = "personaId" in m.sender && m.sender.personaId === s.selfPersonaId;
            const counts = s.activeChannelId === m.channelId || fromSelf;
            const typing = { ...s.typing };
            if ("personaId" in m.sender && typing[m.channelId]) {
              const { [m.sender.personaId]: _, ...rest } = typing[m.channelId] as Record<string, number>;
              typing[m.channelId] = rest;
            }
            // Host posts have their own banners and cards; only personas' messages toast.
            const toast = !counts && "personaId" in m.sender;
            return {
              activity: toast ? { id: ++activitySeq, kind: "message", channelId: m.channelId } : s.activity,
              messages: { ...s.messages, [m.channelId]: [...(s.messages[m.channelId] ?? []), m] },
              pending: msg.clientMsgId
                ? s.pending.filter((p) => p.clientMsgId !== msg.clientMsgId)
                : s.pending,
              unread: counts ? s.unread : { ...s.unread, [m.channelId]: (s.unread[m.channelId] ?? 0) + 1 },
              typing,
            };
          });
          break;
        }
        case "channel": {
          set((s) => ({
            channels: s.channels.some((c) => c.id === msg.channel.id)
              ? s.channels
              : [...s.channels, msg.channel],
            messages: s.messages[msg.channel.id] ? s.messages : { ...s.messages, [msg.channel.id]: [] },
          }));
          if (msg.clientReqId && msg.clientReqId === sideChatReq) {
            sideChatReq = null;
            get().setActiveChannel(msg.channel.id);
          } else if (!msg.clientReqId && msg.channel.kind === "side") {
            // Someone else started a private chat with you.
            set({ activity: { id: ++activitySeq, kind: "newChat", channelId: msg.channel.id } });
          }
          break;
        }
        case "typing":
          set((s) => ({
            typing: {
              ...s.typing,
              [msg.channelId]: { ...s.typing[msg.channelId], [msg.personaId]: Date.now() + TYPING_TTL_MS },
            },
          }));
          break;
        case "myVote":
          set({
            myVote: msg.guesses ? { round: msg.round, guesses: msg.guesses, submitted: msg.submitted } : null,
          });
          break;
        case "myDrawing":
          set({ myDrawingUrl: msg.url });
          break;
        case "takeover":
          if (
            msg.takeover.kind === "prompt" ||
            msg.takeover.kind === "roundStarted" ||
            msg.takeover.kind === "gallery"
          ) {
            const takeover = msg.takeover;
            set((s) => ({ banner: { id: (s.banner?.id ?? 0) + 1, takeover } }));
          } else {
            set((s) => ({ takeovers: [...s.takeovers, msg.takeover] }));
          }
          break;
        case "reveal":
          set({ reveal: msg.reveal, takeovers: [], banner: null, revealFlipped: loadFlipped(get().code) });
          break;
        case "kicked":
          end("kicked");
          break;
        case "error":
          if (msg.code === "room_not_found" || msg.code === "banned") {
            end(msg.code);
            break;
          }
          photoAfterJoin = null;
          set((s) => ({
            lastError: { code: msg.code, message: msg.message, at: Date.now() },
            pending: POST_ERRORS.includes(msg.code)
              ? s.pending.map((p, i) => (i === s.pending.length - 1 ? { ...p, failed: true } : p))
              : s.pending,
          }));
          break;
      }
    }

    function end(reason: EndReason) {
      set({ ended: reason });
      ws.close(); // stops partysocket's auto-reconnect
      if (socket === ws) socket = null;
    }
  },

  disconnect() {
    socket?.close();
    socket = null;
    lastTypingSent.clear();
    set({ code: null, room: null, selfId: null, selfPersonaId: null, draft: null, ...emptyChat });
  },

  send(msg) {
    socket?.send(JSON.stringify(msg));
  },

  join(name, photo) {
    photoAfterJoin = photo;
    set({ avatarUploadFailed: false });
    get().send({ type: "join", name });
  },

  clearError() {
    set({ lastError: null });
  },

  markLeft() {
    set({ ended: "left" });
  },

  sendText(channelId, text) {
    const clientMsgId = newId();
    set((s) => ({ pending: [...s.pending, { clientMsgId, channelId, text, failed: false }] }));
    lastTypingSent.delete(channelId);
    get().send({ type: "sendMessage", channelId, text, clientMsgId });
  },

  retry(clientMsgId) {
    const p = get().pending.find((x) => x.clientMsgId === clientMsgId);
    if (!p) return;
    get().discard(clientMsgId);
    get().sendText(p.channelId, p.text);
  },

  discard(clientMsgId) {
    set((s) => ({ pending: s.pending.filter((p) => p.clientMsgId !== clientMsgId) }));
  },

  notifyTyping(channelId) {
    if (!get().room?.settings.typingIndicators) return;
    const now = Date.now();
    if (now - (lastTypingSent.get(channelId) ?? 0) < TYPING_SEND_INTERVAL_MS) return;
    lastTypingSent.set(channelId, now);
    get().send({ type: "typing", channelId });
  },

  openSideChat(memberPersonaIds) {
    sideChatReq = newId();
    get().send({ type: "createSideChat", memberPersonaIds, clientReqId: sideChatReq });
  },

  dismissTakeover() {
    set((s) => ({ takeovers: s.takeovers.slice(1) }));
  },

  dismissBanner() {
    set({ banner: null });
  },

  flipReveal(personaIds) {
    const next = [...new Set([...get().revealFlipped, ...personaIds])];
    set({ revealFlipped: next });
    saveFlipped(get().code, next);
  },

  setActiveChannel(channelId) {
    set((s) => ({
      activeChannelId: channelId,
      unread: channelId ? { ...s.unread, [channelId]: 0 } : s.unread,
      activity: s.activity?.channelId === channelId ? null : s.activity,
    }));
  },

  dismissActivity() {
    set({ activity: null });
  },
}));

/** Convenience selector for the current player's public record. */
export function useSelf() {
  return useRoom((s) => s.room?.players.find((p) => p.id === s.selfId) ?? null);
}
