/** Limits shared by client (for UX) and server (for enforcement). */
export const LIMITS = {
  minPlayers: 3,
  maxPlayers: 10,
  nameMaxLength: 24,
  /** Max upload size for an already-resized avatar image. */
  avatarMaxBytes: 512 * 1024,
  /** Avatars are resized client-side to this square size before upload. */
  avatarSizePx: 512,
} as const;

/** Rooms (and all their data, media included) are deleted this long after the last activity. */
export const ROOM_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Room codes use uppercase letters only, minus I and O (easily confused with 1 and 0).
 * 5 letters → 24^5 ≈ 8M codes.
 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 5;
