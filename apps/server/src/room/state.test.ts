/** Rooms saved by older code must keep working after a deploy. */
import { describe, expect, it } from "vitest";
import { createRoomState, migrateState, type RoomState } from "./state";

const V6_GAME = { minigame: null, nextDrawingAt: null, usedDrawingPromptIds: [] };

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
    expect(out.version).toBe(6);
    expect(out.game).toEqual({ ...game, advanceAt: null, picks: {}, ...V6_GAME });
  });

  it("upgrades a v4 room in a vote: no saved picks yet", () => {
    const room = createRoomState("ABCDE", "hash", 1);
    const game = {
      round: 1,
      stage: "voting" as const,
      final: false,
      roundEndsAt: null,
      voteEndsAt: null,
      nextPromptAt: null,
      advanceAt: null,
      ballots: { p1: { a: "b" } },
      history: [],
      usedPromptIds: [],
    };
    const v4 = { ...room, version: 4, phase: "playing" as const, game } as unknown as RoomState;
    const out = migrateState(v4);
    expect(out.version).toBe(6);
    expect(out.game).toEqual({ ...game, picks: {}, ...V6_GAME });
  });

  it("upgrades a v3 room without a game", () => {
    const v3 = { ...createRoomState("ABCDE", "hash", 1), version: 3 } as unknown as RoomState;
    expect(migrateState(v3)).toMatchObject({ version: 6, game: null });
  });

  it("upgrades a v5 room in play: no minigame running, the default drawing schedule", () => {
    const room = createRoomState("ABCDE", "hash", 1);
    const { drawingRounds, drawingStartMinutes, drawingSeconds, ...v5Settings } = room.settings;
    const game = {
      round: 1,
      stage: "chat" as const,
      final: false,
      roundEndsAt: null,
      voteEndsAt: null,
      nextPromptAt: null,
      advanceAt: null,
      ballots: {},
      picks: {},
      history: [],
      usedPromptIds: [],
    };
    const v5 = {
      ...room,
      version: 5,
      phase: "playing" as const,
      settings: v5Settings,
      game,
    } as unknown as RoomState;
    const out = migrateState(v5);
    expect(out.version).toBe(6);
    expect(out.game).toEqual({ ...game, ...V6_GAME });
    expect(out.settings).toEqual(room.settings);
    expect({ drawingRounds, drawingStartMinutes, drawingSeconds }).toEqual({
      drawingRounds: ["final"],
      drawingStartMinutes: 2,
      drawingSeconds: 90,
    });
  });

  it("never shares the default drawing schedule between rooms", () => {
    const a = createRoomState("ABCDE", "hash", 1);
    const b = createRoomState("FGHJK", "hash", 1);
    a.settings.drawingRounds.push(1);
    expect(b.settings.drawingRounds).toEqual(["final"]);
  });
});
