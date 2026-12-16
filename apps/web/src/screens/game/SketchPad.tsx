import { LIMITS } from "@ai/shared";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "../../components/Button";
import { askConfirm } from "../../components/ConfirmDialog";
import { useRoom } from "../../lib/roomStore";
import {
  PAPER,
  paint,
  SKETCH_COLORS,
  SKETCH_SIZES,
  type Stroke,
  strokePath,
  useSketch,
} from "../../lib/sketch";
import { sendDrawing } from "./drawingRound";
import styles from "./SketchPad.module.css";
import { formatCountdown, useNow } from "./useNow";

const SIDE = LIMITS.drawingSizePx;

/**
 * The sketch pad (ADR 0007 §2): a square of white paper with inks, three brush sizes, an
 * eraser, undo and clear. Full screen on phones, a large dialog on wider screens. Closing it
 * keeps the drawing (the strokes live in the sketch store) until the drawing round ends.
 */
export function SketchPad({ onClose }: { onClose: () => void }) {
  const code = useRoom((s) => s.code);
  const minigame = useRoom((s) => s.room?.game?.minigame ?? null);
  const myDrawingUrl = useRoom((s) => s.myDrawingUrl);
  const sketch = useSketch();
  const now = useNow(true);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  if (!minigame || !code) return null;
  const left = minigame.endsAt - now;
  const timeUp = left <= 0;
  const sending = sketch.send === "sending";
  const status = sending
    ? "Sending…"
    : sketch.send === "failed"
      ? "Couldn't send. Try again."
      : timeUp
        ? myDrawingUrl
          ? "Time's up. Your drawing is in."
          : "Time's up!"
        : myDrawingUrl
          ? sketch.dirty
            ? "Sent. You've changed it since: send again to replace it."
            : "Sent! Keep drawing and send again to replace it, until time's up."
          : "Only you can see this until time's up. Then every drawing goes up in General at once.";

  return (
    <dialog
      ref={dialog}
      className={styles.pad}
      aria-label="Sketch pad"
      onClose={onClose}
      data-testid="sketch-pad"
    >
      <header className={styles.header}>
        <div className={styles.titles}>
          <p className={styles.kicker}>Drawing round</p>
          <h2 className={styles.prompt}>{minigame.prompt}</h2>
        </div>
        <span
          className={`${styles.countdown} ${left < 10_000 ? styles.hurry : ""}`}
          role="timer"
          aria-label="Time left to draw"
        >
          {formatCountdown(left)}
        </span>
        <button type="button" className={styles.close} onClick={onClose} aria-label="Back to chat">
          ✕
        </button>
      </header>

      <div className={styles.body}>
        <Paper disabled={timeUp} />
        <Tools />
      </div>

      <footer className={styles.footer}>
        <p className={styles.status} role="status" data-testid="sketch-status">
          {status}
        </p>
        <Button
          size="lg"
          disabled={timeUp || sending || sketch.strokes.length === 0 || (!!myDrawingUrl && !sketch.dirty)}
          onClick={() => void sendDrawing(code)}
        >
          {myDrawingUrl ? "Send again" : "Send drawing"}
        </Button>
      </footer>
    </dialog>
  );
}

/** The drawing surface. Committed strokes are cached on a backing canvas; only the live stroke is redrawn per move. */
function Paper({ disabled }: { disabled: boolean }) {
  const strokes = useSketch((s) => s.strokes);
  const addStroke = useSketch((s) => s.addStroke);
  const canvas = useRef<HTMLCanvasElement>(null);
  const backing = useRef<HTMLCanvasElement | null>(null);
  const live = useRef<Stroke | null>(null);
  const scale = useRef(1);

  const draw = useCallback(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (backing.current) ctx.drawImage(backing.current, 0, 0);
    if (live.current) {
      const d = strokePath(live.current, false);
      if (d) {
        ctx.setTransform(scale.current, 0, 0, scale.current, 0, 0);
        ctx.fillStyle = live.current.color;
        ctx.fill(new Path2D(d));
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
    }
  }, []);

  const repaintBacking = useCallback(() => {
    const c = canvas.current;
    if (!c) return;
    const b = backing.current ?? document.createElement("canvas");
    backing.current = b;
    b.width = c.width;
    b.height = c.height;
    const ctx = b.getContext("2d");
    if (ctx) paint(ctx, useSketch.getState().strokes, scale.current);
    draw();
  }, [draw]);

  // Match the canvas's pixels to its on-screen size (crisp on high-DPI screens).
  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const fitCanvas = () => {
      const px = Math.max(1, Math.round(c.getBoundingClientRect().width * (window.devicePixelRatio || 1)));
      if (c.width === px) return;
      c.width = px;
      c.height = px;
      scale.current = px / SIDE;
      repaintBacking();
    };
    fitCanvas();
    const ro = new ResizeObserver(fitCanvas);
    ro.observe(c);
    return () => ro.disconnect();
  }, [repaintBacking]);

  // Undo, clear, or a new stroke: rebuild the cache. (strokes is the trigger.)
  useEffect(() => {
    void strokes;
    repaintBacking();
  }, [strokes, repaintBacking]);

  function toPoint(e: React.PointerEvent | PointerEvent): [number, number, number] {
    const rect = (canvas.current as HTMLCanvasElement).getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * SIDE;
    const y = ((e.clientY - rect.top) / rect.height) * SIDE;
    return [x, y, e.pointerType === "pen" ? e.pressure : 0.5];
  }

  function finish() {
    const s = live.current;
    live.current = null;
    if (s) addStroke(s); // triggers the backing repaint
  }

  return (
    <div className={styles.paperWrap}>
      <canvas
        ref={canvas}
        className={`${styles.paper} ${disabled ? styles.paperDone : ""}`}
        data-testid="sketch-canvas"
        aria-label="Drawing area"
        onPointerDown={(e) => {
          if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const { color, size, eraser } = useSketch.getState();
          live.current = {
            points: [toPoint(e)],
            color: eraser ? PAPER : color,
            size,
            pressure: e.pointerType === "pen",
          };
          draw();
        }}
        onPointerMove={(e) => {
          const s = live.current;
          if (!s) return;
          const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
          for (const ev of events.length ? events : [e.nativeEvent]) s.points.push(toPoint(ev));
          draw();
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
    </div>
  );
}

function Tools() {
  const { color, size, eraser, strokes, setColor, setSize, setEraser, undo, clear } = useSketch();
  return (
    <div className={styles.tools}>
      <div className={styles.group}>
        {SKETCH_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={!eraser && color === c.value}
            aria-label={`${c.name} ink`}
            className={`${styles.swatch} ${!eraser && color === c.value ? styles.selected : ""}`}
            style={{ background: `var(--sketch-${c.name.toLowerCase()})` }}
            onClick={() => setColor(c.value)}
          />
        ))}
      </div>
      <div className={styles.group}>
        {SKETCH_SIZES.map((s) => (
          <button
            key={s.value}
            type="button"
            aria-pressed={size === s.value}
            aria-label={`${s.name} brush`}
            className={`${styles.size} ${size === s.value ? styles.selected : ""}`}
            onClick={() => setSize(s.value)}
          >
            <span className={styles.dot} style={{ width: 6 + s.value / 2, height: 6 + s.value / 2 }} />
          </button>
        ))}
      </div>
      <div className={styles.group}>
        <button
          type="button"
          aria-pressed={eraser}
          className={`${styles.tool} ${eraser ? styles.selected : ""}`}
          onClick={() => setEraser(!eraser)}
        >
          Eraser
        </button>
        <button type="button" className={styles.tool} disabled={strokes.length === 0} onClick={undo}>
          Undo
        </button>
        <button
          type="button"
          className={styles.tool}
          disabled={strokes.length === 0}
          onClick={async () => {
            const ok = await askConfirm({
              title: "Clear the drawing",
              message: "Start over with a blank page?",
              confirmLabel: "Clear",
              danger: true,
            });
            if (ok) clear();
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}
