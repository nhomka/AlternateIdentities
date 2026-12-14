/** Rooms saved by older code must keep working after a deploy. */
import { describe, expect, it } from "vitest";
import { createRoomState, migrateState, type RoomState } from "./state";

describe("migrateState", () => {
  it("leaves current rooms alone", () => {
    const room = createRoomState("ABCDE", "hash", 1);
    expect(migrateState(room)).toBe(room);
  });

  it("upgrades a v3 room in play: no automatic advance is scheduled", () => {
    const v4 = createRoomState("ABCDE", "hash", 1);
    const game = {
      round: 2,
      stage: "results" as const,
      final: false,
      roundEndsAt: null,
      voteEndsAt: null,
      nextPromptAt: null,
      ballots: {},
      history: [],
      usedPromptIds: [],
    };
    const v3 = { ...v4, version: 3, phase: "playing" as const, game } as unknown as RoomState;
    const out = migrateState(v3);
    expect(out.version).toBe(4);
    expect(out.game).toEqual({ ...game, advanceAt: null });
  });

  it("upgrades a v3 room without a game", () => {
    const v3 = { ...createRoomState("ABCDE", "hash", 1), version: 3 } as unknown as RoomState;
    expect(migrateState(v3)).toMatchObject({ version: 4, game: null });
  });
});
