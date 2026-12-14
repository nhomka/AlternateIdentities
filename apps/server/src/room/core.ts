/**
 * Platform-independent room logic. The Durable Object (RoomServer.ts) is a thin
 * adapter around this class, so all rules and all outbound messages can be
 * unit-tested without Cloudflare.
 *
 * Inputs: connection events, validated client messages, and upload results.
 * Outputs: an `Effects` object saying what to send to whom, which connections to
 * close, which media to delete, which messages to store, and whether state changed.
 *
 * Secrecy (see ADR 0002): nothing sent from here may link a player to a persona,
 * except the recipient's own persona and players the host removed during play.
 */
import {
  type ChatMessage,
  type ClientMessage,
  type ErrorCode,
  LIMITS,
  nameKey,
  PERSONA_COLORS,
  type PersonaInput,
  randomId,
  type ServerMessage,
  sanitizeDisplayName,
  sanitizeField,
  sanitizeMultiline,
} from "@ai/shared";
import { toChannel, toDraft, toPublicRoom } from "./serialize";
import type { ChannelRecord, PersonaRecord, PlayerRecord, RoomState } from "./state";

export interface Effects {
  send: Array<{ connId: string; msg: ServerMessage }>;
  close: Array<{ connId: string; code: number; reason: string }>;
  deleteMedia: string[];
  /** New chat messages to append to storage. */
  appendMessages: ChatMessage[];
  persist: boolean;
}

export const CLOSE_CODES = {
  roomNotFound: 4004,
  kicked: 4001,
  banned: 4003,
} as const;

const TYPING_MIN_INTERVAL_MS = 1500;

function emptyEffects(): Effects {
  return { send: [], close: [], deleteMedia: [], appendMessages: [], persist: false };
}

type Result = { ok: true; fx: Effects } | { ok: false; code: ErrorCode };

export class RoomCore {
  /** connId → token hash for live connections. Rebuilt by the adapter after hibernation. */
  private readonly conns = new Map<string, string>();
  /** Chat history, oldest first. Loaded by the adapter; new messages are emitted in Effects. */
  private readonly messages: ChatMessage[];
  /** Per-player message token bucket (memory only; resets on restart, which is fine). */
  private readonly buckets = new Map<string, { tokens: number; at: number }>();
  /** Last typing broadcast per persona+channel (memory only). */
  private readonly lastTyping = new Map<string, number>();

  constructor(
    public state: RoomState,
    private readonly now: () => number = Date.now,
    messages: ChatMessage[] = [],
  ) {
    this.messages = messages;
  }

  // ---------- connection lifecycle ----------

  /** Re-registers a connection without side effects (used after hibernation wake-up). */
  restoreConnection(connId: string, tokenHash: string): void {
    this.conns.set(connId, tokenHash);
  }

  connect(connId: string, tokenHash: string): Effects {
    const fx = emptyEffects();
    if (this.state.bannedTokenHashes.includes(tokenHash)) {
      fx.send.push({ connId, msg: errorMsg("banned", "You were removed from this room.") });
      fx.close.push({ connId, code: CLOSE_CODES.banned, reason: "banned" });
      return fx;
    }
    const player = this.playerByToken(tokenHash);
    const wasConnected = player ? this.isTokenConnected(tokenHash) : true;
    this.conns.set(connId, tokenHash);
    if (!wasConnected && this.state.phase === "lobby") {
      // A known player came back online: everyone's roster changes (lobby only).
      this.broadcastRoom(fx);
    } else {
      // After the lobby, a (re)connect must not cause traffic to anyone else:
      // a broadcast at that moment would itself be a presence signal.
      this.sendRoom(fx, connId);
    }
    if (this.state.phase === "playing" && player) this.sendChatSnapshot(fx, connId, player);
    return fx;
  }

  disconnect(connId: string): Effects {
    const fx = emptyEffects();
    const tokenHash = this.conns.get(connId);
    this.conns.delete(connId);
    if (
      this.state.phase === "lobby" &&
      tokenHash &&
      this.playerByToken(tokenHash) &&
      !this.isTokenConnected(tokenHash)
    ) {
      this.broadcastRoom(fx);
    }
    return fx;
  }

  // ---------- messages ----------

  handle(connId: string, msg: ClientMessage): Effects {
    const tokenHash = this.conns.get(connId);
    if (!tokenHash) return emptyEffects();
    if (msg.type === "join") return this.join(connId, tokenHash, msg.name);

    const fx = emptyEffects();
    const player = this.playerByToken(tokenHash);
    if (!player) return this.fail(fx, connId, "not_in_room", "Join the room first.");
    if (player.removed) return this.fail(fx, connId, "removed", "You were removed from this game.");

    switch (msg.type) {
      case "updateProfile":
        return this.updateProfile(fx, connId, player, msg.name, msg.clearAvatar === true);
      case "leave":
        return this.leave(fx, connId, player);
      case "kick":
        return this.kick(fx, connId, player, msg.playerId, msg.personaId);
      case "updateSettings":
        return this.updateSettings(fx, connId, player, msg);
      case "startGame":
        return this.startGame(fx, connId, player);
      case "savePersona":
        return this.savePersona(fx, connId, player, msg.persona, msg.clearAvatar === true);
      case "setReady":
        return this.setReady(fx, connId, player, msg.ready);
      case "beginGame":
        return this.beginGame(fx, connId, player);
      case "sendMessage":
        return this.sendText(fx, connId, player, msg.channelId, msg.text, msg.clientMsgId);
      case "createSideChat":
        return this.createSideChat(fx, connId, player, msg.memberPersonaIds, msg.clientReqId);
      case "typing":
        return this.typing(fx, connId, player, msg.channelId);
    }
  }

  /** Real-profile photo (lobby only). Called after the upload was validated and stored. */
  setAvatar(tokenHash: string, file: string): Result {
    const player = this.playerByToken(tokenHash);
    if (!player) return { ok: false, code: "not_in_room" };
    if (this.state.phase !== "lobby") return { ok: false, code: "wrong_phase" };
    const fx = emptyEffects();
    if (player.avatarFile) fx.deleteMedia.push(player.avatarFile);
    player.avatarFile = file;
    this.touch(fx);
    this.broadcastRoom(fx);
    return { ok: true, fx };
  }

  /** Persona photo (setup only). Creates an empty draft if needed. */
  setPersonaAvatar(tokenHash: string, file: string): Result {
    const player = this.playerByToken(tokenHash);
    if (!player) return { ok: false, code: "not_in_room" };
    if (this.state.phase !== "setup") return { ok: false, code: "wrong_phase" };
    const fx = emptyEffects();
    const persona = this.ensureDraft(player);
    if (persona.avatarFile) fx.deleteMedia.push(persona.avatarFile);
    persona.avatarFile = file;
    this.touch(fx);
    this.broadcastRoom(fx); // only the owner's snapshot contains the draft
    return { ok: true, fx };
  }

  /** Can this device post an image to this channel right now? (Checked before the upload is stored.) */
  canPostImage(tokenHash: string, channelId: string): ErrorCode | null {
    const player = this.playerByToken(tokenHash);
    if (!player) return "not_in_room";
    return this.checkCanPost(player, channelId);
  }

  /** Image message. Called after the image was validated and stored. */
  postImage(tokenHash: string, channelId: string, url: string): Result {
    const player = this.playerByToken(tokenHash);
    if (!player) return { ok: false, code: "not_in_room" };
    const problem = this.checkCanPost(player, channelId);
    if (problem) return { ok: false, code: problem };
    if (!this.takeToken(player.id)) return { ok: false, code: "rate_limited" };
    const fx = emptyEffects();
    const persona = this.personaOf(player) as PersonaRecord;
    this.postMessage(fx, {
      id: randomId(),
      channelId,
      sender: { personaId: persona.id },
      kind: "image",
      imageUrl: url,
      at: this.now(),
    });
    return { ok: true, fx };
  }

  // ---------- lobby ----------

  private join(connId: string, tokenHash: string, rawName: string): Effects {
    const fx = emptyEffects();
    if (this.playerByToken(tokenHash))
      return this.fail(fx, connId, "already_joined", "You're already in this room.");
    if (this.state.phase !== "lobby")
      return this.fail(fx, connId, "wrong_phase", "This game has already started.");
    if (this.state.players.length >= LIMITS.maxPlayers) {
      return this.fail(fx, connId, "room_full", `This room is full (${LIMITS.maxPlayers} players).`);
    }
    const name = sanitizeDisplayName(rawName);
    if (!name)
      return this.fail(fx, connId, "invalid_name", `Names must be 1–${LIMITS.nameMaxLength} characters.`);
    if (this.isNameTaken(name))
      return this.fail(fx, connId, "name_taken", "Someone in this room already has that name.");

    const player: PlayerRecord = {
      id: randomId(),
      tokenHash,
      name,
      avatarFile: null,
      joinedAt: this.now(),
      ready: false,
      removed: false,
    };
    this.state.players.push(player);
    if (this.state.hostPlayerId === null && tokenHash === this.state.creatorTokenHash) {
      this.state.hostPlayerId = player.id;
    }
    this.touch(fx);
    this.broadcastRoom(fx);
    return fx;
  }

  private updateProfile(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    rawName: string | undefined,
    clearAvatar: boolean,
  ): Effects {
    // Frozen after the lobby: a mid-game change could correlate with persona activity.
    if (this.state.phase !== "lobby")
      return this.fail(fx, connId, "wrong_phase", "Profiles are locked once the game starts.");
    if (rawName !== undefined) {
      const name = sanitizeDisplayName(rawName);
      if (!name)
        return this.fail(fx, connId, "invalid_name", `Names must be 1–${LIMITS.nameMaxLength} characters.`);
      if (this.isNameTaken(name, player.id)) {
        return this.fail(fx, connId, "name_taken", "Someone in this room already has that name.");
      }
      player.name = name;
    }
    if (clearAvatar && player.avatarFile) {
      fx.deleteMedia.push(player.avatarFile);
      player.avatarFile = null;
    }
    this.touch(fx);
    this.broadcastRoom(fx);
    return fx;
  }

  private leave(fx: Effects, connId: string, player: PlayerRecord): Effects {
    if (this.state.phase !== "lobby") {
      return this.fail(fx, connId, "wrong_phase", "You can't leave once the game has started.");
    }
    this.deletePlayer(fx, player);
    this.broadcastRoom(fx);
    return fx;
  }

  private updateSettings(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    msg: { typingIndicators?: boolean; allowKickInGame?: boolean },
  ): Effects {
    if (!this.isHost(player)) return this.fail(fx, connId, "not_host", "Only the host can do that.");
    if (this.state.phase === "playing")
      return this.fail(fx, connId, "wrong_phase", "Settings are locked during play.");
    if (msg.typingIndicators !== undefined) this.state.settings.typingIndicators = msg.typingIndicators;
    if (msg.allowKickInGame !== undefined) this.state.settings.allowKickInGame = msg.allowKickInGame;
    this.touch(fx);
    this.broadcastRoom(fx);
    return fx;
  }

  private startGame(fx: Effects, connId: string, player: PlayerRecord): Effects {
    if (!this.isHost(player)) return this.fail(fx, connId, "not_host", "Only the host can do that.");
    if (this.state.phase !== "lobby")
      return this.fail(fx, connId, "wrong_phase", "The game has already started.");
    if (this.state.players.length < LIMITS.minPlayers) {
      return this.fail(fx, connId, "not_enough_players", `You need at least ${LIMITS.minPlayers} players.`);
    }
    this.state.phase = "setup";
    for (const p of this.state.players) p.ready = false;
    this.touch(fx);
    this.broadcastRoom(fx);
    return fx;
  }

  // ---------- setup ----------

  private savePersona(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    input: PersonaInput,
    clearAvatar: boolean,
  ): Effects {
    if (this.state.phase !== "setup")
      return this.fail(fx, connId, "wrong_phase", "Personas can only be edited during setup.");
    const name = sanitizeDisplayName(input.name, LIMITS.personaNameMaxLength);
    if (!name) {
      return this.fail(
        fx,
        connId,
        "invalid_persona",
        `Your persona needs a name (1–${LIMITS.personaNameMaxLength} characters).`,
      );
    }
    const f = LIMITS.personaFieldMaxLength;
    const pronouns = sanitizeField(input.pronouns, f);
    const age = sanitizeField(input.age, f);
    const profession = sanitizeField(input.profession, f);
    const location = sanitizeField(input.location, f);
    const bio =
      input.bio === undefined || input.bio.trim() === ""
        ? ""
        : sanitizeMultiline(input.bio, LIMITS.personaBioMaxLength);
    if (pronouns === null || age === null || profession === null || location === null || bio === null) {
      return this.fail(fx, connId, "invalid_persona", "One of the fields is too long.");
    }
    if (!(PERSONA_COLORS as readonly string[]).includes(input.color)) {
      return this.fail(fx, connId, "invalid_persona", "Pick one of the colors.");
    }
    const persona = this.ensureDraft(player);
    const key = nameKey(name);
    if (this.state.personas.some((p) => p.id !== persona.id && p.name && nameKey(p.name) === key)) {
      return this.fail(fx, connId, "persona_name_taken", "Another persona already has that name.");
    }
    Object.assign(persona, { name, color: input.color, pronouns, age, profession, location, bio });
    if (clearAvatar && persona.avatarFile) {
      fx.deleteMedia.push(persona.avatarFile);
      persona.avatarFile = null;
    }
    player.ready = false; // editing un-readies you
    this.touch(fx);
    this.broadcastRoom(fx);
    return fx;
  }

  private setReady(fx: Effects, connId: string, player: PlayerRecord, ready: boolean): Effects {
    if (this.state.phase !== "setup") return this.fail(fx, connId, "wrong_phase", "Not in setup.");
    const persona = this.personaOf(player);
    if (ready && !persona?.name) return this.fail(fx, connId, "invalid_persona", "Save your persona first.");
    player.ready = ready;
    this.touch(fx);
    this.broadcastRoom(fx);
    return fx;
  }

  private beginGame(fx: Effects, connId: string, player: PlayerRecord): Effects {
    if (!this.isHost(player)) return this.fail(fx, connId, "not_host", "Only the host can do that.");
    if (this.state.phase !== "setup") return this.fail(fx, connId, "wrong_phase", "Not in setup.");
    if (this.state.players.length < LIMITS.minPlayers) {
      return this.fail(fx, connId, "not_enough_players", `You need at least ${LIMITS.minPlayers} players.`);
    }
    if (!this.state.players.every((p) => p.ready && this.personaOf(p)?.name)) {
      return this.fail(fx, connId, "not_all_ready", "Everyone needs to be ready first.");
    }
    this.state.phase = "playing";
    for (const p of this.state.players) p.ready = false;
    this.state.channels.push({
      id: randomId(),
      kind: "general",
      memberPersonaIds: [],
      createdAt: this.now(),
    });
    this.touch(fx);
    this.broadcastRoom(fx);
    for (const [cid, th] of this.conns) {
      const p = this.playerByToken(th);
      if (p) this.sendChatSnapshot(fx, cid, p);
    }
    return fx;
  }

  // ---------- playing ----------

  private sendText(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    channelId: string,
    rawText: string,
    clientMsgId: string,
  ): Effects {
    const problem = this.checkCanPost(player, channelId);
    if (problem) return this.fail(fx, connId, problem, postErrorText(problem));
    const text = sanitizeMultiline(rawText, LIMITS.messageMaxLength);
    if (!text)
      return this.fail(
        fx,
        connId,
        "invalid_text",
        `Messages must be 1–${LIMITS.messageMaxLength} characters.`,
      );
    if (!this.takeToken(player.id)) return this.fail(fx, connId, "rate_limited", "Slow down a little.");
    const persona = this.personaOf(player) as PersonaRecord;
    this.postMessage(
      fx,
      { id: randomId(), channelId, sender: { personaId: persona.id }, kind: "text", text, at: this.now() },
      { connId, clientMsgId },
    );
    return fx;
  }

  private createSideChat(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    otherIds: string[],
    clientReqId: string,
  ): Effects {
    if (this.state.phase !== "playing")
      return this.fail(fx, connId, "wrong_phase", "The game hasn't started.");
    const me = this.personaOf(player);
    if (!me || me.removed) return this.fail(fx, connId, "removed", "You can't start chats.");
    const others = [...new Set(otherIds)].filter((id) => id !== me.id);
    const valid =
      others.length > 0 &&
      others.every((id) => {
        const p = this.state.personas.find((x) => x.id === id);
        return p && !p.removed;
      });
    if (!valid) return this.fail(fx, connId, "invalid_members", "Pick at least one other persona.");
    const members = [...others, me.id].sort();

    const existing = this.state.channels.find(
      (c) =>
        c.kind === "side" &&
        c.memberPersonaIds.length === members.length &&
        c.memberPersonaIds.every((m, i) => m === members[i]),
    );
    if (existing) {
      fx.send.push({ connId, msg: { type: "channel", channel: toChannel(existing), clientReqId } });
      return fx;
    }
    if (this.state.channels.filter((c) => c.kind === "side").length >= LIMITS.maxSideChatsPerRoom) {
      return this.fail(fx, connId, "room_limit", "This room has reached its private-chat limit.");
    }
    const channel: ChannelRecord = {
      id: randomId(),
      kind: "side",
      memberPersonaIds: members,
      createdAt: this.now(),
    };
    this.state.channels.push(channel);
    for (const [cid, th] of this.conns) {
      const p = this.playerByToken(th);
      if (!p || !this.canSee(p, channel)) continue;
      fx.send.push({
        connId: cid,
        msg:
          cid === connId
            ? { type: "channel", channel: toChannel(channel), clientReqId }
            : { type: "channel", channel: toChannel(channel) },
      });
    }
    this.touch(fx);
    return fx;
  }

  private typing(fx: Effects, connId: string, player: PlayerRecord, channelId: string): Effects {
    if (!this.state.settings.typingIndicators) return fx;
    if (this.checkCanPost(player, channelId)) return fx; // silently ignore
    const persona = this.personaOf(player) as PersonaRecord;
    const key = `${persona.id}:${channelId}`;
    const now = this.now();
    if (now - (this.lastTyping.get(key) ?? 0) < TYPING_MIN_INTERVAL_MS) return fx;
    this.lastTyping.set(key, now);
    const channel = this.channelById(channelId) as ChannelRecord;
    for (const [cid, th] of this.conns) {
      if (cid === connId || th === player.tokenHash) continue;
      const p = this.playerByToken(th);
      if (p && this.canSee(p, channel)) {
        fx.send.push({ connId: cid, msg: { type: "typing", channelId, personaId: persona.id } });
      }
    }
    return fx;
  }

  // ---------- kick (all phases) ----------

  private kick(
    fx: Effects,
    connId: string,
    actor: PlayerRecord,
    playerId: string | undefined,
    personaId: string | undefined,
  ): Effects {
    if (!this.isHost(actor)) return this.fail(fx, connId, "not_host", "Only the host can do that.");
    if ((playerId === undefined) === (personaId === undefined)) {
      return this.fail(fx, connId, "invalid_message", "Pick one player or persona.");
    }
    let target: PlayerRecord | undefined;
    if (playerId !== undefined) target = this.state.players.find((p) => p.id === playerId);
    else if (this.state.phase === "playing") {
      const persona = this.state.personas.find((p) => p.id === personaId);
      target = persona ? this.state.players.find((p) => p.id === persona.ownerPlayerId) : undefined;
    }
    // Note: kicking yourself via your own persona is refused with the same error as an
    // unknown target, so this can't be used to probe which persona is the host's.
    if (!target || target.removed || target.id === actor.id) {
      return this.fail(fx, connId, "unknown_player", "That player isn't here.");
    }
    if (this.state.phase === "playing" && !this.state.settings.allowKickInGame) {
      return this.fail(fx, connId, "kick_disabled", "Removing players during the game is turned off.");
    }

    this.state.bannedTokenHashes.push(target.tokenHash);
    for (const [cid, th] of this.conns) {
      if (th === target.tokenHash) {
        fx.send.push({ connId: cid, msg: { type: "kicked" } });
        fx.close.push({ connId: cid, code: CLOSE_CODES.kicked, reason: "kicked" });
        this.conns.delete(cid);
      }
    }

    if (this.state.phase === "playing") {
      // Open reveal (ADR 0002): the pairing can't stay hidden once the player vanishes,
      // so everyone learns it at the same moment, host included.
      const persona = this.personaOf(target) as PersonaRecord;
      target.removed = true;
      persona.removed = true;
      const general = this.state.channels.find((c) => c.kind === "general");
      this.touch(fx);
      this.broadcastRoom(fx);
      if (general) {
        this.postMessage(fx, {
          id: randomId(),
          channelId: general.id,
          sender: { host: true },
          kind: "text",
          text: `${target.name} has been removed. They were playing ${persona.name}.`,
          at: this.now(),
        });
      }
    } else {
      // Lobby or setup: nothing is public yet, so the player simply disappears.
      this.deletePlayer(fx, target);
      this.broadcastRoom(fx);
    }
    return fx;
  }

  // ---------- helpers ----------

  private postMessage(
    fx: Effects,
    message: ChatMessage,
    echo?: { connId: string; clientMsgId: string },
  ): void {
    if (this.messages.length >= LIMITS.maxMessagesPerRoom) return;
    const channel = this.channelById(message.channelId);
    if (!channel) return;
    this.messages.push(message);
    fx.appendMessages.push(message);
    for (const [cid, th] of this.conns) {
      const p = this.playerByToken(th);
      if (!p || !this.canSee(p, channel)) continue;
      fx.send.push({
        connId: cid,
        msg:
          echo && cid === echo.connId
            ? { type: "message", message, clientMsgId: echo.clientMsgId }
            : { type: "message", message },
      });
    }
    this.touch(fx);
  }

  private checkCanPost(player: PlayerRecord, channelId: string): ErrorCode | null {
    if (this.state.phase !== "playing") return "wrong_phase";
    if (player.removed) return "removed";
    const persona = this.personaOf(player);
    if (!persona || persona.removed) return "removed";
    const channel = this.channelById(channelId);
    if (!channel || !this.canSee(player, channel)) return "unknown_channel";
    if (this.messages.length >= LIMITS.maxMessagesPerRoom) return "room_limit";
    return null;
  }

  private canSee(player: PlayerRecord, channel: ChannelRecord): boolean {
    if (player.removed) return false;
    if (channel.kind === "general") return true;
    const persona = this.personaOf(player);
    return !!persona && channel.memberPersonaIds.includes(persona.id);
  }

  private sendChatSnapshot(fx: Effects, connId: string, player: PlayerRecord): void {
    const visible = this.state.channels.filter((c) => this.canSee(player, c));
    const ids = new Set(visible.map((c) => c.id));
    const perChannel = new Map<string, ChatMessage[]>();
    for (const m of this.messages) {
      if (!ids.has(m.channelId)) continue;
      const list = perChannel.get(m.channelId) ?? [];
      list.push(m);
      perChannel.set(m.channelId, list);
    }
    const messages = [...perChannel.values()]
      .flatMap((list) => list.slice(-LIMITS.historyPerChannel))
      .sort((a, b) => a.at - b.at);
    fx.send.push({ connId, msg: { type: "chat", channels: visible.map(toChannel), messages } });
  }

  private takeToken(playerId: string): boolean {
    const now = this.now();
    const b = this.buckets.get(playerId) ?? { tokens: LIMITS.messageBurst, at: now };
    const refill = Math.floor((now - b.at) / LIMITS.messageRefillMs);
    if (refill > 0) {
      b.tokens = Math.min(LIMITS.messageBurst, b.tokens + refill);
      b.at += refill * LIMITS.messageRefillMs;
    }
    if (b.tokens <= 0) {
      this.buckets.set(playerId, b);
      return false;
    }
    b.tokens -= 1;
    this.buckets.set(playerId, b);
    return true;
  }

  private ensureDraft(player: PlayerRecord): PersonaRecord {
    let persona = this.personaOf(player);
    if (!persona) {
      persona = {
        id: randomId(),
        ownerPlayerId: player.id,
        name: "",
        color: PERSONA_COLORS[0],
        pronouns: "",
        age: "",
        profession: "",
        location: "",
        bio: "",
        avatarFile: null,
        removed: false,
      };
      this.state.personas.push(persona);
    }
    return persona;
  }

  /** Fully deletes a player (lobby/setup), including any persona draft and media. */
  private deletePlayer(fx: Effects, player: PlayerRecord): void {
    this.state.players = this.state.players.filter((p) => p.id !== player.id);
    if (player.avatarFile) fx.deleteMedia.push(player.avatarFile);
    const persona = this.personaOf(player);
    if (persona) {
      if (persona.avatarFile) fx.deleteMedia.push(persona.avatarFile);
      this.state.personas = this.state.personas.filter((p) => p.id !== persona.id);
    }
    if (this.state.hostPlayerId === player.id) {
      // Hand host to the longest-standing remaining player.
      this.state.hostPlayerId = this.state.players[0]?.id ?? null;
    }
    this.touch(fx);
  }

  private personaOf(player: PlayerRecord): PersonaRecord | undefined {
    return this.state.personas.find((p) => p.ownerPlayerId === player.id);
  }

  private channelById(id: string): ChannelRecord | undefined {
    return this.state.channels.find((c) => c.id === id);
  }

  private isHost(player: PlayerRecord): boolean {
    return this.state.hostPlayerId === player.id;
  }

  private playerByToken(tokenHash: string): PlayerRecord | undefined {
    return this.state.players.find((p) => p.tokenHash === tokenHash);
  }

  private isTokenConnected(tokenHash: string): boolean {
    for (const th of this.conns.values()) if (th === tokenHash) return true;
    return false;
  }

  private isNameTaken(name: string, exceptPlayerId?: string): boolean {
    const key = nameKey(name);
    return this.state.players.some((p) => p.id !== exceptPlayerId && nameKey(p.name) === key);
  }

  private touch(fx: Effects): void {
    this.state.lastActivityAt = this.now();
    fx.persist = true;
  }

  private fail(fx: Effects, connId: string, code: ErrorCode, message: string): Effects {
    fx.send.push({ connId, msg: errorMsg(code, message) });
    return fx;
  }

  private sendRoom(fx: Effects, connId: string): void {
    const tokenHash = this.conns.get(connId);
    const self = tokenHash ? this.playerByToken(tokenHash) : undefined;
    const persona = self ? this.personaOf(self) : undefined;
    fx.send.push({
      connId,
      msg: {
        type: "room",
        room: toPublicRoom(this.state, (id) => this.isPlayerConnected(id)),
        selfId: self?.id ?? null,
        selfPersonaId: this.state.phase === "playing" && persona ? persona.id : null,
        draft: this.state.phase === "setup" && persona ? toDraft(this.state, persona) : null,
      },
    });
  }

  private broadcastRoom(fx: Effects): void {
    for (const connId of this.conns.keys()) this.sendRoom(fx, connId);
  }

  private isPlayerConnected(playerId: string): boolean {
    const p = this.state.players.find((x) => x.id === playerId);
    return p ? this.isTokenConnected(p.tokenHash) : false;
  }
}

function errorMsg(code: ErrorCode, message: string): ServerMessage {
  return { type: "error", code, message };
}

function postErrorText(code: ErrorCode): string {
  switch (code) {
    case "wrong_phase":
      return "The game isn't in progress.";
    case "removed":
      return "You were removed from this game.";
    case "unknown_channel":
      return "That chat doesn't exist.";
    case "room_limit":
      return "This room has reached its message limit.";
    default:
      return "You can't post there.";
  }
}
