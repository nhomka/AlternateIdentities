# ADR 0006: Whomst name and visual identity (Milestone 6)

- **Status:** Proposed
- **Date:** 2026-12-15
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0002 (personas, chat, secrecy), ADR 0003 (vote and reveal), ADR 0005 (saved picks)
- **Mockups:** the owner's private "Game look explorations" canvas (not in this repo)

## Context

The UI was built to _feel_ like the show (`docs/ui-reference.md`), and it ended up close to it in several places: the dark rust gradient with teal, off-white bubbles with teal names, condensed all-caps display type, the step-through vote with a "?" circle, and a landing mark that repeats that circle. We want a game that is clearly its own thing, with its own name, before more people see it.

In a brainstorming thread the owner decided:

1. **Working name: Whomst.** It's the mock-fancy meme word for "who" (around since 2016), and "who?" is the whole game. Names considered and set aside: Sock Puppets (too niche as slang), Alter Ego (generic, and a TV show with performers behind avatars), Shadow Puppets, Puppeteers, Cover Story (runner-up), Dead Giveaway. "Burner" stays in reserve: it's a live, incontestable US trademark for an alias-number messaging app. The name can still change before a full release.
2. **Keep the Ember & Teal palette** as the only palette for now. Selectable themes (Plum & Mint, Ink & Marigold, Brass & Lilac) are deferred.
3. **Display font: Bricolage Grotesque** instead of Oswald.
4. **Pale, per-persona chat bubbles.**
5. **Trading-card persona cards.**
6. **"Pin a friend" vote board** instead of the step-through vote. Placed pins sit level; only the friend you are holding tilts, in the accent color.
7. A **narrator character** that runs the game is liked. A pompous butler fits Whomst well, but it needs its own design, so it's deferred.

**Background check, 2026-12-15 (not legal advice):** no US registration or filing for WHOMST was found. It's printed on meme merch, which may matter for clothing but less for game software. No app or game named Whomst; the nearest is "Who's Most", a "most likely to" party game. `whomst.com` and `whomst.net` are taken; `playwhomst.com`, `whomstgame.com`, `getwhomst.com`, `whomstapp.com` and `thewhomst.com` were unregistered. The owner will confirm with a lawyer before a public launch.

This milestone changes only the web client. **No protocol, server or scoring changes.** It touches secrecy in one place (card serial numbers, §5).

## Decision (proposed)

### 1. Name and voice

- "Alternate Identities" becomes **Whomst** in the page title, the landing heading, the share text ("Join my Whomst room") and the lobby blurb.
- In-game words stay the same: players still make a **persona**. The setup heading becomes "Create your persona".
- **Voice: mock-fancy with a wink**, used sparingly in headings, never in instructions or error messages, which stay plain. Samples:
  - Landing tagline: "Everyone's someone else. But whomst?"
  - Vote prompt per persona: "Whomst is Side Table?"
  - Final vote title: "Whomst'd've thought it", with the existing "counts double" note (ADR 0005)
  - Reveal heading: "And whomst was behind it all…"
- `docs/project-plan.md` gets a one-line note: working name Whomst, Burner in reserve.

### 2. Type

- Add `@fontsource/bricolage-grotesque` (OFL-1.1, self-hosted like today's fonts, so there are no third-party font requests). Load weights 500, 700 and 800. Remove `@fontsource/oswald`.
- `--font-display` becomes `"Bricolage Grotesque", system-ui, sans-serif`.
- **Headings switch to sentence case.** `text-transform: uppercase` goes away on display text (titles, persona names, buttons). Small section labels ("GENERAL CHAT", "PERSONAS") stay as small all-caps Inter. That is generic, and it keeps the hierarchy.
- Expect slightly wider text than Oswald. Every screen is rechecked at 360 px wide.

### 3. Logo mark

The landing page's teal-circle-plus-"?" mark goes away. It echoes the show's vote screen. "whomst" is set in lowercase Bricolage 800, with one of these:

- **Recommended: the monocle.** The "o" is a teal monocle on a short chain. It carries the mock-fancy voice, and the monocle alone works as the favicon and app icon.
- **The question mark:** a tilted teal "?" after the word. It's the plainest option.
- **Escalation:** "who / whom / whomst", growing in size. It's great on the landing page, but too tall to be the everyday mark. It could appear on the landing page whichever mark is chosen.

### 4. Chat bubbles

- Each persona's bubble is a **very pale tint of the persona's color**, and the name label inside is a **deep shade of the same color**. Your own messages use your persona's tint too. Host messages keep their current outlined style.
- The tints are computed once, not at runtime: `PERSONA_BUBBLES` in `packages/shared/src/constants.ts` maps each of the 10 `PERSONA_COLORS` to `{ tint, ink }`. Tint is about 10% of the color mixed into an off-white (`#f7f4f0`). Ink is the color darkened until it reaches at least 4.5:1 contrast on its tint.
- A unit test checks every pair: ink on tint ≥ 4.5:1, body text (`--bubble-text`) on tint ≥ 7:1, and no two tints identical. The gray (`#4a4a4a`) and sand (`#e2c4a8`) colors get extra attention in review.

### 5. Persona card (trading card)

`ProfileCard` (the persona viewer and the setup preview) becomes a trading card:

- An outer frame in the **persona's color**, with a darker inner panel.
- Inside: the name, then the avatar on its color, then a 2×2 grid (pronouns, age, job, from), then the bio as italic "flavor text" under a thin rule. Empty fields are hidden, as today.
- A small **serial**, e.g. "No. 03", top right. **Secrecy:** the number is the persona's position in the roster as the client already shows it, which is sorted by name (`serialize.ts`). It is never derived from join order, ids or creation time. It's computed on the client from data the client already has, so it reveals nothing new. A test checks that the serial follows name order, not join order. During setup, before the roster is final, the preview shows "No. ??".
- On phones the card is full-width, up to 360 px wide.

### 6. Vote: pin a friend

`Vote.tsx` is rebuilt as one board. **The message flow is unchanged:** every pick still sends `savePicks`, and Submit still sends the ballot (ADR 0005).

- **A tray of friends** (every player but you) and **a grid of persona cards** (every persona but yours). Each card has a slot.
- **Pick by tapping:** tap a friend to hold them (the chip lifts, tilts about 2° and turns accent teal), then tap a persona to pin them. Tapping a pinned chip picks it up again. **Dragging** does the same on pointer devices; it's an enhancement, not the only way.
- **Pinned chips sit level** on the card, with a small pin dot. A friend who is already pinned dims in the tray. Pinning them somewhere else moves them, and the old slot empties.
- The board itself is the review, so the separate Review step goes away. "Lock in my guesses" (Submit) is enabled once every persona has a pin, as today.
- **Keyboard and screen readers:** tray chips and card slots are real buttons. The held friend is announced ("Holding Jo. Choose a persona."), and Esc lets go.
- **Phone layout:** the tray sticks to the bottom of the screen, the personas scroll in a two-column grid, and the counter ("2 of 4 pinned") sits in the header.

### 7. Reveal

The flip cards in `Reveal.tsx` keep their behavior and animation (tap one, or "Reveal all"). They're restyled to match the trading card (§5) and get the new heading (§1). A signature reveal animation (the earlier idea was an unraveling thread; a monocle drop would suit Whomst) is deferred until the look has settled.

### 8. Not in this milestone

- Themes or palette choice (Plum & Mint etc.). Tokens stay in `tokens.css`, so adding themes later is a small change.
- The narrator character (likely a butler). Host messages stay as they are, with their "Host" label, until it has its own design.
- A new reveal animation (§7).
- The Burner name.

### 9. Tests and screenshots

- Unit: the bubble contrast test (§4) and the serial order test (§5).
- Secrecy: no new message types, so `core.secrecy.test.ts` is unchanged. The PR says so explicitly.
- e2e: the vote tests move from the step wizard (`vote-step`) to the board: pick by tapping, move a pin, pick a chip back up, submit. The saved-picks timeout test still passes. The reveal tests keep their `flip-card` hooks. One new check: the landing page shows the new name.
- Screenshots in `docs/screenshots/m6/`: landing, chat (desktop + mobile, showing the tints), persona card, the vote board (desktop + mobile, mid-pick), and the reveal.

## Alternatives considered

- **Keep the step-through vote and restyle it.** That's the least work, and the owner said it was fine. But the one-board view lets you compare everyone at once, and it's the most visible break from the show's layout. The message flow doesn't change, so the risk is limited to the client.
- **Plum & Mint as the default.** The owner likes it, but kept Ember & Teal for broad appeal. It's a candidate theme for later.
- **Hosting fonts from Google Fonts.** That adds a third-party request on every visit. Fontsource keeps fonts on our own origin, as today.

## Open questions for the owner

1. **Logo mark:** the monocle (recommended), the question mark, or the escalation?
2. **Serial on the card:** keep "No. 03" (recommended) or drop it?
3. **The Review step:** drop it, since the board is the review (recommended), or keep a final summary before Submit?

If the PR merges without comments, the recommended answers apply.
