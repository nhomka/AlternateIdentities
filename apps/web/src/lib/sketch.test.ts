import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { PAPER, SKETCH_COLORS, type Stroke, strokePath, useSketch } from "./sketch";

const stroke = (n = 5): Stroke => ({
  points: Array.from({ length: n }, (_, i) => [10 + i * 20, 10 + i * 10, 0.5] as [number, number, number]),
  color: "#1a1a1a",
  size: 14,
  pressure: false,
});

describe("sketch model", () => {
  beforeEach(() => useSketch.getState().forRound(`t-${Math.random()}`));

  it("turns a stroke into a closed SVG path", () => {
    const d = strokePath(stroke());
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
  });

  it("undoes exactly one stroke and marks the drawing changed", () => {
    const s = useSketch.getState();
    s.addStroke(stroke());
    s.addStroke(stroke(3));
    s.setSend("sent", 2);
    expect(useSketch.getState().dirty).toBe(false);
    useSketch.getState().undo();
    expect(useSketch.getState().strokes).toHaveLength(1);
    expect(useSketch.getState().dirty).toBe(true);
  });

  it("stays dirty if strokes were added while a send was uploading", () => {
    const s = useSketch.getState();
    s.addStroke(stroke());
    s.addStroke(stroke());
    s.setSend("sent", 1);
    expect(useSketch.getState().dirty).toBe(true);
  });

  it("starts blank for a new drawing round, and keeps strokes for the same one", () => {
    useSketch.getState().forRound("a");
    useSketch.getState().addStroke(stroke());
    useSketch.getState().forRound("a");
    expect(useSketch.getState().strokes).toHaveLength(1);
    useSketch.getState().forRound("b");
    expect(useSketch.getState().strokes).toHaveLength(0);
    expect(useSketch.getState().send).toBe("idle");
  });
});

describe("sketch colors", () => {
  it("match the --sketch-* tokens", () => {
    const css = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf8");
    for (const c of SKETCH_COLORS) {
      expect(css).toContain(`--sketch-${c.name.toLowerCase()}: ${c.value};`);
    }
    expect(css).toContain(`--paper: ${PAPER};`);
  });
});
