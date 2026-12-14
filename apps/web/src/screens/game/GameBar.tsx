import type { GameStatus } from "@ai/shared";
import { Button } from "../../components/Button";
import { useRoom } from "../../lib/roomStore";
import styles from "./Loop.module.css";
import { formatCountdown, useNow } from "./useNow";

const STAGE_LABEL = { chat: "Chatting", voting: "Voting", results: "Results" } as const;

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
  const now = useNow(deadline != null);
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
    return (
      <Button size={size} onClick={() => send({ type: "startVote" })}>
        {game.final ? "Start the final vote" : "Start the vote"}
      </Button>
    );
  }
  if (game.stage === "voting") {
    const waiting = game.eligibleCount - game.votedCount;
    return (
      <Button
        size={size}
        onClick={() => {
          const ok =
            waiting === 0 ||
            confirm(
              `${waiting} ${waiting === 1 ? "player hasn't" : "players haven't"} voted yet. Close the vote anyway?`,
            );
          if (ok) send({ type: "closeVote" });
        }}
      >
        Close the vote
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
