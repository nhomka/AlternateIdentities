import type { RoomServer } from "./room/RoomServer";

export interface Env {
  Room: DurableObjectNamespace<RoomServer>;
  MEDIA: R2Bucket;
  /** Playtest gate (ADR 0004 §2): a Worker secret. If set, creating a room requires it. */
  ROOM_CREATE_CODE?: string;
  /** Per-IP rate limits (wrangler.jsonc `ratelimits`); optional so tests run without them. */
  CREATE_LIMITER?: RateLimit;
  UPLOAD_LIMITER?: RateLimit;
  /** Local development only (`wrangler dev --var RATE_LIMITS:off`): the e2e suite creates many rooms fast. */
  RATE_LIMITS?: string;
}
