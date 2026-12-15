import { describe, expect, it } from "vitest";
import { PERSONA_BUBBLES, PERSONA_COLORS } from "./constants";

/** WCAG 2 contrast ratio between two #rrggbb colors. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Must match `--bubble-text` in apps/web/src/styles/tokens.css. */
const BUBBLE_TEXT = "#1a1a1a";

describe("PERSONA_BUBBLES (ADR 0006 §4)", () => {
  it("has a pair for every persona color", () => {
    expect(Object.keys(PERSONA_BUBBLES).sort()).toEqual([...PERSONA_COLORS].sort());
  });

  it.each(PERSONA_COLORS.map((c) => [c, PERSONA_BUBBLES[c]] as const))("%s is readable", (_c, pair) => {
    expect(contrast(pair.ink, pair.tint)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BUBBLE_TEXT, pair.tint)).toBeGreaterThanOrEqual(7);
  });

  it("gives every persona a different tint", () => {
    const tints = Object.values(PERSONA_BUBBLES).map((p) => p.tint);
    expect(new Set(tints).size).toBe(tints.length);
  });
});
