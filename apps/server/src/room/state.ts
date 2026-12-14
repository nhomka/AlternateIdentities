import { DEFAULT_SETTINGS, type RoomPhase, type RoomSettings } from "@ai/shared";

/**
 * Server-side room state. PRIVATE: never send this object (or any part of it)
 * to a client directly. Use the serializers in ./serialize.ts.
 *
 * Chat messages are not part of this record (they're stored row by row; see RoomServer).
 */
export interface RoomState {
  version: 2;
  code: string;
  createdAt: number;
  lastActivityAt: number;
  /** SHA-256 of the creator's device token. The creator becomes host when they join. */
  creatorTokenHash: string;
  hostPlayerId: string | null;
  phase: RoomPhase;
  settings: RoomSettings;
  /** In join order. */
  players: PlayerRecord[];
  /** Device-token hashes removed by the host; they can't rejoin this room. */
  bannedTokenHashes: string[];
  /** Drafts during setup, final personas during play. */
  personas: PersonaRecord[];
  channels: ChannelRecord[];
}

export interface PlayerRecord {
  id: string;
  /** SHA-256 of the player's device token. Secret: identifies the device. */
  tokenHash: string;
  name: string;
  /** Media file name (within this room's media prefix), or null. */
  avatarFile: string | null;
  joinedAt: number;
  /** Setup: persona marked ready. */
  ready: boolean;
  /** Removed by the host during play (kept so their persona can be shown as revealed). */
  removed: boolean;
}

export interface PersonaRecord {
  id: string;
  /** SECRET: the player behind this persona. Never serialized (except for removed players). */
  ownerPlayerId: string;
  name: string;
  color: string;
  pronouns: string;
  age: string;
  profession: string;
  location: string;
  bio: string;
  avatarFile: string | null;
  removed: boolean;
}

export interface ChannelRecord {
  id: string;
  kind: "general" | "side";
  /** Side chats only; sorted for stable comparison. */
  memberPersonaIds: string[];
  createdAt: number;
}

export function createRoomState(code: string, creatorTokenHash: string, now: number): RoomState {
  return {
    version: 2,
    code,
    createdAt: now,
    lastActivityAt: now,
    creatorTokenHash,
    hostPlayerId: null,
    phase: "lobby",
    settings: { ...DEFAULT_SETTINGS },
    players: [],
    bannedTokenHashes: [],
    personas: [],
    channels: [],
  };
}

/** Upgrades state saved by an older version of the code (e.g. rooms created before M2). */
export function migrateState(raw: RoomState | (Omit<RoomState, "version"> & { version: number })): RoomState {
  if (raw.version === 2) return raw as RoomState;
  const old = raw as Partial<RoomState> & { players: Array<Partial<PlayerRecord>> };
  return {
    ...(old as RoomState),
    version: 2,
    settings: old.settings ?? { ...DEFAULT_SETTINGS },
    personas: old.personas ?? [],
    channels: old.channels ?? [],
    players: old.players.map(
      (p) => ({ ...p, ready: p.ready ?? false, removed: p.removed ?? false }) as PlayerRecord,
    ),
  };
}
