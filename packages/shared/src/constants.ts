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

export const DEFAULT_SETTINGS = {
  typingIndicators: true,
  allowKickInGame: true,
} as const;

/** Rooms (and all their data, media included) are deleted this long after the last activity. */
export const ROOM_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Room codes use uppercase letters only, minus I and O (easily confused with 1 and 0).
 * 5 letters → 24^5 ≈ 8M codes.
 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 5;
