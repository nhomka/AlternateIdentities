import { describe, expect, it } from "vitest";
import { allowed, checkCreateCode } from "./guard";

describe("checkCreateCode", () => {
  it("lets anyone create a room when no code is configured", async () => {
    expect(await checkCreateCode(undefined, undefined)).toBe("ok");
    expect(await checkCreateCode("", "anything")).toBe("ok");
  });

  it("requires the code when one is configured", async () => {
    expect(await checkCreateCode("Tacos", undefined)).toBe("required");
    expect(await checkCreateCode("Tacos", "   ")).toBe("required");
    expect(await checkCreateCode("Tacos", 42)).toBe("required");
    expect(await checkCreateCode("Tacos", "burritos")).toBe("invalid");
    expect(await checkCreateCode("Tacos", "tac")).toBe("invalid");
  });

  it("ignores case and surrounding spaces", async () => {
    expect(await checkCreateCode("Tacos", " tACOS ")).toBe("ok");
  });
});

describe("allowed", () => {
  const request = (ip: string) => new Request("https://x/api/rooms", { headers: { "cf-connecting-ip": ip } });

  it("allows everything without a limiter, or when switched off for local dev", async () => {
    expect(await allowed(undefined, request("1.2.3.4"))).toBe(true);
    const never = { limit: async () => ({ success: false }) };
    expect(await allowed(never, request("1.2.3.4"), "off")).toBe(true);
    expect(await allowed(never, request("1.2.3.4"))).toBe(false);
  });

  it("keys the limiter by client IP", async () => {
    const keys: string[] = [];
    const limiter = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: keys.length <= 1 };
      },
    };
    expect(await allowed(limiter, request("1.2.3.4"))).toBe(true);
    expect(await allowed(limiter, request("1.2.3.4"))).toBe(false);
    expect(keys).toEqual(["1.2.3.4", "1.2.3.4"]);
  });
});
