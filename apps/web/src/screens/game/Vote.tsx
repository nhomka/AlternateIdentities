import type { Ballot, PublicPersona } from "@ai/shared";
import { useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { useRoom } from "../../lib/roomStore";
import styles from "./Loop.module.css";

/**
 * The ballot: one persona at a time ("who is playing X?"), then a review of
 * all picks. One player per persona. Editable until the vote closes; the
 * server keeps it secret until the reveal. Each pick is saved on the server as
 * you go, so it counts even if time runs out before you submit (ADR 0005).
 */
export function Vote({ onViewChat }: { onViewChat: () => void }) {
  const room = useRoom((s) => s.room);
  const selfId = useRoom((s) => s.selfId);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const myVote = useRoom((s) => s.myVote);
  const send = useRoom((s) => s.send);
  const [draft, setDraft] = useState<Ballot>(() => ({ ...(myVote?.guesses ?? {}) }));
  const targets = room?.personas.filter((p) => !p.removed && p.id !== selfPersonaId) ?? [];
  const [step, setStep] = useState(() => {
    if (myVote?.submitted) return targets.length;
    const open = targets.findIndex((t) => !myVote?.guesses[t.id]);
    return open === -1 ? targets.length : open;
  });
  const game = room?.game;
  if (!room || !game) return null;

  const candidates = room.players.filter((p) => !p.removed && p.id !== selfId);
  const playerById = new Map(room.players.map((p) => [p.id, p]));
  const personaByPlayer = new Map(Object.entries(draft).map(([persona, player]) => [player, persona]));
  // Only picks that are still valid (someone may have been removed since).
  const ballot: Ballot = {};
  for (const t of targets) {
    const player = draft[t.id];
    if (player && candidates.some((c) => c.id === player)) ballot[t.id] = player;
  }
  const complete = targets.every((t) => ballot[t.id]);
  const submitted = myVote?.submitted === true;
  const changed = !submitted || targets.some((t) => myVote.guesses[t.id] !== ballot[t.id]);
  const reviewing = step >= targets.length;
  const target = targets[step];

  function pick(personaId: string, playerId: string) {
    const next: Ballot = {};
    for (const [k, v] of Object.entries(draft)) if (v !== playerId) next[k] = v; // one persona per player
    next[personaId] = playerId;
    setDraft(next);
    // Save the picks on the server (still-valid ones only): they count if time runs out.
    const valid: Ballot = {};
    for (const t of targets) {
      const p = next[t.id];
      if (p && candidates.some((c) => c.id === p)) valid[t.id] = p;
    }
    send({ type: "savePicks", guesses: valid });
    const nextOpen = targets.findIndex((t, i) => i > step && !next[t.id]);
    const anyOpen = targets.findIndex((t) => !next[t.id]);
    setStep(nextOpen !== -1 ? nextOpen : anyOpen !== -1 ? anyOpen : targets.length);
  }

  return (
    <div className={styles.scroll}>
      <section className={styles.vote} aria-label="Vote">
        <header className={styles.voteHeader}>
          <div>
            <p className={styles.kicker}>
              {game.final ? "Final vote · counts double" : `Round ${game.round} vote`}
            </p>
            <h1 className={styles.voteTitle}>Who's behind each persona?</h1>
          </div>
          <Button variant="ghost" onClick={onViewChat}>
            View chats
          </Button>
        </header>

        <ol className={styles.rail} aria-label="Personas to vote on">
          {targets.map((t, i) => (
            <li key={t.id}>
              <button
                type="button"
                className={`${styles.railItem} ${i === step ? styles.railCurrent : ""} ${draft[t.id] ? styles.railDone : ""}`}
                onClick={() => setStep(i)}
                aria-label={`${t.name}${draft[t.id] ? `: ${playerById.get(draft[t.id] as string)?.name}` : ""}`}
                aria-current={i === step ? "step" : undefined}
              >
                <Avatar name={t.name} url={t.avatarUrl} seed={t.id} color={t.color} size={40} />
                {draft[t.id] && (
                  <span className={styles.railCheck} aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className={`${styles.railReview} ${reviewing ? styles.railCurrent : ""}`}
              onClick={() => setStep(targets.length)}
            >
              Review
            </button>
          </li>
        </ol>

        {!reviewing && target ? (
          <div className={styles.voteStep} data-testid="vote-step">
            <PersonaHeadline persona={target} />
            <p className={styles.voteQuestion}>
              Who is playing <strong>{target.name}</strong>?
            </p>
            <ul className={styles.candidates}>
              {candidates.map((p) => {
                const takenBy = personaByPlayer.get(p.id);
                const selected = draft[target.id] === p.id;
                const other =
                  takenBy && takenBy !== target.id ? targets.find((t) => t.id === takenBy) : undefined;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={`${styles.candidate} ${selected ? styles.candidateSelected : ""}`}
                      aria-pressed={selected}
                      onClick={() => pick(target.id, p.id)}
                      data-testid="candidate"
                    >
                      <Avatar name={p.name} url={p.avatarUrl} seed={p.id} size={40} />
                      <span className={styles.candidateName}>{p.name}</span>
                      {other && <span className={styles.candidateNote}>now on {other.name}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className={styles.voteStep} data-testid="vote-review">
            <ul className={styles.review}>
              {targets.map((t, i) => {
                const player = draft[t.id] ? playerById.get(draft[t.id] as string) : undefined;
                return (
                  <li key={t.id}>
                    <button type="button" className={styles.reviewItem} onClick={() => setStep(i)}>
                      <Avatar name={t.name} url={t.avatarUrl} seed={t.id} color={t.color} size={44} />
                      <span className={styles.reviewText}>
                        <span className={styles.reviewPersona}>{t.name}</span>
                        <span className={player ? styles.reviewPlayer : styles.reviewMissing}>
                          {player ? `is ${player.name}` : "Not picked yet"}
                        </span>
                      </span>
                      <span className={styles.reviewEdit}>Change</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className={styles.voteFooter}>
              <p className={styles.voteStatus} role="status" data-testid="vote-status">
                {submitted && !changed
                  ? "Your vote is in. You can change it until the vote closes."
                  : complete
                    ? "Ready when you are. Your picks are saved and count even if time runs out."
                    : "Pick a player for every persona. Your picks so far are saved and count if time runs out."}
              </p>
              <Button
                size="lg"
                disabled={!complete || !changed}
                onClick={() => send({ type: "submitVote", guesses: ballot })}
              >
                {submitted ? "Update vote" : "Submit vote"}
              </Button>
            </div>
          </div>
        )}
        <p className={styles.voteProgress}>
          {game.votedCount} of {game.eligibleCount} players have voted
        </p>
      </section>
    </div>
  );
}

function PersonaHeadline({ persona }: { persona: PublicPersona }) {
  const facts = [persona.pronouns, persona.age, persona.profession, persona.location].filter(Boolean);
  return (
    <div className={styles.headline}>
      <Avatar name={persona.name} url={persona.avatarUrl} seed={persona.id} color={persona.color} size={96} />
      <div className={styles.headlineText}>
        <h2 className={styles.headlineName}>{persona.name}</h2>
        {facts.length > 0 && <p className={styles.headlineFacts}>{facts.join(" · ")}</p>}
        {persona.bio && <p className={styles.headlineBio}>{persona.bio}</p>}
      </div>
    </div>
  );
}
