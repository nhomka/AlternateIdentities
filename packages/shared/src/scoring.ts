/**
 * Scoring (ADR 0003 §5). Pure, shared by the server (which computes the final
 * scoreboard) and tests. Tune the numbers in SCORING after playtests.
 */
import { SCORING } from "./constants";

/** One player's guesses: personaId → playerId. */
export type Ballot = Record<string, string>;

export interface RoundBallots {
  round: number;
  final: boolean;
  /** Players who could vote when the round's vote closed. */
  eligibleVoterIds: string[];
  /** voterPlayerId → ballot. Players who didn't submit are absent. */
  ballots: Record<string, Ballot>;
}

export interface PlayerScore {
  playerId: string;
  total: number;
  /** Points per round, in round order (final-vote points included in its round). */
  perRound: number[];
  stealth: number;
}

/** How many of a ballot's guesses are right. `mapping` is personaId → playerId. */
export function correctCount(ballot: Ballot | undefined, mapping: Record<string, string>): number {
  if (!ballot) return 0;
  let n = 0;
  for (const [personaId, playerId] of Object.entries(ballot)) {
    if (mapping[personaId] === playerId) n++;
  }
  return n;
}

/**
 * Scores for `playerIds` (normally the players not removed). `mapping` covers the
 * personas that count (removed players' personas are left out, so guesses about
 * them score nothing).
 */
export function score(
  rounds: RoundBallots[],
  mapping: Record<string, string>,
  playerIds: string[],
): PlayerScore[] {
  const personaOf = new Map(Object.entries(mapping).map(([personaId, playerId]) => [playerId, personaId]));
  const finalRound = rounds.find((r) => r.final);
  return playerIds.map((playerId) => {
    const perRound = rounds.map(
      (r) => correctCount(r.ballots[playerId], mapping) * (r.final ? SCORING.finalCorrect : SCORING.correct),
    );
    let stealth = 0;
    const myPersona = personaOf.get(playerId);
    if (finalRound && myPersona) {
      for (const voter of finalRound.eligibleVoterIds) {
        if (voter === playerId || !playerIds.includes(voter)) continue;
        if (finalRound.ballots[voter]?.[myPersona] !== playerId) stealth += SCORING.stealth;
      }
    }
    return { playerId, total: perRound.reduce((a, b) => a + b, 0) + stealth, perRound, stealth };
  });
}
