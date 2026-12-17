# CLAUDE.md

Project instructions for Claude Code sessions in this repo.

## What this is

AlternateIdentities: a web-first (later iOS/Android) party game. Friends each play a secret persona in a group chat, open private side chats, play minigames, and vote on who is behind each persona. See `docs/project-plan.md` (source of truth for scope) and `docs/ui-reference.md` (visual direction).

## Working agreement

- The owner (a developer) **reviews all code and architecture** but does not write code. Optimize for reviewability: small focused branches/PRs, clear commit messages, no drive-by refactors.
- Significant architecture choices get an ADR in `docs/adr/NNNN-title.md` (status: Proposed → Accepted) **before** implementation.
- Work on `claude/<topic>` branches; never push directly to `main` after the initial commit.
- The owner uses Windows. Keep scripts cross-platform (no bash-only npm scripts), and keep LF line endings (see `.gitattributes`).

## Hard rules

1. **Secrecy is server-enforced.** The persona→player mapping never leaves the server. Clients receive `personaId`s only and know only their own persona. Watch for metadata leaks: presence, typing, timing, upload EXIF, IDs derived from join order. Every new message type must be covered by the "no secret in payload" tests.
2. **The host has no inside information.** Host powers are flow-only (start, timers, prompts, votes, minigames, end, lobby management). Never expose mapping, vote contents before the reveal, or private chats to the host.
3. **No show assets in the repo.** No Dropout/Game Changer/The Circle screenshots, logos, fonts or names in UI copy. Reference screenshots live in the owner's private workspace only.
4. Never commit secrets (`.env*`, API keys, the room-creation code).
5. **Never log** message text, persona fields, ballots, tokens or the mapping. Log error codes and types only (Cloudflare keeps the logs, and the owner reads them).

## Commands

Run from the repo root (pnpm workspaces; Node 22+):

| Command                   | What it does                                                                    |
| ------------------------- | ------------------------------------------------------------------------------- |
| `pnpm install`            | Install everything                                                              |
| `pnpm dev`                | Web on http://localhost:5173 (also on your LAN for phones) + Worker on :8787    |
| `pnpm check` / `pnpm fix` | Biome lint + format (check / auto-fix)                                          |
| `pnpm typecheck`          | `tsc` in every package                                                          |
| `pnpm test`               | Vitest unit tests (shared logic, room core, secrecy, JPEG sanitizer)            |
| `pnpm e2e`                | Playwright, desktop + mobile; starts `pnpm dev:e2e` itself if it isn't running  |
| `pnpm dev:e2e`            | `pnpm dev` with a room-creation code (`e2e-code`); what `pnpm e2e` runs against |
| `pnpm e2e:prod <url>`     | The full-game test against a deployed URL (asks for the room-creation code)     |
| `pnpm build`              | Production build of the web app (served by the Worker)                          |
| `pnpm run deploy`         | Build + `wrangler deploy` (**owner only**; first time: see `docs/deploy.md`)    |

## Layout

- `packages/shared`: wire protocol (Zod schemas + types), limits, IDs, name validation. Imported by both sides.
- `apps/server`: Cloudflare Worker (`src/index.ts` routes) + one Durable Object per room (`src/room/RoomServer.ts`, a thin adapter) around **`src/room/core.ts`** (all room rules, pure and unit-tested). `src/room/serialize.ts` is the only place state becomes client data. `src/guard.ts` holds the playtest room-creation code check and rate limits.
- `apps/web`: React + Vite client. `src/lib/roomStore.ts` (socket + Zustand, incl. chat and game-loop state), `src/screens/*` (one per phase: `Lobby`, `Setup`, `game/Game`, which also hosts the vote and the reveal), shared pieces in `src/components/*`, CSS Modules + tokens in `src/styles/tokens.css`.
- `e2e/`: Playwright tests; each player is a separate browser context (separate device token).

## Conventions

- New server behavior goes in `RoomCore` and returns `Effects`; the Durable Object just executes them. Test it in `core.test.ts` and extend `core.secrecy.test.ts`.
- Client → server messages are added to `ClientMessage` in `packages/shared/src/protocol.ts` (Zod). Server → client messages are plain types there.
- Room phases: `lobby` → `setup` (personas) → `playing` (rounds of `chat` → `voting` → `results`) → `finished` (the reveal). Ballots, scores and the mapping stay server-side until `finished` (`toReveal` refuses earlier); each player's score goes only to their own Host channel. Timers are server deadlines driven by the Durable Object alarm (`core.tick()`). The game moves on by itself: `results` → next round after a 15 s intermission, final results → reveal after a 5 s drumroll (`FLOW`, `game.advanceAt`); the host can skip either. Chat, side chats and images are closed outside the `chat` stage. Picks are saved server-side as players make them (`savePicks`, `game.picks`) and count at close if they never submitted (ADR 0005); like ballots they never leave the server before the reveal except back to their owner. Prompts and round starts show as a non-focus-stealing banner; vote-opened and results are cards. Minigames (ADR 0007) run inside the `chat` stage: `game.minigame` in the core, rules in `src/room/minigames/*` behind a context that only knows personas; the drawing round holds drawings per persona and posts them together in name order with one timestamp, and is started by the host or by the `drawingRounds` schedule (default: the final round). Phones (ADR 0008): the game screen follows the visible viewport (`--app-height`, `interactive-widget=resizes-content`) and pads for safe-area insets; activity in other chats shows as a focus-free toast plus a back-button badge (`activity` in the store). The vote board drags with pointer events, never HTML drag-and-drop. Automatic persona lines (`auto: true`) are italic and dimmed. Presence (`connected`) is lobby-only; never add phase-independent presence or join-order hints.
- Confirmations use `askConfirm()` (`src/components/ConfirmDialog.tsx`), never the browser's `confirm()`.
- Styling: CSS Modules per component; use the tokens (`var(--accent)`, …), not raw colors. Display type is Bricolage Grotesque in sentence case; only small labels are all-caps. Chat bubbles take `--tint`/`--ink` from `PERSONA_BUBBLES` (`bubbleStyle()`); persona serials ("No. 03") come from `personaSerial()`, which is roster (name) order only (ADR 0006).
- After a milestone: run `pnpm check && pnpm typecheck && pnpm test && pnpm e2e`, put screenshots in `docs/screenshots/<milestone>/`, and open a PR (the owner wants a PR per milestone).
