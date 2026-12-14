/**
 * The ONLY place where server state is turned into data that is sent to clients.
 *
 * Every field is copied explicitly (never spread a record), so adding a private
 * field to the state can't leak by accident. The secrecy tests in
 * core.secrecy.test.ts check these outputs.
 */
import type { PublicPlayer, PublicRoom } from "@ai/shared";
import type { PlayerRecord, RoomState } from "./state";

export function mediaUrl(roomCode: string, file: string): string {
  return `/media/${roomCode}/${file}`;
}

export function toPublicPlayer(state: RoomState, player: PlayerRecord, connected: boolean): PublicPlayer {
  return {
    id: player.id,
    name: player.name,
    avatarUrl: player.avatarFile ? mediaUrl(state.code, player.avatarFile) : null,
    isHost: state.hostPlayerId === player.id,
    connected,
  };
}

export function toPublicRoom(state: RoomState, isConnected: (playerId: string) => boolean): PublicRoom {
  return {
    code: state.code,
    phase: state.phase,
    players: state.players.map((p) => toPublicPlayer(state, p, isConnected(p.id))),
  };
}
