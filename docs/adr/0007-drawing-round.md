# ADR 0007: The drawing round, the first minigame (Milestone 7)

- **Status:** Accepted (2026-12-16; owner answered Q1–Q4, recorded below; implemented in PR #39)
- **Date:** 2026-12-16
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0001 (canvas + `perfect-freehand`, media through the Worker), ADR 0002 (image messages, the JPEG sanitizer), ADR 0003 (stages, timers, Host channel, takeovers, the "plugin shape" note), ADR 0006 (Whomst look)

## Context

The plan's Phase 4 (plan §5, §7.4, §9) is a **drawing pad**: "players draw for a prompt; drawings are posted under the persona; optional voting on drawings. This proves the minigame plugin system works."

Drawing is good for this game because it gives everyone something to talk about in character, and because _how_ someone draws (and what they choose to draw) is a clue, just like how they chat. It must not give away anything else: who finished first, who is still drawing, or who submitted what, before the drawings go up together.

ADR 0003 promised that minigames would plug in without changing the core loop. That plug-in point was never built, because the prompt was the only event. This ADR builds it, with the drawing round as its first user.

## Decision (proposed)

### 1. How a drawing round fits the game

A drawing round happens **during the `chat` stage**, like a prompt. It doesn't add a game stage. It starts **by itself on a schedule** set before the game (§1a), or **by hand** from the Host panel.

```
chat ─────────────────────────────────────────────► voting ─► results
   └─ host: "Drawing round" ─► drawing (90 s) ─► gallery posted in General
```

1. On schedule (§1a) it starts with the room's settings. By hand, the host opens the Host panel, picks a drawing prompt (library, shuffle, or their own text) and a time (**60, 90 or 120 s, default 90**), and presses **Start drawing**.
2. Everyone (host included) gets a takeover card: "Drawing round: _Draw your persona's dream house_", with a countdown and a **Start drawing** button that opens the sketch pad. The same prompt is posted by the Host in General, tagged `drawing`.
3. Players draw and press **Send drawing**. They can reopen the pad and send again until time is up; the last one counts.
4. While it runs, everyone sees the same line in the game bar: "Drawing · 1:12 · 3 of 5 sent" with an **Open pad** button. It's a count only, as with votes.
5. It ends when **time runs out**, **everyone has sent one**, or the **host presses End drawing**.
6. At the end, the Host posts "Gallery: _Draw your persona's dream house_" in General, then **each drawing as an image message from its persona**, all at once, **in persona-name order** (never in the order they were sent). Anyone who sent nothing is simply absent. Everyone gets a small banner "The gallery is up" (not a takeover, so it doesn't steal focus).

**Chat stays open during the drawing round** (owner, Q1). Banter while drawing is half the fun, and the round timer is short.

**One at a time.** Only one minigame can run at once. While one runs, the host can't start another or start the vote by hand (the button explains why). If the **round timer** runs out mid-drawing, the drawing ends first (gallery posted), then the vote opens. Ending the game early (`endGame`) doesn't touch a running drawing.

### 1a. The drawing schedule (owner, Q3)

Drawing rounds also run **automatically**, set in the lobby/setup next to the other game settings and shown read-only once play begins:

- **Drawing rounds:** which game rounds get a drawing round. A row of round chips (1, 2, …, up to the round count) plus **Final**. Any combination, or none. **Default: Final only** (owner, Q3). "Final" follows the round that's actually final, so it still works when the host ends the game early (`endGame`) or changes the round count.
- **Starts:** how far into the round's chat stage the drawing begins: **1, 2, 3 or 5 minutes, default 2**. Clamped so it always starts before the round timer would open the vote.
- **Time to draw:** 60, 90 or 120 s, default 90.
- The prompt is a random library prompt (no repeats).

**At most one scheduled drawing per round.** The host can still start extra ones by hand. If the host presses **Start vote** before a scheduled drawing has happened, `askConfirm()` asks "This round's drawing hasn't happened yet. Skip it and start the vote?"

Settings (`RoomSettings`): `drawingRounds: Array<number | "final">` (default `["final"]`), `drawingStartMinutes: 1|2|3|5` (default 2), `drawingSeconds: 60|90|120` (default 90). The scheduled start is one more deadline (`game.nextDrawingAt`) in `nextDeadline()` / `tick()`, set when a round's chat stage begins.

### 2. The sketch pad

A new component, `SketchPad`, built on an HTML canvas with pointer events and [`perfect-freehand`](https://github.com/steveruizok/perfect-freehand) (MIT, ~3 KB, no dependencies; already named in ADR 0001) for smooth, pressure-like strokes on touch, pen and mouse.

- **Canvas:** square, white paper, exported at **768 × 768 px**. On phones the pad is a full-screen sheet with the canvas at full width; on desktop it's a modal.
- **Tools** (bottom bar on phones, side on desktop):
  - **8 ink colors**: ink black, plum, teal, pink, plus four brights (red, orange, yellow, blue) so people can actually draw a sunset. They're new `--sketch-*` tokens, not raw colors in components.
  - **3 brush sizes** (fine, medium, bold).
  - **Eraser** (draws in paper white, same sizes).
  - **Undo**, and **Clear** (with `askConfirm()`).
- **Strokes are kept as point lists** in memory while drawing, so undo is exact and resizing the window re-renders crisply. Only the final image is sent.
- Closing the pad keeps the strokes until the round ends, so a player can step out to chat and come back.
- A countdown sits in the pad's header. In the last 10 s it turns pink. When time runs out, **an unsent drawing with at least one stroke is sent automatically** (the same spirit as saved picks, ADR 0005) so a player who was still adding detail isn't left out.

### 3. Sending a drawing (media and secrecy)

- The pad renders the strokes to the canvas and exports a **JPEG** (quality 0.9). It goes through a new upload route, `POST /api/rooms/:code/drawing`, with the same device-token header, size limit (`LIMITS.drawingMaxBytes`, 512 KB) and **server-side JPEG sanitizer** as every other image. JPEG reuses the whole existing pipeline; a white-paper drawing at q0.9 is ~60–120 KB.
- The server stores the file under a random name and records it as **this persona's submission**. Sending again replaces the file (the old one is deleted).
- **Nothing is broadcast on send** except the updated count. The image URL goes only back to the sender's own connections (`myDrawing`), so their pad shows "Sent" (also after a reconnect).
- **Nobody else sees any drawing until the gallery**, host included. The gallery order is persona-name order, and every gallery message carries the same timestamp, so the order and timing of sends never reach anyone.
- A player removed by the host during a drawing round loses their submission (deleted, not posted).

Secrecy rules for this milestone (enforced and tested, extending `core.secrecy.test.ts`):

| Data                           | Who receives it           | When                     |
| ------------------------------ | ------------------------- | ------------------------ |
| the prompt and the deadline    | everyone                  | when the round starts    |
| "k of n sent"                  | everyone, as a count only | while drawing            |
| your own drawing's URL         | only you                  | after you send           |
| every drawing, under a persona | everyone (in General)     | the gallery, all at once |

Tests: the host's snapshot stays byte-identical to everyone else's throughout a drawing round; no payload before the gallery contains another player's drawing URL; gallery messages arrive in name order regardless of send order and with one shared timestamp; no `ownerPlayerId` or player↔persona pair appears anywhere. A planted-leak check (posting drawings in send order) must fail the suite.

### 4. The minigame plug-in point

A small interface in `apps/server/src/room/minigames/types.ts`. The core keeps only "is a minigame running, which one, when does it end"; each game's rules live in its own module.

```ts
interface Minigame<Config, State> {
  kind: "drawing"; // more later: "caption", "twoTruths", …
  /** Validates the host's config and builds the starting state. */
  start(ctx: MinigameContext, config: Config): State | ErrorCode;
  /** Called when time is up, everyone is done, the host ends it, or a vote must start. */
  finish(ctx: MinigameContext, state: State): void;
  /** Whether every eligible player has taken part (ends the minigame early). */
  allDone(ctx: MinigameContext, state: State): boolean;
}
```

`MinigameContext` exposes only what a game needs: the active personas, `hostPost`, `postAsPersona`, `deleteMedia`, `now`, and the room's Effects. Per-game actions (like `submitDrawing`) are methods on that game's module, called from `RoomCore` like any other handler. This is deliberately smaller than the plan's sketch: the client side is just a component per game, and there's no registry until a second game needs one.

### 5. State, protocol and settings

**State** (version 6, migrated in `migrateState`): `game.minigame: MinigameRecord | null`.

```ts
type MinigameRecord = {
  kind: "drawing";
  prompt: string;
  endsAt: number; // also feeds nextDeadline() / tick()
  /** SECRET until the gallery: personaId → media file. */
  submissions: Record<string, string>;
};
```

Submissions are keyed by **persona**, so the mapping is never needed to store or post them. `game.usedDrawingPromptIds` avoids repeats from the library.

**Client → server** (Zod):

| Message                                                    | Who  | When                      |
| ---------------------------------------------------------- | ---- | ------------------------- |
| `startDrawing { promptId? , text?, seconds: 60\|90\|120 }` | host | chat, no minigame running |
| `endMinigame`                                              | host | a minigame is running     |

Sending a drawing is the HTTP upload above, not a socket message.

**Server → client:** `room.game` gains `minigame: { kind, prompt, endsAt, doneCount, eligibleCount } | null`. New: `myDrawing { url }` (to the sender only), the `drawing` Host tag, a `drawingStarted` takeover, and a `galleryPosted` banner.

**Prompts:** about 30 original drawing prompts in `packages/shared/src/drawingPrompts.ts`, written so the answer says something about the persona: "Draw your persona's dream house", "Draw what's in your persona's fridge", "Draw your persona's worst haircut", "Draw your persona's pet (real or imagined)", "Draw your persona at their job". No show references.

**Room settings:** the three drawing-schedule settings in §1a. State v6 also adds `game.nextDrawingAt` (cleared once a round's scheduled drawing starts, so it runs once; a round scheduled by number is never rescheduled by `endGame`).

### 6. UI summary

- **Lobby/setup settings:** a "Drawing rounds" group: round chips + Final, start minute, time to draw.
- **Host panel:** a "Drawing round" block under prompts during chat: prompt picker (same shape as the prompt picker), 60/90/120 s choice, **Start drawing**. While running: "3 of 5 sent", time left, **End drawing**.
- **Game bar:** the drawing status line with **Open pad** for everyone.
- **Takeover:** `drawingStarted` card in the Whomst style: Bricolage display line in sentence case, the prompt, a big accent **Start drawing** button, and "Not now" (the pad is always one tap away in the game bar).
- **Sketch pad:** described in §2. White paper on the dark surface; the selected tool gets the accent ring. (The app still uses the Ember & Teal tokens, so "accent" is teal for now.)
- **Gallery:** image messages in General, which already open full size when tapped.

### 7. Out of scope (later, if playtests want them)

- **Voting on drawings** (owner, Q2: not yet).
- **Round winners get a power** (owner idea, Q2): the winner of a vote round, and later of a drawing round, could earn a perk such as a private, mid-game **check of one guess** ("Is The Landlord really Sam? Yes/No"). It needs balancing by lobby size and its own secrecy review (it deliberately leaks one true pair to one player), so it gets its own ADR. Nothing here blocks it: drawing submissions are already per persona, so a winner can be computed later.
- Drawing in side chats or as a chat attachment, drawn persona avatars (plan §5 later).
- Stroke replay ("watch it being drawn"): fun, but replay speed is a timing signal, so it needs its own secrecy review.
- More minigames on the plug-in point.

## Questions for the owner

Answered by the owner on 2026-12-16:

- **Q1. Chat during the drawing round:** open. ✅
- **Q2. Voting on drawings:** not yet. Later idea: winners of vote rounds and drawing rounds earn a perk, like a mid-game check of one guess (see §7).
- **Q3. Who starts it:** not host-only. Add a schedule setting for how many drawing rounds and when; **default: one drawing round in the final round** (§1a). The host can still start one by hand.
- **Q4. Auto-send at the buzzer:** yes. ✅

## Alternatives considered

- **A separate `drawing` stage between chat and voting.** Cleaner to explain, but it forces a drawing every round and adds a stage to every timer and test. Starting it from the chat stage, like a prompt, keeps the core loop unchanged.
- **Sending strokes instead of an image** (and rendering on each client). Enables replay and crisp scaling, but stroke data carries timing and needs its own validation and size limits. The JPEG reuses the sanitizer, storage and image messages that already exist.
- **PNG instead of JPEG.** Slightly crisper lines, but it needs a second sanitizer. JPEG at q0.9 on white is good enough for a phone gallery.
- **tldraw** or another full whiteboard. Far heavier than a party sketch pad needs (ADR 0001).
- **Posting each drawing as it's sent.** Livelier, but the order of sends links timing to personas while chat is open. All-at-once is the safe default.

## Consequences

- State v6 migration; one new upload route; one new dependency (`perfect-freehand`).
- The secrecy suite grows to cover a full drawing round, with a planted leak.
- New e2e test (desktop and mobile): the host starts a drawing round, each player draws with mouse or touch and sends, the gallery shows one drawing per persona in General, in name order.
- Screenshots in `docs/screenshots/m7/`: Host panel block, takeover, sketch pad (desktop and phone), the gallery in chat.
