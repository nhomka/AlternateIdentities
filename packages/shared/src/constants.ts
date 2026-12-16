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
  /** Drawings are exported as a square JPEG of this size (ADR 0007 §2). */
  drawingSizePx: 768,
  /** Max upload size for a drawing. */
  drawingMaxBytes: 512 * 1024,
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

/**
 * Chat bubble colors per persona color (ADR 0006 §4): `tint` is about 12% of the color mixed into
 * off-white #f7f4f0, `ink` (the sender name) is the color darkened to at least 5:1 on its tint.
 * Precomputed, and checked by `constants.test.ts`.
 */
export const PERSONA_BUBBLES: Record<(typeof PERSONA_COLORS)[number], { tint: string; ink: string }> = {
  "#d9a43a": { tint: "#f3eada", ink: "#7c5d21" },
  "#1f7f7a": { tint: "#dde6e2", ink: "#1a6965" },
  "#c2476b": { tint: "#f1dfe0", ink: "#9f3a58" },
  "#5b7fd1": { tint: "#e4e6ec", ink: "#435e9b" },
  "#7aa64a": { tint: "#e8ebdc", ink: "#4e6a2f" },
  "#d9673a": { tint: "#f3e3da", ink: "#9a4929" },
  "#8a5bd1": { tint: "#eae2ec", ink: "#714bab" },
  "#3aa0d9": { tint: "#e0eaed", ink: "#25668b" },
  "#e2c4a8": { tint: "#f4eee7", ink: "#716254" },
  "#4a4a4a": { tint: "#e2e0dc", ink: "#4a4a4a" },
};

/** Allowed values for the timer settings, in minutes (null = off). */
export const TIMER_OPTIONS = {
  roundTimerMinutes: [null, 5, 10, 15, 20],
  voteTimerMinutes: [null, 1, 2, 3, 5],
  autoPromptMinutes: [null, 3, 5, 10],
} as const;

/** Drawing round options (ADR 0007 §1a). */
export const DRAWING_OPTIONS = {
  /** Time to draw, in seconds. */
  seconds: [60, 90, 120],
  /** How far into a round's chat stage a scheduled drawing round starts, in minutes. */
  startMinutes: [1, 2, 3, 5],
} as const;

/** Which rounds get a scheduled drawing round: a round number, or "final" (whichever round is final). */
export type DrawingRound = number | "final";

export const DEFAULT_SETTINGS = {
  typingIndicators: true,
  allowKickInGame: true,
  rounds: 3,
  /** Post per-persona "identified by k of n" counts after each vote (ADR 0003, Q2). */
  publicResults: false,
  roundTimerMinutes: null,
  voteTimerMinutes: null,
  autoPromptMinutes: null,
  /** Scheduled drawing rounds (ADR 0007 §1a, owner Q3): one in the final round. */
  drawingRounds: ["final"] as DrawingRound[],
  drawingStartMinutes: 2,
  drawingSeconds: 90,
} as const;

/** Automatic steps after a vote closes (ADR 0004 §4, owner answers Q2/Q3). */
export const FLOW = {
  /** Results intermission before the next round starts by itself (chat stays closed). */
  intermissionMs: 15_000,
  /** Drumroll after the final vote before the reveal starts by itself. */
  drumrollMs: 5_000,
  /**
   * Drawings still accepted this long after a drawing round's deadline, so a drawing
   * auto-sent at the buzzer (ADR 0007 §2) arrives in time.
   */
  drawingGraceMs: 4_000,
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
