/**
 * Abuse protection for the public Worker (ADR 0004 §2). Pure helpers, unit-tested.
 */
import { sha256Hex } from "./crypto";

export type CreateCodeCheck = "ok" | "required" | "invalid";

/**
 * Playtest gate: if the Worker has a ROOM_CREATE_CODE secret, creating a room
 * needs it (joining never does). Case and surrounding spaces don't matter, so
 * friends can type it on a phone. Compared via hashes, so the time taken
 * says nothing about how much of the code was right.
 */
export async function checkCreateCode(
  expected: string | undefined,
  given: unknown,
): Promise<CreateCodeCheck> {
  const want = expected?.trim().toLowerCase();
  if (!want) return "ok";
  const got = typeof given === "string" ? given.trim().toLowerCase() : "";
  if (!got) return "required";
  return (await sha256Hex(got)) === (await sha256Hex(want)) ? "ok" : "invalid";
}

/**
 * Per-client rate limit via Cloudflare's rate-limiting binding. Without the
 * binding (unit tests) or with RATE_LIMITS=off (local dev) everything is allowed;
 * per-room limits still apply.
 */
export async function allowed(
  limiter: RateLimit | undefined,
  request: Request,
  mode?: string,
): Promise<boolean> {
  if (!limiter || mode === "off") return true;
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  return (await limiter.limit({ key: ip })).success;
}
