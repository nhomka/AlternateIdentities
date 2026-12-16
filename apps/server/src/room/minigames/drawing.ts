/**
 * The drawing round (ADR 0007): everyone draws for a prompt, and the drawings are
 * posted together in General, one per persona, when it ends.
 *
 * Secrecy: drawings are held under persona IDs until the gallery, which posts them
 * all at once, in persona-name order, with one shared timestamp. Nothing about who
 * sent first, or when, ever reaches a client. Only a count does (serialize.ts).
 */
import { FLOW } from "@ai/shared";
import type { MinigameRecord } from "../state";
import type { Minigame, MinigameContext } from "./types";

export type DrawingRecord = Extract<MinigameRecord, { kind: "drawing" }>;

export interface DrawingConfig {
  prompt: string;
  seconds: number;
}

export const drawing: Minigame<DrawingConfig, DrawingRecord> & {
  accepting(ctx: MinigameContext, state: DrawingRecord): boolean;
  submit(ctx: MinigameContext, state: DrawingRecord, personaId: string, file: string): void;
  doneCount(ctx: MinigameContext, state: DrawingRecord): number;
} = {
  kind: "drawing",

  start(ctx, { prompt, seconds }) {
    return { kind: "drawing", prompt, endsAt: ctx.now() + seconds * 1000, submissions: {} };
  },

  /** Drawings are accepted until the deadline plus a short grace (auto-send at the buzzer). */
  accepting(ctx, state) {
    return ctx.now() < state.endsAt + FLOW.drawingGraceMs;
  },

  /** Stores (or replaces) this persona's drawing. The replaced file is deleted. */
  submit(ctx, state, personaId, file) {
    const old = state.submissions[personaId];
    if (old) ctx.deleteMedia(old);
    state.submissions[personaId] = file;
  },

  doneCount(ctx, state) {
    return ctx.activePersonas().filter((p) => state.submissions[p.id]).length;
  },

  allDone(ctx, state) {
    return ctx.activePersonas().every((p) => state.submissions[p.id]);
  },

  finish(ctx, state) {
    const entries = ctx
      .activePersonas()
      .flatMap((p) => (state.submissions[p.id] ? [[p.id, state.submissions[p.id] as string] as const] : []));
    if (entries.length === 0) {
      ctx.hostPost(`Time's up! Nobody sent a drawing for "${state.prompt}"`, "drawing");
      return;
    }
    ctx.hostPost(`Gallery: ${state.prompt}`, "drawing");
    // One timestamp for the whole gallery, in name order: send order and timing stay hidden.
    const at = ctx.now();
    for (const [personaId, file] of entries) ctx.postImageAs(personaId, ctx.mediaUrl(file), at);
    ctx.announce({ kind: "gallery", prompt: state.prompt, count: entries.length });
  },

  dropPersona(ctx, state, personaId) {
    const file = state.submissions[personaId];
    if (file) ctx.deleteMedia(file);
    delete state.submissions[personaId];
  },
};
