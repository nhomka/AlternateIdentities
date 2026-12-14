/**
 * Wire protocol between the web client and the Room server.
 *
 * Client → server messages are validated with Zod on the server. Server → client
 * messages are plain TypeScript types: the server is trusted, and the client
 * just renders what it receives.
 *
 * SECRECY RULE: server messages are built only by the serializers in
 * apps/server/src/room/serialize.ts. Never add a field here that could carry
 * another player's private data (device tokens, and later persona ownership).
 */
import { z } from "zod";
import { LIMITS } from "./constants";

// ---------- Client → server ----------

const nameField = z
  .string()
  .min(1)
  .max(LIMITS.nameMaxLength * 4); // sanitized + length-checked on server

export const ClientMessage = z.discriminatedUnion("type", [
  /** Join the room as a new player (the connection's device token identifies them). */
  z.object({ type: z.literal("join"), name: nameField }),
  /**
   * Change your own real profile. Photos are uploaded over HTTP
   * (POST /api/rooms/:code/avatar), which sets them directly; here you can only clear one.
   */
  z.object({
    type: z.literal("updateProfile"),
    name: nameField.optional(),
    clearAvatar: z.literal(true).optional(),
  }),
  /** Leave the room for good (frees your name, transfers host if needed). */
  z.object({ type: z.literal("leave") }),
  /** Host only: remove a player from the lobby. */
  z.object({ type: z.literal("kick"), playerId: z.string().max(64) }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------- Server → client ----------

export type RoomPhase = "lobby";

/** A real player as everyone in the room sees them. */
export interface PublicPlayer {
  id: string;
  name: string;
  /** Relative URL of the uploaded photo, or null for the generated avatar. */
  avatarUrl: string | null;
  isHost: boolean;
  /**
   * Live connection status. Fine in the lobby. NOTE for later milestones: during
   * play, real-player presence can leak persona ownership and must be suppressed
   * or decoupled.
   */
  connected: boolean;
}

export interface PublicRoom {
  code: string;
  phase: RoomPhase;
  players: PublicPlayer[];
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
  | "rate_limited";

export type ServerMessage =
  /** Sent on connect and after every change. `selfId` is null until you join. */
  | { type: "room"; room: PublicRoom; selfId: string | null }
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
