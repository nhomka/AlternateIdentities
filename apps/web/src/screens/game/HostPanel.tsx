import { LIMITS, PROMPTS, type Prompt } from "@ai/shared";
import { useState } from "react";
import { Button } from "../../components/Button";
import { askConfirm } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { useRoom } from "../../lib/roomStore";
import { NextAction } from "./GameBar";
import styles from "./Loop.module.css";

function pickPrompts(n: number): Prompt[] {
  return [...PROMPTS].sort(() => Math.random() - 0.5).slice(0, n);
}

/**
 * Host tools: flow only. Nothing here shows anything the other players can't
 * see (no mapping, no ballots, no private chats).
 */
export function HostPanel({ onClose }: { onClose: () => void }) {
  const room = useRoom((s) => s.room);
  const send = useRoom((s) => s.send);
  const [suggestions, setSuggestions] = useState(() => pickPrompts(3));
  const [custom, setCustom] = useState("");
  const game = room?.game;
  if (!room || !game) return null;
  const chatting = game.stage === "chat";

  function sendPrompt(msg: { promptId?: string; text?: string }) {
    send({ type: "sendPrompt", ...msg });
    onClose();
  }

  return (
    <Modal title="Host tools" onClose={onClose} wide>
      <p className={styles.panelHint}>
        You run the flow, not the secrets: you see exactly what everyone else sees.
      </p>
      <section className={styles.panelSection}>
        <h3 className={styles.panelHeading}>Next step</h3>
        <NextAction game={game} />
      </section>

      {chatting && (
        <section className={styles.panelSection}>
          <h3 className={styles.panelHeading}>Send a prompt to General</h3>
          <ul className={styles.promptList}>
            {suggestions.map((p) => (
              <li key={p.id} className={styles.promptItem}>
                <span>{p.text}</span>
                <Button variant="secondary" onClick={() => sendPrompt({ promptId: p.id })}>
                  Send
                </Button>
              </li>
            ))}
          </ul>
          <div className={styles.panelRow}>
            <Button variant="ghost" onClick={() => setSuggestions(pickPrompts(3))}>
              Shuffle
            </Button>
            <Button variant="ghost" onClick={() => sendPrompt({})}>
              Send a random one
            </Button>
          </div>
          <form
            className={styles.customPrompt}
            onSubmit={(e) => {
              e.preventDefault();
              if (custom.trim()) sendPrompt({ text: custom.trim() });
            }}
          >
            <textarea
              className={styles.customInput}
              value={custom}
              maxLength={LIMITS.promptMaxLength}
              rows={2}
              placeholder="Or write your own prompt or announcement…"
              aria-label="Custom prompt"
              onChange={(e) => setCustom(e.target.value)}
            />
            <Button type="submit" disabled={!custom.trim()}>
              Send
            </Button>
          </form>
        </section>
      )}

      {chatting && !game.final && (
        <section className={styles.panelSection}>
          <h3 className={styles.panelHeading}>Wrap up early</h3>
          <p className={styles.panelHint}>
            Make this round the last one: its vote becomes the final vote (worth double).
          </p>
          <Button
            variant="danger"
            onClick={async () => {
              const ok = await askConfirm({
                title: "Final round",
                message: "Make this the final round? The next vote will be the last one.",
                confirmLabel: "Make it final",
              });
              if (ok) send({ type: "endGame" });
            }}
          >
            Make this the final round
          </Button>
        </section>
      )}
    </Modal>
  );
}
