/** Limits shared by client (for UX) and server (for enforcement). */
export const LIMITS = {
  minPlayers: 3,
  maxPlayers: 10,
  nameMaxLength: 24,
  /** Max upload size for an already-resized avatar image. */
  avatarMaxBytes: 512 * 1024,
  /** Avatars are resized client-side to this square size before upload. */
  avatarSizePx: 512,
  personaNameMaxLength: 32,
  personaFieldMaxLength: 40,
  personaBioMaxLength: 280,
  messageMaxLength: 1000,
  /** Max upload size for an already-resized chat image. */
  chatImageMaxBytes: 1536 * 1024,
  /** Chat images are resized client-side so the longest side is at most this. */
  chatImageMaxPx: 1280,
  /** Messages per channel sent on (re)connect. */
  historyPerChannel: 300,
  /** Hard cap on stored messages per room. */
  maxMessagesPerRoom: 5000,
  maxSideChatsPerRoom: 100,
  /** Rate limit: a burst of this many messages, refilling at one per `messageRefillMs`. */
  messageBurst: 5,
  messageRefillMs: 1000,
  minRounds: 1,
  maxRounds: 5,
  /** Custom prompts typed by the host. */
  promptMaxLength: 280,
} as const;

/** Persona card/avatar background colors (the bold flat backgrounds of the profile card). */
export const PERSONA_COLORS = [
  "#d9a43a",
  "#1f7f7a",
  "#c2476b",
  "#5b7fd1",
  "#7aa64a",
  "#d9673a",
  "#8a5bd1",
  "#3aa0d9",
  "#e2c4a8",
  "#4a4a4a",
] as const;

/** Allowed values for the timer settings, in minutes (null = off). */
export const TIMER_OPTIONS = {
  roundTimerMinutes: [null, 5, 10, 15, 20],
  voteTimerMinutes: [null, 1, 2, 3, 5],
  autoPromptMinutes: [null, 3, 5, 10],
} as const;

export const DEFAULT_SETTINGS = {
  typingIndicators: true,
  allowKickInGame: true,
  rounds: 3,
  /** Post per-persona "identified by k of n" counts after each vote (ADR 0003, Q2). */
  publicResults: false,
  roundTimerMinutes: null,
  voteTimerMinutes: null,
  autoPromptMinutes: null,
} as const;

/** Automatic steps after a vote closes (ADR 0004 §4, owner answers Q2/Q3). */
export const FLOW = {
  /** Results intermission before the next round starts by itself (chat stays closed). */
  intermissionMs: 15_000,
  /** Drumroll after the final vote before the reveal starts by itself. */
  drumrollMs: 5_000,
} as const;

/** Points (ADR 0003 §5). Tune after playtests. */
export const SCORING = {
  /** Per correct match in a normal round. */
  correct: 1,
  /** Per correct match in the final vote. */
  finalCorrect: 2,
  /** Per other player who failed to identify you in the final vote. */
  stealth: 1,
} as const;

/** Rooms (and all their data, media included) are deleted this long after the last activity. */
export const ROOM_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Room codes use uppercase letters only, minus I and O (easily confused with 1 and 0).
 * 5 letters → 24^5 ≈ 8M codes.
 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 5;
