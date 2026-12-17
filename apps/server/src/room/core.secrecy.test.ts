/**
 * Secrecy guard: plays scripted games and checks that nothing secret ever
 * reaches the wire. Extend this file whenever a new message type or a new kind
 * of secret (votes, results) is added.
 *
 * The secrets: which player owns which persona, and (until the reveal) how each
 * player voted and scored. Allowed exceptions:
 *  - a player may learn their OWN persona, ballot, score and (before the gallery) drawing;
 *  - everyone learns the pairing of a player the host removed during play (announced);
 *  - everything is revealed once the game is finished.
 */
import { correctCount, type ServerMessage } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { type FakeConn, Harness, persona } from "./testkit";

const PRIVATE_FIELDS = [
  "tokenHash",
  "creatorTokenHash",
  "bannedTokenHashes",
  "joinedAt",
  "avatarFile",
  "ownerPlayerId",
  "picks", // saved picks (ADR 0005): server-only state, never a field on the wire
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

/** Index of the first message showing the finished game (the reveal); everything before it must keep the secrets. */
function revealAt(conn: FakeConn): number {
  const i = conn.inbox.findIndex((m) => m.type === "room" && m.room.phase === "finished");
  return i === -1 ? conn.inbox.length : i;
}
const beforeReveal = (conn: FakeConn) => conn.inbox.slice(0, revealAt(conn));

/**
 * Checks a drawing round's gallery as one player received it: every drawing at once, in
 * persona-name order (never send order), all with one timestamp. Returns a problem, or null.
 */
function galleryProblem(
  gallery: Array<{ personaName: string; at: number }>,
  sendOrder: string[],
): string | null {
  const names = gallery.map((g) => g.personaName);
  const byName = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  if (names.join("|") !== byName.join("|")) return `gallery not in name order: ${names.join(", ")}`;
  if (new Set(gallery.map((g) => g.at)).size > 1) return "gallery timestamps differ";
  if (sendOrder.length > 1 && names.join("|") === sendOrder.join("|") && byName.join("|") !== names.join("|"))
    return "gallery follows send order";
  return null;
}

/**
 * A 5-player, 2-round game with public results: setup, general + side chats, images, typing,
 * reconnects, prompts, a drawing round (with a resend and a reconnect), a kick during the first
 * vote, both votes and the reveal.
 */
function scriptedGame() {
  const h = new Harness("tok-host");
  const names = ["Hana", "Ben", "Cai", "Dee", "Eli"];
  const personaNames = ["Jack Stryker", "Steven", "The Landlord", "graNma sWeetie", "Ben"]; // Eli's persona is named after a real player
  const tokens = ["tok-host", "tok-ben-1", "tok-cai-2", "tok-dee-3", "tok-eli-4"];
  const conns = names.map((n, i) => h.player(tokens[i] as string, n));
  const [host, ben, cai, dee, eli] = conns as [FakeConn, FakeConn, FakeConn, FakeConn, FakeConn];
  h.connect("tok-spectator"); // connected but never joins

  h.send(host, { type: "updateSettings", typingIndicators: true, rounds: 2, publicResults: true });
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

  const removed = seats[2] as Seat;
  let kicked = false;
  const active = () => seats.filter((s) => !(kicked && s === removed));
  /** A full ballot from `voter`: right about everyone, or every guess rotated (all wrong). */
  const ballot = (voter: Seat, wrong: boolean) => {
    const others = active().filter((s) => s !== voter);
    return Object.fromEntries(
      others.map((s, i) => [s.personaId, (wrong ? others[(i + 1) % others.length] : s)?.playerId as string]),
    );
  };
  const submitted = new Map<Seat, Record<string, string>[]>();
  const vote = (voter: Seat, wrong: boolean) => {
    const guesses = ballot(voter, wrong);
    submitted.set(voter, [...(submitted.get(voter) ?? []), guesses]);
    h.send(voter.conn, { type: "submitVote", guesses });
  };
  /** Each seat's view at each stage, to compare the host with everyone else. */
  const checkpoints: Array<Map<Seat, ServerMessage | undefined>> = [];
  const checkpoint = () =>
    checkpoints.push(new Map(active().map((s) => [s, Harness.of(s.conn, "room").at(-1) as ServerMessage])));

  // Round 1: prompts, then a vote during which the host removes Cai (by persona): Cai's pairing becomes public.
  h.send(host, { type: "sendPrompt" });
  h.send(host, { type: "sendPrompt", text: "Describe your morning" });
  checkpoint();

  // A drawing round (ADR 0007), sent in an order that is not name order, with a resend and a
  // reconnect; Cai never sends one. The host ends it early, late drawings get the grace period.
  h.send(host, { type: "startDrawing", seconds: 90 });
  checkpoint();
  const drawingSends: Array<[Seat, string]> = [
    [seats[3] as Seat, "draw-dee-1.jpg"],
    [seats[0] as Seat, "draw-hana-1.jpg"],
    [seats[3] as Seat, "draw-dee-2.jpg"], // Dee redraws: only the second one counts
    [seats[1] as Seat, "draw-ben-1.jpg"],
  ];
  for (const [s, file] of drawingSends) {
    const r = h.core.submitDrawing(s.token, file);
    if (!r.ok) throw new Error(r.code);
    h.apply(r.fx);
    h.clock += 1500;
  }
  checkpoint();
  h.disconnect(seats[1]?.conn as FakeConn);
  (seats[1] as Seat).conn = h.connect("tok-ben-1");
  h.send(host, { type: "endMinigame" });
  checkpoint();
  const late = h.core.submitDrawing("tok-eli-4", "draw-eli-1.jpg"); // auto-sent at the buzzer
  if (late.ok) h.apply(late.fx); // everyone else has sent, Cai hasn't: still waiting
  h.clock += 5000;
  h.apply(h.core.tick()); // grace over: the gallery goes up
  checkpoint();
  const drawingSendOrder = ["graNma sWeetie", "Jack Stryker", "Steven", "Ben"];
  const galleryConns = new Map(seats.map((s) => [s, s.conn])); // later reconnects replace seat.conn
  h.send(host, { type: "startVote" });
  vote(seats[0] as Seat, false);
  vote(seats[1] as Seat, true);
  vote(seats[1] as Seat, false); // changed their mind
  vote(seats[3] as Seat, false);
  // Eli only saves picks (two right, the rest unpicked), reconnects, and never submits (ADR 0005).
  const eliSeat = seats[4] as Seat;
  const eliPicks = Object.fromEntries(Object.entries(ballot(eliSeat, false)).slice(0, 2));
  submitted.set(eliSeat, [eliPicks]);
  h.send(eliSeat.conn, { type: "savePicks", guesses: eliPicks });
  h.disconnect(eliSeat.conn);
  eliSeat.conn = h.connect("tok-eli-4");
  checkpoint();
  h.send(host, { type: "kick", personaId: removed.personaId });
  kicked = true;
  checkpoint();
  h.send(host, { type: "closeVote" }); // Eli's saved picks count
  checkpoint();

  // Round 2 (final): chat, vote, reveal.
  h.send(host, { type: "nextRound" });
  h.send(eli, { type: "sendMessage", channelId: general, text: "round two!", clientMsgId: "r2" });
  checkpoint();
  h.send(host, { type: "startVote" });
  for (const s of active()) vote(s, s === seats[4]);
  checkpoint();
  h.send(host, { type: "reveal" });
  checkpoint();

  return {
    h,
    seats,
    general,
    side1,
    side2,
    removed,
    submitted,
    checkpoints,
    drawingSends,
    drawingSendOrder,
    galleryConns,
  };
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

  it("never links a player to another player's persona before the reveal (except the announced removal)", () => {
    const { seats, removed } = scriptedGame();
    for (const recipient of seats) {
      for (const msg of beforeReveal(recipient.conn)) {
        for (const obj of objects(msg)) {
          const vals = values(obj);
          for (const owner of seats) {
            if (owner === recipient || owner === removed) continue;
            const linked = vals.has(owner.playerId) && vals.has(owner.personaId);
            expect(linked, `${recipient.personaName} saw ${owner.personaName}'s owner`).toBe(false);
            // Record form ({ [personaId]: playerId }) is how ballots look: only your own ballot may contain it.
            if (msg.type === "myVote") continue;
            expect(obj[owner.personaId], `${recipient.personaName} saw a ballot-shaped link`).not.toBe(
              owner.playerId,
            );
          }
        }
      }
    }
  });

  it("echoes each ballot to its voter only, and never shows anyone's votes or score to others before the reveal", () => {
    const { seats, submitted, h } = scriptedGame();
    const truth = Object.fromEntries(seats.map((o) => [o.personaId, o.playerId]));
    for (const s of seats) {
      // Every myVote a player gets is a ballot they submitted or picks they saved, or that with the removed player dropped.
      const own = submitted.get(s) ?? [];
      for (const m of Harness.of(s.conn, "myVote")) {
        if (m.guesses === null) continue;
        const match = own.some((b) => Object.entries(m.guesses ?? {}).every(([k, v]) => b[k] === v));
        expect(match, `${s.personaName} received a ballot that isn't theirs`).toBe(true);
      }
      // Public payloads (room snapshots, takeovers, Host messages outside your own Host channel) never name a player
      // alongside results: no player ID appears in any takeover or results message.
      const hostChannel = Harness.of(s.conn, "chat")
        .at(-1)
        ?.channels.find((c) => c.kind === "host")?.id;
      for (const m of beforeReveal(s.conn)) {
        const isPublicResult =
          m.type === "takeover" ||
          (m.type === "message" && m.message.tag !== undefined && m.message.channelId !== hostChannel);
        if (!isPublicResult) continue;
        for (const other of seats) expect(JSON.stringify(m)).not.toContain(other.playerId);
      }
      // Exactly one results card per closed round, and it carries your own score.
      const results = Harness.of(s.conn, "takeover").flatMap((m) =>
        m.takeover.kind === "results" ? [m.takeover] : [],
      );
      expect(new Set(results.map((r) => r.round)).size).toBe(results.length);
      for (const r of results) {
        const ballot = h.core.state.game?.history.find((c) => c.round === r.round)?.ballots[s.playerId];
        expect(r.correct).toBe(correctCount(ballot, truth));
      }
      // Other players' Host channels (where scores go) never reach you.
      for (const other of seats) {
        if (other === s) continue;
        const theirs = Harness.of(other.conn, "chat")
          .at(-1)
          ?.channels.find((c) => c.kind === "host")?.id as string;
        expect(JSON.stringify(beforeReveal(s.conn))).not.toContain(theirs);
      }
    }
  });

  it("reveals the mapping, every ballot and the scores once finished, to players still in the game", () => {
    const { seats, removed, h } = scriptedGame();
    for (const s of seats) {
      const reveals = Harness.of(s.conn, "reveal");
      if (s === removed) {
        expect(reveals).toEqual([]);
        continue;
      }
      expect(reveals).toHaveLength(1);
      const mapping = reveals[0]?.reveal.mapping ?? [];
      for (const o of seats) expect(mapping).toContainEqual({ personaId: o.personaId, playerId: o.playerId });
      expect(reveals[0]?.reveal.rounds).toHaveLength(2);
    }
    expect(h.core.state.phase).toBe("finished");
  });

  it("keeps each drawing with its sender until the gallery, then posts them all at once in name order", () => {
    const { seats, drawingSends, drawingSendOrder, general, galleryConns } = scriptedGame();
    const files = [...drawingSends.map(([, f]) => f), "draw-eli-1.jpg"];
    const ownerOf = new Map<string, Seat>([
      ...drawingSends.map(([s, f]) => [f, s] as [string, Seat]),
      ["draw-eli-1.jpg", seats[4] as Seat],
    ]);
    const names = new Map(seats.map((s) => [s.personaId, s.personaName]));
    for (const s of seats) {
      const conn = galleryConns.get(s) as FakeConn;
      const galleryAt = conn.inbox.findIndex(
        (m) => m.type === "message" && m.message.tag === "drawing" && !!m.message.text?.startsWith("Gallery"),
      );
      expect(galleryAt, `${s.personaName} got no gallery`).toBeGreaterThan(-1);
      const before = JSON.stringify(conn.inbox.slice(0, galleryAt));
      for (const f of files) {
        if (ownerOf.get(f) === s) continue;
        expect(before, `${s.personaName} saw ${f} early`).not.toContain(f);
      }
      // Your own drawing comes back to you only as myDrawing.
      for (const m of Harness.of(conn, "myDrawing")) {
        expect(ownerOf.get(m.url.split("/").pop() as string)).toBe(s);
      }
      // The gallery: every drawing, plus an automatic line for anyone who sent none (ADR 0008 §7).
      const gallery = conn.inbox
        .slice(galleryAt + 1)
        .filter(
          (m) =>
            m.type === "message" &&
            m.message.channelId === general &&
            (m.message.kind === "image" || m.message.auto === true),
        )
        .map((m) => (m as Extract<ServerMessage, { type: "message" }>).message);
      // Dee's first drawing was replaced; Cai sent nothing.
      expect(
        gallery
          .filter((m) => m.kind === "image")
          .map((m) => m.imageUrl?.split("/").pop())
          .sort(),
      ).toEqual(["draw-ben-1.jpg", "draw-dee-2.jpg", "draw-eli-1.jpg", "draw-hana-1.jpg"].sort());
      const cai = seats[2] as Seat;
      expect(gallery.filter((m) => m.auto).map((m) => (m.sender as { personaId: string }).personaId)).toEqual(
        [cai.personaId],
      );
      const problem = galleryProblem(
        gallery.map((m) => ({
          personaName: names.get((m.sender as { personaId: string }).personaId) as string,
          at: m.at,
        })),
        drawingSendOrder,
      );
      expect(problem).toBeNull();
    }
  });

  it("the gallery check catches a gallery in send order or with send timestamps (planted leak)", () => {
    const sendOrder = ["graNma sWeetie", "Jack Stryker", "Steven", "Ben"];
    expect(
      galleryProblem(
        sendOrder.map((personaName, i) => ({ personaName, at: 100 + i })),
        sendOrder,
      ),
    ).not.toBeNull();
    const byName = ["Ben", "graNma sWeetie", "Jack Stryker", "Steven"];
    expect(
      galleryProblem(
        byName.map((personaName, i) => ({ personaName, at: 100 + i })),
        sendOrder,
      ),
    ).toMatch(/timestamps/);
    expect(
      galleryProblem(
        byName.map((personaName) => ({ personaName, at: 100 })),
        sendOrder,
      ),
    ).toBeNull();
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
        if (m.room.phase === "lobby" || m.room.phase === "setup") expect(m.room.personas).toEqual([]);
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
    const { seats, checkpoints } = scriptedGame();
    const host = seats[0] as Seat;
    const shape = (m: ServerMessage) => {
      if (m.type !== "room") return null;
      const { selfId, selfPersonaId, draft, ...rest } = m;
      void selfId;
      void selfPersonaId;
      void draft;
      return JSON.stringify(rest);
    };
    // At every stage, the public room snapshot is identical for the host and every other player still in.
    expect(checkpoints.length).toBeGreaterThan(5);
    for (const views of checkpoints) {
      const hostView = shape(views.get(host) as ServerMessage);
      for (const [s, m] of views) if (s !== host) expect(shape(m as ServerMessage)).toBe(hostView);
    }
  });

  it("only exposes the documented fields", () => {
    const { seats } = scriptedGame();
    const room = Harness.lastRoom((seats[1] as Seat).conn).room;
    expect(Object.keys(room).sort()).toEqual(
      ["code", "phase", "players", "personas", "settings", "game"].sort(),
    );
    expect(Object.keys(room.settings).sort()).toEqual(
      [
        "allowKickInGame",
        "typingIndicators",
        "rounds",
        "publicResults",
        "roundTimerMinutes",
        "voteTimerMinutes",
        "autoPromptMinutes",
        "drawingRounds",
        "drawingStartMinutes",
        "drawingSeconds",
      ].sort(),
    );
    expect(Object.keys(room.game ?? {}).sort()).toEqual(
      [
        "round",
        "totalRounds",
        "stage",
        "final",
        "roundEndsAt",
        "voteEndsAt",
        "advanceAt",
        "votedCount",
        "eligibleCount",
        "minigame",
        "nextDrawingAt",
      ].sort(),
    );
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
