/**
 * Platform-independent room logic. The Durable Object (RoomServer.ts) is a thin
 * adapter around this class, so all rules and all outbound messages can be
 * unit-tested without Cloudflare.
 *
 * Inputs: connection events and validated client messages.
 * Outputs: an `Effects` object saying what to send to whom, which connections to
 * close, which media to delete, and whether state changed (persist).
 */
import {
  type ClientMessage,
  type ErrorCode,
  LIMITS,
  nameKey,
  randomId,
  type ServerMessage,
  sanitizeDisplayName,
} from "@ai/shared";
import { toPublicRoom } from "./serialize";
import type { PlayerRecord, RoomState } from "./state";

export interface Effects {
  send: Array<{ connId: string; msg: ServerMessage }>;
  close: Array<{ connId: string; code: number; reason: string }>;
  deleteMedia: string[];
  persist: boolean;
}

export const CLOSE_CODES = {
  roomNotFound: 4004,
  kicked: 4001,
  banned: 4003,
} as const;

function emptyEffects(): Effects {
  return { send: [], close: [], deleteMedia: [], persist: false };
}

export class RoomCore {
  /** connId → token hash for live connections. Rebuilt by the adapter after hibernation. */
  private readonly conns = new Map<string, string>();

  constructor(
    public state: RoomState,
    private readonly now: () => number = Date.now,
  ) {}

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
    const wasConnected = this.playerByToken(tokenHash) ? this.isTokenConnected(tokenHash) : true;
    this.conns.set(connId, tokenHash);
    if (!wasConnected) {
      // A known player came back online: everyone's roster changes.
      this.broadcastRoom(fx);
    } else {
      this.sendRoom(fx, connId);
    }
    return fx;
  }

  disconnect(connId: string): Effects {
    const fx = emptyEffects();
    const tokenHash = this.conns.get(connId);
    this.conns.delete(connId);
    if (tokenHash && this.playerByToken(tokenHash) && !this.isTokenConnected(tokenHash)) {
      this.broadcastRoom(fx);
    }
    return fx;
  }

  // ---------- messages ----------

  handle(connId: string, msg: ClientMessage): Effects {
    const tokenHash = this.conns.get(connId);
    if (!tokenHash) return emptyEffects();
    switch (msg.type) {
      case "join":
        return this.join(connId, tokenHash, msg.name);
      case "updateProfile":
        return this.updateProfile(connId, tokenHash, msg.name, msg.clearAvatar === true);
      case "leave":
        return this.leave(connId, tokenHash);
      case "kick":
        return this.kick(connId, tokenHash, msg.playerId);
    }
  }

  /** Called by the upload endpoint after the image has been validated and stored. */
  setAvatar(tokenHash: string, file: string): { ok: true; fx: Effects } | { ok: false; code: ErrorCode } {
    const player = this.playerByToken(tokenHash);
    if (!player) return { ok: false, code: "not_in_room" };
    const fx = emptyEffects();
    if (player.avatarFile) fx.deleteMedia.push(player.avatarFile);
    player.avatarFile = file;
    this.touch(fx);
    this.broadcastRoom(fx);
    return { ok: true, fx };
  }

  private join(connId: string, tokenHash: string, rawName: string): Effects {
    const fx = emptyEffects();
    if (this.playerByToken(tokenHash))
      return this.fail(fx, connId, "already_joined", "You're already in this room.");
    if (this.state.phase !== "lobby")
      return this.fail(fx, connId, "room_full", "This game has already started.");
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
    connId: string,
    tokenHash: string,
    rawName: string | undefined,
    clearAvatar: boolean,
  ): Effects {
    const fx = emptyEffects();
    const player = this.playerByToken(tokenHash);
    if (!player) return this.fail(fx, connId, "not_in_room", "Join the room first.");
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

  private leave(connId: string, tokenHash: string): Effects {
    const fx = emptyEffects();
    const player = this.playerByToken(tokenHash);
    if (!player) return this.fail(fx, connId, "not_in_room", "You're not in this room.");
    this.removePlayer(fx, player);
    return fx;
  }

  private kick(connId: string, tokenHash: string, targetId: string): Effects {
    const fx = emptyEffects();
    const actor = this.playerByToken(tokenHash);
    if (!actor || actor.id !== this.state.hostPlayerId) {
      return this.fail(fx, connId, "not_host", "Only the host can do that.");
    }
    const target = this.state.players.find((p) => p.id === targetId);
    if (!target || target.id === actor.id)
      return this.fail(fx, connId, "unknown_player", "That player isn't here.");

    this.state.bannedTokenHashes.push(target.tokenHash);
    for (const [cid, th] of this.conns) {
      if (th === target.tokenHash) {
        fx.send.push({ connId: cid, msg: { type: "kicked" } });
        fx.close.push({ connId: cid, code: CLOSE_CODES.kicked, reason: "kicked" });
        this.conns.delete(cid);
      }
    }
    this.removePlayer(fx, target);
    return fx;
  }

  // ---------- helpers ----------

  private removePlayer(fx: Effects, player: PlayerRecord): void {
    this.state.players = this.state.players.filter((p) => p.id !== player.id);
    if (player.avatarFile) fx.deleteMedia.push(player.avatarFile);
    if (this.state.hostPlayerId === player.id) {
      // Hand host to the longest-standing remaining player.
      this.state.hostPlayerId = this.state.players[0]?.id ?? null;
    }
    this.touch(fx);
    this.broadcastRoom(fx);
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
    fx.send.push({
      connId,
      msg: {
        type: "room",
        room: toPublicRoom(this.state, (id) => this.isPlayerConnected(id)),
        selfId: self?.id ?? null,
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
