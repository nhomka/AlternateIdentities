/**
 * Secrecy guard: plays a scripted session and checks that nothing secret ever
 * reaches the wire. Extend this file whenever a new message type or a new kind
 * of secret (persona ownership, votes, private chats) is added.
 */
import { describe, expect, it } from "vitest";
import { Harness } from "./testkit";

describe("secrecy", () => {
  it("never sends device-token hashes or other private fields to any client", () => {
    const tokens = ["creator-hash", "tok-bravo-123", "tok-charlie-456", "tok-delta-789"];
    const h = new Harness("creator-hash");
    const [a, b, c] = [
      h.player(tokens[0] as string, "Alpha"),
      h.player(tokens[1] as string, "Bravo"),
      h.player(tokens[2] as string, "Charlie"),
    ];
    h.connect(tokens[3] as string); // a spectator who hasn't joined
    h.send(b, { type: "updateProfile", name: "Bravo Two" });
    const up = h.core.setAvatar(tokens[2] as string, "pic.jpg");
    if (up.ok) h.apply(up.fx);
    h.send(a, { type: "kick", playerId: Harness.lastRoom(c).selfId as string });
    h.send(b, { type: "leave" });

    expect(h.wire.length).toBeGreaterThan(10);
    for (const raw of h.wire) {
      for (const t of tokens) expect(raw).not.toContain(t);
      for (const field of ["tokenHash", "creatorTokenHash", "bannedTokenHashes", "joinedAt", "avatarFile"]) {
        expect(raw).not.toContain(field);
      }
    }
  });

  it("only exposes the documented player fields", () => {
    const h = new Harness();
    const a = h.player("creator-hash", "Alpha");
    const player = Harness.lastRoom(a).room.players[0];
    expect(Object.keys(player ?? {}).sort()).toEqual(["avatarUrl", "connected", "id", "isHost", "name"]);
  });
});
