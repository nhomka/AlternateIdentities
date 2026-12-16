/**
 * The ONLY place where server state is turned into data that is sent to clients.
 *
 * Every field is copied explicitly (never spread a record), so adding a private
 * field to the state can't leak by accident. The secrecy tests in
 * core.secrecy.test.ts check these outputs.
 */
import {
  type Channel,
  type GameStatus,
  type MinigameStatus,
  nameKey,
  type PersonaDraft,
  type PublicPersona,
  type PublicPlayer,
  type PublicRoom,
  type RevealData,
  score,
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
      rounds: state.settings.rounds,
      publicResults: state.settings.publicResults,
      roundTimerMinutes: state.settings.roundTimerMinutes,
      voteTimerMinutes: state.settings.voteTimerMinutes,
      autoPromptMinutes: state.settings.autoPromptMinutes,
      drawingRounds: [...state.settings.drawingRounds],
      drawingStartMinutes: state.settings.drawingStartMinutes,
      drawingSeconds: state.settings.drawingSeconds,
    },
    players: state.players.map((p) => toPublicPlayer(state, p, isConnected(p.id))),
    // Personas are public only once play begins, listed alphabetically (never in join order).
    personas:
      state.phase === "playing" || state.phase === "finished"
        ? state.personas
            .map((p) => toPublicPersona(state, p))
            .sort((a, b) => nameKey(a.name).localeCompare(nameKey(b.name)))
        : [],
    game: toGameStatus(state),
  };
}

/** Players who can vote and be guessed: everyone the host hasn't removed. */
export function eligiblePlayers(state: RoomState): PlayerRecord[] {
  return state.players.filter((p) => !p.removed);
}

/** Progress only: counts, never who voted or what. */
export function toGameStatus(state: RoomState): GameStatus | null {
  const g = state.game;
  if (!g) return null;
  const eligible = eligiblePlayers(state);
  return {
    round: g.round,
    totalRounds: g.final ? g.round : Math.max(g.round, state.settings.rounds),
    stage: g.stage,
    final: g.final,
    roundEndsAt: g.roundEndsAt,
    voteEndsAt: g.voteEndsAt,
    advanceAt: g.stage === "results" ? g.advanceAt : null,
    votedCount: g.stage === "voting" ? eligible.filter((p) => g.ballots[p.id]).length : 0,
    eligibleCount: eligible.length,
    minigame: toMinigameStatus(state),
    nextDrawingAt: g.stage === "chat" ? g.nextDrawingAt : null,
  };
}

/** The running minigame: the prompt, the deadline and a count. Never who sent what, or when. */
function toMinigameStatus(state: RoomState): MinigameStatus | null {
  const m = state.game?.minigame;
  if (!m) return null;
  const active = state.personas.filter((p) => !p.removed);
  return {
    kind: m.kind,
    prompt: m.prompt,
    endsAt: m.endsAt,
    doneCount: active.filter((p) => m.submissions[p.id]).length,
    eligibleCount: active.length,
  };
}

/**
 * The end-of-game payload: the mapping, every ballot and the scores.
 * Throws unless the game is finished, so it can't be sent early by mistake.
 */
export function toReveal(state: RoomState): RevealData {
  if (state.phase !== "finished" || !state.game) throw new Error("reveal before the game is finished");
  const active = eligiblePlayers(state).map((p) => p.id);
  const scoringMap: Record<string, string> = {};
  for (const p of state.personas) if (!p.removed) scoringMap[p.id] = p.ownerPlayerId;
  return {
    mapping: state.personas.map((p) => ({ personaId: p.id, playerId: p.ownerPlayerId })),
    rounds: state.game.history.map((r) => ({
      round: r.round,
      final: r.final,
      eligibleVoterIds: [...r.eligibleVoterIds],
      ballots: structuredClone(r.ballots),
    })),
    scores: score(state.game.history, scoringMap, active).sort((a, b) => b.total - a.total),
  };
}

export function toChannel(c: ChannelRecord): Channel {
  return { id: c.id, kind: c.kind, memberPersonaIds: [...c.memberPersonaIds], createdAt: c.createdAt };
}
