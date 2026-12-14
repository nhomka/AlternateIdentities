/**
 * Built-in chat prompts the host can send (ADR 0003 §6). Original, written for
 * this game. Keep them answerable in one or two lines, in character.
 * IDs are stable: rooms remember which prompts they've used.
 */
export interface Prompt {
  id: string;
  text: string;
}

const TEXTS = [
  "Describe your perfect Sunday.",
  "What's in your fridge right now?",
  "Confess a minor crime.",
  "What's the last thing you bought that you regret?",
  "Describe your bedroom in five words.",
  "What's your go-to karaoke song?",
  "What would you do with a free afternoon and $100?",
  "What's a food you refuse to eat?",
  "Tell us about your worst haircut.",
  "What's your most controversial opinion about breakfast?",
  "If you could only keep three apps, which ones?",
  "What's the strangest thing you believed as a child?",
  "Describe your dream vacation.",
  "What did you have for dinner last night?",
  "What's your hidden talent?",
  "What's the best gift you've ever received?",
  "Which fictional character would you trust with your secrets?",
  "What's your morning routine?",
  "What's the worst job you've ever had?",
  "Name a smell that instantly takes you back.",
  "What's your biggest pet peeve?",
  "What would your autobiography be called?",
  "Describe yourself as a weather forecast.",
  "What's the last thing that made you laugh out loud?",
  "What's a skill you'd love to learn?",
  "Who would play you in a movie?",
  "What's your comfort TV show?",
  "What's in your pockets or bag right now?",
  "What's the most adventurous thing you've ever eaten?",
  "Describe your ideal pet. It doesn't have to be real.",
  "What's your favorite way to waste time?",
  "What's a hill you're willing to die on?",
  "Tell us about a time you got lost.",
  "What's the best advice you've ever ignored?",
  "If you opened a restaurant, what would it serve?",
  "What's the first concert you went to?",
  "What's your most-used emoji, and why?",
  "Describe your handwriting.",
  "What's a rule you always break?",
  "What would you name a boat?",
  "What's your idea of a terrible first date?",
  "What's the oldest thing you own?",
  "Pick a superpower, but it has to be a little useless.",
  "What's your favorite sound?",
  "What did you want to be when you grew up?",
  "What's something you're weirdly good at?",
  "What's your signature dish?",
  "Describe your last dream.",
  "What's the best thing about where you live?",
  "If you were a kitchen appliance, which one?",
];

export const PROMPTS: readonly Prompt[] = TEXTS.map((text, i) => ({
  id: `p${String(i + 1).padStart(2, "0")}`,
  text,
}));

export function promptById(id: string): Prompt | undefined {
  return PROMPTS.find((p) => p.id === id);
}
