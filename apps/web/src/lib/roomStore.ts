/**
 * Client-side room state: one WebSocket per room screen. The server is the
 * source of truth; this store only mirrors its latest snapshot.
 */
import type { ClientMessage, ErrorCode, PublicRoom, ServerMessage } from "@ai/shared";
import { PartySocket } from "partysocket";
import { create } from "zustand";
import { uploadAvatar } from "./api";
import { getDeviceToken } from "./device";

export type ConnectionStatus = "connecting" | "open" | "reconnecting";
/** Terminal states: the socket is closed for good and the UI should explain why. */
export type EndReason = "room_not_found" | "kicked" | "banned" | "left";

interface RoomStore {
  code: string | null;
  status: ConnectionStatus;
  room: PublicRoom | null;
  selfId: string | null;
  lastError: { code: ErrorCode; message: string; at: number } | null;
  ended: EndReason | null;
  connect(code: string): void;
  disconnect(): void;
  send(msg: ClientMessage): void;
  /**
   * Joins with a name, then uploads the photo once the server confirms the join
   * (uploads require membership). Lives in the store, not the form, because the
   * form unmounts the moment the join succeeds.
   */
  join(name: string, photo: Blob | null): void;
  avatarUploadFailed: boolean;
  clearError(): void;
  markLeft(): void;
}

let socket: PartySocket | null = null;
let photoAfterJoin: Blob | null = null;

export const useRoom = create<RoomStore>((set, get) => ({
  code: null,
  status: "connecting",
  room: null,
  selfId: null,
  lastError: null,
  ended: null,
  avatarUploadFailed: false,

  connect(code) {
    if (socket && get().code === code) return;
    get().disconnect();
    set({ code, status: "connecting", room: null, selfId: null, lastError: null, ended: null });

    const ws = new PartySocket({
      host: location.host,
      party: "room",
      room: code,
      query: { token: getDeviceToken() },
    });
    socket = ws;

    ws.addEventListener("open", () => set({ status: "open" }));
    ws.addEventListener("close", () => {
      if (socket === ws && !get().ended) set({ status: "reconnecting" });
    });
    ws.addEventListener("message", (event: MessageEvent) => {
      if (socket !== ws || typeof event.data !== "string") return;
      const msg = JSON.parse(event.data) as ServerMessage;
      switch (msg.type) {
        case "room": {
          const justJoined = get().selfId === null && msg.selfId !== null;
          set({ room: msg.room, selfId: msg.selfId, status: "open" });
          if (justJoined && photoAfterJoin) {
            const photo = photoAfterJoin;
            photoAfterJoin = null;
            uploadAvatar(code, photo).catch(() => set({ avatarUploadFailed: true }));
          }
          break;
        }
        case "kicked":
          end("kicked");
          break;
        case "error":
          if (msg.code === "room_not_found" || msg.code === "banned") end(msg.code);
          else {
            photoAfterJoin = null;
            set({ lastError: { code: msg.code, message: msg.message, at: Date.now() } });
          }
          break;
      }
    });

    function end(reason: EndReason) {
      set({ ended: reason });
      ws.close(); // stops partysocket's auto-reconnect
      if (socket === ws) socket = null;
    }
  },

  disconnect() {
    socket?.close();
    socket = null;
    set({ code: null, room: null, selfId: null });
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
}));

/** Convenience selector for the current player's public record. */
export function useSelf() {
  return useRoom((s) => s.room?.players.find((p) => p.id === s.selfId) ?? null);
}
