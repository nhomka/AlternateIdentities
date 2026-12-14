/**
 * The ONLY place where server state is turned into data that is sent to clients.
 *
 * Every field is copied explicitly (never spread a record), so adding a private
 * field to the state can't leak by accident. The secrecy tests in
 * core.secrecy.test.ts check these outputs.
 */
import {
  type Channel,
  nameKey,
  type PersonaDraft,
  type PublicPersona,
  type PublicPlayer,
  type PublicRoom,
} from "@ai/shared";
import type { ChannelRecord, PersonaRecord, PlayerRecord, RoomState } from "./state";

export function mediaUrl(roomCode: string, file: string): string {
  return `/media/${roomCode}/${file}`;
}

export function toPublicPlayer(state: RoomState, player: PlayerRecord, connected: boolean): PublicPlayer {
  const out: PublicPlayer = {
    id: player.id,
    name: player.name,
    avatarUrl: player.avatarFile ? mediaUrl(state.code, player.avatarFile) : null,
    isHost: state.hostPlayerId === player.id,
  };
  // Presence is lobby-only: after that it could reveal who is behind a persona.
  if (state.phase === "lobby") out.connected = connected;
  if (state.phase === "setup") out.ready = player.ready;
  if (player.removed) out.removed = true;
  return out;
}

export function toPublicPersona(state: RoomState, p: PersonaRecord): PublicPersona {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    pronouns: p.pronouns,
    age: p.age,
    profession: p.profession,
    location: p.location,
    bio: p.bio,
    avatarUrl: p.avatarFile ? mediaUrl(state.code, p.avatarFile) : null,
    removed: p.removed,
    // The pairing is public only for players the host removed (announced in chat).
    revealedPlayerId: p.removed ? p.ownerPlayerId : null,
  };
}

/** Your own draft during setup. Only ever sent to its owner. */
export function toDraft(state: RoomState, p: PersonaRecord): PersonaDraft {
  return {
    id: p.id,
    name: p.name,
    color: p.color,
    pronouns: p.pronouns,
    age: p.age,
    profession: p.profession,
    location: p.location,
    bio: p.bio,
    avatarUrl: p.avatarFile ? mediaUrl(state.code, p.avatarFile) : null,
  };
}

export function toPublicRoom(state: RoomState, isConnected: (playerId: string) => boolean): PublicRoom {
  return {
    code: state.code,
    phase: state.phase,
    settings: {
      typingIndicators: state.settings.typingIndicators,
      allowKickInGame: state.settings.allowKickInGame,
    },
    players: state.players.map((p) => toPublicPlayer(state, p, isConnected(p.id))),
    // Personas are public only once play begins, listed alphabetically (never in join order).
    personas:
      state.phase === "playing"
        ? state.personas
            .map((p) => toPublicPersona(state, p))
            .sort((a, b) => nameKey(a.name).localeCompare(nameKey(b.name)))
        : [],
  };
}

export function toChannel(c: ChannelRecord): Channel {
  return { id: c.id, kind: c.kind, memberPersonaIds: [...c.memberPersonaIds], createdAt: c.createdAt };
}
