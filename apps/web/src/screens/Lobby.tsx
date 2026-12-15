import { LIMITS } from "@ai/shared";
import { useState } from "react";
import { Button } from "../components/Button";
import { askConfirm } from "../components/ConfirmDialog";
import { HostSettings } from "../components/HostSettings";
import { PlayerPill } from "../components/PlayerPill";
import { useRoom, useSelf } from "../lib/roomStore";
import { navigate } from "../lib/router";
import styles from "./Lobby.module.css";
import { ProfileForm } from "./ProfileForm";

export function Lobby() {
  const room = useRoom((s) => s.room);
  const selfId = useRoom((s) => s.selfId);
  const send = useRoom((s) => s.send);
  const markLeft = useRoom((s) => s.markLeft);
  const self = useSelf();
  const avatarUploadFailed = useRoom((s) => s.avatarUploadFailed);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!room || !self) return null;

  if (editing) {
    return (
      <div className={styles.editWrap}>
        <ProfileForm mode="edit" onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
      </div>
    );
  }

  const isHost = self.isHost;
  const link = `${location.origin}/r/${room.code}`;
  const enough = room.players.length >= LIMITS.minPlayers;

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Join my Alternate Identities room", url: link });
        return;
      } catch {
        // cancelled or unsupported: fall back to copying
      }
    }
    await navigator.clipboard?.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function leave() {
    const ok = await askConfirm({
      title: "Leave room",
      message: "Leave this room? You'll need the code to come back.",
      confirmLabel: "Leave",
    });
    if (!ok) return;
    send({ type: "leave" });
    markLeft();
    navigate("/");
  }

  async function startGame() {
    const ok = await askConfirm({
      title: "Start the game",
      message: "Start the game? New players won't be able to join.",
      confirmLabel: "Start game",
    });
    if (ok) send({ type: "startGame" });
  }

  async function kick(playerId: string, name: string) {
    const ok = await askConfirm({
      title: "Remove player",
      message: `Remove ${name} from the room? They won't be able to rejoin.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) send({ type: "kick", playerId });
  }

  return (
    <div className={styles.layout}>
      <aside className={styles.roster}>
        <h2 className={styles.sectionLabel}>
          Players{" "}
          <span className={styles.count}>
            {room.players.length}/{LIMITS.maxPlayers}
          </span>
        </h2>
        <ul className={styles.list}>
          {room.players.map((p) => (
            <PlayerPill
              key={p.id}
              player={p}
              isSelf={p.id === selfId}
              action={
                isHost && p.id !== selfId ? (
                  <button
                    type="button"
                    className={styles.kick}
                    onClick={() => kick(p.id, p.name)}
                    aria-label={`Remove ${p.name}`}
                  >
                    ✕
                  </button>
                ) : undefined
              }
            />
          ))}
        </ul>
        {avatarUploadFailed && (
          <p className={styles.warn} role="alert">
            Your photo didn't upload. Try again from "Edit my profile".
          </p>
        )}
        <div className={styles.selfActions}>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Edit my profile
          </Button>
          <Button variant="ghost" onClick={leave}>
            Leave room
          </Button>
        </div>
      </aside>

      <section className={styles.main}>
        <div className={styles.codeCard}>
          <p className={styles.sectionLabel}>Room code</p>
          <p className={styles.code} data-testid="room-code">
            {room.code}
          </p>
          <Button variant="secondary" onClick={share}>
            {copied ? "Link copied!" : "Share invite link"}
          </Button>
        </div>

        <div className={styles.info}>
          <h1 className={styles.headline}>Waiting for everyone…</h1>
          <p className={styles.dim}>
            Everyone joins as someone the others will recognize. When the game starts, each player secretly
            creates an alternate identity, and the guessing begins.
          </p>
        </div>

        {isHost ? (
          <div className={styles.hostPanel}>
            <p className={styles.sectionLabel}>Host controls</p>
            <HostSettings settings={room.settings} editable />
            <Button size="lg" disabled={!enough} onClick={startGame}>
              Start game
            </Button>
            <p className={styles.hint}>
              {enough
                ? "Everyone will create their secret persona next. New players can't join after this."
                : `Need at least ${LIMITS.minPlayers} players to start.`}
            </p>
          </div>
        ) : (
          <>
            <p className={styles.hint}>The host will start the game when everyone's here.</p>
            <div className={styles.hostPanel}>
              <p className={styles.sectionLabel}>Room settings</p>
              <HostSettings settings={room.settings} editable={false} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
