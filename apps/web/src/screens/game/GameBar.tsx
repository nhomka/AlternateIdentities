import type { GameStatus } from "@ai/shared";
import { Button } from "../../components/Button";
import { askConfirm } from "../../components/ConfirmDialog";
import { useRoom } from "../../lib/roomStore";
import styles from "./Loop.module.css";
import { formatCountdown, useNow } from "./useNow";

const STAGE_LABEL = { chat: "Chatting", voting: "Voting", results: "Results" } as const;

/** A running drawing round, for everyone: the prompt, time left, a count, and the way back to the pad. */
export function DrawingLine({ onOpenPad }: { onOpenPad: () => void }) {
  const minigame = useRoom((s) => (s.room?.phase === "playing" ? s.room.game?.minigame : null));
  const mine = useRoom((s) => s.myDrawingUrl);
  const now = useNow(!!minigame);
  if (!minigame) return null;
  const left = minigame.endsAt - now;
  return (
    <div className={styles.drawingLine} data-testid="drawing-line">
      <span className={styles.drawingLabel}>Drawing</span>
      <span className={styles.drawingPrompt}>{minigame.prompt}</span>
      <span className={styles.drawingMeta} data-testid="drawing-count">
        {left > 0 ? formatCountdown(left) : "Collecting…"} · {minigame.doneCount} of {minigame.eligibleCount}{" "}
        sent
      </span>
      {left > 0 && (
        <Button variant={mine ? "secondary" : "primary"} onClick={onOpenPad}>
          {mine ? "Edit drawing" : "Open pad"}
        </Button>
      )}
    </div>
  );
}

/** The game's progress for everyone, plus the host's next action. */
export function GameBar({ isHost, onHostTools }: { isHost: boolean; onHostTools: () => void }) {
  const room = useRoom((s) => s.room);
  const game = room?.game;
  const deadline =
    game?.stage === "chat"
      ? game.roundEndsAt
      : game?.stage === "voting"
        ? game.voteEndsAt
        : (game?.advanceAt ?? null);
  const now = useNow(deadline != null || game?.nextDrawingAt != null);
  if (!room || !game) return null;
  const finished = room.phase === "finished";

  return (
    <div className={styles.bar} data-testid="game-bar">
      <div className={styles.barStatus}>
        <span className={styles.barRound}>
          {finished ? "Game over" : game.final ? "Final round" : `Round ${game.round} of ${game.totalRounds}`}
        </span>
        {!finished && (
          <span className={`${styles.stage} ${styles[`stage_${game.stage}`]}`} data-testid="stage">
            {STAGE_LABEL[game.stage]}
          </span>
        )}
        {!finished && game.stage === "voting" && (
          <span className={styles.barDim} data-testid="vote-count">
            {game.votedCount} of {game.eligibleCount} voted
          </span>
        )}
        {!finished && game.stage === "chat" && game.nextDrawingAt != null && !game.minigame && (
          <span className={styles.barDim} data-testid="next-drawing">
            Drawing round in {formatCountdown(game.nextDrawingAt - now)}
          </span>
        )}
        {!finished && deadline != null && (
          <span className={styles.countdown} role="timer" aria-label="Time left" data-testid="countdown">
            {game.stage === "results" ? (game.final ? "Reveal in " : "Next round in ") : ""}
            {formatCountdown(deadline - now)}
          </span>
        )}
      </div>
      {isHost && !finished && (
        <div className={styles.barActions}>
          <NextAction game={game} compact />
          <Button variant="secondary" onClick={onHostTools}>
            Host tools
          </Button>
        </div>
      )}
    </div>
  );
}

/** The one button that moves the game on from the current stage (host only). */
export function NextAction({ game, compact = false }: { game: GameStatus; compact?: boolean }) {
  const send = useRoom((s) => s.send);
  const size = compact ? "md" : "lg";
  if (game.stage === "chat") {
    if (game.minigame) {
      // The vote waits for the drawing round (the round timer would end it first anyway).
      return (
        <Button size={size} variant="secondary" onClick={() => send({ type: "endMinigame" })}>
          End drawing now
        </Button>
      );
    }
    return (
      <Button
        size={size}
        onClick={async () => {
          const ok =
            game.nextDrawingAt == null ||
            (await askConfirm({
              title: "Skip the drawing round?",
              message: "This round's drawing hasn't happened yet. Skip it and start the vote?",
              confirmLabel: "Start the vote",
            }));
          if (ok) send({ type: "startVote" });
        }}
      >
        {game.final ? "Start the final vote" : "Start the vote"}
      </Button>
    );
  }
  if (game.stage === "voting") {
    // The vote runs by itself (timer, or everyone submitting): ending it early is a quiet option (#28).
    const waiting = game.eligibleCount - game.votedCount;
    return (
      <Button
        size={size}
        variant="ghost"
        onClick={async () => {
          const ok =
            waiting === 0 ||
            (await askConfirm({
              title: "End the vote early",
              message: `${waiting} ${waiting === 1 ? "player hasn't" : "players haven't"} submitted yet. End the vote now? Any picks they've made still count.`,
              confirmLabel: "End vote",
            }));
          if (ok) send({ type: "closeVote" });
        }}
      >
        End vote early
      </Button>
    );
  }
  // Results: the game moves on by itself shortly (ADR 0004 §4); the host may skip ahead.
  return game.final ? (
    <Button size={size} onClick={() => send({ type: "reveal" })}>
      Reveal now
    </Button>
  ) : (
    <Button size={size} onClick={() => send({ type: "nextRound" })}>
      Start round {game.round + 1} now
    </Button>
  );
}
