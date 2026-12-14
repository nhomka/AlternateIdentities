import type { PersonaFields } from "@ai/shared";
import type { ReactNode } from "react";
import { Avatar } from "./Avatar";
import styles from "./ProfileCard.module.css";

interface Props {
  persona: PersonaFields;
  avatarUrl: string | null;
  /** Stable seed for the avatar initials. */
  seed: string;
  /** Shown under the name, e.g. "Removed: was Ben". */
  badge?: ReactNode;
  compact?: boolean;
}

/**
 * The persona profile card: a photo on the persona's color, then the big name
 * and labeled free-text fields. Empty fields are shown as a dash so the card's
 * shape stays the same for everyone.
 */
export function ProfileCard({ persona, avatarUrl, seed, badge, compact = false }: Props) {
  const name = persona.name || "Your persona";
  return (
    <article className={`${styles.card} ${compact ? styles.compact : ""}`} data-testid="profile-card">
      <div className={styles.photo} style={{ background: persona.color }}>
        <Avatar
          name={name}
          url={avatarUrl}
          seed={seed}
          color={persona.color}
          shape="rounded"
          size={compact ? 120 : 168}
        />
      </div>
      <div className={styles.body}>
        <h2 className={styles.name}>{name}</h2>
        {badge && <div className={styles.badge}>{badge}</div>}
        <div className={styles.row}>
          <Field label="Pronouns" value={persona.pronouns} />
          <Field label="Age" value={persona.age} />
        </div>
        <Field label="Profession" value={persona.profession} />
        <Field label="Location" value={persona.location} />
        <Field label="Bio" value={persona.bio} multiline />
      </div>
    </article>
  );
}

function Field({ label, value, multiline = false }: { label: string; value: string; multiline?: boolean }) {
  return (
    <div className={styles.field}>
      <span className={styles.label}>{label}</span>
      <span className={`${styles.value} ${multiline ? styles.multiline : ""} ${value ? "" : styles.empty}`}>
        {value || "—"}
      </span>
    </div>
  );
}
