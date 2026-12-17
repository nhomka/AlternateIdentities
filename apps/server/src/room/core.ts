/**
 * Platform-independent room logic. The Durable Object (RoomServer.ts) is a thin
 * adapter around this class, so all rules and all outbound messages can be
 * unit-tested without Cloudflare.
 *
 * Inputs: connection events, validated client messages, and upload results.
 * Outputs: an `Effects` object saying what to send to whom, which connections to
 * close, which media to delete, which messages to store, and whether state changed.
 *
 * Secrecy (see ADR 0002, 0003): nothing sent from here may link a player to a persona,
 * except the recipient's own persona and players the host removed during play, until
 * the game is finished. Ballots and per-player scores reach only their owner, and so do
 * drawings until the gallery posts them all at once (ADR 0007).
 */
import {
  type Ballot,
  type ChatMessage,
  type ClientMessage,
  correctCount,
  DRAWING_PROMPTS,
  drawingPromptById,
  type ErrorCode,
  FLOW,
  type HostTag,
  LIMITS,
  nameKey,
  PERSONA_COLORS,
  type PersonaInput,
  PROMPTS,
  pickLine,
  promptById,
  RESULT_LINES,
  randomId,
  resultBand,
  SAVED_PICKS_NOTE,
  type ServerMessage,
  sanitizeDisplayName,
  sanitizeField,
  sanitizeMultiline,
  type Takeover,
} from "@ai/shared";
import { drawing } from "./minigames/drawing";
import type { MinigameContext } from "./minigames/types";
import { eligiblePlayers, mediaUrl, toChannel, toDraft, toPublicRoom, toReveal } from "./serialize";
import type { ChannelRecord, GameRecord, PersonaRecord, PlayerRecord, RoomState } from "./state";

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
  /** A newer socket from the same device took over this connection id. */
  replaced: 4009,
} as const;

const TYPING_MIN_INTERVAL_MS = 1500;
const MINUTE = 60_000;
/** Breathing room around a scheduled drawing round (before the vote, after another drawing round). */
const DRAWING_GAP_MS = 15_000;
const MINIGAME_RUNNING = "Wait for the drawing round to finish (or end it) first.";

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
    if (player && !player.removed && (this.state.phase === "playing" || this.state.phase === "finished")) {
      this.sendChatSnapshot(fx, connId, player);
      const g = this.state.game;
      if (this.state.phase === "playing" && g?.stage === "voting") {
        fx.send.push({ connId, msg: this.myVoteMsg(g, player) });
      }
      const mine = this.myDrawingFile(player);
      if (mine) fx.send.push({ connId, msg: { type: "myDrawing", url: mediaUrl(this.state.code, mine) } });
      if (this.state.phase === "finished") {
        fx.send.push({ connId, msg: { type: "reveal", reveal: toReveal(this.state) } });
      }
    }
    return fx;
  }

  /**
   * Rooms that were already playing before Host channels existed get one per persona.
   * Returns true if state changed (the adapter then persists it, so the IDs stay stable).
   */
  ensureHostChannels(): boolean {
    if (this.state.phase !== "playing" && this.state.phase !== "finished") return false;
    let changed = false;
    for (const persona of this.state.personas) {
      if (!this.hostChannelOf(persona)) {
        this.state.channels.push(this.newHostChannel(persona));
        changed = true;
      }
    }
    return changed;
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
      case "startVote":
        return this.hostAction(fx, connId, player, ["chat"], () => {
          // A running minigame ends by itself first; the host waits (or ends it) rather than cut it off.
          if (this.state.game?.minigame) this.fail(fx, connId, "minigame_running", MINIGAME_RUNNING);
          else this.openVote(fx);
        });
      case "startDrawing":
        return this.hostAction(fx, connId, player, ["chat"], () =>
          this.startDrawing(fx, connId, player, msg.promptId, msg.text, msg.seconds),
        );
      case "endMinigame":
        return this.hostAction(fx, connId, player, ["chat"], () => this.endMinigame(fx, connId));
      case "savePicks":
        return this.savePicks(fx, connId, player, msg.guesses);
      case "closeVote":
        return this.hostAction(fx, connId, player, ["voting"], () => this.closeVote(fx));
      case "nextRound":
        return this.hostAction(fx, connId, player, ["results"], () => this.nextRound(fx, connId));
      case "endGame":
        return this.hostAction(fx, connId, player, ["chat"], () => this.endGame(fx));
      case "reveal":
        return this.hostAction(fx, connId, player, ["results"], () => this.reveal(fx, connId));
      case "sendPrompt":
        return this.hostAction(fx, connId, player, ["chat"], () =>
          this.sendPrompt(fx, connId, player, msg.promptId, msg.text),
        );
      case "submitVote":
        return this.submitVote(fx, connId, player, msg.guesses);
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

  /** Can this device send a drawing right now? (Checked before the upload is stored.) */
  canSubmitDrawing(tokenHash: string): ErrorCode | null {
    const player = this.playerByToken(tokenHash);
    if (!player) return "not_in_room";
    if (this.state.phase !== "playing") return "wrong_phase";
    const persona = this.personaOf(player);
    if (player.removed || !persona || persona.removed) return "removed";
    const m = this.state.game?.minigame;
    if (m?.kind !== "drawing" || !drawing.accepting(this.minigameCtx(emptyEffects()), m))
      return "drawing_closed";
    return null;
  }

  /** Your drawing for the running drawing round. Called after the image was validated and stored. */
  submitDrawing(tokenHash: string, file: string): Result {
    const problem = this.canSubmitDrawing(tokenHash);
    if (problem) return { ok: false, code: problem };
    const player = this.playerByToken(tokenHash) as PlayerRecord;
    const persona = this.personaOf(player) as PersonaRecord;
    const fx = emptyEffects();
    const ctx = this.minigameCtx(fx);
    const m = (this.state.game as GameRecord).minigame as NonNullable<GameRecord["minigame"]>;
    drawing.submit(ctx, m, persona.id, file);
    // Your own drawing goes back only to you; everyone else learns only the new count.
    for (const [cid, th] of this.conns) {
      if (th === player.tokenHash) {
        fx.send.push({ connId: cid, msg: { type: "myDrawing", url: mediaUrl(this.state.code, file) } });
      }
    }
    this.touch(fx);
    if (drawing.allDone(ctx, m)) this.finishMinigame(fx);
    else this.broadcastRoom(fx);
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
    msg: Extract<ClientMessage, { type: "updateSettings" }>,
  ): Effects {
    if (!this.isHost(player)) return this.fail(fx, connId, "not_host", "Only the host can do that.");
    if (this.state.phase !== "lobby" && this.state.phase !== "setup")
      return this.fail(fx, connId, "wrong_phase", "Settings are locked during play.");
    const s = this.state.settings;
    if (msg.typingIndicators !== undefined) s.typingIndicators = msg.typingIndicators;
    if (msg.allowKickInGame !== undefined) s.allowKickInGame = msg.allowKickInGame;
    if (msg.rounds !== undefined) s.rounds = msg.rounds;
    if (msg.publicResults !== undefined) s.publicResults = msg.publicResults;
    if (msg.roundTimerMinutes !== undefined) s.roundTimerMinutes = msg.roundTimerMinutes;
    if (msg.voteTimerMinutes !== undefined) s.voteTimerMinutes = msg.voteTimerMinutes;
    if (msg.autoPromptMinutes !== undefined) s.autoPromptMinutes = msg.autoPromptMinutes;
    if (msg.drawingRounds !== undefined) {
      // Stored in a stable order: round numbers ascending, then "final".
      const nums = msg.drawingRounds.filter((r): r is number => r !== "final").sort((a, b) => a - b);
      s.drawingRounds = msg.drawingRounds.includes("final") ? [...nums, "final"] : nums;
    }
    if (msg.drawingStartMinutes !== undefined) s.drawingStartMinutes = msg.drawingStartMinutes;
    if (msg.drawingSeconds !== undefined) s.drawingSeconds = msg.drawingSeconds;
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
    for (const persona of this.state.personas) this.state.channels.push(this.newHostChannel(persona));
    this.state.game = {
      round: 1,
      stage: "chat",
      final: this.state.settings.rounds <= 1,
      roundEndsAt: null,
      voteEndsAt: null,
      nextPromptAt: null,
      advanceAt: null,
      ballots: {},
      picks: {},
      history: [],
      usedPromptIds: [],
      minigame: null,
      nextDrawingAt: null,
      usedDrawingPromptIds: [],
    };
    this.scheduleChatTimers(this.state.game);
    this.touch(fx);
    this.broadcastRoom(fx);
    for (const [cid, th] of this.conns) {
      const p = this.playerByToken(th);
      if (p) this.sendChatSnapshot(fx, cid, p);
    }
    this.announceRound(fx);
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
    if (this.state.game && this.state.game.stage !== "chat")
      return this.fail(fx, connId, "chat_closed", "Chat reopens when the next round starts.");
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

  // ---------- game loop (ADR 0003) ----------

  /** Timers: called by the adapter's alarm. Runs whatever is due. */
  tick(): Effects {
    const fx = emptyEffects();
    const g = this.state.game;
    if (!g || this.state.phase !== "playing") return fx;
    const now = this.now();
    // Minigames first, so a drawing round that ends as the round timer runs out posts its gallery
    // before the vote opens (openVote would finish it anyway).
    if (g.minigame && now >= g.minigame.endsAt + FLOW.drawingGraceMs) this.finishMinigame(fx);
    if (g.stage === "chat" && g.nextDrawingAt !== null && now >= g.nextDrawingAt) {
      if (g.minigame) {
        // A drawing round the host started is still running: the scheduled one waits for it.
        g.nextDrawingAt = g.minigame.endsAt + FLOW.drawingGraceMs + DRAWING_GAP_MS;
        this.touch(fx);
        this.broadcastRoom(fx);
      } else {
        g.nextDrawingAt = null;
        this.beginDrawing(fx, this.pickDrawingPrompt(g).text, this.state.settings.drawingSeconds);
      }
    }
    if (g.stage === "chat" && g.roundEndsAt !== null && now >= g.roundEndsAt) {
      this.openVote(fx);
    } else if (g.stage === "voting" && g.voteEndsAt !== null && now >= g.voteEndsAt) {
      this.closeVote(fx);
    } else if (g.stage === "results" && g.advanceAt !== null && now >= g.advanceAt) {
      // The game moves on by itself (ADR 0004 §4), unless the host already skipped ahead.
      if (g.final) this.doReveal(fx);
      else this.startNextRound(fx);
    }
    if (g.stage === "chat" && g.nextPromptAt !== null && now >= g.nextPromptAt) {
      this.postPrompt(fx, this.pickPrompt(g).text);
      const every = this.state.settings.autoPromptMinutes;
      g.nextPromptAt = every ? now + every * MINUTE : null;
      this.touch(fx);
    }
    return fx;
  }

  /** The earliest game deadline, for the adapter's alarm (null if none). */
  nextDeadline(): number | null {
    const g = this.state.game;
    if (!g || this.state.phase !== "playing") return null;
    const times = [
      g.roundEndsAt,
      g.voteEndsAt,
      g.nextPromptAt,
      g.advanceAt,
      g.nextDrawingAt,
      g.minigame ? g.minigame.endsAt + FLOW.drawingGraceMs : null,
    ].filter((t): t is number => t !== null);
    return times.length ? Math.min(...times) : null;
  }

  /** Runs a host-only game action if the game is in one of `stages`. */
  private hostAction(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    stages: GameRecord["stage"][],
    run: () => void,
  ): Effects {
    if (!this.isHost(player)) return this.fail(fx, connId, "not_host", "Only the host can do that.");
    const g = this.state.game;
    if (this.state.phase !== "playing" || !g)
      return this.fail(fx, connId, "wrong_phase", "The game isn't in progress.");
    if (!stages.includes(g.stage))
      return this.fail(fx, connId, "wrong_stage", "You can't do that right now.");
    run();
    return fx;
  }

  private openVote(fx: Effects): void {
    const g = this.state.game as GameRecord;
    // The round timer ran out mid-minigame: it ends now (its gallery is posted), then the vote opens.
    if (g.minigame) this.finishMinigame(fx);
    g.nextDrawingAt = null;
    g.stage = "voting";
    g.ballots = {};
    g.picks = {};
    g.roundEndsAt = null;
    g.nextPromptAt = null;
    const minutes = this.state.settings.voteTimerMinutes;
    g.voteEndsAt = minutes ? this.now() + minutes * MINUTE : null;
    this.touch(fx);
    this.broadcastRoom(fx);
    this.hostPost(
      fx,
      this.generalChannel(),
      g.final
        ? "Final vote! Lock in who's behind each persona. No turning back now, and it counts double. Chat reopens after the vote."
        : `Round ${g.round} vote is open: match every persona to a player. Chat reopens after the vote.`,
      "vote",
    );
    this.takeoverAll(fx, { kind: "voteOpened", round: g.round, final: g.final });
  }

  private submitVote(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    guesses: Record<string, string>,
  ): Effects {
    const g = this.state.game;
    if (this.state.phase !== "playing" || !g)
      return this.fail(fx, connId, "wrong_phase", "The game isn't in progress.");
    if (g.stage !== "voting") return this.fail(fx, connId, "wrong_stage", "There's no vote open.");
    const ballot = this.validPicks(player, guesses, true);
    if (!ballot) {
      return this.fail(fx, connId, "invalid_vote", "Match every other persona to a different player.");
    }
    g.ballots[player.id] = ballot;
    this.sendMyVote(fx, player);
    this.touch(fx);
    if (this.allVoted(g)) this.closeVote(fx);
    else this.broadcastRoom(fx); // the vote count changed (a count only)
    return fx;
  }

  /**
   * Picks saved before submitting (ADR 0005). Stored for this voter only: nothing is sent to
   * anyone, so saving reveals nothing (not even that someone is still deciding).
   */
  private savePicks(
    fx: Effects,
    connId: string,
    player: PlayerRecord,
    guesses: Record<string, string>,
  ): Effects {
    const g = this.state.game;
    if (this.state.phase !== "playing" || !g)
      return this.fail(fx, connId, "wrong_phase", "The game isn't in progress.");
    if (g.stage !== "voting") return this.fail(fx, connId, "wrong_stage", "There's no vote open.");
    const picks = this.validPicks(player, guesses, false);
    if (!picks) return this.fail(fx, connId, "invalid_vote", "Pick a different player for each persona.");
    g.picks[player.id] = picks;
    this.touch(fx);
    return fx;
  }

  /**
   * Checks a voter's picks: only other, active personas; only other, eligible players; nobody
   * picked twice. With `complete`, every other persona must be covered (a ballot). Returns the
   * picks in a clean object, or null if invalid. Depends only on the voter's own persona.
   */
  private validPicks(
    player: PlayerRecord,
    guesses: Record<string, string>,
    complete: boolean,
  ): Ballot | null {
    const me = this.personaOf(player) as PersonaRecord;
    const personaIds = new Set(
      this.state.personas.filter((p) => !p.removed && p.id !== me.id).map((p) => p.id),
    );
    const candidates = new Set(
      eligiblePlayers(this.state)
        .filter((p) => p.id !== player.id)
        .map((p) => p.id),
    );
    const entries = Object.entries(guesses);
    const valid =
      entries.every(([pid, pick]) => personaIds.has(pid) && candidates.has(pick)) &&
      new Set(entries.map(([, pick]) => pick)).size === entries.length &&
      (!complete || entries.length === personaIds.size);
    if (!valid) return null;
    const out: Ballot = {};
    for (const [pid, pick] of entries) out[pid] = pick;
    return out;
  }

  private closeVote(fx: Effects): void {
    const g = this.state.game as GameRecord;
    const voters = eligiblePlayers(this.state);
    const voterIds = voters.map((p) => p.id);
    // A submitted ballot counts; otherwise any saved picks do (ADR 0005).
    const ballots: Record<string, Ballot> = {};
    const fromSavedPicks = new Set<string>();
    for (const id of voterIds) {
      const b = g.ballots[id];
      const saved = g.picks[id];
      if (b) ballots[id] = b;
      else if (saved && Object.keys(saved).length > 0) {
        ballots[id] = saved;
        fromSavedPicks.add(id);
      }
    }
    g.history.push({ round: g.round, final: g.final, eligibleVoterIds: voterIds, ballots });
    g.ballots = {};
    g.picks = {};
    g.stage = "results";
    g.voteEndsAt = null;
    // Chat stays closed during a short intermission, then the game moves on by itself.
    g.advanceAt = this.now() + (g.final ? FLOW.drumrollMs : FLOW.intermissionMs);
    this.touch(fx);
    this.broadcastRoom(fx);

    const active = this.state.personas.filter((p) => !p.removed);
    const truth: Record<string, string> = {};
    for (const p of active) truth[p.id] = p.ownerPlayerId;
    const possible = voters.length - 1;
    const label = g.final ? "Final vote" : `Round ${g.round}`;

    // Public summary (only if the room shows it): counts per persona, never who.
    const summary = this.state.settings.publicResults
      ? [...active]
          .sort((a, b) => nameKey(a.name).localeCompare(nameKey(b.name)))
          .map((p) => ({
            personaId: p.id,
            identifiedBy: voterIds.filter(
              (v) => v !== p.ownerPlayerId && ballots[v]?.[p.id] === p.ownerPlayerId,
            ).length,
            of: possible,
          }))
      : null;

    // Private: each player's own score goes only to their Host channel and their own connections.
    for (const voter of voters) {
      const correct = correctCount(ballots[voter.id], truth);
      const persona = this.personaOf(voter);
      const channel = persona ? this.hostChannelOf(persona) : undefined;
      const voted = ballots[voter.id] !== undefined;
      const saved = fromSavedPicks.has(voter.id);
      // The line depends only on this voter's own score, which only they receive.
      const line = pickLine(RESULT_LINES[resultBand(correct, possible, voted)]);
      const text = voted
        ? `${label}: ${saved ? `${SAVED_PICKS_NOTE} ` : ""}${line} You matched ${correct} of ${possible}.`
        : `${label}: ${line}`;
      this.hostPost(fx, channel, text, "results");
      this.takeoverPlayer(fx, voter, {
        kind: "results",
        round: g.round,
        final: g.final,
        correct,
        possible,
        line,
        fromSavedPicks: saved,
        summary,
      });
    }
    if (summary) {
      const names = new Map(active.map((p) => [p.id, p.name]));
      const lines = summary.map(
        (s) => `${names.get(s.personaId)}: identified by ${s.identifiedBy} of ${s.of}`,
      );
      this.hostPost(fx, this.generalChannel(), `${label} results\n${lines.join("\n")}`, "results");
    }
    if (g.final) {
      this.hostPost(
        fx,
        this.generalChannel(),
        "That was the final vote. Revealing who was who in a moment…",
        "results",
      );
    }
  }

  private nextRound(fx: Effects, connId: string): void {
    if ((this.state.game as GameRecord).final) {
      this.fail(fx, connId, "wrong_stage", "That was the final round: reveal instead.");
      return;
    }
    this.startNextRound(fx);
  }

  private startNextRound(fx: Effects): void {
    const g = this.state.game as GameRecord;
    g.advanceAt = null;
    g.round += 1;
    g.final = g.round >= this.state.settings.rounds;
    g.stage = "chat";
    this.scheduleChatTimers(g);
    this.touch(fx);
    this.broadcastRoom(fx);
    this.announceRound(fx);
  }

  private endGame(fx: Effects): void {
    const g = this.state.game as GameRecord;
    if (g.final) return;
    g.final = true;
    // "Final" in the drawing schedule follows the round that's actually final. A round that was
    // scheduled by number already has (or had) its drawing round.
    const s = this.state.settings;
    if (s.drawingRounds.includes("final") && !s.drawingRounds.includes(g.round)) {
      g.nextDrawingAt = this.drawingStartTime(g);
    }
    this.touch(fx);
    this.broadcastRoom(fx);
    this.hostPost(
      fx,
      this.generalChannel(),
      "This is now the final round: the next vote is the last one.",
      "round",
    );
  }

  private reveal(fx: Effects, connId: string): void {
    if (!(this.state.game as GameRecord).final) {
      this.fail(fx, connId, "wrong_stage", "Play the final round first.");
      return;
    }
    this.doReveal(fx);
  }

  private doReveal(fx: Effects): void {
    const g = this.state.game as GameRecord;
    this.hostPost(fx, this.generalChannel(), "The game is over. Here's who was who!", "end");
    this.state.phase = "finished";
    g.roundEndsAt = null;
    g.voteEndsAt = null;
    g.nextPromptAt = null;
    g.advanceAt = null;
    this.touch(fx);
    this.broadcastRoom(fx);
    const reveal = toReveal(this.state);
    for (const [cid, th] of this.conns) {
      const p = this.playerByToken(th);
      if (p && !p.removed) fx.send.push({ connId: cid, msg: { type: "reveal", reveal } });
    }
  }

  private sendPrompt(
    fx: Effects,
    connId: string,
    host: PlayerRecord,
    promptId: string | undefined,
    rawText: string | undefined,
  ): void {
    const g = this.state.game as GameRecord;
    let text: string | null;
    if (rawText !== undefined) text = sanitizeMultiline(rawText, LIMITS.promptMaxLength);
    else if (promptId !== undefined) {
      const prompt = promptById(promptId);
      text = prompt?.text ?? null;
      if (prompt && !g.usedPromptIds.includes(prompt.id)) g.usedPromptIds.push(prompt.id);
    } else text = this.pickPrompt(g).text;
    if (!text) {
      this.fail(fx, connId, "invalid_prompt", `Prompts must be 1–${LIMITS.promptMaxLength} characters.`);
      return;
    }
    if (!this.takeToken(host.id)) {
      this.fail(fx, connId, "rate_limited", "Slow down a little.");
      return;
    }
    this.postPrompt(fx, text);
  }

  private postPrompt(fx: Effects, text: string): void {
    const g = this.state.game as GameRecord;
    this.hostPost(fx, this.generalChannel(), text, "prompt");
    this.takeoverAll(fx, { kind: "prompt", round: g.round, text });
  }

  /** A random library prompt not used yet in this room (starts over once all are used). */
  private pickPrompt(g: GameRecord) {
    let unused = PROMPTS.filter((p) => !g.usedPromptIds.includes(p.id));
    if (unused.length === 0) {
      g.usedPromptIds = [];
      unused = [...PROMPTS];
    }
    const prompt = unused[Math.floor(Math.random() * unused.length)] as (typeof PROMPTS)[number];
    g.usedPromptIds.push(prompt.id);
    return prompt;
  }

  private announceRound(fx: Effects): void {
    const g = this.state.game as GameRecord;
    const total = g.final ? g.round : Math.max(g.round, this.state.settings.rounds);
    this.hostPost(
      fx,
      this.generalChannel(),
      g.final && total > 1
        ? `Round ${g.round} of ${total} begins. This is the final round.`
        : `Round ${g.round} of ${total} begins.`,
      "round",
    );
    this.takeoverAll(fx, { kind: "roundStarted", round: g.round, totalRounds: total, final: g.final });
  }

  private scheduleChatTimers(g: GameRecord): void {
    const { roundTimerMinutes, autoPromptMinutes, drawingRounds } = this.state.settings;
    const now = this.now();
    g.roundEndsAt = roundTimerMinutes ? now + roundTimerMinutes * MINUTE : null;
    g.nextPromptAt = autoPromptMinutes ? now + autoPromptMinutes * MINUTE : null;
    g.voteEndsAt = null;
    const scheduled = drawingRounds.includes(g.round) || (g.final && drawingRounds.includes("final"));
    g.nextDrawingAt = scheduled ? this.drawingStartTime(g) : null;
  }

  /**
   * When a scheduled drawing round starts: the set minutes from now, but always early enough to
   * finish (drawing time, grace and a short gap) before the round timer opens the vote.
   */
  private drawingStartTime(g: GameRecord): number {
    const { drawingStartMinutes, drawingSeconds } = this.state.settings;
    const now = this.now();
    const wanted = now + drawingStartMinutes * MINUTE;
    if (g.roundEndsAt === null) return wanted;
    const latest = g.roundEndsAt - drawingSeconds * 1000 - FLOW.drawingGraceMs - DRAWING_GAP_MS;
    return Math.max(now + DRAWING_GAP_MS, Math.min(wanted, latest));
  }

  // ---------- minigames (ADR 0007) ----------

  private startDrawing(
    fx: Effects,
    connId: string,
    host: PlayerRecord,
    promptId: string | undefined,
    rawText: string | undefined,
    seconds: number,
  ): void {
    const g = this.state.game as GameRecord;
    if (g.minigame) {
      this.fail(fx, connId, "minigame_running", MINIGAME_RUNNING);
      return;
    }
    let text: string | null;
    if (rawText !== undefined) text = sanitizeMultiline(rawText, LIMITS.promptMaxLength);
    else if (promptId !== undefined) {
      const prompt = drawingPromptById(promptId);
      text = prompt?.text ?? null;
      if (prompt && !g.usedDrawingPromptIds.includes(prompt.id)) g.usedDrawingPromptIds.push(prompt.id);
    } else text = this.pickDrawingPrompt(g).text;
    if (!text) {
      this.fail(fx, connId, "invalid_prompt", `Prompts must be 1–${LIMITS.promptMaxLength} characters.`);
      return;
    }
    if (!this.takeToken(host.id)) {
      this.fail(fx, connId, "rate_limited", "Slow down a little.");
      return;
    }
    this.beginDrawing(fx, text, seconds);
  }

  private beginDrawing(fx: Effects, prompt: string, seconds: number): void {
    const g = this.state.game as GameRecord;
    const m = drawing.start(this.minigameCtx(fx), { prompt, seconds });
    g.minigame = m;
    this.touch(fx);
    this.broadcastRoom(fx);
    this.hostPost(
      fx,
      this.generalChannel(),
      `Drawing round! ${prompt} You have ${seconds} seconds. The drawings go up here when time's up.`,
      "drawing",
    );
    this.takeoverAll(fx, { kind: "drawingStarted", prompt, endsAt: m.endsAt });
  }

  /**
   * Host: stop drawing now. Drawing time ends at once, but late drawings (auto-sent at the
   * buzzer) still get the grace period, unless everyone has already sent one.
   */
  private endMinigame(fx: Effects, connId: string): void {
    const g = this.state.game as GameRecord;
    const m = g.minigame;
    if (!m) {
      this.fail(fx, connId, "no_minigame", "There's no minigame running.");
      return;
    }
    if (drawing.allDone(this.minigameCtx(fx), m)) {
      this.finishMinigame(fx);
      return;
    }
    const now = this.now();
    if (m.endsAt > now) {
      m.endsAt = now;
      this.touch(fx);
      this.broadcastRoom(fx);
    }
  }

  private finishMinigame(fx: Effects): void {
    const g = this.state.game as GameRecord;
    const m = g.minigame;
    if (!m) return;
    g.minigame = null;
    drawing.finish(this.minigameCtx(fx), m);
    this.touch(fx);
    this.broadcastRoom(fx);
  }

  /** A random library drawing prompt not used yet in this room (starts over once all are used). */
  private pickDrawingPrompt(g: GameRecord) {
    let unused = DRAWING_PROMPTS.filter((p) => !g.usedDrawingPromptIds.includes(p.id));
    if (unused.length === 0) {
      g.usedDrawingPromptIds = [];
      unused = [...DRAWING_PROMPTS];
    }
    const prompt = unused[Math.floor(Math.random() * unused.length)] as (typeof DRAWING_PROMPTS)[number];
    g.usedDrawingPromptIds.push(prompt.id);
    return prompt;
  }

  /** Your own stored drawing in the running drawing round, if any. */
  private myDrawingFile(player: PlayerRecord): string | null {
    const m = this.state.phase === "playing" ? this.state.game?.minigame : null;
    const persona = this.personaOf(player);
    return (m && persona && m.submissions[persona.id]) || null;
  }

  /** What a minigame may touch (minigames/types.ts): personas, General, media. Never players. */
  private minigameCtx(fx: Effects): MinigameContext {
    return {
      now: () => this.now(),
      activePersonas: () =>
        this.state.personas
          .filter((p) => !p.removed)
          .sort((a, b) => nameKey(a.name).localeCompare(nameKey(b.name))),
      hostPost: (text, tag) => this.hostPost(fx, this.generalChannel(), text, tag),
      postImageAs: (personaId, imageUrl, at) => {
        const general = this.generalChannel();
        if (!general) return;
        this.postMessage(fx, {
          id: randomId(),
          channelId: general.id,
          sender: { personaId },
          kind: "image",
          imageUrl,
          at,
        });
      },
      postAutoTextAs: (personaId, text, at) => {
        const general = this.generalChannel();
        if (!general) return;
        this.postMessage(fx, {
          id: randomId(),
          channelId: general.id,
          sender: { personaId },
          kind: "text",
          text,
          auto: true,
          at,
        });
      },
      mediaUrl: (file) => mediaUrl(this.state.code, file),
      deleteMedia: (file) => {
        fx.deleteMedia.push(file);
      },
      announce: (takeover) => this.takeoverAll(fx, takeover),
    };
  }

  private allVoted(g: GameRecord): boolean {
    return eligiblePlayers(this.state).every((p) => g.ballots[p.id]);
  }

  /**
   * A player was removed mid-vote: their ballot goes, and so do all guesses about
   * their persona or naming them (their pairing is public now). Every voter gets
   * their own updated ballot back.
   */
  private dropFromBallots(fx: Effects, g: GameRecord, target: PlayerRecord, persona: PersonaRecord): void {
    delete g.ballots[target.id];
    delete g.picks[target.id];
    for (const picks of Object.values(g.picks)) {
      delete picks[persona.id];
      for (const [pid, playerId] of Object.entries(picks)) if (playerId === target.id) delete picks[pid];
    }
    for (const [voterId, ballot] of Object.entries(g.ballots)) {
      delete ballot[persona.id];
      for (const [pid, playerId] of Object.entries(ballot)) if (playerId === target.id) delete ballot[pid];
      const voter = this.state.players.find((p) => p.id === voterId);
      if (voter) this.sendMyVote(fx, voter);
    }
  }

  private sendMyVote(fx: Effects, player: PlayerRecord): void {
    const g = this.state.game as GameRecord;
    for (const [cid, th] of this.conns) {
      if (th === player.tokenHash) {
        fx.send.push({ connId: cid, msg: this.myVoteMsg(g, player) });
      }
    }
  }

  /** Your submitted ballot, or else your saved picks (ADR 0005). Only ever sent to you. */
  private myVoteMsg(g: GameRecord, player: PlayerRecord): ServerMessage {
    const ballot = g.ballots[player.id];
    return {
      type: "myVote",
      round: g.round,
      guesses: ballot ?? g.picks[player.id] ?? null,
      submitted: ballot !== undefined,
    };
  }

  private takeoverAll(fx: Effects, takeover: Takeover): void {
    for (const [cid, th] of this.conns) {
      const p = this.playerByToken(th);
      if (p && !p.removed) fx.send.push({ connId: cid, msg: { type: "takeover", takeover } });
    }
  }

  private takeoverPlayer(fx: Effects, player: PlayerRecord, takeover: Takeover): void {
    for (const [cid, th] of this.conns) {
      if (th === player.tokenHash) fx.send.push({ connId: cid, msg: { type: "takeover", takeover } });
    }
  }

  private hostPost(fx: Effects, channel: ChannelRecord | undefined, text: string, tag: HostTag): void {
    if (!channel) return;
    this.postMessage(fx, {
      id: randomId(),
      channelId: channel.id,
      sender: { host: true },
      tag,
      kind: "text",
      text,
      at: this.now(),
    });
  }

  private generalChannel(): ChannelRecord | undefined {
    return this.state.channels.find((c) => c.kind === "general");
  }

  private hostChannelOf(persona: PersonaRecord): ChannelRecord | undefined {
    return this.state.channels.find((c) => c.kind === "host" && c.memberPersonaIds[0] === persona.id);
  }

  private newHostChannel(persona: PersonaRecord): ChannelRecord {
    return { id: randomId(), kind: "host", memberPersonaIds: [persona.id], createdAt: this.now() };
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
    if (this.state.phase === "finished") return this.fail(fx, connId, "wrong_phase", "The game is over.");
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
      const g = this.state.game;
      if (g?.stage === "voting") this.dropFromBallots(fx, g, target, persona);
      if (g?.minigame) drawing.dropPersona(this.minigameCtx(fx), g.minigame, persona.id);
      this.touch(fx);
      this.broadcastRoom(fx);
      this.hostPost(
        fx,
        this.generalChannel(),
        `${target.name} has been removed. They were playing ${persona.name}.`,
        "removed",
      );
      // Everyone left may now have voted, or drawn.
      if (g?.stage === "voting" && this.allVoted(g)) this.closeVote(fx);
      if (g?.minigame && drawing.allDone(this.minigameCtx(fx), g.minigame)) this.finishMinigame(fx);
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
    if (channel.kind === "host") return "read_only";
    // Chat is closed in every channel from the vote until the next round starts
    // (ADR 0003 Q3; ADR 0004 §4: the results intermission keeps it closed too).
    if (this.state.game && this.state.game.stage !== "chat") return "chat_closed";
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
