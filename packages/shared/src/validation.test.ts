import { describe, expect, it } from "vitest";
import { parseClientMessage } from "./protocol";
import { nameKey, sanitizeDisplayName } from "./validation";

describe("sanitizeDisplayName", () => {
  it("trims and collapses whitespace", () => {
    expect(sanitizeDisplayName("  Nathan   H  ")).toBe("Nathan H");
  });
  it("strips zero-width and bidi characters", () => {
    expect(sanitizeDisplayName("Na​than‮")).toBe("Nathan");
  });
  it("rejects empty and too-long names", () => {
    expect(sanitizeDisplayName("   ")).toBeNull();
    expect(sanitizeDisplayName("x".repeat(25))).toBeNull();
    expect(sanitizeDisplayName("x".repeat(24))).toBe("x".repeat(24));
  });
});

describe("nameKey", () => {
  it("treats case and spacing as equal", () => {
    expect(nameKey("Sam  Smith")).toBe(nameKey("sam smith"));
  });
});

describe("parseClientMessage", () => {
  it("accepts valid messages", () => {
    expect(parseClientMessage(JSON.stringify({ type: "join", name: "Al" }))).toEqual({
      type: "join",
      name: "Al",
    });
  });
  it("rejects malformed input", () => {
    expect(parseClientMessage("not json")).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "nope" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "kick" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "kick", playerId: "a", personaId: "b" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "kick", personaId: "b" }))).toEqual({
      type: "kick",
      personaId: "b",
    });
  });
});
