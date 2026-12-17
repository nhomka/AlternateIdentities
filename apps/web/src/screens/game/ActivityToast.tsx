import type { PublicPersona } from "@ai/shared";
import { useEffect } from "react";
import { useRoom } from "../../lib/roomStore";
import styles from "./ActivityToast.module.css";
import { channelTitle } from "./model";

const VISIBLE_MS = 4000;

/**
 * On phones the chat list is hidden while a chat is open, so its unread badges can't be seen.
 * This toast says that someone wrote in another chat, or started a private chat with you
 * (ADR 0008 §2). It floats over the top of the messages (nothing moves) and never takes focus,
 * so the keyboard stays open while you type.
 */
export function ActivityToast({ personas }: { personas: Map<string, PublicPersona> }) {
  const activity = useRoom((s) => s.activity);
  const channels = useRoom((s) => s.channels);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const activeChannelId = useRoom((s) => s.activeChannelId);
  const setActiveChannel = useRoom((s) => s.setActiveChannel);
  const dismiss = useRoom((s) => s.dismissActivity);

  useEffect(() => {
    if (!activity) return;
    const t = setTimeout(dismiss, VISIBLE_MS);
    return () => clearTimeout(t);
  }, [activity, dismiss]);

  const channel = activity && channels.find((c) => c.id === activity.channelId);
  if (!activity || !channel || channel.id === activeChannelId) return null;
  const title = channelTitle(channel, personas, selfPersonaId);
  const where = channel.kind === "general" ? "General chat" : `Private · ${title}`;

  return (
    <div className={styles.toast} role="status" data-testid="activity-toast">
      <span className={styles.text}>
        {activity.kind === "newChat" ? (
          <>
            New private chat with <strong>{title}</strong>
          </>
        ) : (
          <>
            New message in <strong>{where}</strong>
          </>
        )}
      </span>
      <button
        type="button"
        className={styles.open}
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()} // keep focus (and the keyboard) where it is
        onClick={() => setActiveChannel(channel.id)}
      >
        Open
      </button>
      <button
        type="button"
        className={styles.close}
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={dismiss}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}
