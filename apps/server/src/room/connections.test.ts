import { describe, expect, it } from "vitest";
import { settleDuplicate } from "./connections";

describe("settleDuplicate", () => {
  it("replaces stale sockets from the same device", () => {
    expect(settleDuplicate("a", ["a"])).toBe("replace");
    expect(settleDuplicate("a", ["a", "a"])).toBe("replace");
  });

  it("refuses when another device holds the id", () => {
    expect(settleDuplicate("a", ["b"])).toBe("refuse");
    expect(settleDuplicate("a", ["a", "b"])).toBe("refuse");
  });

  it("refuses when a holder hasn't identified yet", () => {
    expect(settleDuplicate("a", [null])).toBe("refuse");
  });
});
