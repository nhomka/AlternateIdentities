import type { PublicPlayer } from "@ai/shared";
import type { ReactNode } from "react";
import { Avatar } from "./Avatar";
import styles from "./PlayerPill.module.css";

interface Props {
  player: PublicPlayer;
  isSelf: boolean;
  action?: ReactNode;
  /** Extra line under the name (e.g. who a removed player was playing). */
  note?: ReactNode;
}

/** A roster entry styled after the show's chat sidebar: round avatar + bold condensed name. */
export function PlayerPill({ player, isSelf, action, note }: Props) {
  // `connected` is only sent in the lobby; afterwards presence is secret, so absent ≠ away.
  const away = player.connected === false;
  return (
    <li
      className={`${styles.pill} ${away || player.removed ? styles.offline : ""}`}
      data-testid="player-pill"
    >
      <Avatar
        name={player.name}
        url={player.avatarUrl}
        seed={player.id}
        size={44}
        dim={away || player.removed}
      />
      <span className={styles.text}>
        <span className={styles.name}>{player.name}</span>
        {note && <span className={styles.note}>{note}</span>}
      </span>
      {isSelf && <span className={styles.tag}>You</span>}
      {player.isHost && <span className={`${styles.tag} ${styles.host}`}>Host</span>}
      {away && <span className={styles.tag}>Away</span>}
      {player.removed && <span className={styles.tag}>Removed</span>}
      {player.ready !== undefined && (
        <span
          className={`${styles.tag} ${player.ready ? styles.ready : ""}`}
          data-testid={player.ready ? "ready" : "not-ready"}
        >
          {player.ready ? "✓ Ready" : "Creating…"}
        </span>
      )}
      {action && <span className={styles.action}>{action}</span>}
    </li>
  );
}
