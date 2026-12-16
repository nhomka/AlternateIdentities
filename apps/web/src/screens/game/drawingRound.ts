import { useEffect } from "react";
import { uploadDrawing } from "../../lib/api";
import { useRoom } from "../../lib/roomStore";
import { exportDrawing, roundKeyOf, useSketch } from "../../lib/sketch";

/** Renders the current strokes and sends them as your drawing (replacing any earlier one). */
export async function sendDrawing(code: string): Promise<boolean> {
  const sketch = useSketch.getState();
  const strokes = sketch.strokes;
  if (strokes.length === 0 || sketch.send === "sending") return false;
  const key = sketch.roundKey;
  sketch.setSend("sending");
  try {
    await uploadDrawing(code, await exportDrawing(strokes));
    if (useSketch.getState().roundKey === key) useSketch.getState().setSend("sent", strokes.length);
    return true;
  } catch {
    if (useSketch.getState().roundKey === key) useSketch.getState().setSend("failed");
    return false;
  }
}

const autoSent = new Set<string>();

/**
 * Keeps the sketch pad in step with the running drawing round (a new round starts blank),
 * and sends an unsent drawing when time runs out, even if the pad is closed (ADR 0007 §2, Q4).
 * Mounted once by the game screen.
 */
export function useDrawingRound(): void {
  const code = useRoom((s) => s.code);
  const minigame = useRoom((s) => s.room?.game?.minigame ?? null);
  const round = useRoom((s) => s.room?.game?.round);
  const key = roundKeyOf(minigame, round);
  const endsAt = minigame?.endsAt ?? null;

  useEffect(() => {
    useSketch.getState().forRound(key);
  }, [key]);

  useEffect(() => {
    if (!code || !key || endsAt === null) return;
    const check = () => {
      const s = useSketch.getState();
      if (Date.now() < endsAt || autoSent.has(key)) return;
      if (s.dirty && s.strokes.length > 0 && s.send !== "sending") {
        autoSent.add(key);
        void sendDrawing(code);
      }
    };
    check();
    const t = setInterval(check, 250);
    return () => clearInterval(t);
  }, [code, key, endsAt]);
}
