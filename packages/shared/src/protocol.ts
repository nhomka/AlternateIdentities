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
import { LIMITS, PERSONA_COLORS } from "./constants";

// ---------- Client → server ----------

const nameField = z
  .string()
  .min(1)
  .max(LIMITS.nameMaxLength * 4); // sanitized + length-checked on server
const id = z.string().min(1).max(64);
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
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------- Server → client ----------

export type RoomPhase = "lobby" | "setup" | "playing";

export interface RoomSettings {
  /** Show "… is typing" for personas. Turn off when everyone plays in the same room. */
  typingIndicators: boolean;
  /** Let the host remove players after the lobby (the pairing is then revealed to everyone). */
  allowKickInGame: boolean;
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
}

export interface Channel {
  id: string;
  kind: "general" | "side";
  /** Side chats: member persona IDs. General: empty (everyone). */
  memberPersonaIds: string[];
  createdAt: number;
}

export type MessageSender = { personaId: string } | { host: true };

export interface ChatMessage {
  id: string;
  channelId: string;
  sender: MessageSender;
  kind: "text" | "image";
  text?: string;
  imageUrl?: string;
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
  | "room_limit";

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
