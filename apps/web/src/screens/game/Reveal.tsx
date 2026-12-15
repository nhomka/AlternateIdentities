import { type PublicPersona, type PublicPlayer, type RevealData, SCORING } from "@ai/shared";
import { type CSSProperties, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { askConfirm } from "../../components/ConfirmDialog";
import { formatSerial, personaSerial } from "../../lib/persona";
import { useRoom } from "../../lib/roomStore";
import { navigate } from "../../lib/router";
import styles from "./Loop.module.css";

/**
 * The end: flip each persona to see who was behind it and who guessed right,
 * then the scores and every ballot, round by round.
 */
export function Reveal({ onViewChat }: { onViewChat: () => void }) {
  const room = useRoom((s) => s.room);
  const reveal = useRoom((s) => s.reveal);
  const selfId = useRoom((s) => s.selfId);
  const flippedIds = useRoom((s) => s.revealFlipped);
  const flipReveal = useRoom((s) => s.flipReveal);
  const flipped = new Set(flippedIds);
  if (!room || !reveal) return <p className={styles.revealWaiting}>Revealing…</p>;

  const players = new Map(room.players.map((p) => [p.id, p]));
  const personas = new Map(room.personas.map((p) => [p.id, p]));
  const owner = new Map(reveal.mapping.map((m) => [m.personaId, m.playerId]));
  const last = reveal.rounds.at(-1);
  // Personas still in the game first (alphabetical, as published), removed ones after.
  const order = [...room.personas].sort((a, b) => Number(a.removed) - Number(b.removed));
  const allFlipped = order.every((p) => flipped.has(p.id));

  return (
    <div className={styles.scroll}>
      <section className={styles.reveal} aria-label="The reveal">
        <header className={styles.voteHeader}>
          <div>
            <p className={styles.kicker}>The reveal</p>
            <h1 className={styles.voteTitle}>And whomst was behind it all…</h1>
          </div>
          <div className={styles.panelRow}>
            {!allFlipped && (
              <Button variant="secondary" onClick={() => flipReveal(order.map((p) => p.id))}>
                Reveal all
              </Button>
            )}
            <Button variant="ghost" onClick={onViewChat}>
              View chats
            </Button>
            {/* Only navigates: the room stays readable from its link until it expires. */}
            <Button
              variant="ghost"
              onClick={async () => {
                // Don't let anyone leave without seeing the scores by accident (#33).
                const ok =
                  allFlipped ||
                  (await askConfirm({
                    title: "Leave the reveal",
                    message:
                      "You haven't seen the scores yet, and you won't be able to come back to them. Go home anyway?",
                    confirmLabel: "Go home",
                    cancelLabel: "Stay",
                  }));
                if (ok) navigate("/");
              }}
            >
              Back to home
            </Button>
          </div>
        </header>

        <ul className={styles.flipGrid}>
          {order.map((p) => {
            const player = players.get(owner.get(p.id) ?? "");
            const guessers = last
              ? Object.entries(last.ballots)
                  .filter(([, ballot]) => ballot[p.id] === player?.id)
                  .map(([voter]) => players.get(voter)?.name ?? "?")
              : [];
            const isFlipped = flipped.has(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={`${styles.flip} ${isFlipped ? styles.flipped : ""}`}
                  style={{ "--persona": p.color } as CSSProperties}
                  onClick={() => flipReveal([p.id])}
                  aria-label={isFlipped ? `${p.name} was ${player?.name}` : `Reveal ${p.name}`}
                  data-testid="flip-card"
                >
                  <span className={styles.flipInner}>
                    <span className={styles.flipFront}>
                      <span className={styles.flipSerial}>
                        {formatSerial(personaSerial(room.personas, p.id))}
                      </span>
                      <Avatar name={p.name} url={p.avatarUrl} seed={p.id} color={p.color} size={88} />
                      <span className={styles.flipName}>{p.name}</span>
                      <span className={styles.flipHint}>
                        Tap to reveal{" "}
                        <span className={styles.flipQ} aria-hidden="true">
                          ?
                        </span>
                      </span>
                    </span>
                    <span className={styles.flipBack} aria-hidden={!isFlipped}>
                      <span className={styles.flipSmall}>{p.name} was</span>
                      {player && (
                        <Avatar name={player.name} url={player.avatarUrl} seed={player.id} size={72} />
                      )}
                      <span className={styles.flipName} data-testid="flip-player">
                        {player?.name ?? "?"}
                      </span>
                      <span className={styles.flipSmall}>
                        {p.removed
                          ? "Removed during the game"
                          : guessers.length === 0
                            ? "Nobody guessed right"
                            : `Guessed by ${guessers.join(", ")}`}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {allFlipped ? (
          <>
            <Scoreboard reveal={reveal} players={players} selfId={selfId} />
            <History reveal={reveal} players={players} personas={personas} owner={owner} />
          </>
        ) : (
          <p className={styles.revealHint}>Flip every card to see the scores.</p>
        )}
      </section>
    </div>
  );
}

function Scoreboard({
  reveal,
  players,
  selfId,
}: {
  reveal: RevealData;
  players: Map<string, PublicPlayer>;
  selfId: string | null;
}) {
  return (
    <section className={styles.block} aria-label="Scores">
      <h2 className={styles.blockTitle}>Scores</h2>
      <p className={styles.panelHint}>
        {SCORING.correct} point per correct guess ({SCORING.finalCorrect} in the final vote), plus{" "}
        {SCORING.stealth} for each player who didn't identify you in the final vote.
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table} data-testid="scoreboard">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Player</th>
              {reveal.rounds.map((r) => (
                <th scope="col" key={r.round}>
                  {r.final ? "Final" : `R${r.round}`}
                </th>
              ))}
              <th scope="col">Stealth</th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {reveal.scores.map((s, i) => (
              <tr key={s.playerId} className={s.playerId === selfId ? styles.selfRow : ""}>
                <td>{i > 0 && reveal.scores[i - 1]?.total === s.total ? "" : i + 1}</td>
                <th scope="row">{players.get(s.playerId)?.name ?? "?"}</th>
                {s.perRound.map((n, r) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: one cell per round, fixed order
                  <td key={r}>{n}</td>
                ))}
                <td>{s.stealth}</td>
                <td className={styles.total}>{s.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function History({
  reveal,
  players,
  personas,
  owner,
}: {
  reveal: RevealData;
  players: Map<string, PublicPlayer>;
  personas: Map<string, PublicPersona>;
  owner: Map<string, string>;
}) {
  const [index, setIndex] = useState(reveal.rounds.length - 1);
  const round = reveal.rounds[index];
  if (!round) return null;
  const voters = round.eligibleVoterIds.filter((id) => players.has(id));
  // Columns: every persona someone could vote on in that round.
  const columnIds = [...new Set(Object.values(round.ballots).flatMap((b) => Object.keys(b)))];
  const columns = [...personas.values()].filter((p) => columnIds.includes(p.id));

  return (
    <section className={styles.block} aria-label="Every vote">
      <h2 className={styles.blockTitle}>Every vote</h2>
      <div className={styles.tabs} role="tablist">
        {reveal.rounds.map((r, i) => (
          <button
            key={r.round}
            type="button"
            role="tab"
            aria-selected={i === index}
            className={`${styles.tab} ${i === index ? styles.tabActive : ""}`}
            onClick={() => setIndex(i)}
          >
            {r.final ? "Final vote" : `Round ${r.round}`}
          </button>
        ))}
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.table} data-testid="history">
          <thead>
            <tr>
              <th scope="col">Voter</th>
              {columns.map((p) => (
                <th scope="col" key={p.id}>
                  {p.name}
                  <span className={styles.colSub}>was {players.get(owner.get(p.id) ?? "")?.name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {voters.map((v) => {
              const ballot = round.ballots[v];
              return (
                <tr key={v}>
                  <th scope="row">{players.get(v)?.name}</th>
                  {columns.map((p) => {
                    const guess = ballot?.[p.id];
                    const right = guess !== undefined && guess === owner.get(p.id);
                    return (
                      <td key={p.id} className={guess ? (right ? styles.right : styles.wrong) : styles.na}>
                        {!ballot
                          ? "didn't vote"
                          : guess
                            ? `${right ? "✓" : "✗"} ${players.get(guess)?.name ?? "?"}`
                            : "—"}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
