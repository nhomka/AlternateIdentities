/**
 * Durable Object for one room: a thin adapter between Cloudflare/PartyServer and
 * RoomCore. Responsibilities: persistence, hibernation recovery, executing
 * effects (send/close/delete media), room expiry, and the RPC methods the Worker
 * calls (create, info, avatar upload).
 */
import { LIMITS, parseClientMessage, ROOM_TTL_MS, randomId } from "@ai/shared";
import { type Connection, type ConnectionContext, Server } from "partyserver";
import { isValidDeviceToken, sha256Hex } from "../crypto";
import type { Env } from "../env";
import { sanitizeJpeg } from "../media/jpeg";
import { CLOSE_CODES, type Effects, RoomCore } from "./core";
import { mediaUrl } from "./serialize";
import { createRoomState, type RoomState } from "./state";

interface ConnState {
  tokenHash: string;
}

const STATE_KEY = "state";

export class RoomServer extends Server<Env> {
  static override options = { hibernate: true };

  private core: RoomCore | null = null;

  override async onStart(): Promise<void> {
    const state = await this.ctx.storage.get<RoomState>(STATE_KEY);
    if (!state) return;
    this.core = new RoomCore(state);
    // After hibernation, live sockets survive but in-memory state doesn't: rebuild it.
    for (const conn of this.getConnections()) {
      const st = conn.state as ConnState | null;
      if (st?.tokenHash) this.core.restoreConnection(conn.id, st.tokenHash);
    }
  }

  // ---------- RPC (called by the Worker only, never directly by clients) ----------

  /** Initializes a new room. Returns false if this code is already in use. */
  async createRoom(creatorTokenHash: string): Promise<boolean> {
    if (this.core) return false;
    const state = createRoomState(this.name, creatorTokenHash, Date.now());
    this.core = new RoomCore(state);
    await this.persist();
    return true;
  }

  async getInfo(): Promise<{ exists: boolean; joinable: boolean }> {
    if (!this.core) return { exists: false, joinable: false };
    const s = this.core.state;
    return { exists: true, joinable: s.phase === "lobby" && s.players.length < LIMITS.maxPlayers };
  }

  async uploadAvatar(
    tokenHash: string,
    body: ArrayBuffer,
  ): Promise<{ ok: true; avatarUrl: string } | { ok: false; status: number; error: string }> {
    if (!this.core) return { ok: false, status: 404, error: "room_not_found" };
    if (body.byteLength > LIMITS.avatarMaxBytes) return { ok: false, status: 413, error: "too_large" };
    const clean = sanitizeJpeg(new Uint8Array(body));
    if (!clean.ok) return { ok: false, status: 415, error: "invalid_avatar" };

    // Random file name: reveals nothing about who uploaded it or when.
    const file = `${randomId()}.jpg`;
    const result = this.core.setAvatar(tokenHash, file);
    if (!result.ok) return { ok: false, status: 403, error: result.code };
    await this.env.MEDIA.put(this.mediaKey(file), clean.bytes, {
      httpMetadata: { contentType: "image/jpeg" },
    });
    await this.apply(result.fx);
    return { ok: true, avatarUrl: mediaUrl(this.name, file) };
  }

  // ---------- WebSocket lifecycle ----------

  override async onConnect(conn: Connection, ctx: ConnectionContext): Promise<void> {
    const token = new URL(ctx.request.url).searchParams.get("token");
    if (!this.core) {
      conn.send(
        JSON.stringify({
          type: "error",
          code: "room_not_found",
          message: "This room doesn't exist (or has expired).",
        }),
      );
      conn.close(CLOSE_CODES.roomNotFound, "room_not_found");
      return;
    }
    if (!isValidDeviceToken(token)) {
      conn.close(1008, "invalid token");
      return;
    }
    const tokenHash = await sha256Hex(token);
    conn.setState({ tokenHash } satisfies ConnState);
    await this.apply(this.core.connect(conn.id, tokenHash));
  }

  override async onMessage(conn: Connection, raw: string | ArrayBuffer): Promise<void> {
    if (!this.core || typeof raw !== "string") return;
    const msg = parseClientMessage(raw);
    if (!msg) {
      conn.send(JSON.stringify({ type: "error", code: "invalid_message", message: "Malformed message." }));
      return;
    }
    await this.apply(this.core.handle(conn.id, msg));
  }

  override async onClose(conn: Connection): Promise<void> {
    if (!this.core) return;
    await this.apply(this.core.disconnect(conn.id));
  }

  // ---------- expiry ----------

  override async onAlarm(): Promise<void> {
    if (!this.core) return;
    const expiresAt = this.core.state.lastActivityAt + ROOM_TTL_MS;
    if (Date.now() < expiresAt) {
      await this.ctx.storage.setAlarm(expiresAt);
      return;
    }
    // Delete everything: media, state, and connections.
    const prefix = `${this.name}/`;
    let cursor: string | undefined;
    do {
      const page = await this.env.MEDIA.list({ prefix, cursor });
      if (page.objects.length) await this.env.MEDIA.delete(page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    for (const conn of this.getConnections()) conn.close(CLOSE_CODES.roomNotFound, "room_expired");
    this.core = null;
    await this.ctx.storage.deleteAll();
  }

  // ---------- effects ----------

  private async apply(fx: Effects): Promise<void> {
    for (const { connId, msg } of fx.send) {
      this.getConnection(connId)?.send(JSON.stringify(msg));
    }
    for (const { connId, code, reason } of fx.close) {
      this.getConnection(connId)?.close(code, reason);
    }
    if (fx.deleteMedia.length) {
      await this.env.MEDIA.delete(fx.deleteMedia.map((f) => this.mediaKey(f)));
    }
    if (fx.persist) await this.persist();
  }

  private async persist(): Promise<void> {
    if (!this.core) return;
    await this.ctx.storage.put(STATE_KEY, this.core.state);
    // Keep the expiry alarm one TTL after the latest activity.
    await this.ctx.storage.setAlarm(this.core.state.lastActivityAt + ROOM_TTL_MS);
  }

  private mediaKey(file: string): string {
    return `${this.name}/${file}`;
  }
}
