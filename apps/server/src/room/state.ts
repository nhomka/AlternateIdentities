import type { RoomPhase } from "@ai/shared";

/**
 * Server-side room state. PRIVATE: never send this object (or any part of it)
 * to a client directly. Use the serializers in ./serialize.ts.
 */
export interface RoomState {
  version: 1;
  code: string;
  createdAt: number;
  lastActivityAt: number;
  /** SHA-256 of the creator's device token. The creator becomes host when they join. */
  creatorTokenHash: string;
  hostPlayerId: string | null;
  phase: RoomPhase;
  /** In join order. */
  players: PlayerRecord[];
  /** Device-token hashes removed by the host; they can't rejoin this room. */
  bannedTokenHashes: string[];
}

export interface PlayerRecord {
  id: string;
  /** SHA-256 of the player's device token. Secret: identifies the device. */
  tokenHash: string;
  name: string;
  /** Media file name (within this room's media prefix), or null. */
  avatarFile: string | null;
  joinedAt: number;
}

export function createRoomState(code: string, creatorTokenHash: string, now: number): RoomState {
  return {
    version: 1,
    code,
    createdAt: now,
    lastActivityAt: now,
    creatorTokenHash,
    hostPlayerId: null,
    phase: "lobby",
    players: [],
    bannedTokenHashes: [],
  };
}
