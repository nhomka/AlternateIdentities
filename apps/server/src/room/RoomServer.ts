/**
 * Durable Object for one room: a thin adapter between Cloudflare/PartyServer and
 * RoomCore. Responsibilities: persistence (state record + message table),
 * hibernation recovery, executing effects (send/close/delete media/store
 * messages), the alarm (game timers + room expiry), and the RPC methods the Worker calls.
 */
import {
  type ChatMessage,
  type ErrorCode,
  LIMITS,
  parseClientMessage,
  ROOM_TTL_MS,
  randomId,
} from "@ai/shared";
import { type Connection, type ConnectionContext, Server } from "partyserver";
import { isValidDeviceToken, sha256Hex } from "../crypto";
import type { Env } from "../env";
import { sanitizeJpeg } from "../media/jpeg";
import { settleDuplicate } from "./connections";
import { CLOSE_CODES, type Effects, RoomCore } from "./core";
import { mediaUrl } from "./serialize";
import { createRoomState, migrateState, type RoomState } from "./state";

interface ConnState {
  tokenHash: string;
  /** Random per socket, so a socket can tell itself apart from others sharing its connection id. */
  nonce?: string;
}

type UploadResult = { ok: true; url: string } | { ok: false; status: number; error: string };

const STATE_KEY = "state";

const ERROR_STATUS: Partial<Record<ErrorCode, number>> = {
  not_in_room: 403,
  wrong_phase: 409,
  removed: 403,
  unknown_channel: 404,
  rate_limited: 429,
  room_limit: 409,
  drawing_closed: 409,
};

export class RoomServer extends Server<Env> {
  static override options = { hibernate: true };

  private core: RoomCore | null = null;

  override async onStart(): Promise<void> {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL)",
    );
    const raw = await this.ctx.storage.get<RoomState>(STATE_KEY);
    if (!raw) return;
    const messages = this.ctx.storage.sql
      .exec<{ body: string }>("SELECT body FROM messages ORDER BY seq")
      .toArray()
      .map((row) => JSON.parse(row.body) as ChatMessage);
    this.core = new RoomCore(migrateState(raw), Date.now, messages);
    if (this.core.ensureHostChannels()) await this.persist();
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
    this.core = new RoomCore(createRoomState(this.name, creatorTokenHash, Date.now()));
    await this.persist();
    return true;
  }

  async getInfo(): Promise<{ exists: boolean; joinable: boolean }> {
    if (!this.core) return { exists: false, joinable: false };
    const s = this.core.state;
    return { exists: true, joinable: s.phase === "lobby" && s.players.length < LIMITS.maxPlayers };
  }

  /** Real-profile photo (lobby). */
  async uploadAvatar(tokenHash: string, body: ArrayBuffer): Promise<UploadResult> {
    return this.storeImage(body, LIMITS.avatarMaxBytes, (file, core) => core.setAvatar(tokenHash, file));
  }

  /** Persona photo (setup). */
  async uploadPersonaAvatar(tokenHash: string, body: ArrayBuffer): Promise<UploadResult> {
    return this.storeImage(body, LIMITS.avatarMaxBytes, (file, core) =>
      core.setPersonaAvatar(tokenHash, file),
    );
  }

  /** Image message (playing). */
  async uploadChatImage(tokenHash: string, channelId: string, body: ArrayBuffer): Promise<UploadResult> {
    // Check permissions before storing anything.
    const problem = this.core?.canPostImage(tokenHash, channelId);
    if (problem) return { ok: false, status: ERROR_STATUS[problem] ?? 400, error: problem };
    return this.storeImage(body, LIMITS.chatImageMaxBytes, (file, core) =>
      core.postImage(tokenHash, channelId, mediaUrl(this.name, file)),
    );
  }

  /** Your drawing in the running drawing round (ADR 0007). Held until the gallery. */
  async uploadDrawing(tokenHash: string, body: ArrayBuffer): Promise<UploadResult> {
    const problem = this.core?.canSubmitDrawing(tokenHash);
    if (problem) return { ok: false, status: ERROR_STATUS[problem] ?? 400, error: problem };
    return this.storeImage(body, LIMITS.drawingMaxBytes, (file, core) => core.submitDrawing(tokenHash, file));
  }

  /**
   * Validates and sanitizes a JPEG, stores it under a random name, then lets the
   * core attach it. If the core refuses, the stored file is deleted again.
   */
  private async storeImage(
    body: ArrayBuffer,
    maxBytes: number,
    attach: (file: string, core: RoomCore) => { ok: true; fx: Effects } | { ok: false; code: ErrorCode },
  ): Promise<UploadResult> {
    if (!this.core) return { ok: false, status: 404, error: "room_not_found" };
    if (body.byteLength > maxBytes) return { ok: false, status: 413, error: "too_large" };
    const clean = sanitizeJpeg(new Uint8Array(body));
    if (!clean.ok) return { ok: false, status: 415, error: "invalid_image" };

    // Random file name: reveals nothing about who uploaded it or when.
    const file = `${randomId()}.jpg`;
    await this.env.MEDIA.put(this.mediaKey(file), clean.bytes, {
      httpMetadata: { contentType: "image/jpeg" },
    });
    const result = attach(file, this.core);
    if (!result.ok) {
      await this.env.MEDIA.delete(this.mediaKey(file));
      return { ok: false, status: ERROR_STATUS[result.code] ?? 400, error: result.code };
    }
    await this.apply(result.fx);
    return { ok: true, url: mediaUrl(this.name, file) };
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
    const nonce = randomId();
    conn.setState({ tokenHash, nonce } satisfies ConnState);
    // A device that reconnects under its old connection id (phone slept, network
    // changed) can find its previous socket still half-open here.
    const others = this.socketsOf(conn.id).filter((c) => (c.state as ConnState | null)?.nonce !== nonce);
    if (others.length) {
      const tokens = others.map((c) => (c.state as ConnState | null)?.tokenHash ?? null);
      if (settleDuplicate(tokenHash, tokens) === "refuse") {
        conn.close(1008, "connection id in use");
        return;
      }
      for (const old of others) old.close(CLOSE_CODES.replaced, "replaced");
    }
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
    // A replaced (or refused) socket closing must not disconnect the live one sharing its id.
    if (this.socketsOf(conn.id).length) return;
    await this.apply(this.core.disconnect(conn.id));
  }

  // ---------- alarm: game timers, then expiry ----------

  override async onAlarm(): Promise<void> {
    if (!this.core) return;
    // Game deadlines (round timer, vote timer, auto-prompts). apply() re-arms the alarm.
    await this.apply(this.core.tick());
    const expiresAt = this.core.state.lastActivityAt + ROOM_TTL_MS;
    if (Date.now() < expiresAt) {
      await this.scheduleAlarm();
      return;
    }
    // Delete everything: media, state, messages, and connections.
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
    // Store before sending, so a message nobody can reload never gets shown.
    for (const m of fx.appendMessages) {
      this.ctx.storage.sql.exec("INSERT INTO messages (body) VALUES (?)", JSON.stringify(m));
    }
    // Not getConnection(): it throws when two sockets share an id, which would
    // stop everyone after that recipient from getting the message.
    for (const { connId, msg } of fx.send) {
      for (const c of this.socketsOf(connId)) c.send(JSON.stringify(msg));
    }
    for (const { connId, code, reason } of fx.close) {
      for (const c of this.socketsOf(connId)) c.close(code, reason);
    }
    if (fx.deleteMedia.length) {
      await this.env.MEDIA.delete(fx.deleteMedia.map((f) => this.mediaKey(f)));
    }
    if (fx.persist) await this.persist();
  }

  private async persist(): Promise<void> {
    if (!this.core) return;
    await this.ctx.storage.put(STATE_KEY, this.core.state);
    await this.scheduleAlarm();
  }

  /** One alarm per Durable Object: the next game deadline, or else expiry (one TTL after the last activity). */
  private async scheduleAlarm(): Promise<void> {
    if (!this.core) return;
    const expiry = this.core.state.lastActivityAt + ROOM_TTL_MS;
    const deadline = this.core.nextDeadline();
    await this.ctx.storage.setAlarm(deadline !== null ? Math.min(deadline, expiry) : expiry);
  }

  /** Open sockets with this connection id (usually one; briefly two while a stale one is replaced). */
  private socketsOf(connId: string): Connection[] {
    return [...this.getConnections(connId)].filter((c) => c.id === connId);
  }

  private mediaKey(file: string): string {
    return `${this.name}/${file}`;
  }
}
