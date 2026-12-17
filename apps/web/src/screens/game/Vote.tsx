import type { Ballot, PublicPersona, PublicPlayer } from "@ai/shared";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { formatSerial, personaSerial } from "../../lib/persona";
import { useRoom } from "../../lib/roomStore";
import styles from "./Vote.module.css";

/** How far a pointer moves before a press becomes a drag: a finger needs more than a mouse. */
const DRAG_SLOP = { touch: 10, other: 4 };

/** A press that may turn into a drag (ADR 0008 §5). */
interface Press {
  playerId: string;
  pointerId: number;
  touch: boolean;
  x: number;
  y: number;
}

/** A friend being dragged: where the lifted chip is, and which persona is under it. */
interface Drag {
  playerId: string;
  x: number;
  y: number;
  over: string | null;
}

/** The persona slot under a point, if any (slots carry `data-persona-id`). */
function personaAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-persona-id]");
  return el?.dataset.personaId ?? null;
}

/**
 * The ballot as one board (ADR 0006 §6): a tray of friends and a grid of personas. Hold a friend
 * (tap their chip, or drag it: pointer events, so touch works too, ADR 0008 §5), then pin them on a persona. One persona per friend: pinning someone
 * elsewhere moves them. The board is its own review; "Lock in my guesses" submits once every persona
 * has a pin. Each change is saved on the server as you go, so it counts even if time runs out before
 * you submit (ADR 0005). Editable until the vote closes; the server keeps it secret until the reveal.
 */
export function Vote({ onViewChat }: { onViewChat: () => void }) {
  const room = useRoom((s) => s.room);
  const selfId = useRoom((s) => s.selfId);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const myVote = useRoom((s) => s.myVote);
  const send = useRoom((s) => s.send);
  const [draft, setDraft] = useState<Ballot>(() => ({ ...(myVote?.guesses ?? {}) }));
  /** The friend you're holding, about to be pinned. */
  const [held, setHeld] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<Press | null>(null);
  /** A drag just ended: swallow the click the browser sends after it. */
  const dragged = useRef(false);
  const onDropRef = useRef<(personaId: string, playerId: string) => void>(() => {});

  // While a press is down, follow the pointer on the window (it leaves the chip as it moves).
  const dragRef = useRef<Drag | null>(null);
  useEffect(() => {
    const update = (d: Drag | null) => {
      dragRef.current = d;
      setDrag(d);
    };
    function move(e: PointerEvent) {
      const p = press.current;
      if (!p || e.pointerId !== p.pointerId) return;
      const over = personaAt(e.clientX, e.clientY);
      if (dragRef.current) {
        update({ ...dragRef.current, x: e.clientX, y: e.clientY, over });
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (Math.hypot(dx, dy) < (p.touch ? DRAG_SLOP.touch : DRAG_SLOP.other)) return;
      // The tray scrolls sideways on phones: a sideways swipe is a scroll, not a drag.
      if (p.touch && Math.abs(dx) > Math.abs(dy)) {
        press.current = null;
        return;
      }
      update({ playerId: p.playerId, x: e.clientX, y: e.clientY, over });
    }
    function up(e: PointerEvent) {
      const p = press.current;
      if (!p || e.pointerId !== p.pointerId) return;
      press.current = null;
      const d = dragRef.current;
      if (!d) return;
      update(null);
      // Swallow the click the browser sends right after a drag, but not a later tap.
      dragged.current = true;
      setTimeout(() => {
        dragged.current = false;
      }, 0);
      const over = personaAt(e.clientX, e.clientY);
      if (over) onDropRef.current(over, d.playerId);
    }
    function cancel(e: PointerEvent) {
      if (press.current?.pointerId !== e.pointerId) return;
      press.current = null;
      update(null);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, []);

  const game = room?.game;
  if (!room || !game) return null;

  const targets = room.personas.filter((p) => !p.removed && p.id !== selfPersonaId);
  const friends = room.players.filter((p) => !p.removed && p.id !== selfId);
  const friendById = new Map(friends.map((p) => [p.id, p]));
  // Only picks that are still valid (someone may have been removed since).
  const ballot: Ballot = {};
  for (const t of targets) {
    const player = draft[t.id];
    if (player && friendById.has(player)) ballot[t.id] = player;
  }
  const pinnedOn = new Map(Object.entries(ballot).map(([persona, player]) => [player, persona]));
  const pinnedCount = Object.keys(ballot).length;
  const complete = targets.every((t) => ballot[t.id]);
  const submitted = myVote?.submitted === true;
  const changed = !submitted || targets.some((t) => myVote.guesses[t.id] !== ballot[t.id]);
  const heldFriend = held ? friendById.get(held) : undefined;
  const personaName = (id: string) => targets.find((t) => t.id === id)?.name ?? "";

  /** Saves the still-valid picks locally and on the server (they count if time runs out). */
  function save(next: Ballot) {
    setDraft(next);
    const valid: Ballot = {};
    for (const t of targets) {
      const p = next[t.id];
      if (p && friendById.has(p)) valid[t.id] = p;
    }
    send({ type: "savePicks", guesses: valid });
  }

  function hold(playerId: string | null) {
    setHeld(playerId);
    const friend = playerId ? friendById.get(playerId) : undefined;
    setAnnouncement(friend ? `Holding ${friend.name}. Choose a persona.` : "");
  }

  function pin(personaId: string, playerId: string) {
    const next: Ballot = {};
    for (const [k, v] of Object.entries(draft)) if (v !== playerId) next[k] = v; // one persona per friend
    next[personaId] = playerId;
    save(next);
    setHeld(null);
    setAnnouncement(`${friendById.get(playerId)?.name} pinned on ${personaName(personaId)}.`);
  }

  /** Takes a pin off its persona: the friend goes back to the tray (not into your hand, ADR 0008 §9). */
  function unpin(personaId: string) {
    const playerId = ballot[personaId];
    if (!playerId) return;
    const next = { ...draft };
    delete next[personaId];
    save(next);
    setAnnouncement(`${friendById.get(playerId)?.name} taken off ${personaName(personaId)}.`);
  }

  function onSlot(personaId: string) {
    if (held) pin(personaId, held);
    else if (ballot[personaId]) unpin(personaId);
    else setAnnouncement("Choose a friend first.");
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape" && (held || drag)) {
      e.stopPropagation();
      press.current = null;
      dragRef.current = null;
      setDrag(null);
      hold(null);
      setAnnouncement("Let go.");
    }
  }

  // Dragging is a shortcut; tapping does everything too (and is what keyboards and screen readers use).
  onDropRef.current = (personaId, playerId) => {
    if (friendById.has(playerId)) pin(personaId, playerId);
  };
  /** A press on a friend's chip, or (with a mouse) on a placed pin, may become a drag. */
  function onPressStart(e: ReactPointerEvent, playerId: string) {
    if (e.button !== 0) return;
    press.current = {
      playerId,
      pointerId: e.pointerId,
      touch: e.pointerType === "touch",
      x: e.clientX,
      y: e.clientY,
    };
  }
  /** Runs a tap, unless it was the end of a drag. */
  function tap(fn: () => void) {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    fn();
  }
  const draggedFriend = drag ? friendById.get(drag.playerId) : undefined;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc lets go of a held friend from anywhere on the board
    <div className={styles.scroll} onKeyDown={onKeyDown}>
      <section className={styles.board} aria-label="Vote">
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>
              {game.final ? "Final vote · counts double" : `Round ${game.round} vote`}
            </p>
            <h1 className={styles.title}>
              {game.final ? "Whomst'd've thought it" : "Pin a friend on every persona"}
            </h1>
          </div>
          <div className={styles.headerSide}>
            <span className={styles.counter} data-testid="pin-count">
              {pinnedCount} of {targets.length} pinned
            </span>
            <Button variant="ghost" onClick={onViewChat}>
              View chats
            </Button>
          </div>
        </header>

        <ul className={styles.grid} aria-label="Personas">
          {targets.map((t) => (
            <PersonaSlot
              key={t.id}
              persona={t}
              serial={personaSerial(room.personas, t.id)}
              pinned={ballot[t.id] ? friendById.get(ballot[t.id] as string) : undefined}
              held={draggedFriend ?? heldFriend}
              over={drag?.over === t.id}
              onClick={() => tap(() => onSlot(t.id))}
              onPressStart={onPressStart}
            />
          ))}
        </ul>

        <div className={styles.footer}>
          <p className={styles.status} role="status" data-testid="vote-status">
            {submitted && !changed
              ? "Your guesses are locked in. You can change them until the vote closes."
              : complete
                ? "Ready when you are. Your pins are saved and count even if time runs out."
                : "Pin a friend on every persona. Your pins so far are saved and count if time runs out."}
          </p>
          <Button
            size="lg"
            disabled={!complete || !changed}
            onClick={() => send({ type: "submitVote", guesses: ballot })}
          >
            {submitted ? "Update my guesses" : "Lock in my guesses"}
          </Button>
        </div>
        <p className={styles.progress}>
          {game.votedCount} of {game.eligibleCount} players have voted
        </p>

        <div className={styles.tray} data-testid="friend-tray">
          <p className={styles.trayHint}>
            {heldFriend
              ? `Now tap the persona you think ${heldFriend.name} is playing. Esc lets go.`
              : "Tap a friend, then a persona. Tap a pin to take it off."}
          </p>
          <ul className={styles.friends} aria-label="Friends">
            {friends.map((p) => {
              const on = pinnedOn.get(p.id);
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`${styles.chip} ${held === p.id ? styles.chipHeld : ""} ${on && held !== p.id ? styles.chipUsed : ""}`}
                    aria-pressed={held === p.id}
                    aria-label={on ? `${p.name}, pinned on ${personaName(on)}` : p.name}
                    onClick={() => tap(() => hold(held === p.id ? null : p.id))}
                    onPointerDown={(e) => onPressStart(e, p.id)}
                    data-testid="friend"
                  >
                    <Avatar name={p.name} url={p.avatarUrl} seed={p.id} size={36} />
                    <span className={styles.chipName}>{p.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="visually-hidden" aria-live="polite">
          {announcement}
        </p>
      </section>
      {drag && draggedFriend && (
        <div
          className={`${styles.chip} ${styles.chipHeld} ${styles.dragGhost}`}
          style={{ left: drag.x, top: drag.y }}
          aria-hidden="true"
          data-testid="drag-ghost"
        >
          <Avatar name={draggedFriend.name} url={draggedFriend.avatarUrl} seed={draggedFriend.id} size={36} />
          <span className={styles.chipName}>{draggedFriend.name}</span>
        </div>
      )}
    </div>
  );
}

function PersonaSlot({
  persona,
  serial,
  pinned,
  held,
  over,
  onClick,
  onPressStart,
}: {
  persona: PublicPersona;
  serial: number | null;
  pinned: PublicPlayer | undefined;
  held: PublicPlayer | undefined;
  over: boolean;
  onClick: () => void;
  onPressStart: (e: ReactPointerEvent, playerId: string) => void;
}) {
  const target = held !== undefined && held.id !== pinned?.id;
  const label = target
    ? `Pin ${held.name} on ${persona.name}`
    : pinned
      ? `${persona.name}: ${pinned.name}`
      : `${persona.name}: nobody yet`;
  return (
    <li
      className={`${styles.card} ${target ? styles.cardTarget : ""} ${over ? styles.cardOver : ""}`}
      style={{ "--persona": persona.color } as CSSProperties}
      data-testid="vote-card"
      data-persona-id={persona.id}
    >
      <span className={styles.serial}>{formatSerial(serial)}</span>
      <Avatar name={persona.name} url={persona.avatarUrl} seed={persona.id} color={persona.color} size={72} />
      <h2 className={styles.personaName}>{persona.name}</h2>
      <button
        type="button"
        className={`${styles.slot} ${pinned ? styles.slotPinned : ""}`}
        onClick={onClick}
        aria-label={label}
        title={pinned && !held ? `Take ${pinned.name} off` : undefined}
        // A mouse can drag a pin to another persona. On touch the grid scrolls, so pins are tapped.
        onPointerDown={pinned ? (e) => e.pointerType !== "touch" && onPressStart(e, pinned.id) : undefined}
        data-testid="slot"
      >
        {pinned ? (
          <>
            <span className={styles.pinDot} aria-hidden="true" />
            <Avatar name={pinned.name} url={pinned.avatarUrl} seed={pinned.id} size={30} />
            <span className={styles.slotName}>{pinned.name}</span>
          </>
        ) : held ? (
          <span>Pin {held.name} here</span>
        ) : (
          <span>Whomst is {persona.name}?</span>
        )}
      </button>
    </li>
  );
}
