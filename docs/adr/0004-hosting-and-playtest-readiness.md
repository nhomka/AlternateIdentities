# ADR 0004: Hosting and playtest readiness (Milestone 4)

- **Status:** Accepted (2026-12-14; owner answers recorded below, PR #14 merged)
- **Date:** 2026-12-14
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0001 (Cloudflare Worker + one Durable Object per room, R2 for media), ADR 0003 (game loop, timers via the Durable Object alarm)
- **Addresses:** #7, #10, #11, #12, #13 (back-to-home part)

## Context

After M3 the game is playable from start to finish, but only on a developer machine. The next step is a **real playtest**: friends on their own phones, in different places, through a public URL.

That needs three things:

1. **Hosting** that is cheap, safe to leave running, and simple for the owner to deploy from Windows.
2. **A game that runs itself.** Owner playtesting found the host doing chores the game should do (#7, #11). If the host's phone sleeps or dies, the game should still move on wherever it can (ADR 0003, Q7).
3. **The rough edges** found in testing that would distract a group (#10, #12, #13).

This milestone does **not** include chat requests (#8, #9), "play again", bubble tints (#6) or minigames. Those wait for what the playtests teach us.

## Decision (proposed)

### 1. Hosting: the existing Worker on Cloudflare's free plan

The app already deploys as **one Worker**: it serves the web app's static files, the API, the room WebSockets and media. Nothing in the architecture changes. This section is about running it for real.

**Plan: Workers Free.** SQLite-backed Durable Objects (what we use, ADR 0001) are available on the free plan. Current limits, per Cloudflare's docs:

| Resource (per day unless noted) | Free plan limit                      | What one game uses (rough, 6 players, 2 hours)                                                              |
| ------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Durable Object requests         | 100,000                              | ~2,000 chat messages ÷ 20 (incoming WebSocket messages count 20:1) + uploads + alarms ≈ **a few hundred**   |
| Durable Object duration         | 13,000 GB-s                          | Small: we use WebSocket **hibernation** (no duration billed while idle)                                     |
| SQL rows written                | 100,000                              | Each message and state save writes rows: ≈ **3,000–5,000**. This is the limit we'd hit first: ~20 games/day |
| Storage                         | 5 GB total (1 GB per Durable Object) | Text only; rooms delete themselves 3 days after their last activity                                         |
| R2 (images)                     | Free tier, to confirm at deploy time | A few MB per game (JPEGs are already shrunk and stripped of metadata); deleted with the room                |

- If a daily limit is exceeded, those operations **fail until 00:00 UTC**. They don't turn into charges. For playtests that's the right failure mode.
- **Upgrade path:** Workers Paid (about $5/month, with far higher limits). No code changes needed. We revisit this before any public launch.
- I'll re-check every number above against Cloudflare's pricing pages when we deploy. The R2 free tier is the one I couldn't confirm yet.

**URL.** Start on the free `*.workers.dev` subdomain. A custom domain can be added later with no code change (Q1).

**Deploys stay owner-only and manual for now** (CLAUDE.md). I'll add `docs/deploy.md`, a Windows-friendly first-time checklist:

1. Create a free Cloudflare account.
2. `pnpm --filter @ai/server exec wrangler login` (opens the browser).
3. Create the media bucket: `pnpm --filter @ai/server exec wrangler r2 bucket create alternate-identities-media`.
4. Set the room-creation code (see §2): `pnpm --filter @ai/server exec wrangler secret put ROOM_CREATE_CODE`.
5. `pnpm run deploy`, then open the URL it prints.

After that, every deploy is just step 5. **Automatic deploys on merge to `main` come after the first playtests** (owner, Q5). The owner will create a Cloudflare API token and store it as a GitHub secret; that work gets its own small PR.

**A smoke test against production.** `pnpm e2e:prod <url>` runs the full-game Playwright test against the deployed URL. It creates a throwaway room, which deletes itself after 3 days. This confirms the real deployment (Durable Objects, R2, WebSockets through Cloudflare) works before friends arrive.

### 2. Abuse protection

Before the URL is shared, anyone who finds it could create rooms or upload images. What already protects us:

- Per-room limits: players, message rate, message length, upload sizes.
- Rooms expire 3 days after their last activity.
- Uploads are re-encoded JPEGs with metadata stripped, and only room members can upload.

Additions:

- **A room-creation code during playtests (Q7).** Creating a room requires a short code (a Worker secret, never in the repo) that the owner shares with friends. **Joining** a room needs only the room code, as today. This keeps strangers from using up the free-plan quota while we test. It's removed or replaced (e.g. by Cloudflare Turnstile) before a public launch.
- **Rate limits per IP** on room creation and uploads, using Cloudflare's Workers rate-limiting binding (e.g. 5 rooms/minute, 30 uploads/minute). I'll confirm during implementation that the binding works on the free plan. If it doesn't, the room-creation code is enough for playtests, and rate limiting moves to the pre-launch checklist.

### 3. Logs never hold secrets

Workers observability is on (ADR 0001). Today nothing calls `console.log`, but Cloudflare's **per-request logs record URLs**, and the room WebSocket URL carries the **device token** (`?token=…`). The server only ever stores a hash of the token. A token in the owner's logs isn't a secret leak to _players_, but it is a credential sitting in a log.

- **Turn off per-request logs and keep error logs** (Q4). Errors are what we need for debugging.
- Add a code rule to CLAUDE.md: **never log** message text, persona fields, ballots, tokens or the mapping; log codes and error types only.
- Moving the token out of the URL (e.g. sent as the first WebSocket message) is a better long-term fix. It's noted for the pre-launch checklist, not this milestone, because it touches the connection handshake that every test depends on.

### 4. The game runs itself (#7, #11)

The host stays in charge, but nobody should have to wait on the host for an obvious next step. All automatic steps are **server deadlines** on the existing alarm (`core.tick()`), so they keep working if the host's phone sleeps.

| After…                    | Today                                    | Proposed                                                                                                                                               |
| ------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A vote closes (not final) | Waits for "Start round n"                | **Results intermission** of 15 seconds (owner, Q2), with a countdown on screen, then the next round starts automatically. The host can start it early. |
| The final vote closes     | Waits for "Reveal"                       | **Drumroll** of 5 seconds (owner, Q3), "Revealing in 5…", then the reveal. The host can reveal now.                                                    |
| Chat stage                | Host starts the vote, or the round timer | Unchanged. Timers stay off by default (owner, ADR 0003 Q6). This is the one step that still needs the host when no round timer is set.                 |

- **Chat during the intermission is closed** (Q2). Today chat is open during results, and then the round-start card says "Chat is open again", which contradicts it (#7). Closing chat until the next round makes "Chat is open again" true. The results screen is short anyway.
- **Secrecy:** these deadlines are the same for everyone and come only from public events (a vote closing). Nothing new reveals anything per player. In particular, no "has seen their results" signal is added.

### 5. Less intrusive announcements (#10)

Announcement cards are modal today, so a prompt steals focus from someone typing in a side chat.

| Announcement                 | Today      | Proposed                                                                                                                                        |
| ---------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt                       | Modal card | **Banner** at the top of the game screen. It doesn't take focus, hides after ~10 s, and tapping it opens General. It's still posted in General. |
| Round started                | Modal card | **Banner** ("Round 2 of 3: chat is open again")                                                                                                 |
| Vote opened                  | Modal card | Unchanged. The ballot takes over the screen anyway.                                                                                             |
| Your results / final results | Modal card | Unchanged. It's your private score, and chat is closed then (§4), so nothing is interrupted.                                                    |

### 6. Fixes

- **#12, scrolling:** the vote and reveal screens scroll as a full-width area, with the content in a centred column. The scrollbar sits at the window edge, and the mouse wheel works anywhere on the page.
- **#13, a way out:** the reveal gets a **Back to home** button. It only navigates: the room stays readable until it expires, and the device token can reopen it from the same link. "Play again with the same group" is a separate design question and gets its own ADR later.

### 7. Tests

- **Unit:**
  - intermission and drumroll deadlines through `tick()`/`nextDeadline()`
  - the host skipping ahead
  - chat closed during the intermission
  - the room-creation code (missing, wrong, right)
  - rate-limit responses
- **Secrecy suite:** the scripted game runs with auto-advance. Assert that no new message type carries per-player data, and that the host's snapshot still equals everyone else's.
- **E2E:**
  - the full-game test lets the game auto-advance; shorter delays come from a test-only environment variable, not production settings
  - banners don't steal focus from the composer
  - Back to home works
  - room creation with the code
- **Production smoke test:** §1.

## Alternatives considered

- **Workers Paid from day one ($5/month):** higher limits, but nothing in a playtest needs them. Free-plan limits fail safely instead of billing. Upgrade before launch.
- **Other hosts (Fly.io, Render, a VPS):** we'd give up the Durable Object model that the whole server is built on (ADR 0001). No.
- **Auto-advance when everyone has dismissed their results:** feels responsive, but it adds a per-player "seen" signal: new traffic, new timing information, and new rules to test for secrecy. A fixed short intermission (15 s) is simpler and equally fair.
- **Accounts or invite-only rooms for abuse protection:** too heavy for "no login" (ADR 0001). A shared creation code does the job during playtests.

## Consequences

- Friends can play from anywhere through one URL. The owner deploys with one command after a one-time setup.
- Games no longer stall on the host after a vote. The host's device dying still stalls an untimed chat stage (deferred, ADR 0003 Q7).
- The free-plan ceiling (roughly 20 games/day, limited by rows written) is far above playtest needs. We'll watch the usage graphs.
- The room-creation code and the URL token are temporary. Both are on a pre-launch checklist that this ADR starts in `docs/deploy.md`.

## Open questions for the owner

1. **Domain:** is the free `…workers.dev` URL fine for playtests, or do you want a custom domain now (you'd buy it; I'd wire it up)?
2. **Results intermission:** 20 seconds with chat closed, then the next round starts on its own (host can skip ahead). OK, or a different length?
3. **Final reveal:** 10-second drumroll, then the reveal starts on its own (host can skip). OK?
4. **Logs:** OK to turn off Cloudflare's per-request logs and keep error logs only?
5. **Deploys:** manual by you (`pnpm run deploy`) for now, or set up automatic deploys on merge to `main` (you'd create a Cloudflare API token and add it as a GitHub secret)?
6. **Announcements:** prompts and "round started" become banners; vote-opened and results stay as cards. OK?
7. **Room-creation code during playtests:** yes, so only people you give the code to can create rooms? (Joining stays open to anyone with a room code.)

## Owner answers (2026-12-14, PR #14)

1. **Domain:** start with the free `workers.dev` URL.
2. **Results intermission:** **15 seconds**, chat closed, then the next round starts automatically; the host can skip ahead.
3. **Final reveal:** **5-second** drumroll, then the reveal; the host can skip ahead.
4. **Logs:** yes: per-request logs off, error logs on.
5. **Deploys:** manual by the owner for now. **After the first playtests, set up automatic deploys on merge to `main`.**
6. **Announcements:** agreed: prompts and "round started" become banners; vote-opened and results stay as cards.
7. **Room-creation code:** yes.
