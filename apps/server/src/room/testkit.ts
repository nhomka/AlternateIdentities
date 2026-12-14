/** Test helpers: a RoomCore plus fake connections that record every message they receive. */
import type { ClientMessage, ServerMessage } from "@ai/shared";
import { type Effects, RoomCore } from "./core";
import { createRoomState } from "./state";

export interface FakeConn {
  id: string;
  tokenHash: string;
  inbox: ServerMessage[];
  closed: { code: number; reason: string } | null;
}

export class Harness {
  readonly core: RoomCore;
  readonly conns = new Map<string, FakeConn>();
  /** Every payload ever sent, serialized exactly as it would go over the wire. */
  readonly wire: string[] = [];
  readonly deletedMedia: string[] = [];
  private seq = 0;
  clock = 1_000_000;

  constructor(creatorTokenHash = "creator-hash") {
    this.core = new RoomCore(createRoomState("ABCDE", creatorTokenHash, this.clock), () => this.clock);
  }

  connect(tokenHash: string): FakeConn {
    const conn: FakeConn = { id: `c${++this.seq}`, tokenHash, inbox: [], closed: null };
    this.conns.set(conn.id, conn);
    this.apply(this.core.connect(conn.id, tokenHash));
    return conn;
  }

  disconnect(conn: FakeConn): void {
    this.apply(this.core.disconnect(conn.id));
    this.conns.delete(conn.id);
  }

  send(conn: FakeConn, msg: ClientMessage): void {
    this.apply(this.core.handle(conn.id, msg));
  }

  /** Connect + join in one step. */
  player(tokenHash: string, name: string): FakeConn {
    const c = this.connect(tokenHash);
    this.send(c, { type: "join", name });
    return c;
  }

  apply(fx: Effects): void {
    for (const { connId, msg } of fx.send) {
      const conn = this.conns.get(connId);
      if (!conn) throw new Error(`send to unknown connection ${connId}`);
      const raw = JSON.stringify(msg);
      this.wire.push(raw);
      conn.inbox.push(JSON.parse(raw));
    }
    for (const { connId, code, reason } of fx.close) {
      const conn = this.conns.get(connId);
      if (conn) conn.closed = { code, reason };
    }
    this.deletedMedia.push(...fx.deleteMedia);
  }

  static last(conn: FakeConn): ServerMessage | undefined {
    return conn.inbox[conn.inbox.length - 1];
  }

  static lastRoom(conn: FakeConn) {
    for (let i = conn.inbox.length - 1; i >= 0; i--) {
      const m = conn.inbox[i];
      if (m?.type === "room") return m;
    }
    throw new Error("no room message");
  }
}
