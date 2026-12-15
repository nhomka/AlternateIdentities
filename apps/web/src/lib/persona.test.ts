import { PERSONA_BUBBLES } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { bubbleStyle, formatSerial, personaSerial } from "./persona";

describe("personaSerial (ADR 0006 §5)", () => {
  // The server publishes the roster sorted by name (core.game.test.ts checks that). Here the
  // players joined Zed first, then Grandma, then Ada, and the ids follow join order.
  const joinOrder = [
    { id: "p1", name: "Zed" },
    { id: "p2", name: "Grandma" },
    { id: "p3", name: "Ada" },
  ];
  const roster = [...joinOrder].sort((a, b) => a.name.localeCompare(b.name));

  it("numbers personas in roster (name) order, not join order", () => {
    expect(roster.map((p) => personaSerial(roster, p.id))).toEqual([1, 2, 3]);
    expect(personaSerial(roster, "p3")).toBe(1); // Ada joined last but is No. 01
    expect(personaSerial(roster, "p1")).toBe(3); // Zed joined first but is No. 03
  });

  it("has no number before the roster is final", () => {
    expect(personaSerial([], "p1")).toBeNull();
    expect(formatSerial(null)).toBe("No. ??");
    expect(formatSerial(3)).toBe("No. 03");
    expect(formatSerial(10)).toBe("No. 10");
  });
});

describe("bubbleStyle", () => {
  it("maps a persona color to its tint and ink", () => {
    expect(bubbleStyle("#1f7f7a")).toEqual({
      "--tint": PERSONA_BUBBLES["#1f7f7a"].tint,
      "--ink": PERSONA_BUBBLES["#1f7f7a"].ink,
    });
  });

  it("falls back to the plain bubble for unknown colors", () => {
    expect(bubbleStyle(undefined)).toBeUndefined();
    expect(bubbleStyle("#000000")).toBeUndefined();
  });
});
