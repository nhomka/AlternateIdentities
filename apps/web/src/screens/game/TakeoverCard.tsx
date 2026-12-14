import type { PublicPersona, Takeover } from "@ai/shared";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Modal } from "../../components/Modal";
import styles from "./Loop.module.css";

interface Props {
  takeover: Takeover;
  personas: Map<string, PublicPersona>;
  onClose: () => void;
}

/** A big announcement from the Host (prompt, vote open, your results, new round). The same text stays in chat. */
export function TakeoverCard({ takeover: t, personas, onClose }: Props) {
  let kicker: string;
  let title: string;
  let body: React.ReactNode = null;
  let action = "Got it";

  switch (t.kind) {
    case "prompt":
      kicker = `Prompt · Round ${t.round}`;
      title = t.text;
      body = <p className={styles.cardHint}>Answer in General, in character.</p>;
      break;
    case "voteOpened":
      kicker = t.final ? "Final vote" : `Round ${t.round}`;
      title = "Voting is open";
      body = (
        <p className={styles.cardHint}>
          Who's behind each persona? Chat is closed until the vote ends.
          {t.final ? " This vote counts double." : ""}
        </p>
      );
      action = "Vote";
      break;
    case "results":
      kicker = t.final ? "Final vote results" : `Round ${t.round} results`;
      title = `You matched ${t.correct} of ${t.possible}`;
      body = (
        <>
          <p className={styles.cardHint}>
            Only you can see your score.
            {t.final ? " The host can now reveal who was who." : " Chat is open again."}
          </p>
          {t.summary && (
            <ul className={styles.summary} aria-label="How many identified each persona">
              {t.summary.map((s) => {
                const p = personas.get(s.personaId);
                return (
                  <li key={s.personaId} className={styles.summaryItem}>
                    <Avatar
                      name={p?.name ?? "?"}
                      url={p?.avatarUrl ?? null}
                      seed={s.personaId}
                      color={p?.color}
                      size={32}
                    />
                    <span className={styles.summaryName}>{p?.name ?? "Unknown"}</span>
                    <span className={styles.summaryCount}>
                      identified by {s.identifiedBy} of {s.of}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      );
      break;
    case "roundStarted":
      kicker = t.final ? "Final round" : `Round ${t.round} of ${t.totalRounds}`;
      title = t.round === 1 ? "Let the chatting begin" : "Chat is open again";
      body = (
        <p className={styles.cardHint}>
          {t.final
            ? "This round ends with the final vote, worth double."
            : "Talk, scheme, and work out who's who."}
        </p>
      );
      break;
  }

  return (
    <Modal title="From the Host" onClose={onClose}>
      <div className={styles.card} data-testid="takeover" data-kind={t.kind}>
        <p className={styles.kicker}>{kicker}</p>
        <h2 className={styles.cardTitle}>{title}</h2>
        {body}
        <div className={styles.cardActions}>
          <Button size="lg" onClick={onClose}>
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
