import { LIMITS } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { CLOSE_CODES } from "./core";
import { Harness, persona } from "./testkit";

const { last, lastRoom, selfPersonaId, generalId, of } = Harness;

function threePlayers() {
  const h = new Harness();
  const host = h.player("creator-hash", "Hana");
  const ben = h.player("ben", "Ben");
  const cai = h.player("cai", "Cai");
  return { h, host, ben, cai };
}

describe("starting the game", () => {
  it("needs the host and at least 3 players", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Hana");
    const ben = h.player("ben", "Ben");
    h.send(ben, { type: "startGame" });
    expect(last(ben)).toMatchObject({ type: "error", code: "not_host" });
    h.send(host, { type: "startGame" });
    expect(last(host)).toMatchObject({ type: "error", code: "not_enough_players" });
    h.player("cai", "Cai");
    h.send(host, { type: "startGame" });
    expect(lastRoom(host).room.phase).toBe("setup");
  });

  it("blocks new joins, profile edits and leaving after the lobby", () => {
    const { h, host, ben } = threePlayers();
    h.send(host, { type: "startGame" });
    const late = h.player("late", "Late");
    expect(last(late)).toMatchObject({ type: "error", code: "wrong_phase" });
    h.send(ben, { type: "updateProfile", name: "Benjamin" });
    expect(last(ben)).toMatchObject({ type: "error", code: "wrong_phase" });
    h.send(ben, { type: "leave" });
    expect(last(ben)).toMatchObject({ type: "error", code: "wrong_phase" });
    expect(h.core.setAvatar("ben", "x.jpg")).toEqual({ ok: false, code: "wrong_phase" });
  });
});

describe("persona setup", () => {
  it("sends each player only their own draft", () => {
    const { h, host, ben } = threePlayers();
    h.send(host, { type: "startGame" });
    h.send(ben, { type: "savePersona", persona: persona("The Landlord", { bio: "Ignoring\nrequests" }) });
    const draft = lastRoom(ben).draft;
    expect(draft).toMatchObject({ name: "The Landlord", pronouns: "It", bio: "Ignoring\nrequests" });
    expect(lastRoom(host).draft).toBeNull();
    expect(lastRoom(host).room.personas).toEqual([]);
  });

  it("requires a name and unique persona names", () => {
    const { h, host, ben, cai } = threePlayers();
    h.send(host, { type: "startGame" });
    h.send(ben, { type: "savePersona", persona: persona("   ") });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_persona" });
    h.send(ben, { type: "savePersona", persona: persona("Steven") });
    h.send(cai, { type: "savePersona", persona: persona("steven ") });
    expect(last(cai)).toMatchObject({ type: "error", code: "persona_name_taken" });
  });

  it("allows a persona named after a real player (the double bluff)", () => {
    const { h, host, ben } = threePlayers();
    h.send(host, { type: "startGame" });
    h.send(ben, { type: "savePersona", persona: persona("Cai") });
    expect(lastRoom(ben).draft?.name).toBe("Cai");
  });

  it("rejects over-long fields", () => {
    const { h, host, ben } = threePlayers();
    h.send(host, { type: "startGame" });
    h.send(ben, { type: "savePersona", persona: persona("A", { profession: "x".repeat(41) }) });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_persona" });
  });

  it("tracks readiness; saving again un-readies you", () => {
    const { h, host, ben } = threePlayers();
    h.send(host, { type: "startGame" });
    h.send(ben, { type: "setReady", ready: true });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_persona" });
    h.send(ben, { type: "savePersona", persona: persona("Steven") });
    h.send(ben, { type: "setReady", ready: true });
    const benId = lastRoom(ben).selfId;
    expect(lastRoom(host).room.players.find((p) => p.id === benId)?.ready).toBe(true);
    h.send(ben, { type: "savePersona", persona: persona("Steven 2") });
    expect(lastRoom(host).room.players.find((p) => p.id === benId)?.ready).toBe(false);
  });

  it("only begins when everyone is ready", () => {
    const { h, host, ben, cai } = threePlayers();
    h.send(host, { type: "startGame" });
    for (const [c, n] of [
      [host, "A"],
      [ben, "B"],
    ] as const) {
      h.send(c, { type: "savePersona", persona: persona(n) });
      h.send(c, { type: "setReady", ready: true });
    }
    h.send(host, { type: "beginGame" });
    expect(last(host)).toMatchObject({ type: "error", code: "not_all_ready" });
    h.send(cai, { type: "savePersona", persona: persona("C") });
    h.send(cai, { type: "setReady", ready: true });
    h.send(host, { type: "beginGame" });
    expect(lastRoom(host).room.phase).toBe("playing");
  });

  it("persona photos replace each other and only work during setup", () => {
    const { h, host, ben } = threePlayers();
    expect(h.core.setPersonaAvatar("ben", "p0.jpg")).toEqual({ ok: false, code: "wrong_phase" });
    h.send(host, { type: "startGame" });
    const r1 = h.core.setPersonaAvatar("ben", "p1.jpg");
    if (r1.ok) h.apply(r1.fx);
    const r2 = h.core.setPersonaAvatar("ben", "p2.jpg");
    if (r2.ok) h.apply(r2.fx);
    expect(lastRoom(ben).draft?.avatarUrl).toBe("/media/ABCDE/p2.jpg");
    expect(h.deletedMedia).toEqual(["p1.jpg"]);
  });
});

describe("playing", () => {
  it("publishes all personas at once, alphabetically, and tells each player only their own", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["Zed", "Adjustable Side Table", "graNma sWeetie"]);
    const room = lastRoom(cai).room;
    expect(room.personas.map((p) => p.name)).toEqual(["Adjustable Side Table", "graNma sWeetie", "Zed"]);
    const own = room.personas.find((p) => p.id === selfPersonaId(cai));
    expect(own?.name).toBe("graNma sWeetie");
    expect(selfPersonaId(ben)).not.toBe(selfPersonaId(cai));
  });

  it("delivers general chat to everyone, echoing clientMsgId only to the sender", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    const g = generalId(ben);
    h.send(ben, { type: "sendMessage", channelId: g, text: "  Eating crumbs  ", clientMsgId: "m1" });
    const forBen = of(ben, "message").at(-1);
    const forCai = of(cai, "message").at(-1);
    expect(forBen?.clientMsgId).toBe("m1");
    expect(forCai?.clientMsgId).toBeUndefined();
    expect(forCai?.message).toMatchObject({
      text: "Eating crumbs",
      sender: { personaId: selfPersonaId(ben) },
    });
    // Stored once (plus the Host's "Round 1 begins").
    expect(h.stored.filter((m) => !("host" in (m as { sender: object }).sender))).toHaveLength(1);
  });

  it("validates messages", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    const g = generalId(ben);
    h.send(ben, { type: "sendMessage", channelId: g, text: "   ", clientMsgId: "m" });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_text" });
    h.send(ben, { type: "sendMessage", channelId: "nope", text: "hi", clientMsgId: "m" });
    expect(last(ben)).toMatchObject({ type: "error", code: "unknown_channel" });
    h.send(ben, {
      type: "sendMessage",
      channelId: g,
      text: "x".repeat(LIMITS.messageMaxLength + 1),
      clientMsgId: "m",
    });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_text" });
  });

  it("rate-limits bursts and refills over time", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    const g = generalId(ben);
    for (let i = 0; i < LIMITS.messageBurst; i++) {
      h.send(ben, { type: "sendMessage", channelId: g, text: `m${i}`, clientMsgId: `c${i}` });
    }
    h.send(ben, { type: "sendMessage", channelId: g, text: "one more", clientMsgId: "x" });
    expect(last(ben)).toMatchObject({ type: "error", code: "rate_limited" });
    h.clock += LIMITS.messageRefillMs;
    h.send(ben, { type: "sendMessage", channelId: g, text: "later", clientMsgId: "y" });
    expect(last(ben)).toMatchObject({ type: "message", clientMsgId: "y" });
  });

  it("creates side chats visible only to members, and reuses an identical one", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    h.send(ben, { type: "createSideChat", memberPersonaIds: [selfPersonaId(cai)], clientReqId: "r1" });
    const created = of(ben, "channel").at(-1);
    expect(created?.clientReqId).toBe("r1");
    const chId = created?.channel.id as string;
    expect(of(cai, "channel").at(-1)?.channel.id).toBe(chId);
    expect(of(host, "channel")).toHaveLength(0);

    h.send(ben, { type: "sendMessage", channelId: chId, text: "psst", clientMsgId: "p" });
    expect(of(cai, "message").at(-1)?.message.text).toBe("psst");
    expect(of(host, "message").some((m) => m.message.channelId === chId)).toBe(false);

    // Host can't post into a chat they're not in.
    h.send(host, { type: "sendMessage", channelId: chId, text: "hi", clientMsgId: "h" });
    expect(last(host)).toMatchObject({ type: "error", code: "unknown_channel" });

    // Same members (from the other side) → same channel, nothing new for others.
    h.send(cai, { type: "createSideChat", memberPersonaIds: [selfPersonaId(ben)], clientReqId: "r2" });
    expect(of(cai, "channel").at(-1)).toMatchObject({ clientReqId: "r2", channel: { id: chId } });
  });

  it("rejects side chats with nobody else or unknown personas", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    h.send(ben, { type: "createSideChat", memberPersonaIds: [selfPersonaId(ben)], clientReqId: "r" });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_members" });
    h.send(ben, { type: "createSideChat", memberPersonaIds: ["ghost"], clientReqId: "r" });
    expect(last(ben)).toMatchObject({ type: "error", code: "invalid_members" });
  });

  it("re-sends the visible chat history on reconnect", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    h.send(ben, { type: "sendMessage", channelId: generalId(ben), text: "hello", clientMsgId: "m" });
    h.disconnect(cai);
    const again = h.connect("cai");
    const snap = of(again, "chat").at(-1);
    expect(snap?.messages.filter((m) => "personaId" in m.sender).map((m) => m.text)).toEqual(["hello"]);
  });

  it("relays typing to other members only, throttled, and not when the setting is off", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    const g = generalId(ben);
    h.send(ben, { type: "typing", channelId: g });
    h.send(ben, { type: "typing", channelId: g }); // throttled
    expect(of(cai, "typing")).toHaveLength(1);
    expect(of(ben, "typing")).toHaveLength(0);

    const h2 = new Harness();
    const a = h2.player("creator-hash", "A");
    const b = h2.player("b", "B");
    const c = h2.player("c", "C");
    h2.send(a, { type: "updateSettings", typingIndicators: false });
    h2.playThrough(a, [a, b, c], ["X", "Y", "Z"]);
    h2.send(b, { type: "typing", channelId: generalId(b) });
    expect(of(c, "typing")).toHaveLength(0);
  });
});

describe("settings", () => {
  it("are host-only and locked during play", () => {
    const { h, host, ben, cai } = threePlayers();
    h.send(ben, { type: "updateSettings", allowKickInGame: false });
    expect(last(ben)).toMatchObject({ type: "error", code: "not_host" });
    h.send(host, { type: "updateSettings", allowKickInGame: false });
    expect(lastRoom(ben).room.settings.allowKickInGame).toBe(false);
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    h.send(host, { type: "updateSettings", allowKickInGame: true });
    expect(last(host)).toMatchObject({ type: "error", code: "wrong_phase" });
  });
});

describe("kicking after the lobby", () => {
  it("in setup: removes the player and their draft silently", () => {
    const { h, host, ben, cai } = threePlayers();
    h.send(host, { type: "startGame" });
    h.send(ben, { type: "savePersona", persona: persona("Steven") });
    h.send(host, { type: "kick", playerId: lastRoom(ben).selfId as string });
    expect(ben.closed?.code).toBe(CLOSE_CODES.kicked);
    expect(h.core.state.personas).toHaveLength(0);
    expect(lastRoom(cai).room.players.map((p) => p.name)).toEqual(["Hana", "Cai"]);
  });

  it("in play, by persona: removes the player and reveals the pairing to everyone at once", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "The Landlord", "C"]);
    const landlord = selfPersonaId(ben);
    h.send(host, { type: "kick", personaId: landlord });
    expect(ben.closed?.code).toBe(CLOSE_CODES.kicked);
    const room = lastRoom(cai).room;
    const p = room.personas.find((x) => x.id === landlord);
    expect(p).toMatchObject({ removed: true, revealedPlayerId: lastRoom(ben).selfId });
    expect(room.players.find((x) => x.name === "Ben")?.removed).toBe(true);
    for (const c of [host, cai]) {
      expect(of(c, "message").at(-1)?.message).toMatchObject({
        sender: { host: true },
        text: "Ben has been removed. They were playing The Landlord.",
      });
    }
    // A removed persona can't be added to new chats.
    h.send(cai, { type: "createSideChat", memberPersonaIds: [landlord], clientReqId: "r" });
    expect(last(cai)).toMatchObject({ type: "error", code: "invalid_members" });
  });

  it("in play: refused when the setting is off; the host can't remove themselves", () => {
    const { h, host, ben, cai } = threePlayers();
    h.send(host, { type: "updateSettings", allowKickInGame: false });
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    h.send(host, { type: "kick", personaId: selfPersonaId(ben) });
    expect(last(host)).toMatchObject({ type: "error", code: "kick_disabled" });
    h.send(host, { type: "kick", personaId: selfPersonaId(host) });
    expect(last(host)).toMatchObject({ type: "error", code: "unknown_player" });
  });

  it("requires exactly one target", () => {
    const { h, host, ben } = threePlayers();
    h.send(host, { type: "kick" });
    expect(last(host)).toMatchObject({ type: "error", code: "invalid_message" });
    h.send(host, { type: "kick", playerId: lastRoom(ben).selfId as string, personaId: "x" });
    expect(last(host)).toMatchObject({ type: "error", code: "invalid_message" });
  });
});

describe("image messages", () => {
  it("posts images from members; refuses non-members", () => {
    const { h, host, ben, cai } = threePlayers();
    h.playThrough(host, [host, ben, cai], ["A", "B", "C"]);
    const g = generalId(ben);
    expect(h.core.canPostImage("ben", g)).toBeNull();
    const r = h.core.postImage("ben", g, "/media/ABCDE/pic.jpg");
    if (!r.ok) throw new Error(r.code);
    h.apply(r.fx);
    expect(of(cai, "message").at(-1)?.message).toMatchObject({
      kind: "image",
      imageUrl: "/media/ABCDE/pic.jpg",
    });
    expect(h.core.canPostImage("ben", "nope")).toBe("unknown_channel");
  });
});
