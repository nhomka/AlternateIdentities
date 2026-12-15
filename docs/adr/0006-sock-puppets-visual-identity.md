# ADR 0006: Sock Puppets name and visual identity (Milestone 6)

- **Status:** Proposed
- **Date:** 2026-12-15
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0002 (personas, chat, secrecy), ADR 0003 (vote and reveal), ADR 0005 (saved picks)
- **Mockups:** the owner's private "Game look explorations" canvas (not in this repo)

## Context

The UI was built to _feel_ like the show (`docs/ui-reference.md`), and it ended up close to it in several places: the dark rust gradient with teal, off-white bubbles with teal names, condensed all-caps display type, the step-through vote with a "?" circle, and a landing mark that repeats that circle. We want a game that is clearly its own thing, with its own name, before more people see it.

In a brainstorming thread the owner decided:

1. **Working name: Sock Puppets.** A "sock puppet" is internet slang for a fake account run by someone pretending to be someone else, which is the whole game. "Burner" was the favorite, but it is a live, incontestable US trademark for a messaging app (alias phone numbers), so it stays in reserve until the owner has talked to a lawyer. A quick search found no live US mark for SOCK PUPPETS in software or games (two dead filings; an old, dormant iOS app of that name). `playsockpuppets.com` and `sockpuppetsgame.com` were unregistered on 2026-12-15. The repo name and the "Ratfish" codename stay as they are.
2. **Keep the Ember & Teal palette** as the only palette for now. Selectable themes (Plum & Mint, Ink & Marigold, Brass & Lilac) are deferred.
3. **Display font: Bricolage Grotesque** instead of Oswald.
4. **Pale, per-persona chat bubbles.**
5. **Trading-card persona cards.**
6. **"Pin a friend" vote board** instead of the step-through vote. Placed pins sit level; only the friend you are holding tilts, in the accent color.
7. **An unraveling reveal** (yarn, not flames).
8. A **narrator character** that runs the game is liked but needs its own design. Deferred.

This milestone changes only the web client. **No protocol, server or scoring changes.** It touches secrecy in one place (card serial numbers, §5).

## Decision (proposed)

### 1. Name and copy

- "Alternate Identities" becomes **Sock Puppets** in the page title, the landing heading, the share text ("Join my Sock Puppets room") and the lobby blurb.
- In-game words stay the same: players still make a **persona**. The setup heading becomes "Make your sock puppet". That is the one place the brand name doubles as a verb.
- Tagline on the landing page: "Everyone's wearing a sock. Guess whose hand is inside."
- `docs/project-plan.md` gets a one-line note: working name Sock Puppets, Burner in reserve.

### 2. Type

- Add `@fontsource/bricolage-grotesque` (OFL-1.1, self-hosted like today's fonts, so there are no third-party font requests). Load weights 600, 700 and 800. Remove `@fontsource/oswald`.
- `--font-display` becomes `"Bricolage Grotesque", system-ui, sans-serif`.
- **Headings switch to sentence case.** `text-transform: uppercase` goes away on display text (titles, persona names, buttons). Small section labels ("GENERAL CHAT", "PERSONAS") stay as small all-caps Inter. That is generic, and it keeps the hierarchy.
- Expect slightly wider text than Oswald. Every screen is rechecked at 360 px wide.

### 3. Logo mark

The landing page's teal-circle-plus-"?" mark goes away. It echoes the show's vote screen.

- **Recommended:** a wordmark only, "sock puppets" in lowercase Bricolage 800, with a short dashed **stitch line** under it in the accent color. It's simple and not too cute.
- **Alternative:** the mockup's sock-puppet mascot, a sock with a ribbed cuff and a button eye. It's friendlier, but the owner worried it reads as too cutesy.
- The favicon follows whichever is picked (a stitched "sp" monogram, or the sock).

### 4. Chat bubbles

- Each persona's bubble is a **very pale tint of the persona's color**, and the name label inside is a **deep shade of the same color**. Your own messages use your persona's tint too. Host messages keep their current outlined style.
- The tints are computed once, not at runtime: `PERSONA_BUBBLES` in `packages/shared/src/constants.ts` maps each of the 10 `PERSONA_COLORS` to `{ tint, ink }`. Tint is about 10% of the color mixed into an off-white (`#f7f4f0`). Ink is the color darkened until it reaches at least 4.5:1 contrast on its tint.
- A unit test checks every pair: ink on tint ≥ 4.5:1, body text (`--bubble-text`) on tint ≥ 7:1, and no two tints identical. The gray (`#4a4a4a`) and sand (`#e2c4a8`) colors get extra attention in review.

### 5. Persona card (trading card)

`ProfileCard` (the persona viewer and the setup preview) becomes a trading card:

- An outer frame in the **persona's color**, a ribbed **cuff** strip across the top (stripes in two shades of that color), and a dashed **stitched** inner border.
- Inside: the name, then the avatar on its color, then a 2×2 grid (pronouns, age, job, from), then the bio as italic "flavor text" under a stitched rule. Empty fields are hidden, as today.
- A small **serial**, e.g. "Sock 03", top right. **Secrecy:** the number is the persona's position in the roster as the client already shows it, which is sorted by name (`serialize.ts`). It is never derived from join order, ids or creation time. It's computed on the client from data the client already has, so it reveals nothing new. A test checks that the serial follows name order, not join order. During setup, before the roster is final, the preview shows "Sock ??".
- On phones the card is full-width, up to 360 px wide.

### 6. Vote: pin a friend

`Vote.tsx` is rebuilt as one board. **The message flow is unchanged:** every pick still sends `savePicks`, and Submit still sends the ballot (ADR 0005).

- **A tray of friends** (every player but you) and **a grid of persona cards** (every persona but yours). Each card has a slot.
- **Pick by tapping:** tap a friend to hold them (the chip lifts, tilts about 2° and turns accent teal), then tap a persona to pin them. Tapping a pinned chip picks it up again. **Dragging** does the same on pointer devices; it's an enhancement, not the only way.
- **Pinned chips sit level** on the card, with a small pin dot. A friend who is already pinned dims in the tray. Pinning them somewhere else moves them, and the old slot empties.
- The board itself is the review, so the separate Review step goes away. "Lock in my guesses" (Submit) is enabled once every persona has a pin, as today.
- **Keyboard and screen readers:** tray chips and card slots are real buttons. The held friend is announced ("Holding Jo. Choose a persona."), and Esc lets go.
- **Phone layout:** the tray sticks to the bottom of the screen, the personas scroll in a two-column grid, and the counter ("2 of 4 pinned") sits in the header.
- The final vote keeps its copy and "counts double" label (ADR 0005).

### 7. Reveal: unravel

The flip cards in `Reveal.tsx` keep their behavior (tap one, or "Reveal all"). Only the animation changes. Instead of flipping, the persona card **unravels from the bottom up**: the lower edge turns into a wavy yarn line, a few loose strands dangle for a moment, and the friend's side shows underneath. It's done with CSS `clip-path` steps and a small inline SVG for the strands, with no new libraries. With `prefers-reduced-motion`, it's a plain crossfade.

### 8. Not in this milestone

- Themes or palette choice (Plum & Mint etc.). Tokens stay in `tokens.css`, so adding themes later is a small change.
- The narrator character. Host messages stay as they are, with their "Host" label, until it has its own design.
- The Burner name and its flame motif.

### 9. Tests and screenshots

- Unit: the bubble contrast test (§4) and the serial order test (§5).
- Secrecy: no new message types, so `core.secrecy.test.ts` is unchanged. The PR says so explicitly.
- e2e: the vote tests move from the step wizard (`vote-step`) to the board: pick by tapping, move a pin, pick a chip back up, submit. The saved-picks timeout test still passes. The reveal tests keep their `flip-card` hooks. One new check: the landing page shows the new name.
- Screenshots in `docs/screenshots/m6/`: landing, chat (desktop + mobile, showing the tints), persona card, the vote board (desktop + mobile, mid-pick), and the reveal mid-unravel.

## Alternatives considered

- **Keep the step-through vote and restyle it.** That's the least work, and the owner said it was fine. But the one-board view lets you compare everyone at once, and it's the most visible break from the show's layout. The message flow doesn't change, so the risk is limited to the client.
- **Plum & Mint as the default.** The owner likes it, but kept Ember & Teal for broad appeal. It's a candidate theme for later.
- **Hosting fonts from Google Fonts.** That adds a third-party request on every visit. Fontsource keeps fonts on our own origin, as today.

## Open questions for the owner

1. **Logo mark:** the stitched wordmark (recommended) or the sock mascot?
2. **Setup heading:** "Make your sock puppet" (recommended) or a neutral "Create your persona"?
3. **Serial on the card:** keep "Sock 03" (recommended) or drop it?
4. **The Review step:** drop it, since the board is the review (recommended), or keep a final summary before Submit?

If the PR merges without comments, the recommended answers apply.
