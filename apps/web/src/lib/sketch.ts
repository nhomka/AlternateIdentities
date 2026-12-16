/**
 * The sketch pad's drawing model (ADR 0007 §2). Strokes are point lists in a fixed
 * square coordinate space (LIMITS.drawingSizePx), so undo is exact and the pad can
 * be redrawn crisply at any screen size. Only the final JPEG is ever sent.
 *
 * The strokes live in this store, not in the pad component, so closing the pad to
 * chat keeps the drawing, and the buzzer can auto-send it even while the pad is closed.
 */
import { LIMITS } from "@ai/shared";
import { getStroke } from "perfect-freehand";
import { create } from "zustand";

/** Ink colors (ADR 0007 §2). Mirrors the --sketch-* tokens in styles/tokens.css. */
export const SKETCH_COLORS = [
  { name: "Ink", value: "#1a1a1a" },
  { name: "Plum", value: "#5b2a52" },
  { name: "Teal", value: "#1f7f7a" },
  { name: "Pink", value: "#e0739f" },
  { name: "Red", value: "#d9473a" },
  { name: "Orange", value: "#ec8a2e" },
  { name: "Yellow", value: "#f2c84b" },
  { name: "Blue", value: "#3a6fd9" },
] as const;

export const PAPER = "#ffffff";

/** Brush diameters, in drawing pixels (the canvas is LIMITS.drawingSizePx square). */
export const SKETCH_SIZES = [
  { name: "Fine", value: 6 },
  { name: "Medium", value: 14 },
  { name: "Bold", value: 30 },
] as const;

export interface Stroke {
  /** [x, y, pressure] in drawing pixels. */
  points: Array<[number, number, number]>;
  color: string;
  size: number;
  /** Real pen pressure (pens); otherwise perfect-freehand simulates it from speed. */
  pressure: boolean;
}

/** An SVG path for a stroke's outline, as perfect-freehand's docs recommend. */
export function strokePath(stroke: Stroke, last = true): string {
  const outline = getStroke(stroke.points, {
    size: stroke.size,
    thinning: 0.5,
    smoothing: 0.5,
    streamline: 0.4,
    simulatePressure: !stroke.pressure,
    last,
  });
  if (outline.length < 4) return "";
  const avg = (a: number, b: number) => ((a + b) / 2).toFixed(2);
  const pt = (i: number) => outline[i] as [number, number];
  const [a, b, c] = [pt(0), pt(1), pt(2)];
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0])},${avg(b[1], c[1])} T`;
  for (let i = 2; i < outline.length - 1; i++) {
    d += `${avg(pt(i)[0], pt(i + 1)[0])},${avg(pt(i)[1], pt(i + 1)[1])} `;
  }
  return `${d}Z`;
}

/** Paints white paper and every stroke onto a 2D context sized `scale` × the drawing size. */
export function paint(ctx: CanvasRenderingContext2D, strokes: Stroke[], scale: number): void {
  const side = LIMITS.drawingSizePx * scale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, side, side);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  for (const s of strokes) {
    const d = strokePath(s);
    if (!d) continue;
    ctx.fillStyle = s.color;
    ctx.fill(new Path2D(d));
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** Renders the strokes to a square JPEG for upload (white paper, so JPEG is fine). */
export async function exportDrawing(strokes: Stroke[]): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = LIMITS.drawingSizePx;
  canvas.height = LIMITS.drawingSizePx;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  paint(ctx, strokes, 1);
  for (const quality of [0.9, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= LIMITS.drawingMaxBytes) return blob;
  }
  throw new Error("Drawing is too large");
}

export type SendState = "idle" | "sending" | "sent" | "failed";

interface SketchStore {
  /** Which drawing round these strokes belong to (its prompt + start), so a new round starts blank. */
  roundKey: string | null;
  strokes: Stroke[];
  color: string;
  size: number;
  eraser: boolean;
  /** Strokes changed since the last successful send. */
  dirty: boolean;
  send: SendState;
  /** Begins (or continues) a drawing round; resets everything for a new one. */
  forRound(key: string | null): void;
  addStroke(stroke: Stroke): void;
  undo(): void;
  clear(): void;
  setColor(color: string): void;
  setSize(size: number): void;
  setEraser(on: boolean): void;
  setSend(state: SendState, sentStrokes?: number): void;
}

export const useSketch = create<SketchStore>((set, get) => ({
  roundKey: null,
  strokes: [],
  color: SKETCH_COLORS[0].value,
  size: SKETCH_SIZES[1].value,
  eraser: false,
  dirty: false,
  send: "idle",

  forRound(key) {
    if (get().roundKey === key) return;
    set({ roundKey: key, strokes: [], dirty: false, send: "idle", eraser: false });
  },
  addStroke(stroke) {
    set((s) => ({ strokes: [...s.strokes, stroke], dirty: true }));
  },
  undo() {
    set((s) => (s.strokes.length ? { strokes: s.strokes.slice(0, -1), dirty: true } : s));
  },
  clear() {
    set((s) => (s.strokes.length ? { strokes: [], dirty: true } : s));
  },
  setColor(color) {
    set({ color, eraser: false });
  },
  setSize(size) {
    set({ size });
  },
  setEraser(on) {
    set({ eraser: on });
  },
  setSend(state, sentStrokes) {
    // A send succeeded: it's clean unless more strokes were added while it uploaded.
    if (state === "sent") set((s) => ({ send: state, dirty: s.strokes.length !== sentStrokes }));
    else set({ send: state });
  },
}));

/** Identifies a drawing round for the sketch store. */
export function roundKeyOf(
  m: { prompt: string; kind: string } | null,
  round: number | undefined,
): string | null {
  return m ? `${round}:${m.kind}:${m.prompt}` : null;
}
