/**
 * Built-in drawing prompts for the drawing round (ADR 0007 §5). Original, written
 * for this game, so that the answer says something about the persona.
 * IDs are stable: rooms remember which prompts they've used.
 */
import type { Prompt } from "./prompts";

const TEXTS = [
  "Draw your persona's dream house.",
  "Draw what's in your persona's fridge.",
  "Draw your persona's worst haircut.",
  "Draw your persona's pet, real or imagined.",
  "Draw your persona at their job.",
  "Draw your persona's perfect breakfast.",
  "Draw the view from your persona's window.",
  "Draw your persona's car (or whatever gets them around).",
  "Draw your persona's favorite outfit.",
  "Draw your persona's hidden talent in action.",
  "Draw your persona's nemesis.",
  "Draw your persona's ideal vacation.",
  "Draw your persona's bedroom.",
  "Draw a self-portrait, as your persona.",
  "Draw your persona's signature dish.",
  "Draw your persona's biggest fear.",
  "Draw what your persona keeps in their pockets.",
  "Draw your persona's dream tattoo.",
  "Draw your persona's favorite place to hide.",
  "Draw your persona's lucky charm.",
  "Draw your persona as a superhero.",
  "Draw your persona's last really bad day.",
  "Draw the logo for your persona's small business.",
  "Draw your persona's ideal Friday night.",
  "Draw your persona's houseplant.",
  "Draw your persona's childhood hero.",
  "Draw your persona's go-to party trick.",
  "Draw your persona's most prized possession.",
  "Draw your persona on a first date.",
  "Draw your persona's guilty pleasure.",
];

export const DRAWING_PROMPTS: readonly Prompt[] = TEXTS.map((text, i) => ({
  id: `d${String(i + 1).padStart(2, "0")}`,
  text,
}));

export function drawingPromptById(id: string): Prompt | undefined {
  return DRAWING_PROMPTS.find((p) => p.id === id);
}
