import { type Ballot, DEFAULT_SETTINGS, type GameStage, type RoomPhase, type RoomSettings } from "@ai/shared";

/**
 * Server-side room state. PRIVATE: never send this object (or any part of it)
 * to a client directly. Use the serializers in ./serialize.ts.
 *
 * Chat messages are not part of this record (they're stored row by row; see RoomServer).
 */
export interface RoomState {
  version: 6;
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
  /** The game loop (ADR 0003); set when play begins. */
  game: GameRecord | null;
}

export interface GameRecord {
  round: number;
  stage: GameStage;
  /** This round's vote is the final one. */
  final: boolean;
  /** Deadlines (server time) for the room's single alarm; null = not scheduled. */
  roundEndsAt: number | null;
  voteEndsAt: number | null;
  nextPromptAt: number | null;
  /** Results stage: when the game moves on by itself (next round, or the reveal). */
  advanceAt: number | null;
  /** SECRET until the reveal: this round's ballots, voterPlayerId → ballot. */
  ballots: Record<string, Ballot>;
  /**
   * SECRET until the reveal: picks saved before submitting (may be incomplete), voterPlayerId →
   * picks. Used for a voter with no submitted ballot when the vote closes (ADR 0005).
   */
  picks: Record<string, Ballot>;
  /** SECRET until the reveal: closed rounds. */
  history: ClosedRound[];
  /** Library prompts already sent (random picks avoid repeats). */
  usedPromptIds: string[];
  /** The running minigame (ADR 0007), or null. */
  minigame: MinigameRecord | null;
  /** Chat stage: when this round's scheduled drawing round starts (null = none pending). */
  nextDrawingAt: number | null;
  /** Library drawing prompts already used. */
  usedDrawingPromptIds: string[];
}

/** A running drawing round (ADR 0007). The only minigame so far. */
export interface MinigameRecord {
  kind: "drawing";
  prompt: string;
  /** Drawing stops at this time; drawings are accepted for FLOW.drawingGraceMs more. */
  endsAt: number;
  /** SECRET until the gallery: personaId → media file. Keyed by persona, never by player. */
  submissions: Record<string, string>;
}

export interface ClosedRound {
  round: number;
  final: boolean;
  eligibleVoterIds: string[];
  ballots: Record<string, Ballot>;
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
  kind: "general" | "side" | "host";
  /** Side chats and Host channels; sorted for stable comparison. */
  memberPersonaIds: string[];
  createdAt: number;
}

export function createRoomState(code: string, creatorTokenHash: string, now: number): RoomState {
  return {
    version: 6,
    code,
    createdAt: now,
    lastActivityAt: now,
    creatorTokenHash,
    hostPlayerId: null,
    phase: "lobby",
    settings: defaultSettings(),
    players: [],
    bannedTokenHashes: [],
    personas: [],
    channels: [],
    game: null,
  };
}

/** A fresh copy of the default settings (the drawing schedule is an array, so never share it). */
export function defaultSettings(): RoomSettings {
  return { ...DEFAULT_SETTINGS, drawingRounds: [...DEFAULT_SETTINGS.drawingRounds] };
}

/** Fields added to the game record in v6 (the drawing round, ADR 0007). */
const V6_GAME = { minigame: null, nextDrawingAt: null, usedDrawingPromptIds: [] as string[] };

/** Upgrades state saved by an older version of the code (e.g. rooms created before M2). */
export function migrateState(raw: RoomState | (Omit<RoomState, "version"> & { version: number })): RoomState {
  if (raw.version === 6) return raw as RoomState;
  // v5 → v6: the drawing round. Rooms already in play get the default schedule.
  const v5 = migrateToV5(raw);
  return {
    ...v5,
    version: 6,
    settings: { ...defaultSettings(), ...v5.settings },
    game: v5.game ? { ...V6_GAME, usedDrawingPromptIds: [], ...v5.game } : null,
  };
}

type V5State = Omit<RoomState, "version" | "game"> & {
  version: 5;
  game: Omit<GameRecord, keyof typeof V6_GAME> | null;
};

function migrateToV5(raw: RoomState | (Omit<RoomState, "version"> & { version: number })): V5State {
  if (raw.version === 5) return raw as unknown as V5State;
  if (raw.version === 4) {
    // v4 → v5: saved picks (ADR 0005).
    const v4 = raw as unknown as V5State;
    return { ...v4, version: 5, game: v4.game ? { ...v4.game, picks: {} } : null };
  }
  if (raw.version === 3) {
    // v3 → v4: the automatic results intermission (ADR 0004). A room already showing
    // results waits for the host, as it did before.
    const v3 = raw as unknown as V5State;
    return { ...v3, version: 5, game: v3.game ? { ...v3.game, advanceAt: null, picks: {} } : null };
  }
  const old = raw as Partial<RoomState> & { players: Array<Partial<PlayerRecord>> };
  return {
    ...(old as unknown as V5State),
    version: 5,
    // v1/v2 rooms: fill in settings added later. A game already in play starts at round 1;
    // RoomCore creates any missing Host channels on load.
    settings: { ...defaultSettings(), ...old.settings },
    game:
      old.game ??
      (old.phase === "playing"
        ? {
            round: 1,
            stage: "chat",
            final: (DEFAULT_SETTINGS.rounds as number) <= 1,
            roundEndsAt: null,
            voteEndsAt: null,
            nextPromptAt: null,
            advanceAt: null,
            ballots: {},
            picks: {},
            history: [],
            usedPromptIds: [],
          }
        : null),
    personas: old.personas ?? [],
    channels: old.channels ?? [],
    players: old.players.map(
      (p) => ({ ...p, ready: p.ready ?? false, removed: p.removed ?? false }) as PlayerRecord,
    ),
  };
}
