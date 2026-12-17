import { useEffect } from "react";
import { Button } from "../components/Button";
import { type EndReason, useRoom } from "../lib/roomStore";
import { navigate } from "../lib/router";
import { useVisualViewportHeight } from "../lib/useVisualViewportHeight";
import { Game } from "./game/Game";
import { Lobby } from "./Lobby";
import { ProfileForm } from "./ProfileForm";
import styles from "./RoomScreen.module.css";
import { Setup } from "./Setup";

const END_MESSAGES: Record<Exclude<EndReason, "left">, { title: string; body: string }> = {
  room_not_found: {
    title: "Room not found",
    body: "This room doesn't exist or has expired. Check the code with your host.",
  },
  kicked: { title: "You were removed", body: "The host removed you from this room." },
  banned: { title: "You can't rejoin", body: "The host removed you from this room." },
};

export function RoomScreen({ code }: { code: string }) {
  const connect = useRoom((s) => s.connect);
  const disconnect = useRoom((s) => s.disconnect);
  const status = useRoom((s) => s.status);
  const room = useRoom((s) => s.room);
  const selfId = useRoom((s) => s.selfId);
  const ended = useRoom((s) => s.ended);

  const full = (room?.phase === "playing" || room?.phase === "finished") && !!selfId && !ended;
  useVisualViewportHeight(full);

  useEffect(() => {
    connect(code);
    return () => disconnect();
  }, [code, connect, disconnect]);

  let body: React.ReactNode;
  if (ended && ended !== "left") {
    const m = END_MESSAGES[ended];
    body = (
      <div className={styles.center}>
        <h1 className={styles.title}>{m.title}</h1>
        <p className={styles.dim}>{m.body}</p>
        <Button onClick={() => navigate("/")}>Back to start</Button>
      </div>
    );
  } else if (!room) {
    body = <p className={`${styles.center} ${styles.dim}`}>Connecting…</p>;
  } else if (!selfId && room.phase !== "lobby") {
    body = (
      <div className={styles.center}>
        <h1 className={styles.title}>This game has started</h1>
        <p className={styles.dim}>New players can only join while the room is in the lobby.</p>
        <Button onClick={() => navigate("/")}>Back to start</Button>
      </div>
    );
  } else if (!selfId) {
    body = <ProfileForm mode="join" />;
  } else if (room.phase === "lobby") {
    body = <Lobby />;
  } else if (room.phase === "setup") {
    body = <Setup />;
  } else {
    body = <Game />;
  }

  return (
    <main className={`${styles.page} ${full ? styles.full : ""}`}>
      {status === "reconnecting" && !ended && (
        <div className={styles.banner} role="status">
          Connection lost. Reconnecting…
        </div>
      )}
      {body}
    </main>
  );
}
