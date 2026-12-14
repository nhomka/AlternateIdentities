/**
 * Secrecy guard: plays scripted games and checks that nothing secret ever
 * reaches the wire. Extend this file whenever a new message type or a new kind
 * of secret (votes, results) is added.
 *
 * The secret: which player owns which persona. Allowed exceptions:
 *  - a player may learn their OWN persona;
 *  - everyone learns the pairing of a player the host removed during play (announced).
 */
import type { ServerMessage } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { type FakeConn, Harness, persona } from "./testkit";

const PRIVATE_FIELDS = [
  "tokenHash",
  "creatorTokenHash",
  "bannedTokenHashes",
  "joinedAt",
  "avatarFile",
  "ownerPlayerId",
];

/** Walks every object inside a payload. */
function* objects(value: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(value)) {
    for (const v of value) yield* objects(v);
  } else if (value && typeof value === "object") {
    yield value as Record<string, unknown>;
    for (const v of Object.values(value)) yield* objects(v);
  }
}

function values(obj: Record<string, unknown>): Set<unknown> {
  return new Set(Object.values(obj).flatMap((v) => (Array.isArray(v) ? v : [v])));
}

interface Seat {
  conn: FakeConn;
  token: string;
  playerId: string;
  personaId: string;
  personaName: string;
}

/** A 5-player game with setup, general + side chats, images, typing, reconnects and a mid-game kick. */
function scriptedGame() {
  const h = new Harness("tok-host");
  const names = ["Hana", "Ben", "Cai", "Dee", "Eli"];
  const personaNames = ["Jack Stryker", "Steven", "The Landlord", "graNma sWeetie", "Ben"]; // Eli's persona is named after a real player
  const tokens = ["tok-host", "tok-ben-1", "tok-cai-2", "tok-dee-3", "tok-eli-4"];
  const conns = names.map((n, i) => h.player(tokens[i] as string, n));
  const [host, ben, cai, dee, eli] = conns as [FakeConn, FakeConn, FakeConn, FakeConn, FakeConn];
  h.connect("tok-spectator"); // connected but never joins

  h.send(host, { type: "updateSettings", typingIndicators: true });
  h.send(host, { type: "startGame" });
  conns.forEach((c, i) => {
    h.send(c, {
      type: "savePersona",
      persona: persona(personaNames[i] as string, { bio: `bio of ${names[i]}` }),
    });
  });
  const av = h.core.setPersonaAvatar("tok-cai-2", "cai-persona.jpg");
  if (av.ok) h.apply(av.fx);
  for (const c of conns) h.send(c, { type: "setReady", ready: true });
  h.send(host, { type: "beginGame" });

  const seats: Seat[] = conns.map((c, i) => ({
    conn: c,
    token: tokens[i] as string,
    playerId: Harness.lastRoom(c).selfId as string,
    personaId: Harness.selfPersonaId(c),
    personaName: personaNames[i] as string,
  }));
  const general = Harness.generalId(ben);

  for (const s of seats) {
    h.send(s.conn, {
      type: "sendMessage",
      channelId: general,
      text: `hi from ${s.personaName}`,
      clientMsgId: `c-${s.personaId}`,
    });
    h.clock += 2000;
  }
  h.send(ben, { type: "typing", channelId: general });

  // Ben + Cai side chat; Dee + Eli + Host side chat.
  h.send(ben, {
    type: "createSideChat",
    memberPersonaIds: [seats[2]?.personaId as string],
    clientReqId: "r1",
  });
  const side1 = Harness.of(ben, "channel").at(-1)?.channel.id as string;
  h.send(cai, { type: "sendMessage", channelId: side1, text: "SECRET-SIDE-1", clientMsgId: "s1" });
  h.send(cai, { type: "typing", channelId: side1 });
  const img = h.core.postImage("tok-ben-1", side1, "/media/ABCDE/side-image.jpg");
  if (img.ok) h.apply(img.fx);

  h.send(dee, {
    type: "createSideChat",
    memberPersonaIds: [seats[4]?.personaId as string, seats[0]?.personaId as string],
    clientReqId: "r2",
  });
  const side2 = Harness.of(dee, "channel").at(-1)?.channel.id as string;
  h.send(eli, { type: "sendMessage", channelId: side2, text: "SECRET-SIDE-2", clientMsgId: "s2" });

  // Reconnects mid-game (presence must not leak).
  h.disconnect(dee);
  const dee2 = h.connect("tok-dee-3");
  (seats[3] as Seat).conn = dee2;

  // Host removes Cai by persona: Cai's pairing becomes public.
  h.send(host, { type: "kick", personaId: seats[2]?.personaId as string });

  return { h, seats, general, side1, side2, removed: seats[2] as Seat };
}

describe("secrecy", () => {
  it("never sends device tokens, their hashes, or private record fields", () => {
    const { h } = scriptedGame();
    expect(h.wire.length).toBeGreaterThan(50);
    for (const raw of h.wire) {
      for (const t of ["tok-host", "tok-ben-1", "tok-cai-2", "tok-dee-3", "tok-eli-4", "tok-spectator"]) {
        expect(raw).not.toContain(t);
      }
      for (const field of PRIVATE_FIELDS) expect(raw).not.toContain(`"${field}"`);
    }
  });

  it("never links a player to another player's persona (except the announced removal)", () => {
    const { seats, removed } = scriptedGame();
    for (const recipient of seats) {
      for (const msg of recipient.conn.inbox) {
        for (const obj of objects(msg)) {
          const vals = values(obj);
          for (const owner of seats) {
            if (owner === recipient || owner === removed) continue;
            const linked = vals.has(owner.playerId) && vals.has(owner.personaId);
            expect(linked, `${recipient.personaName} saw ${owner.personaName}'s owner`).toBe(false);
          }
        }
      }
    }
  });

  it("tells each player only their own persona", () => {
    const { seats } = scriptedGame();
    for (const s of seats) {
      for (const m of Harness.of(s.conn, "room")) {
        if (m.selfPersonaId !== null) expect(m.selfPersonaId).toBe(s.personaId);
      }
    }
  });

  it("never sends one player's draft to another, and hides personas until play begins", () => {
    const { seats } = scriptedGame();
    for (const s of seats) {
      for (const m of Harness.of(s.conn, "room")) {
        if (m.draft) expect(m.draft.id).toBe(s.personaId);
        if (m.room.phase !== "playing") expect(m.room.personas).toEqual([]);
      }
      // No other persona ID appears anywhere before the first "playing" snapshot.
      const firstPlaying = s.conn.inbox.findIndex((m) => m.type === "room" && m.room.phase === "playing");
      const before = JSON.stringify(s.conn.inbox.slice(0, firstPlaying));
      for (const other of seats) if (other !== s) expect(before).not.toContain(other.personaId);
    }
  });

  it("keeps side chats (existence, members, messages, typing, images) among their members", () => {
    const { seats, side1, side2 } = scriptedGame();
    const members = new Map([
      [side1, new Set([seats[1]?.personaId, seats[2]?.personaId])],
      [side2, new Set([seats[3]?.personaId, seats[4]?.personaId, seats[0]?.personaId])],
    ]);
    const secrets = new Map([
      [side1, ["SECRET-SIDE-1", "side-image.jpg"]],
      [side2, ["SECRET-SIDE-2"]],
    ]);
    for (const s of seats) {
      const all = JSON.stringify(s.conn.inbox);
      for (const [channel, who] of members) {
        if (who.has(s.personaId)) continue;
        expect(all, `${s.personaName} learned of a side chat`).not.toContain(channel);
        for (const text of secrets.get(channel) ?? []) expect(all).not.toContain(text);
      }
    }
  });

  it("sends no presence after the lobby, and reconnects cause no traffic to others", () => {
    const h = new Harness("tok-host");
    const a = h.player("tok-host", "A");
    const b = h.player("tok-b-123", "B");
    const c = h.player("tok-c-456", "C");
    h.playThrough(a, [a, b, c], ["X", "Y", "Z"]);
    const counts = [a.inbox.length, c.inbox.length];
    h.disconnect(b);
    const b2 = h.connect("tok-b-123");
    expect([a.inbox.length, c.inbox.length]).toEqual(counts);
    // The reconnecting player gets their own state back.
    expect(Harness.of(b2, "chat")).toHaveLength(1);

    for (const conn of [a, b2, c]) {
      for (const m of conn.inbox) {
        if (m.type !== "room" || m.room.phase === "lobby") continue;
        for (const p of m.room.players) expect(p).not.toHaveProperty("connected");
      }
    }
  });

  it("gives the host nothing other players don't get", () => {
    const { seats } = scriptedGame();
    const host = seats[0] as Seat;
    const shape = (m: ServerMessage) => {
      if (m.type !== "room") return null;
      const { selfId, selfPersonaId, draft, ...rest } = m;
      void selfId;
      void selfPersonaId;
      void draft;
      return JSON.stringify(rest);
    };
    // The last public room snapshot is identical for the host and any other connected player.
    const last = (c: FakeConn) => shape(Harness.of(c, "room").at(-1) as ServerMessage);
    for (const s of seats) {
      if (s === host || s.personaName === "The Landlord") continue;
      expect(last(s.conn)).toBe(last(host.conn));
    }
  });

  it("only exposes the documented fields", () => {
    const { seats } = scriptedGame();
    const room = Harness.lastRoom((seats[1] as Seat).conn).room;
    expect(Object.keys(room.players[0] ?? {}).sort()).toEqual(["avatarUrl", "id", "isHost", "name"]);
    expect(Object.keys(room.personas[0] ?? {}).sort()).toEqual(
      [
        "age",
        "avatarUrl",
        "bio",
        "color",
        "id",
        "location",
        "name",
        "profession",
        "pronouns",
        "removed",
        "revealedPlayerId",
      ].sort(),
    );
    // Only the removed persona carries a revealed player.
    expect(room.personas.filter((p) => p.revealedPlayerId !== null).map((p) => p.name)).toEqual([
      "The Landlord",
    ]);
  });
});
