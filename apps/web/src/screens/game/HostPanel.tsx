import { DRAWING_OPTIONS, DRAWING_PROMPTS, LIMITS, PROMPTS, type Prompt } from "@ai/shared";
import { type ReactNode, useState } from "react";
import { Button } from "../../components/Button";
import { askConfirm } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { useRoom } from "../../lib/roomStore";
import { NextAction } from "./GameBar";
import styles from "./Loop.module.css";

function pickPrompts(n: number, from: readonly Prompt[] = PROMPTS): Prompt[] {
  return [...from].sort(() => Math.random() - 0.5).slice(0, n);
}

type View = "menu" | "prompt" | "drawing" | "wrap";

/**
 * Host tools: flow only. Nothing here shows anything the other players can't
 * see (no mapping, no ballots, no private chats).
 *
 * A short menu (ADR 0008 §8): the next step on top, then one row each for prompts,
 * drawing rounds and wrapping up early, each opening its own view in the same dialog.
 */
export function HostPanel({ onClose }: { onClose: () => void }) {
  const room = useRoom((s) => s.room);
  const send = useRoom((s) => s.send);
  const [view, setView] = useState<View>("menu");
  const game = room?.game;
  if (!room || !game) return null;
  const chatting = game.stage === "chat";
  const minigame = game.minigame;
  // Sub-views only make sense while chatting; if the stage moves on, fall back to the menu.
  const current: View = chatting ? view : "menu";
  const back = () => setView("menu");

  return (
    <Modal title="Host tools" onClose={onClose} wide>
      {current === "menu" && (
        <>
          <p className={styles.panelHint}>
            You run the flow, not the secrets: you see exactly what everyone else sees.
          </p>
          <section className={styles.panelSection}>
            <h3 className={styles.panelHeading}>Next step</h3>
            <NextAction game={game} />
          </section>
          {chatting && (
            <ul className={styles.menu} aria-label="More host tools">
              <MenuRow
                title="Send a prompt"
                hint="A question or announcement in General."
                onClick={() => setView("prompt")}
              />
              {minigame ? (
                <li className={styles.menuStatus} data-testid="host-drawing">
                  <span className={styles.menuText}>
                    <span className={styles.menuTitle}>Drawing round</span>
                    <span className={styles.menuHint}>
                      {minigame.prompt} · {minigame.doneCount} of {minigame.eligibleCount} sent
                    </span>
                  </span>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      send({ type: "endMinigame" });
                      onClose();
                    }}
                  >
                    End drawing now
                  </Button>
                </li>
              ) : (
                <MenuRow
                  title="Start a drawing round"
                  hint="Everyone draws for a prompt."
                  onClick={() => setView("drawing")}
                />
              )}
              {!game.final && (
                <MenuRow
                  title="Wrap up early"
                  hint="Make this round the last one."
                  onClick={() => setView("wrap")}
                />
              )}
            </ul>
          )}
        </>
      )}
      {current === "prompt" && (
        <SubView title="Send a prompt to General" onBack={back}>
          <PromptSection onDone={onClose} />
        </SubView>
      )}
      {current === "drawing" && (
        <SubView title="Start a drawing round" onBack={back}>
          <DrawingSection onDone={onClose} />
        </SubView>
      )}
      {current === "wrap" && (
        <SubView title="Wrap up early" onBack={back}>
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
              if (ok) {
                send({ type: "endGame" });
                onClose();
              }
            }}
          >
            Make this the final round
          </Button>
        </SubView>
      )}
    </Modal>
  );
}

function MenuRow({ title, hint, onClick }: { title: string; hint: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className={styles.menuRow} onClick={onClick}>
        <span className={styles.menuText}>
          <span className={styles.menuTitle}>{title}</span>
          <span className={styles.menuHint}>{hint}</span>
        </span>
        <span className={styles.menuChevron} aria-hidden="true">
          ›
        </span>
      </button>
    </li>
  );
}

function SubView({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <section className={styles.subView} aria-label={title}>
      <div className={styles.subHeader}>
        <button type="button" className={styles.subBack} onClick={onBack} aria-label="Back to host tools">
          ‹
        </button>
        <h3 className={styles.panelHeading}>{title}</h3>
      </div>
      {children}
    </section>
  );
}

/** Library prompts (three at a time, shuffleable), a random one, or the host's own text. */
function PromptSection({ onDone }: { onDone: () => void }) {
  const send = useRoom((s) => s.send);
  const [suggestions, setSuggestions] = useState(() => pickPrompts(3));
  const [custom, setCustom] = useState("");

  function sendPrompt(msg: { promptId?: string; text?: string }) {
    send({ type: "sendPrompt", ...msg });
    onDone();
  }

  return (
    <>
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
    </>
  );
}

/** Start a drawing round: prompt and time (ADR 0007 §6). Ending one is on the menu. */
function DrawingSection({ onDone }: { onDone: () => void }) {
  const room = useRoom((s) => s.room);
  const send = useRoom((s) => s.send);
  const [suggestions, setSuggestions] = useState(() => pickPrompts(3, DRAWING_PROMPTS));
  const [custom, setCustom] = useState("");
  const [seconds, setSeconds] = useState<number>(room?.settings.drawingSeconds ?? 90);

  function start(msg: { promptId?: string; text?: string }) {
    send({ type: "startDrawing", seconds, ...msg });
    onDone();
  }

  return (
    <div className={styles.subBody} data-testid="host-drawing">
      <p className={styles.panelHint}>
        Everyone draws for the prompt. The drawings go up in General together, each under its persona.
      </p>
      <div className={styles.secondsChoice}>
        {DRAWING_OPTIONS.seconds.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={seconds === s}
            className={`${styles.tab} ${seconds === s ? styles.tabActive : ""}`}
            onClick={() => setSeconds(s)}
          >
            {s} s
          </button>
        ))}
      </div>
      <ul className={styles.promptList}>
        {suggestions.map((p) => (
          <li key={p.id} className={styles.promptItem}>
            <span>{p.text}</span>
            <Button variant="secondary" onClick={() => start({ promptId: p.id })}>
              Start
            </Button>
          </li>
        ))}
      </ul>
      <div className={styles.panelRow}>
        <Button variant="ghost" onClick={() => setSuggestions(pickPrompts(3, DRAWING_PROMPTS))}>
          Shuffle
        </Button>
        <Button variant="ghost" onClick={() => start({})}>
          Start a random one
        </Button>
      </div>
      <form
        className={styles.customPrompt}
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) start({ text: custom.trim() });
        }}
      >
        <textarea
          className={styles.customInput}
          value={custom}
          maxLength={LIMITS.promptMaxLength}
          rows={2}
          placeholder="Or write your own drawing prompt…"
          aria-label="Custom drawing prompt"
          onChange={(e) => setCustom(e.target.value)}
        />
        <Button type="submit" disabled={!custom.trim()}>
          Start
        </Button>
      </form>
    </div>
  );
}
