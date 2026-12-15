// Playful copy the server picks at random (ADR 0005 §2). Edit freely: only the wording lives here.

export type ResultBand = "all" | "most" | "some" | "none" | "noVote";

/** Which line pool fits a score. `voted` is false when the player had no ballot and no saved picks. */
export function resultBand(correct: number, possible: number, voted: boolean): ResultBand {
  if (!voted) return "noVote";
  if (possible > 0 && correct === possible) return "all";
  if (correct === 0) return "none";
  return correct * 2 >= possible ? "most" : "some";
}

export const RESULT_LINES: Record<ResultBand, readonly string[]> = {
  all: [
    "You got everyone! Good sleuthing!",
    "A perfect read. Nobody can hide from you.",
    "Flawless. Are you sure you're not cheating?",
    "Every single one. Detective of the year.",
  ],
  most: [
    "Sharp eyes! You're onto most of them.",
    "Nearly there. Somebody's still fooling you.",
    "Solid work. The rest are sweating now.",
    "Good instincts. Trust them a little more.",
  ],
  some: [
    "A start! The truth is out there.",
    "Some hits, some misses. Keep digging.",
    "You've cracked a few. The others are laughing.",
    "Not bad. Not great. Very human.",
  ],
  none: [
    "Zero. Bold strategy.",
    "Not a single one. They're good, or you're trusting.",
    "A clean sweep of wrong answers. Impressive, honestly.",
    "Nobody guessed right? Your friends are better liars than you thought.",
  ],
  noVote: ["You didn't vote, so no points this round.", "No picks, no points. Next time, guess wildly!"],
};

/** Prefix when the vote closed before the player submitted and their saved picks counted. */
export const SAVED_PICKS_NOTE = "The vote closed before you submitted, so we counted the picks you'd made.";

/** A random line from a pool. */
export function pickLine(pool: readonly string[]): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return pool[(n[0] as number) % pool.length] as string;
}
