import type { PersonaFields } from "@ai/shared";
import type { CSSProperties, ReactNode } from "react";
import { formatSerial } from "../lib/persona";
import { Avatar } from "./Avatar";
import styles from "./ProfileCard.module.css";

interface Props {
  persona: PersonaFields;
  avatarUrl: string | null;
  /** Stable seed for the avatar initials. */
  seed: string;
  /** Position in the name-sorted roster (`personaSerial`), or null before the roster is final. */
  serial: number | null;
  /** Shown under the name, e.g. "Removed: was Ben". */
  badge?: ReactNode;
  compact?: boolean;
}

/**
 * The persona as a trading card (ADR 0006 §5, calmed down in ADR 0008 §4): a thin frame in the
 * persona's color, the name and serial, the picture on a muted wash of that color, a 2×2 grid of facts, and the bio as italic flavor text. Empty fields
 * are left out.
 */
export function ProfileCard({ persona, avatarUrl, seed, serial, badge, compact = false }: Props) {
  const name = persona.name || "Your persona";
  const facts = [
    { label: "Pronouns", value: persona.pronouns },
    { label: "Age", value: persona.age },
    { label: "Job", value: persona.profession },
    { label: "From", value: persona.location },
  ].filter((f) => f.value.trim());
  return (
    <article
      className={`${styles.card} ${compact ? styles.compact : ""}`}
      style={{ "--persona": persona.color } as CSSProperties}
      data-testid="profile-card"
    >
      <div className={styles.inner}>
        <header className={styles.head}>
          <h2 className={styles.name}>{name}</h2>
          <span className={styles.serial} data-testid="card-serial">
            {formatSerial(serial)}
          </span>
        </header>
        {badge && <div className={styles.badge}>{badge}</div>}
        <div className={styles.art}>
          <Avatar
            name={name}
            url={avatarUrl}
            seed={seed}
            color={persona.color}
            shape="rounded"
            size={compact ? 128 : 160}
          />
        </div>
        {facts.length > 0 && (
          <dl className={styles.facts}>
            {facts.map((f) => (
              <div key={f.label} className={styles.fact}>
                <dt className={styles.label}>{f.label}</dt>
                <dd className={styles.value}>{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {persona.bio.trim() && <p className={styles.bio}>{persona.bio}</p>}
      </div>
    </article>
  );
}
