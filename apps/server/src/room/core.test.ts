import { LIMITS } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { CLOSE_CODES } from "./core";
import { Harness } from "./testkit";

const { last, lastRoom } = Harness;

describe("joining", () => {
  it("sends the room snapshot on connect, with selfId null before joining", () => {
    const h = new Harness();
    const c = h.connect("t1");
    expect(last(c)).toMatchObject({ type: "room", selfId: null, room: { code: "ABCDE", players: [] } });
  });

  it("makes the creator host when they join, and nobody else", () => {
    const h = new Harness();
    const guest = h.player("guest", "Guest");
    const host = h.player("creator-hash", "Host");
    const room = lastRoom(guest).room;
    expect(room.players.find((p) => p.name === "Host")?.isHost).toBe(true);
    expect(room.players.find((p) => p.name === "Guest")?.isHost).toBe(false);
    expect(lastRoom(host).selfId).toBe(room.players.find((p) => p.name === "Host")?.id);
  });

  it("broadcasts joins to everyone", () => {
    const h = new Harness();
    const a = h.player("creator-hash", "A");
    h.player("b", "B");
    expect(lastRoom(a).room.players.map((p) => p.name)).toEqual(["A", "B"]);
  });

  it("rejects duplicate names regardless of case and spacing", () => {
    const h = new Harness();
    h.player("a", "Sam Smith");
    const b = h.player("b", "  sam   SMITH ");
    expect(last(b)).toMatchObject({ type: "error", code: "name_taken" });
  });

  it("rejects invalid names", () => {
    const h = new Harness();
    const c = h.player("a", "​   ");
    expect(last(c)).toMatchObject({ type: "error", code: "invalid_name" });
  });

  it("rejects joining twice", () => {
    const h = new Harness();
    const c = h.player("a", "A");
    h.send(c, { type: "join", name: "Again" });
    expect(last(c)).toMatchObject({ type: "error", code: "already_joined" });
  });

  it("enforces the player limit", () => {
    const h = new Harness();
    for (let i = 0; i < LIMITS.maxPlayers; i++) h.player(`t${i}`, `P${i}`);
    const extra = h.player("extra", "Extra");
    expect(last(extra)).toMatchObject({ type: "error", code: "room_full" });
  });

  it("recognizes a returning device as the same player", () => {
    const h = new Harness();
    const first = h.player("a", "A");
    const id = lastRoom(first).selfId;
    h.disconnect(first);
    const again = h.connect("a");
    expect(lastRoom(again).selfId).toBe(id);
  });
});

describe("presence", () => {
  it("marks a player offline only when their last connection closes", () => {
    const h = new Harness();
    const observer = h.player("creator-hash", "Obs");
    const tab1 = h.player("a", "A");
    const tab2 = h.connect("a");
    h.disconnect(tab1);
    expect(lastRoom(observer).room.players.find((p) => p.name === "A")?.connected).toBe(true);
    h.disconnect(tab2);
    expect(lastRoom(observer).room.players.find((p) => p.name === "A")?.connected).toBe(false);
  });
});

describe("profile", () => {
  it("renames", () => {
    const h = new Harness();
    const c = h.player("a", "A");
    h.send(c, { type: "updateProfile", name: "Alpha" });
    expect(lastRoom(c).room.players[0]?.name).toBe("Alpha");
  });

  it("sets and replaces avatars, deleting the old file", () => {
    const h = new Harness();
    const c = h.player("a", "A");
    const r1 = h.core.setAvatar("a", "one.jpg");
    if (!r1.ok) throw new Error("expected ok");
    h.apply(r1.fx);
    expect(lastRoom(c).room.players[0]?.avatarUrl).toBe("/media/ABCDE/one.jpg");
    const r2 = h.core.setAvatar("a", "two.jpg");
    if (!r2.ok) throw new Error("expected ok");
    h.apply(r2.fx);
    expect(h.deletedMedia).toEqual(["one.jpg"]);
    h.send(c, { type: "updateProfile", clearAvatar: true });
    expect(lastRoom(c).room.players[0]?.avatarUrl).toBeNull();
    expect(h.deletedMedia).toEqual(["one.jpg", "two.jpg"]);
  });

  it("refuses avatars for devices that haven't joined", () => {
    const h = new Harness();
    expect(h.core.setAvatar("stranger", "x.jpg")).toEqual({ ok: false, code: "not_in_room" });
  });
});

describe("leaving and host transfer", () => {
  it("transfers host to the longest-standing player when the host leaves", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Host");
    const b = h.player("b", "B");
    h.player("c", "C");
    h.send(host, { type: "leave" });
    const room = lastRoom(b).room;
    expect(room.players.map((p) => p.name)).toEqual(["B", "C"]);
    expect(room.players[0]?.isHost).toBe(true);
  });
});

describe("kicking", () => {
  it("lets the host kick and ban a player", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Host");
    const b = h.player("b", "B");
    const bId = lastRoom(b).selfId as string;
    h.send(host, { type: "kick", playerId: bId });
    expect(b.inbox).toContainEqual({ type: "kicked" });
    expect(b.closed?.code).toBe(CLOSE_CODES.kicked);
    expect(lastRoom(host).room.players.map((p) => p.name)).toEqual(["Host"]);
    // Banned device can't come back.
    const again = h.connect("b");
    expect(last(again)).toMatchObject({ type: "error", code: "banned" });
    expect(again.closed?.code).toBe(CLOSE_CODES.banned);
  });

  it("doesn't let non-hosts kick", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Host");
    const b = h.player("b", "B");
    h.send(b, { type: "kick", playerId: lastRoom(host).selfId as string });
    expect(last(b)).toMatchObject({ type: "error", code: "not_host" });
  });

  it("doesn't let the host kick themselves", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Host");
    h.send(host, { type: "kick", playerId: lastRoom(host).selfId as string });
    expect(last(host)).toMatchObject({ type: "error", code: "unknown_player" });
  });
});

describe("activity", () => {
  it("updates lastActivityAt on changes (drives room expiry)", () => {
    const h = new Harness();
    h.clock = 5_000_000;
    h.player("a", "A");
    expect(h.core.state.lastActivityAt).toBe(5_000_000);
  });
});
