# ADR 0008: Mobile playtest fixes (Milestone 8)

- **Status:** Accepted (2026-12-17; owner approved the plan with the playful drawing line, Q1; implemented in PR #40)
- **Date:** 2026-12-17
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0003 (Host channel, takeovers), ADR 0005 (saved picks), ADR 0006 (trading cards, pin-a-friend board), ADR 0007 (drawing round)

## Context

The second playtest (Dec 17) was mostly on phones. The owner sent nine notes, two with screenshots (kept in the owner's private workspace, not in the repo):

1. Typing in a chat on a phone moves the page in an unpleasant way: the keyboard pushes the header and messages off screen, leaving empty background with the composer half under the keyboard.
2. While you are inside a chat on a phone, nothing tells you that someone opened a private chat with you or wrote in another one.
3. The Host chat, before any message, says "No messages yet. Say hello, in character." even though nobody can post there.
4. The persona trading cards in setup are too bold: the full-color frame shouts against the dark palette.
5. Dragging a friend onto a persona on the vote board doesn't work on phones; only tapping does.
6. Text is cut off at the edges on phones (screenshot: the sketch pad's footer sits under Android's gesture bar).
7. A player who sends no drawing just doesn't appear in the gallery. Something should be posted for them.
8. The game settings take up most of the lobby and setup screens, and the in-game Host tools are long on small screens.
9. Vote board bug (desktop, 3 players): pin friend A on persona 1 and friend B on persona 2, tap A's pin, tap B's pin, and A ends up on persona 2.

Only §7 touches the server. Nothing here sends new data to clients, so the secrecy rules are unchanged; §2 and §7 are checked against them below.

## Decision

### 1. The keyboard doesn't push the game off screen

- The viewport meta gets `interactive-widget=resizes-content`, so Chrome on Android shrinks the layout (and `dvh`) when the keyboard opens instead of panning the page.
- For browsers that ignore it (Safari on iOS), the game screen's height follows `window.visualViewport` (a CSS variable set by a small hook), and the page is kept scrolled to the top while the game screen is shown.
- Result: the chat header stays at the top, the messages shrink, and the composer sits directly above the keyboard, as in any messaging app. The message list stays pinned to the newest message when its height changes.

### 2. New activity shows while you're inside a chat (phones)

On phones the chat list is hidden while a chat is open, so the unread badges there are invisible. Two client-only additions:

- **Back button badge.** The "‹" back button shows a dot with the number of unread messages in your other chats.
- **A small toast** at the top of the open chat, for 4 seconds, that floats over the messages and never takes focus (the composer and keyboard stay put): "New message in _Private · Velvet, Ox_" or "New private chat with _Velvet, Ox_", with an **Open** button. One toast at a time; a newer one replaces it. Host messages (prompts, results) already have their banners and cards and don't toast. The toast doesn't say who started a chat: the protocol doesn't carry a chat's creator, and the members are enough.

On tablet/desktop the sidebar is always visible with its badges, so no toast there.

**Secrecy:** uses only messages and channels the player already receives. No timing or presence data is added.

### 3. Empty-chat text fits the chat

| Chat                          | Empty text                                                          |
| ----------------------------- | ------------------------------------------------------------------- |
| Host                          | "Nothing from the Host yet. Your score lands here after each vote." |
| General / private, chat open  | "No messages yet. Say hello, in character." (unchanged)             |
| Any, chat closed or game over | "No messages here."                                                 |

### 4. Calmer trading cards

The card keeps its persona color, but quieter, everywhere it appears (setup preview, persona dialog, reveal):

- The frame becomes a 3 px border in the persona color around the dark card, instead of a 10 px solid fill.
- The picture panel behind the avatar becomes the persona color mixed about 30% into the card surface (`color-mix()`), instead of the full color.
- The setup color swatches stay full color (they are small and are how you choose).

Screenshots before and after go in the PR.

### 5. Drag works on phones

The board's drag moves from HTML drag-and-drop (mouse only on most phones) to pointer events, which work for touch, mouse and pen:

- **Tray chips:** on touch, a mostly vertical move starts a drag (the tray scrolls sideways, so a sideways swipe still scrolls it). A lifted copy of the chip follows the finger, the persona under it highlights, and letting go pins the friend there. With a mouse, any move over 4 px starts a drag.
- **Pinned slots:** a mouse can drag a pin to another persona as today. On touch, pins are tapped (the grid scrolls vertically, so a drag there would fight scrolling).
- Tapping stays the main way and keeps working for keyboard and screen-reader users.

### 6. Nothing sits under the phone's edges

Full-screen views add the safe-area insets (`env(safe-area-inset-*)`, already enabled by `viewport-fit=cover`) to their padding: the whole game screen (all sides, which covers the game bar, the composer and the vote tray), the sketch pad (all sides), the lobby and setup pages, and dialogs. Playwright can't emulate insets, so this is checked on a real phone at the next playtest.

### 7. A line for players who sent no drawing

When the gallery goes up, every persona still in the game that sent nothing gets a short **text message from their persona**, placed in the gallery's name order with the gallery's single timestamp, so it reads like part of the gallery:

> _(was too busy to draw)_

It is marked as automatic (`auto: true` on the message), and the client shows it in italics, dimmed, so nobody thinks the player typed it. If nobody sent anything, the Host's existing "Time's up! Nobody sent a drawing" line stays and no per-persona lines are posted.

**Secrecy:** the gallery already showed who was missing (by absence); this only makes it explicit. Personas only, posted in name order with one timestamp, like the drawings. `auto` is added to the "no secret in payload" tests.

### 8. Settings out of the way

- **Lobby and setup:** the settings block becomes a one-card summary, for example "3 rounds · 10 min chat · 3 min vote · Prompts every 5 min · Drawing: final round", with **Change settings** (host) or **See settings** (everyone else), which opens the full settings in a dialog. The toggles show in the summary only when they differ from the default.
- **In-game Host tools:** "Next step" stays at the top. Below it, one row each for **Send a prompt**, **Drawing round** and **Wrap up early**. Each opens its own view inside the same dialog, with a back arrow. A running drawing round shows its "3 of 5 sent · End drawing now" right on its row.

### 9. Vote board: tapping a pin clears it

The bug: tapping a pinned slot "picks the friend up" (holds them), so the next tap on another pinned slot pins the held friend there. New behavior:

- Tapping a pinned slot with nobody held **clears it**: the friend goes back to the tray, not into your hand.
- Holding a friend and tapping a pinned slot **replaces** that pin (the old friend goes back to the tray), as today.
- Dragging a pin to another persona still moves it.

The hint under the board changes to "Tap a friend, then a persona. Tap a pin to take it off." An e2e test covers the exact sequence from the bug report.

## Consequences

- One small protocol change (§7: optional `auto` flag on a persona text message). Everything else is client-only.
- The trading-card change alters the look ADR 0006 chose; screenshots in the PR show both.
- E2E tests that use `dragTo` on the vote board change to the new pointer drag (Playwright's mouse moves drive pointer events), and a mobile test drags with touch.

## Owner answers (2026-12-17)

1. §7 wording: the playful line, "(was too busy to draw)".
2. §4: approved as proposed (thin colored border, muted picture panel); revisit after the playtest if needed.
