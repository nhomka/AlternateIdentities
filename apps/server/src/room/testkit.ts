/** Test helpers: a RoomCore plus fake connections that record every message they receive. */
import { type ClientMessage, PERSONA_COLORS, type PersonaInput, type ServerMessage } from "@ai/shared";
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
  readonly stored: unknown[] = [];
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
    this.stored.push(...fx.appendMessages);
  }

  /** Lobby → setup → playing with one persona per player (`personaNames[i]` for `players[i]`). */
  playThrough(host: FakeConn, players: FakeConn[], personaNames: string[]): void {
    this.send(host, { type: "startGame" });
    players.forEach((p, i) => {
      this.send(p, { type: "savePersona", persona: persona(personaNames[i] as string) });
      this.send(p, { type: "setReady", ready: true });
    });
    this.send(host, { type: "beginGame" });
  }

  static selfPersonaId(conn: FakeConn): string {
    const id = Harness.lastRoom(conn).selfPersonaId;
    if (!id) throw new Error("no persona yet");
    return id;
  }

  static generalId(conn: FakeConn): string {
    for (let i = conn.inbox.length - 1; i >= 0; i--) {
      const m = conn.inbox[i];
      if (m?.type === "chat") {
        const g = m.channels.find((c) => c.kind === "general");
        if (g) return g.id;
      }
    }
    throw new Error("no chat snapshot");
  }

  static of<T extends ServerMessage["type"]>(conn: FakeConn, type: T): Extract<ServerMessage, { type: T }>[] {
    return conn.inbox.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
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

export function persona(name: string, extra: Partial<PersonaInput> = {}): PersonaInput {
  return { name, color: PERSONA_COLORS[1], pronouns: "It", age: "32", profession: "Side table", ...extra };
}
