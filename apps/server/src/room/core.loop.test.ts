/** The game loop (ADR 0003): rounds, votes, results, timers, prompts and the reveal. */
import { FLOW, PROMPTS, RESULT_LINES, SAVED_PICKS_NOTE, SCORING } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { type FakeConn, Harness } from "./testkit";

const { last, lastRoom, selfPersonaId, generalId, of } = Harness;

/** A 4-player game in play. `opts` are room settings applied in the lobby. */
function game(opts: Record<string, unknown> = {}) {
  const h = new Harness();
  const host = h.player("creator-hash", "Hana");
  const ben = h.player("ben", "Ben");
  const cai = h.player("cai", "Cai");
  const dee = h.player("dee", "Dee");
  const all = [host, ben, cai, dee];
  if (Object.keys(opts).length) h.send(host, { type: "updateSettings", ...opts } as never);
  h.playThrough(host, all, ["Moth", "Landlord", "Table", "Static"]);
  const playerId = (c: FakeConn) => lastRoom(c).selfId as string;
  return { h, host, ben, cai, dee, all, playerId };
}

/** The truth, read from server state (tests only): personaId → playerId. */
function truth(h: Harness): Record<string, string> {
  return Object.fromEntries(
    h.core.state.personas.filter((p) => !p.removed).map((p) => [p.id, p.ownerPlayerId]),
  );
}

/** A complete ballot for `voter`: all right, or (wrong=true) every guess rotated so none is right. */
function ballot(h: Harness, voter: FakeConn, wrong = false): Record<string, string> {
  const me = selfPersonaId(voter);
  const entries = Object.entries(truth(h)).filter(([pid]) => pid !== me);
  if (!wrong) return Object.fromEntries(entries);
  const players = entries.map(([, player]) => player);
  return Object.fromEntries(entries.map(([pid], i) => [pid, players[(i + 1) % players.length] as string]));
}

const status = (c: FakeConn) => lastRoom(c).room.game;
const hostChannelId = (c: FakeConn) =>
  of(c, "chat")
    .at(-1)
    ?.channels.find((ch) => ch.kind === "host")?.id as string;
const messagesIn = (c: FakeConn, channelId: string) =>
  of(c, "message")
    .map((m) => m.message)
    .filter((m) => m.channelId === channelId);

describe("settings", () => {
  it("lets the host set rounds, results visibility and timers before play, validated", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Hana");
    h.send(host, {
      type: "updateSettings",
      rounds: 5,
      publicResults: true,
      roundTimerMinutes: 10,
      voteTimerMinutes: 2,
      autoPromptMinutes: 5,
    });
    expect(lastRoom(host).room.settings).toMatchObject({
      rounds: 5,
      publicResults: true,
      roundTimerMinutes: 10,
      voteTimerMinutes: 2,
      autoPromptMinutes: 5,
    });
  });

  it("defaults to 3 rounds, private results and no timers", () => {
    const { host } = game();
    expect(lastRoom(host).room.settings).toMatchObject({
      rounds: 3,
      publicResults: false,
      roundTimerMinutes: null,
      voteTimerMinutes: null,
      autoPromptMinutes: null,
    });
    expect(status(host)).toMatchObject({ round: 1, totalRounds: 3, stage: "chat", final: false });
  });
});

describe("rounds and votes", () => {
  it("gives each player a private, read-only Host channel", () => {
    const { h, all } = game();
    for (const c of all) {
      const hosts = (of(c, "chat").at(-1)?.channels ?? []).filter((ch) => ch.kind === "host");
      expect(hosts).toHaveLength(1);
      expect(hosts[0]?.memberPersonaIds).toEqual([selfPersonaId(c)]);
    }
    const [, ben] = all as [FakeConn, FakeConn];
    h.send(ben, { type: "sendMessage", channelId: hostChannelId(ben), text: "hi", clientMsgId: "x" });
    expect(last(ben)).toMatchObject({ type: "error", code: "read_only" });
  });

  it("only the host moves the game on, one stage at a time", () => {
    const { h, host, ben } = game();
    h.send(ben, { type: "startVote" });
    expect(last(ben)).toMatchObject({ type: "error", code: "not_host" });
    h.send(host, { type: "closeVote" });
    expect(last(host)).toMatchObject({ type: "error", code: "wrong_stage" });
    h.send(host, { type: "startVote" });
    expect(status(ben)).toMatchObject({ stage: "voting", votedCount: 0, eligibleCount: 4 });
    expect(of(ben, "takeover").at(-1)?.takeover).toEqual({ kind: "voteOpened", round: 1, final: false });
  });

  it("closes chat in every channel while voting", () => {
    const { h, host, ben, cai } = game();
    h.send(ben, { type: "createSideChat", memberPersonaIds: [selfPersonaId(cai)], clientReqId: "r" });
    const side = of(ben, "channel").at(-1)?.channel.id as string;
    h.send(host, { type: "startVote" });
    const before = cai.inbox.length;
    h.send(ben, { type: "sendMessage", channelId: generalId(ben), text: "vote X!", clientMsgId: "a" });
    expect(last(ben)).toMatchObject({ type: "error", code: "chat_closed" });
    h.send(ben, { type: "sendMessage", channelId: side, text: "psst", clientMsgId: "b" });
    expect(last(ben)).toMatchObject({ type: "error", code: "chat_closed" });
    h.send(ben, { type: "createSideChat", memberPersonaIds: [selfPersonaId(host)], clientReqId: "r2" });
    expect(last(ben)).toMatchObject({ type: "error", code: "chat_closed" });
    h.send(ben, { type: "typing", channelId: generalId(ben) });
    expect(h.core.canPostImage("ben", generalId(ben))).toBe("chat_closed");
    expect(cai.inbox.length).toBe(before);
  });

  it("accepts only a complete one-to-one ballot, echoed to the voter alone", () => {
    const { h, host, ben, cai, playerId } = game();
    h.send(host, { type: "startVote" });
    const good = ballot(h, ben);
    const [p1, p2] = Object.keys(good) as [string, string];

    const bad: Record<string, string>[] = [
      {}, // empty
      { [p1]: good[p1] as string }, // incomplete
      { ...good, [p2]: good[p1] as string }, // same player twice
      { ...good, [p1]: playerId(ben) }, // yourself as a candidate
      { ...good, [selfPersonaId(ben)]: playerId(cai) }, // your own persona
      { ...good, nope: playerId(cai) }, // unknown persona
    ];
    for (const b of bad) {
      h.send(ben, { type: "submitVote", guesses: b });
      expect(last(ben)).toMatchObject({ type: "error", code: "invalid_vote" });
    }
    const caiBefore = cai.inbox.length;
    h.send(ben, { type: "submitVote", guesses: good });
    expect(of(ben, "myVote").at(-1)).toEqual({ type: "myVote", round: 1, guesses: good, submitted: true });
    // Others only learn the count.
    expect(cai.inbox.slice(caiBefore).map((m) => m.type)).toEqual(["room"]);
    expect(status(cai)?.votedCount).toBe(1);
    // Changing your vote is fine until it closes.
    h.send(ben, { type: "submitVote", guesses: ballot(h, ben, true) });
    expect(status(cai)?.votedCount).toBe(1);
  });

  it("closes when everyone has voted and sends each player only their own score", () => {
    const { h, all, host, ben } = game();
    h.send(host, { type: "startVote" });
    h.send(host, { type: "submitVote", guesses: ballot(h, host) }); // 3 right
    h.send(ben, { type: "submitVote", guesses: ballot(h, ben, true) }); // 0 right
    const [, , cai, dee] = all as [FakeConn, FakeConn, FakeConn, FakeConn];
    h.send(cai, { type: "submitVote", guesses: ballot(h, cai) });
    expect(status(host)?.stage).toBe("voting");
    h.send(dee, { type: "submitVote", guesses: ballot(h, dee) });
    expect(status(host)).toMatchObject({ stage: "results", votedCount: 0 });

    const results = (c: FakeConn) => of(c, "takeover").at(-1)?.takeover;
    expect(results(host)).toMatchObject({ kind: "results", correct: 3, possible: 3, summary: null });
    expect(results(ben)).toMatchObject({ kind: "results", correct: 0, possible: 3, summary: null });
    // The score is a message in your Host channel, which only you can see.
    const text = messagesIn(ben, hostChannelId(ben)).at(-1)?.text ?? "";
    expect(text).toMatch(/^Round 1: .+ You matched 0 of 3\.$/);
    // A playful line for a zero score, the same one on the card (ADR 0005 §2).
    const lineOf = (c: FakeConn) => {
      const t = results(c);
      return t?.kind === "results" ? t.line : undefined;
    };
    const line = lineOf(ben);
    expect(RESULT_LINES.none).toContain(line);
    expect(text).toContain(line as string);
    expect(RESULT_LINES.all).toContain(lineOf(host));
    expect(messagesIn(host, hostChannelId(ben))).toEqual([]);
    // No public summary by default.
    expect(messagesIn(ben, generalId(ben)).some((m) => m.tag === "results")).toBe(false);
  });

  it("posts per-persona counts in General when public results are on", () => {
    const { h, all, host } = game({ publicResults: true });
    h.send(host, { type: "startVote" });
    const [, ben, cai, dee] = all as [FakeConn, FakeConn, FakeConn, FakeConn];
    h.send(host, { type: "submitVote", guesses: ballot(h, host) });
    h.send(ben, { type: "submitVote", guesses: ballot(h, ben, true) });
    h.send(cai, { type: "submitVote", guesses: ballot(h, cai, true) });
    h.send(host, { type: "closeVote" }); // Dee never voted
    const card = of(dee, "takeover").at(-1)?.takeover;
    const summary = card?.kind === "results" ? (card.summary ?? []) : [];
    expect(summary).toHaveLength(4);
    // The host's ballot was all right, so every persona except the host's own was identified exactly once
    // (Ben's and Cai's rotated ballots hit nothing).
    const hostPersona = selfPersonaId(host);
    for (const s of summary) {
      expect(s.of).toBe(3);
      expect(s.identifiedBy).toBe(s.personaId === hostPersona ? 0 : 1);
    }
    expect(messagesIn(dee, generalId(dee)).at(-1)?.text).toMatch(/^Round 1 results\n/);
    const deeText = messagesIn(dee, hostChannelId(dee)).at(-1)?.text ?? "";
    expect(RESULT_LINES.noVote.map((l) => `Round 1: ${l}`)).toContain(deeText);
  });

  it("plays the set number of rounds, then reveals the mapping and scores", () => {
    const { h, all, host, playerId } = game({ rounds: 2 });
    const voteAll = (wrong: boolean) => {
      h.send(host, { type: "startVote" });
      for (const c of all) h.send(c, { type: "submitVote", guesses: ballot(h, c, wrong) });
    };
    voteAll(true); // round 1: everyone wrong
    h.send(host, { type: "reveal" });
    expect(last(host)).toMatchObject({ type: "error", code: "wrong_stage" });
    h.send(host, { type: "nextRound" });
    expect(status(host)).toMatchObject({ round: 2, stage: "chat", final: true, totalRounds: 2 });
    voteAll(false); // final: everyone right
    h.send(host, { type: "nextRound" });
    expect(last(host)).toMatchObject({ type: "error", code: "wrong_stage" });
    h.send(host, { type: "reveal" });

    const [, ben] = all as [FakeConn, FakeConn];
    expect(lastRoom(ben).room.phase).toBe("finished");
    const reveal = of(ben, "reveal").at(-1)?.reveal;
    expect(Object.fromEntries((reveal?.mapping ?? []).map((m) => [m.personaId, m.playerId]))).toEqual(
      truth(h),
    );
    expect(reveal?.rounds.map((r) => [r.round, r.final, Object.keys(r.ballots).length])).toEqual([
      [1, false, 4],
      [2, true, 4],
    ]);
    // Everyone: 0 in round 1, 3 × final points in round 2, no stealth (everyone was identified).
    for (const s of reveal?.scores ?? []) {
      expect(s).toMatchObject({ perRound: [0, 3 * SCORING.finalCorrect], stealth: 0 });
    }
    expect(reveal?.scores.map((s) => s.playerId).sort()).toEqual(all.map(playerId).sort());

    // Afterwards: chat is read-only, and a reconnect gets the reveal again.
    h.send(ben, { type: "sendMessage", channelId: generalId(ben), text: "gg", clientMsgId: "z" });
    expect(last(ben)).toMatchObject({ type: "error", code: "wrong_phase" });
    h.disconnect(ben);
    const ben2 = h.connect("ben");
    expect(of(ben2, "reveal")).toHaveLength(1);
    expect(of(ben2, "chat")).toHaveLength(1);
  });

  it("lets the host end early: the current round becomes the final one", () => {
    const { h, host } = game({ rounds: 5 });
    h.send(host, { type: "endGame" });
    expect(status(host)).toMatchObject({ round: 1, final: true, totalRounds: 1 });
    h.send(host, { type: "startVote" });
    expect(of(host, "takeover").at(-1)?.takeover).toEqual({ kind: "voteOpened", round: 1, final: true });
  });

  it("drops a player removed mid-vote from every ballot, and may close the vote", () => {
    const { h, all, host, cai, dee } = game();
    const [, ben] = all as [FakeConn, FakeConn];
    h.send(host, { type: "startVote" });
    h.send(host, { type: "submitVote", guesses: ballot(h, host) });
    h.send(ben, { type: "submitVote", guesses: ballot(h, ben) });
    h.send(cai, { type: "submitVote", guesses: ballot(h, cai) });
    const deePersona = selfPersonaId(dee);
    h.send(host, { type: "kick", personaId: deePersona }); // Dee hadn't voted
    // Everyone left has voted → closed; nobody's ballot still mentions Dee or Dee's persona.
    expect(status(host)).toMatchObject({ stage: "results", eligibleCount: 3 });
    const closed = h.core.state.game?.history.at(-1);
    for (const b of Object.values(closed?.ballots ?? {})) {
      expect(Object.keys(b)).not.toContain(deePersona);
      expect(Object.values(b)).not.toContain(lastRoom(dee).selfId);
    }
    // Ben's own ballot echo was updated (only Ben's).
    expect(Object.keys(of(ben, "myVote").at(-1)?.guesses ?? {})).not.toContain(deePersona);
    // Scores are out of the remaining 2 personas.
    expect(of(ben, "takeover").at(-1)?.takeover).toMatchObject({ kind: "results", correct: 2, possible: 2 });
  });
});

describe("prompts and timers", () => {
  it("lets the host send library, custom or random prompts during the chat stage", () => {
    const { h, host, ben } = game();
    const p = PROMPTS[3];
    h.send(host, { type: "sendPrompt", promptId: p?.id });
    expect(messagesIn(ben, generalId(ben)).at(-1)).toMatchObject({
      sender: { host: true },
      tag: "prompt",
      text: p?.text,
    });
    expect(of(ben, "takeover").at(-1)?.takeover).toEqual({ kind: "prompt", round: 1, text: p?.text });
    h.send(host, { type: "sendPrompt", text: "  Describe   your boss  " });
    expect(messagesIn(ben, generalId(ben)).at(-1)?.text).toBe("Describe   your boss");
    h.send(host, { type: "sendPrompt" });
    expect(PROMPTS.map((x) => x.text)).toContain(messagesIn(ben, generalId(ben)).at(-1)?.text);
    h.send(host, { type: "sendPrompt", promptId: "nope" });
    expect(last(host)).toMatchObject({ type: "error", code: "invalid_prompt" });
    h.send(ben, { type: "sendPrompt" });
    expect(last(ben)).toMatchObject({ type: "error", code: "not_host" });
    h.send(host, { type: "startVote" });
    h.send(host, { type: "sendPrompt" });
    expect(last(host)).toMatchObject({ type: "error", code: "wrong_stage" });
  });

  it("runs the round timer, vote timer and auto-prompts from server deadlines", () => {
    const { h, host, ben } = game({ roundTimerMinutes: 5, voteTimerMinutes: 1, autoPromptMinutes: 3 });
    const start = h.clock;
    expect(status(ben)).toMatchObject({ stage: "chat", roundEndsAt: start + 5 * 60_000 });
    expect(h.core.nextDeadline()).toBe(start + 3 * 60_000); // the first auto-prompt comes first

    h.clock = start + 3 * 60_000;
    h.apply(h.core.tick());
    expect(messagesIn(ben, generalId(ben)).at(-1)?.tag).toBe("prompt");
    expect(h.core.nextDeadline()).toBe(start + 5 * 60_000);

    h.clock = start + 5 * 60_000;
    h.apply(h.core.tick());
    expect(status(ben)).toMatchObject({ stage: "voting", roundEndsAt: null, voteEndsAt: h.clock + 60_000 });
    expect(h.core.nextDeadline()).toBe(h.clock + 60_000); // no prompts while voting

    h.clock += 60_000;
    h.apply(h.core.tick());
    expect(status(host)?.stage).toBe("results");
    // Next: the results intermission (no prompts during it).
    expect(h.core.nextDeadline()).toBe(h.clock + FLOW.intermissionMs);
  });
});

describe("the game moves on by itself (ADR 0004)", () => {
  const voteAll = (h: Harness, all: FakeConn[]) => {
    for (const c of all) h.send(c, { type: "submitVote", guesses: ballot(h, c) });
  };

  it("keeps chat closed through the results intermission, then starts the next round", () => {
    const { h, all, host, ben, cai } = game();
    h.send(host, { type: "startVote" });
    voteAll(h, all);
    const closedAt = h.clock;
    expect(status(ben)).toMatchObject({ stage: "results", advanceAt: closedAt + FLOW.intermissionMs });

    h.send(ben, { type: "sendMessage", channelId: generalId(ben), text: "gg", clientMsgId: "a" });
    expect(last(ben)).toMatchObject({ type: "error", code: "chat_closed" });
    h.send(ben, { type: "createSideChat", memberPersonaIds: [selfPersonaId(cai)], clientReqId: "r" });
    expect(last(ben)).toMatchObject({ type: "error", code: "chat_closed" });
    expect(h.core.canPostImage("ben", generalId(ben))).toBe("chat_closed");

    h.clock = closedAt + FLOW.intermissionMs - 1;
    h.apply(h.core.tick());
    expect(status(ben)?.stage).toBe("results");
    h.clock += 1;
    h.apply(h.core.tick());
    expect(status(ben)).toMatchObject({ round: 2, stage: "chat", advanceAt: null });
    expect(of(ben, "takeover").at(-1)?.takeover).toMatchObject({ kind: "roundStarted", round: 2 });
    h.send(ben, { type: "sendMessage", channelId: generalId(ben), text: "round two", clientMsgId: "b" });
    expect(last(ben)).toMatchObject({ type: "message" });
  });

  it("lets the host skip the intermission, and the old deadline then does nothing", () => {
    const { h, all, host, ben } = game();
    h.send(host, { type: "startVote" });
    voteAll(h, all);
    h.send(host, { type: "nextRound" });
    expect(status(ben)).toMatchObject({ round: 2, stage: "chat" });
    expect(h.core.nextDeadline()).toBeNull();
    h.clock += FLOW.intermissionMs;
    h.apply(h.core.tick());
    expect(status(ben)).toMatchObject({ round: 2, stage: "chat" });
  });

  it("reveals after a short drumroll following the final vote", () => {
    const { h, all, host, ben } = game({ rounds: 1 });
    h.send(host, { type: "startVote" });
    voteAll(h, all);
    expect(status(ben)).toMatchObject({
      final: true,
      stage: "results",
      advanceAt: h.clock + FLOW.drumrollMs,
    });
    expect(messagesIn(ben, generalId(ben)).at(-1)?.text).toBe(
      "That was the final vote. Revealing who was who in a moment…",
    );
    h.clock += FLOW.drumrollMs;
    h.apply(h.core.tick());
    expect(lastRoom(ben).room.phase).toBe("finished");
    expect(of(ben, "reveal")).toHaveLength(1);
    expect(h.core.nextDeadline()).toBeNull();
  });

  it("still lets the host reveal straight away", () => {
    const { h, all, host, ben } = game({ rounds: 1 });
    h.send(host, { type: "startVote" });
    voteAll(h, all);
    h.send(host, { type: "reveal" });
    expect(lastRoom(ben).room.phase).toBe("finished");
    h.clock += FLOW.drumrollMs;
    h.apply(h.core.tick());
    expect(of(ben, "reveal")).toHaveLength(1);
  });
});

describe("saved picks count without Submit (ADR 0005)", () => {
  /** Two of Ben's guesses, both right: an incomplete set. */
  const twoRight = (h: Harness, ben: FakeConn) =>
    Object.fromEntries(Object.entries(ballot(h, ben)).slice(0, 2));
  const results = (c: FakeConn) => {
    const t = of(c, "takeover").at(-1)?.takeover;
    return t?.kind === "results" ? t : undefined;
  };

  it("counts saved picks when the host closes the vote, and says so privately", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startVote" });
    h.send(ben, { type: "savePicks", guesses: twoRight(h, ben) });
    h.send(host, { type: "closeVote" });
    expect(results(ben)).toMatchObject({ correct: 2, possible: 3, fromSavedPicks: true });
    expect(messagesIn(ben, hostChannelId(ben)).at(-1)?.text).toContain(SAVED_PICKS_NOTE);
    // Nobody else's result mentions it.
    expect(results(host)).toMatchObject({ fromSavedPicks: false });
  });

  it("counts saved picks when the vote timer runs out", () => {
    const { h, host, ben } = game({ voteTimerMinutes: 1 });
    h.send(host, { type: "startVote" });
    h.send(ben, { type: "savePicks", guesses: twoRight(h, ben) });
    h.clock += 60_000;
    h.apply(h.core.tick());
    expect(status(ben)?.stage).toBe("results");
    expect(results(ben)).toMatchObject({ correct: 2, fromSavedPicks: true });
  });

  it("uses the submitted ballot over saved picks", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startVote" });
    h.send(ben, { type: "savePicks", guesses: twoRight(h, ben) });
    h.send(ben, { type: "submitVote", guesses: ballot(h, ben, true) }); // all wrong
    h.send(host, { type: "closeVote" });
    expect(results(ben)).toMatchObject({ correct: 0, fromSavedPicks: false });
  });

  it("accepts incomplete picks but refuses invalid ones", () => {
    const { h, host, ben, cai, playerId } = game();
    h.send(host, { type: "startVote" });
    const good = ballot(h, ben);
    const [p1, p2] = Object.keys(good) as [string, string];
    const bad: Record<string, string>[] = [
      { [p1]: good[p1] as string, [p2]: good[p1] as string }, // same player twice
      { [p1]: playerId(ben) }, // yourself
      { [selfPersonaId(ben)]: playerId(cai) }, // your own persona
      { nope: playerId(cai) }, // unknown persona
    ];
    for (const b of bad) {
      h.send(ben, { type: "savePicks", guesses: b });
      expect(last(ben)).toMatchObject({ type: "error", code: "invalid_vote" });
    }
    const before = ben.inbox.length;
    h.send(ben, { type: "savePicks", guesses: {} }); // clearing is fine
    h.send(ben, { type: "savePicks", guesses: { [p1]: good[p1] as string } });
    expect(ben.inbox.length).toBe(before); // accepted silently
  });

  it("is refused outside a vote", () => {
    const { h, ben } = game();
    h.send(ben, { type: "savePicks", guesses: {} });
    expect(last(ben)).toMatchObject({ type: "error", code: "wrong_stage" });
  });

  it("sends nothing to anyone when saving, and doesn't change the vote count", () => {
    const { h, host, ben, all } = game();
    h.send(host, { type: "startVote" });
    const before = all.map((c) => c.inbox.length);
    h.send(ben, { type: "savePicks", guesses: twoRight(h, ben) });
    expect(all.map((c) => c.inbox.length)).toEqual(before);
    expect(status(host)?.votedCount).toBe(0);
  });

  it("gives your saved picks back after a reload, to you only, marked not submitted", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startVote" });
    const picks = twoRight(h, ben);
    h.send(ben, { type: "savePicks", guesses: picks });
    h.disconnect(ben);
    const ben2 = h.connect("ben");
    expect(of(ben2, "myVote").at(-1)).toEqual({ type: "myVote", round: 1, guesses: picks, submitted: false });
  });

  it("starts each vote with no saved picks", () => {
    const { h, host, ben } = game({ rounds: 2 });
    h.send(host, { type: "startVote" });
    h.send(ben, { type: "savePicks", guesses: twoRight(h, ben) });
    h.send(host, { type: "closeVote" });
    h.send(host, { type: "nextRound" });
    h.send(host, { type: "startVote" });
    h.send(host, { type: "closeVote" });
    expect(results(ben)).toMatchObject({ correct: 0, fromSavedPicks: false });
    expect(RESULT_LINES.noVote).toContain(results(ben)?.line);
  });
});
