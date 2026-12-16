import { type PublicPersona, SAVED_PICKS_NOTE, type Takeover } from "@ai/shared";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { Modal } from "../../components/Modal";
import styles from "./Loop.module.css";

interface Props {
  takeover: Takeover;
  personas: Map<string, PublicPersona>;
  onClose: () => void;
  /** Drawing rounds: open the sketch pad. */
  onOpenPad: () => void;
}

/** A big announcement from the Host: the vote opened, or your results. Prompts and new rounds are banners. */
export function TakeoverCard({ takeover: t, personas, onClose, onOpenPad }: Props) {
  let kicker: string;
  let title: string;
  let body: React.ReactNode = null;
  let action = "Got it";
  let onAction = onClose;
  let secondary: string | null = null;

  switch (t.kind) {
    case "voteOpened":
      kicker = t.final ? "Final vote" : `Round ${t.round}`;
      title = t.final ? "Final vote!" : "Voting is open";
      body = (
        <p className={styles.cardHint}>
          {t.final
            ? "Lock in who's behind each persona. No turning back now! This vote counts double."
            : "Who's behind each persona? Chat is closed until the vote ends."}
        </p>
      );
      action = "Vote";
      break;
    case "results":
      kicker = t.final ? "Final vote results" : `Round ${t.round} results`;
      title = `You matched ${t.correct} of ${t.possible}`;
      body = (
        <>
          <p className={styles.cardLine} data-testid="result-line">
            {t.fromSavedPicks && `${SAVED_PICKS_NOTE} `}
            {t.line}
          </p>
          <p className={styles.cardHint}>
            Only you can see your score.
            {t.final ? " Revealing who was who in a moment…" : " The next round starts in a moment."}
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
    case "drawingStarted":
      kicker = "Drawing round";
      title = t.prompt;
      body = (
        <p className={styles.cardHint}>
          Only you see your drawing until time's up. Then they all go up in General at once. Chat stays open.
        </p>
      );
      action = "Start drawing";
      onAction = () => {
        onClose();
        onOpenPad();
      };
      secondary = "Not now";
      break;
    default:
      // Prompts, new rounds and the gallery are banners (Banner.tsx), never cards.
      return null;
  }

  return (
    <Modal title="From the Host" onClose={onClose}>
      <div className={styles.card} data-testid="takeover" data-kind={t.kind}>
        <p className={styles.kicker}>{kicker}</p>
        <h2 className={styles.cardTitle}>{title}</h2>
        {body}
        <div className={styles.cardActions}>
          {secondary && (
            <Button size="lg" variant="ghost" onClick={onClose}>
              {secondary}
            </Button>
          )}
          <Button size="lg" onClick={onAction}>
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
