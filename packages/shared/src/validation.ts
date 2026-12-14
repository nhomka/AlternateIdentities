import { LIMITS } from "./constants";

/** Collapses whitespace and strips control characters. Returns null if the result is unusable. */
export function sanitizeDisplayName(input: string): string | null {
  // Remove control and format characters (zero-width, bidi overrides) that enable spoofing.
  const cleaned = input
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length === 0) return null;
  if ([...cleaned].length > LIMITS.nameMaxLength) return null;
  return cleaned;
}

/** Case/whitespace-insensitive key used to prevent duplicate names in a room. */
export function nameKey(name: string): string {
  return name.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}
