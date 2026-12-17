import type { Ballot, PublicPersona, PublicPlayer } from "@ai/shared";
import { type CSSProperties, type DragEvent, type KeyboardEvent, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { formatSerial, personaSerial } from "../../lib/persona";
import { useRoom } from "../../lib/roomStore";
import styles from "./Vote.module.css";

/** The dataTransfer type for dragging a friend's chip (its value is the player id). */
const DRAG_TYPE = "application/x-whomst-friend";

/**
 * The ballot as one board (ADR 0006 §6): a tray of friends and a grid of personas. Hold a friend
 * (tap their chip, or drag it), then pin them on a persona. One persona per friend: pinning someone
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
    if (e.key === "Escape" && held) {
      e.stopPropagation();
      hold(null);
      setAnnouncement("Let go.");
    }
  }

  // Dragging is an enhancement for mouse and pen; tapping does everything too.
  function onDragStart(e: DragEvent, playerId: string) {
    e.dataTransfer.setData(DRAG_TYPE, playerId);
    e.dataTransfer.effectAllowed = "move";
    hold(playerId);
  }
  function onDrop(e: DragEvent, personaId: string) {
    const playerId = e.dataTransfer.getData(DRAG_TYPE);
    if (!playerId || !friendById.has(playerId)) return;
    e.preventDefault();
    pin(personaId, playerId);
  }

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
              held={heldFriend}
              onClick={() => onSlot(t.id)}
              onDragStart={onDragStart}
              onDrop={(e) => onDrop(e, t.id)}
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
                    onClick={() => hold(held === p.id ? null : p.id)}
                    draggable
                    onDragStart={(e) => onDragStart(e, p.id)}
                    onDragEnd={() => setHeld((h) => (h === p.id ? null : h))}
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
    </div>
  );
}

function PersonaSlot({
  persona,
  serial,
  pinned,
  held,
  onClick,
  onDragStart,
  onDrop,
}: {
  persona: PublicPersona;
  serial: number | null;
  pinned: PublicPlayer | undefined;
  held: PublicPlayer | undefined;
  onClick: () => void;
  onDragStart: (e: DragEvent, playerId: string) => void;
  onDrop: (e: DragEvent) => void;
}) {
  const [over, setOver] = useState(false);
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
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        onDrop(e);
      }}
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
        draggable={pinned !== undefined}
        onDragStart={pinned ? (e) => onDragStart(e, pinned.id) : undefined}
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
