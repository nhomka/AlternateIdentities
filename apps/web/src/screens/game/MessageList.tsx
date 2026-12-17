import type { ChatMessage, HostTag, PublicPersona } from "@ai/shared";
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Avatar } from "../../components/Avatar";
import { bubbleStyle } from "../../lib/persona";
import type { PendingMessage } from "../../lib/roomStore";
import styles from "./Game.module.css";
import { formatTime } from "./model";

const GROUP_GAP_MS = 3 * 60 * 1000;

const HOST_LABEL: Record<HostTag, string> = {
  prompt: "Prompt",
  round: "Host",
  vote: "Vote",
  results: "Results",
  removed: "Host",
  end: "Game over",
  drawing: "Drawing",
};

interface Props {
  messages: ChatMessage[];
  pending: PendingMessage[];
  personas: Map<string, PublicPersona>;
  selfPersonaId: string | null;
  onOpenPersona: (personaId: string) => void;
  onRetry: (clientMsgId: string) => void;
  onDiscard: (clientMsgId: string) => void;
  /** What an empty chat says; it depends on whether you can post there (ADR 0008 §3). */
  emptyText: string;
}

/** Renders `#hashtags` in the accent color, as on the reference chat screens. */
function richText(text: string): ReactNode {
  const parts = text.split(/(#[\p{L}\p{N}_]+)/u);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one immutable string
      <span key={i} className={styles.hashtag}>
        {part}
      </span>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one immutable string
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function MessageList({
  messages,
  pending,
  personas,
  selfPersonaId,
  onOpenPersona,
  onRetry,
  onDiscard,
  emptyText,
}: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const count = messages.length + pending.length;
  const selfColor = selfPersonaId ? personas.get(selfPersonaId)?.color : undefined;

  // Follow new messages only if the reader is already at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stickToBottom.current && count >= 0) el.scrollTop = el.scrollHeight;
  }, [count]);

  // The list shrinks when a phone keyboard opens (ADR 0008 §1): keep the newest message in view.
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Images change height when they load: keep following if we were at the bottom.
  function followIfStuck() {
    const el = scroller.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }

  return (
    <div
      ref={scroller}
      className={styles.messages}
      data-testid="messages"
      onScroll={(e) => {
        const el = e.currentTarget;
        stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
    >
      {messages.length === 0 && pending.length === 0 && (
        <p className={styles.emptyChat} data-testid="empty-chat">
          {emptyText}
        </p>
      )}
      {messages.map((m, i) => {
        if ("host" in m.sender) {
          return (
            <div key={m.id} className={styles.hostMessage} data-testid="host-message" data-tag={m.tag}>
              <span className={styles.hostLabel}>{m.tag ? HOST_LABEL[m.tag] : "Host"}</span>
              <p className={styles.hostText}>{m.text}</p>
            </div>
          );
        }
        const personaId = m.sender.personaId;
        const prev = messages[i - 1];
        const grouped =
          prev !== undefined &&
          "personaId" in prev.sender &&
          prev.sender.personaId === personaId &&
          m.at - prev.at < GROUP_GAP_MS;
        const persona = personas.get(personaId);
        const mine = personaId === selfPersonaId;
        return (
          <div
            key={m.id}
            className={`${styles.row} ${mine ? styles.mine : ""} ${grouped ? styles.grouped : ""}`}
            data-testid="message"
          >
            {!mine && (
              <button
                type="button"
                className={styles.avatarButton}
                onClick={() => onOpenPersona(personaId)}
                aria-label={`View ${persona?.name ?? "persona"}'s profile`}
                tabIndex={grouped ? -1 : 0}
              >
                {!grouped && (
                  <Avatar
                    name={persona?.name ?? "?"}
                    url={persona?.avatarUrl ?? null}
                    seed={personaId}
                    color={persona?.color}
                    size={40}
                  />
                )}
              </button>
            )}
            <div className={styles.bubble} style={bubbleStyle(persona?.color)}>
              {!grouped && (
                <div className={styles.meta}>
                  {!mine && <span className={styles.sender}>{persona?.name ?? "Unknown"}</span>}
                  <time className={styles.time}>{formatTime(m.at)}</time>
                </div>
              )}
              {m.kind === "image" && m.imageUrl ? (
                <a href={m.imageUrl} target="_blank" rel="noreferrer" className={styles.imageLink}>
                  <img
                    src={m.imageUrl}
                    alt="Shared by a persona"
                    className={styles.image}
                    loading="lazy"
                    onLoad={followIfStuck}
                  />
                </a>
              ) : (
                <p
                  className={`${styles.text} ${m.auto ? styles.autoText : ""}`}
                  data-auto={m.auto || undefined}
                >
                  {m.auto ? m.text : richText(m.text ?? "")}
                </p>
              )}
            </div>
          </div>
        );
      })}
      {pending.map((p) => (
        <div key={p.clientMsgId} className={`${styles.row} ${styles.mine} ${styles.pending}`}>
          <div className={styles.bubble} style={bubbleStyle(selfColor)}>
            <p className={styles.text}>{richText(p.text)}</p>
            {p.failed && (
              <div className={styles.failed} role="alert">
                Not sent ·{" "}
                <button type="button" onClick={() => onRetry(p.clientMsgId)}>
                  Retry
                </button>{" "}
                ·{" "}
                <button type="button" onClick={() => onDiscard(p.clientMsgId)}>
                  Discard
                </button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
