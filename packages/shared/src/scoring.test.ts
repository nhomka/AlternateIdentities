import { describe, expect, it } from "vitest";
import { SCORING } from "./constants";
import { correctCount, type RoundBallots, score } from "./scoring";

// Truth: A plays pa, B plays pb, C plays pc.
const mapping = { pa: "A", pb: "B", pc: "C" };

describe("scoring", () => {
  it("counts correct guesses only", () => {
    expect(correctCount({ pb: "B", pc: "C" }, mapping)).toBe(2);
    expect(correctCount({ pb: "C", pc: "B" }, mapping)).toBe(0);
    expect(correctCount(undefined, mapping)).toBe(0);
    // A guess about a persona outside the mapping (e.g. removed) scores nothing.
    expect(correctCount({ px: "X" }, mapping)).toBe(0);
  });

  it("scores rounds, the final vote, and the stealth bonus", () => {
    const rounds: RoundBallots[] = [
      {
        round: 1,
        final: false,
        eligibleVoterIds: ["A", "B", "C"],
        ballots: { A: { pb: "B", pc: "C" }, B: { pa: "C", pc: "A" } }, // C didn't vote
      },
      {
        round: 2,
        final: true,
        eligibleVoterIds: ["A", "B", "C"],
        ballots: { A: { pb: "B", pc: "C" }, B: { pa: "A", pc: "C" }, C: { pa: "B", pb: "A" } },
      },
    ];
    const byId = Object.fromEntries(score(rounds, mapping, ["A", "B", "C"]).map((s) => [s.playerId, s]));
    // A: 2 right in round 1, 2 right in the final; B identified A in the final, C didn't → 1 stealth.
    expect(byId.A).toEqual({
      playerId: "A",
      perRound: [2 * SCORING.correct, 2 * SCORING.finalCorrect],
      stealth: 1 * SCORING.stealth,
      total: 2 + 4 + 1,
    });
    // B: 0 then 2 right; A identified B, C didn't → 1 stealth.
    expect(byId.B?.total).toBe(0 + 4 + 1);
    // C: no vote, then 0 right; A and B both identified C → no stealth.
    expect(byId.C).toEqual({ playerId: "C", perRound: [0, 0], stealth: 0, total: 0 });
  });

  it("gives stealth only against players who are still in the game", () => {
    const rounds: RoundBallots[] = [
      { round: 1, final: true, eligibleVoterIds: ["A", "B", "C"], ballots: { A: { pb: "C" } } },
    ];
    // C was removed after the vote: C's missing guess about B is not a stealth point for B.
    const [, b] = score(rounds, { pa: "A", pb: "B" }, ["A", "B"]);
    expect(b?.stealth).toBe(1); // only A, who guessed wrong about B
  });
});
