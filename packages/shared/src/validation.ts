import { LIMITS } from "./constants";

/** Collapses whitespace and strips control characters. Returns null if the result is unusable. */
export function sanitizeDisplayName(input: string, max: number = LIMITS.nameMaxLength): string | null {
  // Remove control and format characters (zero-width, bidi overrides) that enable spoofing.
  const cleaned = input
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length === 0) return null;
  if ([...cleaned].length > max) return null;
  return cleaned;
}

/** Case/whitespace-insensitive key used to prevent duplicate names in a room. */
export function nameKey(name: string): string {
  return name.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

/** Trims and strips control characters from a single-line persona field. Returns "" for empty. */
export function sanitizeField(input: string | undefined, max: number): string | null {
  if (input === undefined) return "";
  const cleaned = input
    .replace(/[\p{Cc}]/gu, "")
    .replace(BIDI_CONTROLS, "")
    .replace(/\s+/g, " ")
    .trim();
  return [...cleaned].length > max ? null : cleaned;
}

/**
 * Cleans chat/bio text: keeps newlines and emoji (zero-width joiners), removes other
 * control characters and bidi overrides (which can disguise text). Collapses 3+ blank lines.
 */
export function sanitizeMultiline(input: string, max: number): string | null {
  const cleaned = input
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, (m) => (m.includes("\t") ? " " : m))
    .replace(/[\p{Cc}]/gu, (c) => (c === "\n" ? c : ""))
    .replace(BIDI_CONTROLS, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (cleaned.length === 0) return null;
  return [...cleaned].length > max ? null : cleaned;
}

const BIDI_CONTROLS = /[‪-‮⁦-⁩]/g;
