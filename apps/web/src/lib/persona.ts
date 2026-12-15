/** Small persona display helpers shared by the chat, the persona card, the vote and the reveal (ADR 0006). */
import { PERSONA_BUBBLES, type PublicPersona } from "@ai/shared";
import type { CSSProperties } from "react";

/** The `--tint` / `--ink` CSS variables for a persona's chat bubble, or none for an unknown color. */
export function bubbleStyle(color: string | undefined): CSSProperties | undefined {
  const pair = color ? PERSONA_BUBBLES[color as keyof typeof PERSONA_BUBBLES] : undefined;
  if (!pair) return undefined;
  return { "--tint": pair.tint, "--ink": pair.ink } as CSSProperties;
}

/**
 * The card serial ("No. 03"): the persona's position in the roster exactly as the server sends it,
 * which is sorted by name (`serialize.ts`). Never derived from join order, ids or creation time, so
 * it reveals nothing the roster doesn't. `null` when the persona isn't in the roster (e.g. in setup).
 */
export function personaSerial(
  roster: readonly Pick<PublicPersona, "id">[],
  personaId: string,
): number | null {
  const i = roster.findIndex((p) => p.id === personaId);
  return i === -1 ? null : i + 1;
}

/** "No. 03", or "No. ??" before the roster is final. */
export function formatSerial(serial: number | null): string {
  return `No. ${serial === null ? "??" : String(serial).padStart(2, "0")}`;
}
