import type { Channel, PublicPersona } from "@ai/shared";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "../../components/Avatar";
import { Button } from "../../components/Button";
import { askConfirm } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { PlayerPill } from "../../components/PlayerPill";
import { ProfileCard } from "../../components/ProfileCard";
import { personaSerial } from "../../lib/persona";
import { useRoom, useSelf } from "../../lib/roomStore";
import { ActivityToast } from "./ActivityToast";
import { Banner } from "./Banner";
import { Composer } from "./Composer";
import { useDrawingRound } from "./drawingRound";
import styles from "./Game.module.css";
import { DrawingLine, GameBar } from "./GameBar";
import { HostPanel } from "./HostPanel";
import loop from "./Loop.module.css";
import { MessageList } from "./MessageList";
import { channelMembers, channelTitle, personaMap, sortChannels } from "./model";
import { Reveal } from "./Reveal";
import { SketchPad } from "./SketchPad";
import { TakeoverCard } from "./TakeoverCard";
import { useIsWide } from "./useIsWide";
import { Vote } from "./Vote";

type Dialog =
  | { kind: "persona"; personaId: string }
  | { kind: "newChat" }
  | { kind: "players" }
  | { kind: "host" }
  | { kind: "pad" }
  | null;

/** Can players post and open side chats right now? Only in a round's chat stage (ADR 0004 §4). */
function useChatOpen(): boolean {
  return useRoom((s) => s.room?.phase === "playing" && s.room.game?.stage === "chat");
}

/**
 * The game: a status bar, then general chat + side chats. Two panes on
 * tablet/desktop (chats and personas on the left, the open chat on the right);
 * on phones the list and the chat are separate views. While voting the ballot
 * takes over, and once finished the reveal does (chats stay readable).
 */
export function Game() {
  const room = useRoom((s) => s.room);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const channels = useRoom((s) => s.channels);
  const activeChannelId = useRoom((s) => s.activeChannelId);
  const setActiveChannel = useRoom((s) => s.setActiveChannel);
  const self = useSelf();
  const wide = useIsWide();
  const [dialog, setDialog] = useState<Dialog>(null);
  const myVote = useRoom((s) => s.myVote);
  const takeover = useRoom((s) => s.takeovers[0]);
  const dismissTakeover = useRoom((s) => s.dismissTakeover);
  // "View chats" from the vote or the reveal lasts until the stage changes.
  const stageKey = `${room?.phase}:${room?.game?.round}:${room?.game?.stage}`;
  const [peekKey, setPeekKey] = useState<string | null>(null);

  const drawingOpen = useRoom((s) => s.room?.phase === "playing" && !!s.room.game?.minigame);
  useDrawingRound();

  const personas = useMemo(() => (room ? personaMap(room) : new Map<string, PublicPersona>()), [room]);
  const general = channels.find((c) => c.kind === "general");

  // Side by side there is no "list only" view: show general chat by default.
  useEffect(() => {
    if (wide && !activeChannelId && general) setActiveChannel(general.id);
  }, [wide, activeChannelId, general, setActiveChannel]);

  // The pad closes by itself when the drawing round ends.
  useEffect(() => {
    if (!drawingOpen) setDialog((d) => (d?.kind === "pad" ? null : d));
  }, [drawingOpen]);

  if (!room || !self) return null;
  const me = selfPersonaId ? personas.get(selfPersonaId) : undefined;
  const active = channels.find((c) => c.id === activeChannelId) ?? null;
  const showList = wide || !active;
  const showChat = active !== null;
  const finished = room.phase === "finished";
  const peeking = peekKey === stageKey;
  const showVote = !finished && room.game?.stage === "voting" && !peeking;
  const showReveal = finished && !peeking;
  const backToMain = peeking ? () => setPeekKey(null) : undefined;

  return (
    <div className={styles.screen}>
      <GameBar isHost={self.isHost} onHostTools={() => setDialog({ kind: "host" })} />
      {!finished && <DrawingLine onOpenPad={() => setDialog({ kind: "pad" })} />}
      {!finished && (
        <Banner
          onOpenGeneral={() => {
            setPeekKey(null);
            if (general) setActiveChannel(general.id);
          }}
        />
      )}
      {backToMain && (
        // While reading chats during the vote or after the reveal, the way back is always on screen,
        // on the chat list too (#16), not only inside an open chat.
        <div className={loop.returnBar} data-testid="return-bar">
          <span>{finished ? "Reading the chats" : "Reading the chats. The vote is still open."}</span>
          <Button variant="secondary" onClick={backToMain}>
            {finished ? "Back to the reveal" : "Back to the vote"}
          </Button>
        </div>
      )}
      {showVote ? (
        <Vote key={`${room.game?.round}-${myVote ? 1 : 0}`} onViewChat={() => setPeekKey(stageKey)} />
      ) : showReveal ? (
        <Reveal onViewChat={() => setPeekKey(stageKey)} />
      ) : (
        <div className={styles.game}>
          {showList && (
            <Sidebar
              me={me}
              channels={channels}
              personas={personas}
              activeId={active?.id ?? null}
              onOpenChannel={setActiveChannel}
              onOpenPersona={(personaId) => setDialog({ kind: "persona", personaId })}
              onNewChat={() => setDialog({ kind: "newChat" })}
              onPlayers={() => setDialog({ kind: "players" })}
            />
          )}
          {showChat && active && (
            <ChatPane
              channel={active}
              personas={personas}
              showBack={!wide}
              onBack={() => setActiveChannel(null)}
              onOpenPersona={(personaId) => setDialog({ kind: "persona", personaId })}
            />
          )}
        </div>
      )}

      {takeover && !finished && !dialog && (
        <TakeoverCard
          takeover={takeover}
          personas={personas}
          onClose={dismissTakeover}
          onOpenPad={() => setDialog({ kind: "pad" })}
        />
      )}
      {dialog?.kind === "persona" && (
        <PersonaDialog personaId={dialog.personaId} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "newChat" && <NewChatDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === "players" && <PlayersDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === "host" && <HostPanel onClose={() => setDialog(null)} />}
      {dialog?.kind === "pad" && drawingOpen && <SketchPad onClose={() => setDialog(null)} />}
    </div>
  );
}

// ---------- sidebar ----------

interface SidebarProps {
  me: PublicPersona | undefined;
  channels: Channel[];
  personas: Map<string, PublicPersona>;
  activeId: string | null;
  onOpenChannel: (id: string) => void;
  onOpenPersona: (id: string) => void;
  onNewChat: () => void;
  onPlayers: () => void;
}

function Sidebar({
  me,
  channels,
  personas,
  activeId,
  onOpenChannel,
  onOpenPersona,
  onNewChat,
  onPlayers,
}: SidebarProps) {
  const room = useRoom((s) => s.room);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const unread = useRoom((s) => s.unread);
  const chatOpen = useChatOpen();
  if (!room) return null;

  const sorted = sortChannels(channels);

  return (
    <aside className={styles.sidebar}>
      {me && (
        <button type="button" className={styles.me} onClick={() => onOpenPersona(me.id)}>
          <Avatar name={me.name} url={me.avatarUrl} seed={me.id} color={me.color} size={52} />
          <span className={styles.meText}>
            <span className={styles.sectionLabel}>You are</span>
            <span className={styles.meName}>{me.name}</span>
          </span>
        </button>
      )}

      <div className={styles.sectionHead}>
        <h2 className={styles.sectionLabel}>Chats</h2>
        {chatOpen && (
          <button type="button" className={styles.linkButton} onClick={onNewChat}>
            + New private chat
          </button>
        )}
      </div>
      <ul className={styles.channelList}>
        {sorted.map((c) => {
          const n = unread[c.id] ?? 0;
          const others = channelMembers(c, room).filter((p) => p.id !== selfPersonaId);
          return (
            <li key={c.id}>
              <button
                type="button"
                className={`${styles.channel} ${c.id === activeId ? styles.activeChannel : ""}`}
                onClick={() => onOpenChannel(c.id)}
                data-testid="channel"
              >
                <span className={styles.stack}>
                  {c.kind === "general" ? (
                    <span className={styles.generalIcon} aria-hidden="true">
                      #
                    </span>
                  ) : c.kind === "host" ? (
                    <span className={styles.hostIcon} aria-hidden="true">
                      HOST
                    </span>
                  ) : (
                    others
                      .slice(0, 3)
                      .map((p) => (
                        <Avatar
                          key={p.id}
                          name={p.name}
                          url={p.avatarUrl}
                          seed={p.id}
                          color={p.color}
                          size={30}
                        />
                      ))
                  )}
                </span>
                <span className={styles.channelName}>{channelTitle(c, personas, selfPersonaId)}</span>
                {n > 0 && (
                  <span className={styles.badge}>
                    {n > 99 ? "99+" : n}
                    <span className="visually-hidden"> unread</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <h2 className={styles.sectionLabel}>Personas</h2>
      <ul className={styles.personaList}>
        {room.personas.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={`${styles.personaPill} ${p.removed ? styles.removedPill : ""}`}
              onClick={() => onOpenPersona(p.id)}
              data-testid="persona-pill"
            >
              <Avatar name={p.name} url={p.avatarUrl} seed={p.id} color={p.color} size={40} dim={p.removed} />
              <span className={styles.personaName}>{p.name}</span>
              {p.id === selfPersonaId && <span className={styles.tag}>You</span>}
              {p.removed && <span className={styles.tag}>Removed</span>}
            </button>
          </li>
        ))}
      </ul>

      <Button variant="secondary" onClick={onPlayers}>
        Players ({room.players.length})
      </Button>
    </aside>
  );
}

// ---------- chat pane ----------

interface ChatPaneProps {
  channel: Channel;
  personas: Map<string, PublicPersona>;
  showBack: boolean;
  onBack: () => void;
  onOpenPersona: (id: string) => void;
}

function ChatPane({ channel, personas, showBack, onBack, onOpenPersona }: ChatPaneProps) {
  const room = useRoom((s) => s.room);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const messages = useRoom((s) => s.messages[channel.id]);
  const allPending = useRoom((s) => s.pending);
  const retry = useRoom((s) => s.retry);
  const discard = useRoom((s) => s.discard);
  const pending = useMemo(
    () => allPending.filter((p) => p.channelId === channel.id),
    [allPending, channel.id],
  );
  const chatOpen = useChatOpen();
  const unreadElsewhere = useRoom((s) =>
    Object.entries(s.unread).reduce((n, [id, k]) => (id === channel.id ? n : n + k), 0),
  );
  if (!room) return null;

  const title = channelTitle(channel, personas, selfPersonaId);
  const members = channelMembers(channel, room);

  return (
    <section className={styles.chat} aria-label={title}>
      <header className={styles.chatHeader}>
        {showBack && (
          <button
            type="button"
            className={styles.back}
            onClick={onBack}
            aria-label={unreadElsewhere > 0 ? `Back to chats, ${unreadElsewhere} unread` : "Back to chats"}
          >
            ‹
            {unreadElsewhere > 0 && (
              <span className={styles.backBadge} data-testid="back-badge" aria-hidden="true">
                {unreadElsewhere > 99 ? "99+" : unreadElsewhere}
              </span>
            )}
          </button>
        )}
        <div className={styles.chatTitles}>
          <p className={styles.sectionLabel}>
            {channel.kind === "general"
              ? "General chat"
              : channel.kind === "host"
                ? "Only you see this"
                : "Private chat"}
          </p>
          <h1 className={styles.chatTitle} data-testid="chat-title">
            {channel.kind === "general" ? `Everyone (${members.length})` : title}
          </h1>
        </div>
        <div className={styles.headerAvatars}>
          {members.slice(0, 6).map((p) => (
            <button
              key={p.id}
              type="button"
              className={styles.avatarButton}
              onClick={() => onOpenPersona(p.id)}
              aria-label={`View ${p.name}'s profile`}
            >
              <Avatar name={p.name} url={p.avatarUrl} seed={p.id} color={p.color} size={32} dim={p.removed} />
            </button>
          ))}
        </div>
        {showBack && <ActivityToast personas={personas} />}
      </header>

      <MessageList
        messages={messages ?? []}
        pending={pending}
        personas={personas}
        selfPersonaId={selfPersonaId}
        onOpenPersona={onOpenPersona}
        onRetry={retry}
        onDiscard={discard}
        emptyText={
          channel.kind === "host"
            ? "Nothing from the Host yet. Your score lands here after each vote."
            : chatOpen && room.phase !== "finished"
              ? "No messages yet. Say hello, in character."
              : "No messages here."
        }
      />
      <TypingLine channelId={channel.id} personas={personas} />
      {channel.kind === "host" ? (
        <ClosedNotice text="Only the Host posts here. Your score lands here after each vote." />
      ) : room.phase === "finished" ? (
        <ClosedNotice text="The game is over. Chats are read-only." />
      ) : !chatOpen ? (
        <ClosedNotice
          text={
            room.game?.stage === "voting"
              ? "Chat reopens after the vote."
              : "Chat reopens when the next round starts."
          }
        />
      ) : (
        <Composer
          key={channel.id}
          channelId={channel.id}
          placeholder={channel.kind === "general" ? "Message everyone…" : `Message ${title}…`}
        />
      )}
    </section>
  );
}

function ClosedNotice({ text }: { text: string }) {
  return (
    <div className={loop.closed} data-testid="chat-closed">
      <span>{text}</span>
    </div>
  );
}

function TypingLine({ channelId, personas }: { channelId: string; personas: Map<string, PublicPersona> }) {
  const typing = useRoom((s) => s.typing[channelId]);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const [now, setNow] = useState(() => Date.now());

  const hasAny = typing !== undefined && Object.keys(typing).length > 0;
  useEffect(() => {
    if (!hasAny) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [hasAny]);

  const names = Object.entries(typing ?? {})
    .filter(([id, until]) => until > now && id !== selfPersonaId)
    .map(([id]) => personas.get(id)?.name ?? "Someone");

  return (
    <p className={styles.typing} aria-live="polite" data-testid="typing">
      {names.length === 0
        ? ""
        : names.length === 1
          ? `${names[0]} is typing…`
          : names.length === 2
            ? `${names[0]} and ${names[1]} are typing…`
            : "Several people are typing…"}
    </p>
  );
}

// ---------- dialogs ----------

function PersonaDialog({ personaId, onClose }: { personaId: string; onClose: () => void }) {
  const room = useRoom((s) => s.room);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const send = useRoom((s) => s.send);
  const openSideChat = useRoom((s) => s.openSideChat);
  const self = useSelf();
  const chatOpen = useChatOpen();
  const persona = room?.personas.find((p) => p.id === personaId);
  if (!room || !persona || !self) return null;

  const revealed = persona.revealedPlayerId
    ? room.players.find((p) => p.id === persona.revealedPlayerId)
    : undefined;
  const isMe = persona.id === selfPersonaId;
  const canRemove =
    self.isHost && room.settings.allowKickInGame && room.phase === "playing" && !isMe && !persona.removed;

  async function remove() {
    if (!persona) return;
    const ok = await askConfirm({
      title: "Remove persona",
      message: `Remove ${persona.name} from the game? Everyone will be told who was playing them, and they can't rejoin.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) {
      send({ type: "kick", personaId: persona.id });
      onClose();
    }
  }

  return (
    <Modal title={isMe ? "Your persona" : "Persona"} onClose={onClose}>
      <ProfileCard
        persona={persona}
        avatarUrl={persona.avatarUrl}
        seed={persona.id}
        serial={personaSerial(room.personas, persona.id)}
        badge={
          persona.removed ? (
            <span className={styles.tag}>Removed{revealed ? ` · was ${revealed.name}` : ""}</span>
          ) : undefined
        }
      />
      <div className={styles.dialogActions}>
        {canRemove && (
          <Button variant="danger" onClick={remove}>
            Remove from game
          </Button>
        )}
        {!isMe && !persona.removed && chatOpen && (
          <Button
            onClick={() => {
              openSideChat([persona.id]);
              onClose();
            }}
          >
            Message privately
          </Button>
        )}
      </div>
    </Modal>
  );
}

function NewChatDialog({ onClose }: { onClose: () => void }) {
  const room = useRoom((s) => s.room);
  const selfPersonaId = useRoom((s) => s.selfPersonaId);
  const openSideChat = useRoom((s) => s.openSideChat);
  const [picked, setPicked] = useState<string[]>([]);
  if (!room) return null;
  const candidates = room.personas.filter((p) => p.id !== selfPersonaId && !p.removed);

  return (
    <Modal title="New private chat" onClose={onClose}>
      <p className={styles.dialogHint}>Only the personas you pick will see this chat. Not even the host.</p>
      <ul className={styles.pickList}>
        {candidates.map((p) => (
          <li key={p.id}>
            <label className={styles.pick}>
              <input
                type="checkbox"
                checked={picked.includes(p.id)}
                onChange={(e) =>
                  setPicked((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))
                }
              />
              <Avatar name={p.name} url={p.avatarUrl} seed={p.id} color={p.color} size={36} />
              <span className={styles.personaName}>{p.name}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className={styles.dialogActions}>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={picked.length === 0}
          onClick={() => {
            openSideChat(picked);
            onClose();
          }}
        >
          Start chat
        </Button>
      </div>
    </Modal>
  );
}

function PlayersDialog({ onClose }: { onClose: () => void }) {
  const room = useRoom((s) => s.room);
  const selfId = useRoom((s) => s.selfId);
  const send = useRoom((s) => s.send);
  const self = useSelf();
  if (!room || !self) return null;
  const canRemove = self.isHost && room.settings.allowKickInGame && room.phase === "playing";

  async function remove(playerId: string, name: string) {
    const ok = await askConfirm({
      title: "Remove player",
      message: `Remove ${name} from the game? Everyone will be told which persona they were playing, and they can't rejoin.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (ok) send({ type: "kick", playerId });
  }

  return (
    <Modal title="Players" onClose={onClose}>
      <p className={styles.dialogHint}>
        The real people in this game. Who's playing which persona? That's the game.
      </p>
      <ul className={styles.pickList}>
        {room.players.map((p) => {
          const was = p.removed ? room.personas.find((x) => x.revealedPlayerId === p.id) : undefined;
          return (
            <PlayerPill
              key={p.id}
              player={p}
              isSelf={p.id === selfId}
              note={was ? `was playing ${was.name}` : undefined}
              action={
                canRemove && p.id !== selfId && !p.removed ? (
                  <button
                    type="button"
                    className={styles.kick}
                    onClick={() => remove(p.id, p.name)}
                    aria-label={`Remove ${p.name}`}
                  >
                    ✕
                  </button>
                ) : undefined
              }
            />
          );
        })}
      </ul>
    </Modal>
  );
}
