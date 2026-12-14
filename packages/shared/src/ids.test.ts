import { describe, expect, it } from "vitest";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "./constants";
import { generateRoomCode, normalizeRoomCode, randomId } from "./ids";

describe("room codes", () => {
  it("generates codes of the right length from the alphabet", () => {
    for (let i = 0; i < 500; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      for (const ch of code) expect(ROOM_CODE_ALPHABET).toContain(ch);
    }
  });

  it("normalizes user input", () => {
    expect(normalizeRoomCode(" abcde ")).toBe("ABCDE");
    expect(normalizeRoomCode("ab-cd-e")).toBe("ABCDE");
  });

  it("rejects invalid codes", () => {
    expect(normalizeRoomCode("ABCD")).toBeNull();
    expect(normalizeRoomCode("ABCDEF")).toBeNull();
    expect(normalizeRoomCode("ABCDI")).toBeNull(); // I is excluded
    expect(normalizeRoomCode("ABCD0")).toBeNull();
  });
});

describe("randomId", () => {
  it("is url-safe and unique", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const id = randomId();
      expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
      ids.add(id);
    }
    expect(ids.size).toBe(1000);
  });
});
