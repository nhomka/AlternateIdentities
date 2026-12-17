/**
 * Wire protocol between the web client and the Room server.
 *
 * Client → server messages are validated with Zod on the server. Server → client
 * messages are plain TypeScript types: the server is trusted, and the client
 * just renders what it receives.
 *
 * SECRECY RULE: server messages are built only by the serializers in
 * apps/server/src/room/serialize.ts. Nothing here may carry another player's
 * private data: device tokens, drafts, presence after the lobby, or any link
 * between a player and a persona (except your own, and a removed player's,
 * which is announced to everyone).
 */
import { z } from "zod";
import { DRAWING_OPTIONS, type DrawingRound, LIMITS, PERSONA_COLORS, TIMER_OPTIONS } from "./constants";
import type { Ballot, PlayerScore } from "./scoring";

// ---------- Client → server ----------

const nameField = z
  .string()
  .min(1)
  .max(LIMITS.nameMaxLength * 4); // sanitized + length-checked on server
const id = z.string().min(1).max(64);
const timer = (options: readonly (number | null)[]) =>
  z
    .union([z.null(), z.number()])
    .refine((v) => options.includes(v))
    .optional();
const oneOf = (options: readonly number[]) => z.number().refine((v) => options.includes(v));
const optionalText = (max: number) =>
  z
    .string()
    .max(max * 4)
    .optional(); // trimmed + length-checked on server

export const PersonaInput = z.object({
  name: z.string().max(LIMITS.personaNameMaxLength * 4),
  color: z.enum(PERSONA_COLORS),
  pronouns: optionalText(LIMITS.personaFieldMaxLength),
  age: optionalText(LIMITS.personaFieldMaxLength),
  profession: optionalText(LIMITS.personaFieldMaxLength),
  location: optionalText(LIMITS.personaFieldMaxLength),
  bio: optionalText(LIMITS.personaBioMaxLength),
});
export type PersonaInput = z.infer<typeof PersonaInput>;

export const ClientMessage = z.discriminatedUnion("type", [
  // --- lobby ---
  /** Join the room as a new player (the connection's device token identifies them). */
  z.object({ type: z.literal("join"), name: nameField }),
  /**
   * Change your own real profile (lobby only). Photos are uploaded over HTTP
   * (POST /api/rooms/:code/avatar), which sets them directly; here you can only clear one.
   */
  z.object({
    type: z.literal("updateProfile"),
    name: nameField.optional(),
    clearAvatar: z.literal(true).optional(),
  }),
  /** Leave the room for good (lobby only). */
  z.object({ type: z.literal("leave") }),
  /** Host: remove a player, by player or (during play) by persona. Exactly one must be given. */
  z
    .object({ type: z.literal("kick"), playerId: id.optional(), personaId: id.optional() })
    .refine((m) => (m.playerId === undefined) !== (m.personaId === undefined)),
  /** Host: change room settings (lobby and setup). */
  z.object({
    type: z.literal("updateSettings"),
    typingIndicators: z.boolean().optional(),
    allowKickInGame: z.boolean().optional(),
    rounds: z.number().int().min(LIMITS.minRounds).max(LIMITS.maxRounds).optional(),
    publicResults: z.boolean().optional(),
    roundTimerMinutes: timer(TIMER_OPTIONS.roundTimerMinutes),
    voteTimerMinutes: timer(TIMER_OPTIONS.voteTimerMinutes),
    autoPromptMinutes: timer(TIMER_OPTIONS.autoPromptMinutes),
    drawingRounds: z
      .array(z.union([z.literal("final"), z.number().int().min(1).max(LIMITS.maxRounds)]))
      .max(LIMITS.maxRounds + 1)
      .refine((r) => new Set(r).size === r.length)
      .optional(),
    drawingStartMinutes: oneOf(DRAWING_OPTIONS.startMinutes).optional(),
    drawingSeconds: oneOf(DRAWING_OPTIONS.seconds).optional(),
  }),
  /** Host: lobby → setup. */
  z.object({ type: z.literal("startGame") }),

  // --- setup ---
  /** Save your persona draft. Saving clears your Ready flag. */
  z.object({
    type: z.literal("savePersona"),
    persona: PersonaInput,
    clearAvatar: z.literal(true).optional(),
  }),
  z.object({ type: z.literal("setReady"), ready: z.boolean() }),
  /** Host: setup → playing (everyone must be ready). */
  z.object({ type: z.literal("beginGame") }),

  // --- playing ---
  z.object({
    type: z.literal("sendMessage"),
    channelId: id,
    text: z.string().max(LIMITS.messageMaxLength * 4),
    clientMsgId: id,
  }),
  z.object({
    type: z.literal("createSideChat"),
    /** Other personas to include (you are added automatically). */
    memberPersonaIds: z.array(id).min(1).max(LIMITS.maxPlayers),
    clientReqId: id,
  }),
  z.object({ type: z.literal("typing"), channelId: id }),

  // --- game loop (ADR 0003) ---
  /** Host: chat → voting. */
  z.object({ type: z.literal("startVote") }),
  /** Host: voting → results (also happens on the vote timer, or when everyone has voted). */
  z.object({ type: z.literal("closeVote") }),
  /** Host: results → next round's chat. */
  z.object({ type: z.literal("nextRound") }),
  /** Host: make the current round the last one. */
  z.object({ type: z.literal("endGame") }),
  /** Host: after the final round's results → finished (the mapping is revealed). */
  z.object({ type: z.literal("reveal") }),
  /** Host: post a prompt in General: a library prompt, custom text, or (neither) a random one. */
  z.object({
    type: z.literal("sendPrompt"),
    promptId: id.optional(),
    text: z
      .string()
      .max(LIMITS.promptMaxLength * 4)
      .optional(),
  }),
  /**
   * Host: start a drawing round (ADR 0007): a library prompt, custom text, or (neither) a random
   * one. Drawings are sent over HTTP (POST /api/rooms/:code/drawing), not on the socket.
   */
  z.object({
    type: z.literal("startDrawing"),
    promptId: id.optional(),
    text: z
      .string()
      .max(LIMITS.promptMaxLength * 4)
      .optional(),
    seconds: oneOf(DRAWING_OPTIONS.seconds),
  }),
  /** Host: end the running minigame now (late drawings get the usual grace period). */
  z.object({ type: z.literal("endMinigame") }),
  /**
   * Your picks so far (may be incomplete), saved as you make them. If the vote closes before
   * you submit, these count (ADR 0005). Never shared with anyone else.
   */
  z.object({
    type: z.literal("savePicks"),
    guesses: z.record(id, id).refine((g) => Object.keys(g).length <= LIMITS.maxPlayers),
  }),
  /** Your matching: personaId → playerId, covering every other persona. Replaces any earlier one. */
  z.object({
    type: z.literal("submitVote"),
    guesses: z.record(id, id).refine((g) => Object.keys(g).length <= LIMITS.maxPlayers),
  }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------- Server → client ----------

export type RoomPhase = "lobby" | "setup" | "playing" | "finished";

/** Within `playing`, each round goes chat → voting → results (ADR 0003). */
export type GameStage = "chat" | "voting" | "results";

export interface RoomSettings {
  /** Show "… is typing" for personas. Turn off when everyone plays in the same room. */
  typingIndicators: boolean;
  /** Let the host remove players after the lobby (the pairing is then revealed to everyone). */
  allowKickInGame: boolean;
  /** Number of rounds (each ends in a vote; the last vote is the final). */
  rounds: number;
  /** After each vote, post how many players identified each persona. Off: private scores only. */
  publicResults: boolean;
  /** Chat-stage length; when it runs out the vote starts. null = no timer. */
  roundTimerMinutes: number | null;
  /** Vote length; when it runs out the vote closes. null = no timer. */
  voteTimerMinutes: number | null;
  /** Send a random prompt this often during the chat stage. null = off. */
  autoPromptMinutes: number | null;
  /** Rounds that get a drawing round by themselves (ADR 0007 §1a). Empty = host starts them by hand. */
  drawingRounds: DrawingRound[];
  /** Minutes into a round's chat stage when its scheduled drawing round starts. */
  drawingStartMinutes: number;
  /** Time to draw in a scheduled drawing round, in seconds. */
  drawingSeconds: number;
}

/** A running minigame (ADR 0007). Identical for everyone: counts only, never who. */
export interface MinigameStatus {
  kind: "drawing";
  prompt: string;
  /** Server time when drawing stops. */
  endsAt: number;
  /** How many have sent a drawing, out of how many can. */
  doneCount: number;
  eligibleCount: number;
}

/** The game's progress. Identical for everyone. */
export interface GameStatus {
  round: number;
  totalRounds: number;
  stage: GameStage;
  /** Is this round's vote the final one? */
  final: boolean;
  /** Server time when the chat stage ends (round timer), or null. */
  roundEndsAt: number | null;
  /** Server time when the vote closes (vote timer), or null. */
  voteEndsAt: number | null;
  /** Results stage: server time when the next round (or, after the final vote, the reveal) starts by itself. */
  advanceAt: number | null;
  /** While voting: how many have submitted, out of how many can vote. A count only, never who. */
  votedCount: number;
  eligibleCount: number;
  /** The running minigame, if any. */
  minigame: MinigameStatus | null;
  /** Chat stage: server time when this round's scheduled drawing round starts, or null. */
  nextDrawingAt: number | null;
}

/** A real player as everyone in the room sees them. */
export interface PublicPlayer {
  id: string;
  name: string;
  /** Relative URL of the uploaded photo, or null for the generated avatar. */
  avatarUrl: string | null;
  isHost: boolean;
  /** Live connection status. LOBBY ONLY: omitted afterwards, because presence can reveal personas. */
  connected?: boolean;
  /** SETUP ONLY: has this player marked their persona ready? */
  ready?: boolean;
  /** Removed by the host during play (their persona is revealed). */
  removed?: boolean;
}

/** The persona fields a player edits. */
export interface PersonaFields {
  name: string;
  color: string;
  pronouns: string;
  age: string;
  profession: string;
  location: string;
  bio: string;
}

/** A persona as everyone sees it during play. No owner. */
export interface PublicPersona extends PersonaFields {
  id: string;
  avatarUrl: string | null;
  removed: boolean;
  /** Only set for removed personas: the player who was behind it (announced publicly). */
  revealedPlayerId: string | null;
}

/** Your own persona while you build it (setup). */
export interface PersonaDraft extends PersonaFields {
  id: string;
  avatarUrl: string | null;
}

export interface PublicRoom {
  code: string;
  phase: RoomPhase;
  settings: RoomSettings;
  players: PublicPlayer[];
  /** Empty until play begins; then all personas, alphabetical by name. */
  personas: PublicPersona[];
  /** Set from the moment play begins. */
  game: GameStatus | null;
}

export interface Channel {
  id: string;
  /** `host`: your private, read-only channel with the Host (results, nudges). */
  kind: "general" | "side" | "host";
  /** Side chats: member persona IDs. General: empty (everyone). */
  memberPersonaIds: string[];
  createdAt: number;
}

export type MessageSender = { personaId: string } | { host: true };

/** Why the Host posted a message (for styling). */
export type HostTag = "prompt" | "round" | "vote" | "results" | "removed" | "end" | "drawing";

export interface ChatMessage {
  id: string;
  channelId: string;
  sender: MessageSender;
  /** Host messages only. */
  tag?: HostTag;
  kind: "text" | "image";
  text?: string;
  imageUrl?: string;
  /** Posted by the game on the persona's behalf, not typed by them (a missed drawing, ADR 0008 §7). */
  auto?: true;
  /** Server time, ms since epoch. */
  at: number;
}

export type ErrorCode =
  | "invalid_message"
  | "invalid_name"
  | "name_taken"
  | "room_full"
  | "not_in_room"
  | "already_joined"
  | "not_host"
  | "unknown_player"
  | "invalid_avatar"
  | "room_not_found"
  | "banned"
  | "rate_limited"
  | "wrong_phase"
  | "not_enough_players"
  | "not_all_ready"
  | "invalid_persona"
  | "persona_name_taken"
  | "kick_disabled"
  | "unknown_channel"
  | "invalid_members"
  | "removed"
  | "invalid_text"
  | "room_limit"
  | "chat_closed"
  | "read_only"
  | "wrong_stage"
  | "invalid_vote"
  | "invalid_prompt"
  | "minigame_running"
  | "no_minigame"
  | "drawing_closed";

/** A full-screen announcement card (ADR 0003 §6). Also kept as a Host message in chat. */
export type Takeover =
  | { kind: "prompt"; round: number; text: string }
  | { kind: "voteOpened"; round: number; final: boolean }
  | {
      kind: "results";
      round: number;
      final: boolean;
      /** Your own score for this round: private to you. */
      correct: number;
      possible: number;
      /** A playful line for this score (ADR 0005 §2). Depends only on your own score. */
      line: string;
      /** The vote closed before you submitted, so your saved picks were counted. */
      fromSavedPicks: boolean;
      /** Only if the room shows public results. */
      summary: Array<{ personaId: string; identifiedBy: number; of: number }> | null;
    }
  | { kind: "roundStarted"; round: number; totalRounds: number; final: boolean }
  /** A drawing round began (a card with a button that opens the sketch pad). */
  | { kind: "drawingStarted"; prompt: string; endsAt: number }
  /** The drawings are up in General (a banner). */
  | { kind: "gallery"; prompt: string; count: number };

/** Everything that becomes public at the end (phase `finished` only). */
export interface RevealData {
  /** Every persona (removed ones included) and the player behind it. */
  mapping: Array<{ personaId: string; playerId: string }>;
  rounds: Array<{
    round: number;
    final: boolean;
    eligibleVoterIds: string[];
    ballots: Record<string, Ballot>;
  }>;
  /** Players still in the game, best first. */
  scores: PlayerScore[];
}

export type ServerMessage =
  /**
   * Sent on connect and after every change.
   * `selfId` is null until you join; `selfPersonaId` is set during play;
   * `draft` is your own persona during setup.
   */
  | {
      type: "room";
      room: PublicRoom;
      selfId: string | null;
      selfPersonaId: string | null;
      draft: PersonaDraft | null;
    }
  /** Full chat snapshot (channels you can see + recent messages): on connect during play, and when play begins. */
  | { type: "chat"; channels: Channel[]; messages: ChatMessage[] }
  /** A new message. `clientMsgId` is only included for the sender. */
  | { type: "message"; message: ChatMessage; clientMsgId?: string }
  /** A side chat you are in was created (or reopened, for its creator). `clientReqId` only for the creator. */
  | { type: "channel"; channel: Channel; clientReqId?: string }
  /** A persona is typing in a channel you can see (only if the room setting is on). */
  | { type: "typing"; channelId: string; personaId: string }
  /**
   * Your own ballot for the current round (on submit and on reconnect), or your saved picks
   * if you haven't submitted (`submitted: false`). Never anyone else's.
   */
  | { type: "myVote"; round: number; guesses: Ballot | null; submitted: boolean }
  | { type: "takeover"; takeover: Takeover }
  /** Your own drawing in the running drawing round (on send and on reconnect). Never anyone else's. */
  | { type: "myDrawing"; url: string }
  /** The end of the game: on reveal, and on connect once finished. */
  | { type: "reveal"; reveal: RevealData }
  | { type: "error"; code: ErrorCode; message: string }
  /** You were removed by the host; the client should leave the room screen. */
  | { type: "kicked" };

export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = ClientMessage.safeParse(data);
  return result.success ? result.data : null;
}
