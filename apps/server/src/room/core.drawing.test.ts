/** The drawing round (ADR 0007): starting, sending, the gallery, timers, the schedule and kicks. */
import { DRAWING_PROMPTS, FLOW, parseClientMessage } from "@ai/shared";
import { describe, expect, it } from "vitest";
import { NO_DRAWING_TEXT } from "./minigames/drawing";
import { type FakeConn, Harness } from "./testkit";

const { lastRoom, generalId, of } = Harness;
const MINUTE = 60_000;

/** A 4-player game in play. `opts` are room settings applied in the lobby. */
function game(opts: Record<string, unknown> = {}) {
  const h = new Harness();
  const host = h.player("creator-hash", "Hana");
  const ben = h.player("ben", "Ben");
  const cai = h.player("cai", "Cai");
  const dee = h.player("dee", "Dee");
  const all = [host, ben, cai, dee];
  // No scheduled drawing unless a test asks for one.
  h.send(host, { type: "updateSettings", drawingRounds: [], ...opts } as never);
  h.playThrough(host, all, ["Moth", "Landlord", "Table", "Static"]);
  return { h, host, ben, cai, dee, all };
}

const status = (c: FakeConn) => lastRoom(c).room.game;
const minigame = (c: FakeConn) => status(c)?.minigame ?? null;
const generalMessages = (c: FakeConn) =>
  of(c, "message")
    .map((m) => m.message)
    .filter((m) => m.channelId === generalId(c));
const lastError = (c: FakeConn) => of(c, "error").at(-1)?.code;

function send(h: Harness, token: string, file: string) {
  const r = h.core.submitDrawing(token, file);
  if (r.ok) h.apply(r.fx);
  return r;
}

describe("starting a drawing round", () => {
  it("lets the host start one with a prompt and time; everyone gets the card and the Host message", () => {
    const { h, host, all } = game();
    h.send(host, { type: "startDrawing", text: "Draw a spoon", seconds: 60 });
    for (const c of all) {
      expect(minigame(c)).toEqual({
        kind: "drawing",
        prompt: "Draw a spoon",
        endsAt: h.clock + 60_000,
        doneCount: 0,
        eligibleCount: 4,
      });
      expect(of(c, "takeover").at(-1)?.takeover).toEqual({
        kind: "drawingStarted",
        prompt: "Draw a spoon",
        endsAt: h.clock + 60_000,
      });
      const msg = generalMessages(c).at(-1);
      expect(msg?.tag).toBe("drawing");
      expect(msg?.text).toContain("Draw a spoon");
    }
  });

  it("uses a library prompt by id, or a random one", () => {
    const { h, host } = game();
    h.send(host, { type: "startDrawing", promptId: "d03", seconds: 90 });
    expect(minigame(host)?.prompt).toBe(DRAWING_PROMPTS[2]?.text);
    h.send(host, { type: "endMinigame" });
    h.clock += FLOW.drawingGraceMs;
    h.apply(h.core.tick());
    h.send(host, { type: "startDrawing", seconds: 90 });
    expect(DRAWING_PROMPTS.map((p) => p.text)).toContain(minigame(host)?.prompt);
    expect(minigame(host)?.prompt).not.toBe(DRAWING_PROMPTS[2]?.text); // no repeats
  });

  it("is host-only, chat-stage only, one at a time, and blocks Start vote while it runs", () => {
    const { h, host, ben } = game();
    h.send(ben, { type: "startDrawing", seconds: 90 });
    expect(lastError(ben)).toBe("not_host");
    h.send(host, { type: "startDrawing", seconds: 90 });
    h.send(host, { type: "startDrawing", seconds: 90 });
    expect(lastError(host)).toBe("minigame_running");
    h.send(host, { type: "startVote" });
    expect(lastError(host)).toBe("minigame_running");
    expect(status(host)?.stage).toBe("chat");
  });

  it("refuses other times and bad prompts at the protocol level", () => {
    expect(parseClientMessage(JSON.stringify({ type: "startDrawing", seconds: 45 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "startDrawing", seconds: 90 }))).not.toBeNull();
    const { h, host } = game();
    h.send(host, { type: "startDrawing", text: "   ", seconds: 90 });
    expect(lastError(host)).toBe("invalid_prompt");
    h.send(host, { type: "endMinigame" });
    expect(lastError(host)).toBe("no_minigame");
  });
});

describe("sending drawings", () => {
  it("echoes your drawing to you only, shows everyone a count, and replaces a resend", () => {
    const { h, host, ben, cai } = game();
    h.send(host, { type: "startDrawing", seconds: 90 });
    send(h, "ben", "ben-1.jpg");
    expect(of(ben, "myDrawing").at(-1)?.url).toBe("/media/ABCDE/ben-1.jpg");
    expect(of(cai, "myDrawing")).toEqual([]);
    expect(JSON.stringify(cai.inbox)).not.toContain("ben-1.jpg");
    expect(minigame(cai)?.doneCount).toBe(1);
    send(h, "ben", "ben-2.jpg");
    expect(h.deletedMedia).toContain("ben-1.jpg");
    expect(minigame(cai)?.doneCount).toBe(1);
  });

  it("gives your drawing back on reconnect", () => {
    const { h, host } = game();
    h.send(host, { type: "startDrawing", seconds: 90 });
    send(h, "ben", "ben-1.jpg");
    const ben2 = h.connect("ben");
    expect(of(ben2, "myDrawing").at(-1)?.url).toBe("/media/ABCDE/ben-1.jpg");
    const cai2 = h.connect("cai");
    expect(of(cai2, "myDrawing")).toEqual([]);
  });

  it("ends as soon as everyone has sent one: the gallery goes up in name order with one timestamp", () => {
    const { h, host, all } = game();
    h.send(host, { type: "startDrawing", text: "Draw a spoon", seconds: 90 });
    for (const [token, file] of [
      ["dee", "dee.jpg"],
      ["creator-hash", "hana.jpg"],
      ["cai", "cai.jpg"],
      ["ben", "ben.jpg"],
    ] as const) {
      send(h, token, file);
      h.clock += 1000;
    }
    for (const c of all) {
      expect(minigame(c)).toBeNull();
      const msgs = generalMessages(c);
      const galleryAt = msgs.findIndex((m) => m.text === "Gallery: Draw a spoon");
      const images = msgs.slice(galleryAt + 1);
      const personas = lastRoom(c).room.personas;
      const name = (id: string) => personas.find((p) => p.id === id)?.name;
      expect(images.map((m) => name((m.sender as { personaId: string }).personaId))).toEqual([
        "Landlord",
        "Moth",
        "Static",
        "Table",
      ]);
      expect(new Set(images.map((m) => m.at)).size).toBe(1);
      expect(of(c, "takeover").at(-1)?.takeover).toEqual({
        kind: "gallery",
        prompt: "Draw a spoon",
        count: 4,
      });
    }
    expect(send(h, "ben", "late.jpg")).toEqual({ ok: false, code: "drawing_closed" });
  });

  it("refuses drawings when no drawing round is running", () => {
    const { h } = game();
    expect(send(h, "ben", "x.jpg")).toEqual({ ok: false, code: "drawing_closed" });
    expect(h.core.canSubmitDrawing("stranger")).toBe("not_in_room");
  });
});

describe("timers", () => {
  it("accepts drawings for a short grace after time is up, then posts the gallery", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startDrawing", seconds: 60 });
    send(h, "ben", "ben.jpg");
    h.clock += 60_000;
    h.apply(h.core.tick());
    expect(minigame(ben)).not.toBeNull(); // grace period
    expect(send(h, "cai", "cai.jpg").ok).toBe(true); // auto-sent at the buzzer
    expect(h.core.nextDeadline()).toBe(h.clock + FLOW.drawingGraceMs);
    h.clock += FLOW.drawingGraceMs;
    h.apply(h.core.tick());
    expect(minigame(ben)).toBeNull();
    expect(generalMessages(ben).filter((m) => m.kind === "image")).toHaveLength(2);
  });

  it("End drawing stops the clock now; late drawings still get the grace", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startDrawing", seconds: 120 });
    h.clock += 10_000;
    h.send(host, { type: "endMinigame" });
    expect(minigame(ben)?.endsAt).toBe(h.clock);
    expect(send(h, "ben", "ben.jpg").ok).toBe(true);
    h.clock += FLOW.drawingGraceMs;
    h.apply(h.core.tick());
    expect(minigame(ben)).toBeNull();
  });

  it("posts an automatic line in the gallery for anyone who sent nothing (ADR 0008 §7)", () => {
    const { h, host, ben, all } = game();
    h.send(host, { type: "startDrawing", text: "Draw a spoon", seconds: 60 });
    send(h, "ben", "ben.jpg");
    send(h, "dee", "dee.jpg");
    h.send(host, { type: "endMinigame" });
    h.clock += FLOW.drawingGraceMs;
    h.apply(h.core.tick());
    const personas = lastRoom(ben).room.personas;
    const name = (id: string) => personas.find((p) => p.id === id)?.name;
    for (const c of all) {
      const msgs = generalMessages(c);
      const gallery = msgs.slice(msgs.findIndex((m) => m.text === "Gallery: Draw a spoon") + 1);
      // Name order, one timestamp, drawings and automatic lines together.
      expect(
        gallery.map((m) => [name((m.sender as { personaId: string }).personaId), m.kind, m.auto ?? false]),
      ).toEqual([
        ["Landlord", "image", false],
        ["Moth", "text", true],
        ["Static", "image", false],
        ["Table", "text", true],
      ]);
      expect(gallery.filter((m) => m.auto).every((m) => m.text === NO_DRAWING_TEXT)).toBe(true);
      expect(new Set(gallery.map((m) => m.at)).size).toBe(1);
      expect(of(c, "takeover").at(-1)?.takeover).toMatchObject({ kind: "gallery", count: 2 });
    }
  });

  it("says so when nobody sent a drawing, without a gallery banner", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startDrawing", text: "Draw a spoon", seconds: 60 });
    h.send(host, { type: "endMinigame" });
    h.clock += FLOW.drawingGraceMs;
    h.apply(h.core.tick());
    expect(generalMessages(ben).at(-1)?.text).toContain("Nobody sent a drawing");
    expect(generalMessages(ben).some((m) => m.auto)).toBe(false);
    expect(of(ben, "takeover").some((t) => t.takeover.kind === "gallery")).toBe(false);
  });

  it("when the round timer runs out mid-drawing, posts the gallery first, then opens the vote", () => {
    const { h, host, ben } = game({ roundTimerMinutes: 5 });
    h.clock += 4 * MINUTE;
    h.send(host, { type: "startDrawing", seconds: 120 });
    send(h, "ben", "ben.jpg");
    h.clock += MINUTE;
    h.apply(h.core.tick());
    expect(status(ben)?.stage).toBe("voting");
    expect(status(ben)?.minigame).toBeNull();
    const tags = generalMessages(ben).map((m) => m.tag ?? m.kind);
    expect(tags.lastIndexOf("image")).toBeLessThan(tags.lastIndexOf("vote"));
  });
});

describe("kicks", () => {
  it("drops a removed player's drawing, and ends the round if everyone left has sent one", () => {
    const { h, host, ben } = game();
    h.send(host, { type: "startDrawing", seconds: 90 });
    send(h, "ben", "ben.jpg");
    send(h, "creator-hash", "hana.jpg");
    send(h, "cai", "cai.jpg");
    const deePersona = h.core.state.personas.find((p) => p.ownerPlayerId === h.core.state.players[3]?.id)
      ?.id as string;
    const benPersona = h.core.state.personas.find((p) => p.ownerPlayerId === h.core.state.players[1]?.id)
      ?.id as string;
    h.send(host, { type: "kick", personaId: benPersona });
    expect(h.deletedMedia).toContain("ben.jpg");
    expect(minigame(host)?.doneCount).toBe(2);
    expect(minigame(host)?.eligibleCount).toBe(3);
    h.send(host, { type: "kick", personaId: deePersona });
    expect(minigame(host)).toBeNull(); // everyone left had sent one
    expect(JSON.stringify(of(host, "message"))).not.toContain("ben.jpg");
    expect(JSON.stringify(ben.inbox)).not.toContain("hana.jpg");
  });
});

describe("the drawing schedule (owner Q3)", () => {
  it("defaults to one drawing round in the final round", () => {
    const h = new Harness();
    const host = h.player("creator-hash", "Hana");
    expect(lastRoom(host).room.settings).toMatchObject({
      drawingRounds: ["final"],
      drawingStartMinutes: 2,
      drawingSeconds: 90,
    });
  });

  it("starts by itself in a scheduled round, with a library prompt and the room's time", () => {
    const { h, ben } = game({ rounds: 1, drawingRounds: ["final"], drawingSeconds: 60 });
    const start = h.clock;
    expect(status(ben)?.nextDrawingAt).toBe(start + 2 * MINUTE);
    h.clock += 2 * MINUTE;
    h.apply(h.core.tick());
    expect(status(ben)?.nextDrawingAt).toBeNull();
    expect(minigame(ben)?.endsAt).toBe(h.clock + 60_000);
    expect(DRAWING_PROMPTS.map((p) => p.text)).toContain(minigame(ben)?.prompt);
  });

  it("schedules only the chosen rounds, and stores them in order", () => {
    const { h, host, ben, all } = game({ rounds: 3, drawingRounds: ["final", 2], drawingStartMinutes: 1 });
    expect(lastRoom(ben).room.settings.drawingRounds).toEqual([2, "final"]);
    expect(status(ben)?.nextDrawingAt).toBeNull(); // round 1
    h.send(host, { type: "startVote" });
    for (const c of all) h.send(c, { type: "savePicks", guesses: {} });
    h.send(host, { type: "closeVote" });
    h.send(host, { type: "nextRound" });
    expect(status(ben)?.nextDrawingAt).toBe(h.clock + MINUTE); // round 2
  });

  it("keeps a scheduled drawing clear of the round timer", () => {
    const { h, ben } = game({
      rounds: 1,
      drawingRounds: ["final"],
      drawingStartMinutes: 5,
      drawingSeconds: 120,
      roundTimerMinutes: 5,
    });
    const at = status(ben)?.nextDrawingAt as number;
    expect(at + 120_000 + FLOW.drawingGraceMs).toBeLessThan(status(ben)?.roundEndsAt as number);
    expect(at).toBeGreaterThan(h.clock);
  });

  it("follows the final round when the host ends the game early", () => {
    const { h, host, ben } = game({ rounds: 3, drawingRounds: ["final"] });
    expect(status(ben)?.nextDrawingAt).toBeNull();
    h.send(host, { type: "endGame" });
    expect(status(ben)?.nextDrawingAt).toBe(h.clock + 2 * MINUTE);
  });

  it("waits for a drawing round the host started by hand", () => {
    const { h, host, ben } = game({ rounds: 1, drawingRounds: ["final"] });
    h.clock += MINUTE + 30_000;
    h.send(host, { type: "startDrawing", text: "Manual", seconds: 60 });
    h.clock += 30_000;
    h.apply(h.core.tick()); // scheduled time: the manual one is still running
    expect(minigame(ben)?.prompt).toBe("Manual");
    const later = status(ben)?.nextDrawingAt as number;
    expect(later).toBeGreaterThan(h.clock);
    h.clock = later;
    h.apply(h.core.tick());
    expect(minigame(ben)?.prompt).not.toBe("Manual");
  });

  it("validates schedule settings at the protocol level", () => {
    const bad = [
      { drawingRounds: [0] },
      { drawingRounds: [1, 1] },
      { drawingStartMinutes: 4 },
      { drawingSeconds: 30 },
    ];
    for (const b of bad) {
      expect(parseClientMessage(JSON.stringify({ type: "updateSettings", ...b }))).toBeNull();
    }
    expect(
      parseClientMessage(
        JSON.stringify({ type: "updateSettings", drawingRounds: [1, "final"], drawingSeconds: 120 }),
      ),
    ).not.toBeNull();
  });
});
