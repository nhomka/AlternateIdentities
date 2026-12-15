import { describe, expect, it } from "vitest";
import { pickLine, RESULT_LINES, resultBand } from "./copy";

describe("result lines (ADR 0005 §2)", () => {
  it("picks the band from the score", () => {
    expect(resultBand(3, 3, true)).toBe("all");
    expect(resultBand(2, 3, true)).toBe("most");
    expect(resultBand(1, 2, true)).toBe("most");
    expect(resultBand(1, 3, true)).toBe("some");
    expect(resultBand(0, 3, true)).toBe("none");
    expect(resultBand(0, 3, false)).toBe("noVote");
  });

  it("has lines in every band and picks one from the pool", () => {
    for (const pool of Object.values(RESULT_LINES)) {
      expect(pool.length).toBeGreaterThan(0);
      expect(pool).toContain(pickLine(pool));
    }
  });
});
