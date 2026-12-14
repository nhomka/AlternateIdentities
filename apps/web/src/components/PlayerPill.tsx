import type { PublicPlayer } from "@ai/shared";
import type { ReactNode } from "react";
import { Avatar } from "./Avatar";
import styles from "./PlayerPill.module.css";

interface Props {
  player: PublicPlayer;
  isSelf: boolean;
  action?: ReactNode;
}

/** A roster entry styled after the show's chat sidebar: round avatar + bold condensed name. */
export function PlayerPill({ player, isSelf, action }: Props) {
  return (
    <li className={`${styles.pill} ${player.connected ? "" : styles.offline}`} data-testid="player-pill">
      <Avatar name={player.name} url={player.avatarUrl} seed={player.id} size={44} dim={!player.connected} />
      <span className={styles.name}>{player.name}</span>
      {isSelf && <span className={styles.tag}>You</span>}
      {player.isHost && <span className={`${styles.tag} ${styles.host}`}>Host</span>}
      {!player.connected && <span className={styles.tag}>Away</span>}
      {action && <span className={styles.action}>{action}</span>}
    </li>
  );
}
