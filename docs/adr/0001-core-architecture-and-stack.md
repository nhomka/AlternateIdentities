# ADR 0001: Core architecture and stack

- **Status:** Accepted (2026-12-14)
- **Date:** 2026-12-13
- **Deciders:** project owner (review/approve), Claude (author)

## Context

From `docs/project-plan.md`:

- Web first, then iOS and Android, ideally from **one codebase**.
- Real-time rooms (4–10 players): group chat, private side chats, host-triggered events, minigames (drawing first), votes, reveals.
- **Secrecy is the core requirement.** Clients must never be able to learn who owns a persona, even with dev tools open, and the host has no inside information.
- No-login play (device tokens), but accounts should be addable later; a paid tier shouldn't be ruled out.
- Low running cost; one reviewer and one AI author, so a **small number of moving parts** matters more than maximum flexibility.
- The owner develops on Windows; CI and cloud sessions run on Linux.

## Decision (proposed)

### 1. Repository: TypeScript monorepo with pnpm workspaces

```
apps/web        React client (Vite), installable PWA
apps/server     Cloudflare Worker + Durable Object "Room"
packages/shared Protocol types and schemas, game rules (pure functions), IDs
```

- **pnpm workspaces**, no Turborepo/Nx yet (add only if build times hurt).
- `packages/shared` holds the **wire protocol** as [Zod](https://zod.dev) schemas, plus **pure game logic** (state transitions, scoring, vote validation). The server runs it authoritatively, and the client imports the types. Pure functions = easy unit tests.

### 2. Realtime server: Cloudflare Workers + one Durable Object per room

- Each room is a **Durable Object** instance: a single-threaded, stateful process with built-in WebSockets and its own SQLite storage. That fits "a room is a state machine with one owner" exactly, with no Redis, no sticky sessions and no servers to run.
- **WebSocket Hibernation API**, so idle rooms (players thinking, phones locked) cost nothing.
- Room state is persisted to the object's SQLite storage, so a room survives restarts and deploys.
- Room expiry via a Durable Object **alarm** (e.g., 7 days after the last activity), which deletes all data, including media.
- Library: Cloudflare's thin **`partyserver`** on the server and **`partysocket`** on the client (auto-reconnect, buffering). If either gets in the way, we drop to the raw Durable Object API; the abstraction is small.
- Cost: Durable Objects (SQLite backend) are available on the **Workers Free plan** (100k requests/day). The $5/mo paid plan when/if we outgrow it. _(Verify current limits at deploy time.)_

### 3. Client: React + Vite + TypeScript, PWA

- React 19, Vite, React Router.
- State: a small store (**Zustand**) fed by the socket; server state is the source of truth and the client renders it.
- Styling: **CSS Modules + CSS custom properties** for the design tokens in `docs/ui-reference.md`. No component library, since the look is bespoke. (Alternative: Tailwind. Open to it if you prefer.)
- Drawing: HTML canvas + pointer events, with `perfect-freehand` for strokes (Milestone 4).
- Later mobile: **Capacitor** wraps the same build (separate ADR when we get there).

### 4. Media: Cloudflare R2

- Avatars, image messages and drawings go to **R2**, through the Worker, which **re-encodes/strips EXIF**, assigns random keys and serves from a neutral path. No direct client-to-bucket uploads (keeps metadata control on the server).

### 5. Identity: device tokens, no accounts (for now)

- First visit → random **device token** (localStorage). Joining a room binds token → player. Rejoin = same token + room code.
- The host is just the player whose token created the room, plus flow permissions.
- A per-player **rejoin link** handles device switches.
- Accounts later (separate ADR), likely via an auth provider, mapped onto the same player model.

### 6. Secrecy model (enforced in code, tested)

- The server holds `Player` (private), `Persona` (public) and the `ownership` map (secret).
- **All outbound messages are built by one serializer per audience** (`toPublic`, `toSelf(playerId)`). There's no "send the whole state" path.
- Persona IDs are random (not derived from player ID or join order); the roster order of personas is shuffled.
- **Tests:** a property-style test suite plays scripted games and asserts no payload to any client contains another player's ownership or private chat, and that no host-only payload contains secret data.

### 7. Tooling

- **Vitest** (unit, shared logic and DO logic via `@cloudflare/vitest-pool-workers`), **Playwright** (multi-browser-context e2e: e.g. 4 players in one test).
- **Biome** for lint + format (one fast tool, no ESLint/Prettier config sprawl).
- **GitHub Actions:** typecheck, lint, unit tests, e2e on every PR; Playwright screenshots uploaded as artifacts.
- Hosting: Workers serves both the API/WebSockets and the static web build. **Preview deploy per PR** later, once a Cloudflare account is connected.

## Alternatives considered

| Option                                                 | Why not (for now)                                                                                                                                                                                                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Node + Socket.IO (or Colyseus)** on a VPS/Fly/Render | Very familiar and portable, but we'd run and scale servers ourselves, need sticky sessions/Redis for more than one instance, and pay for idle. **Fallback** if Cloudflare gets in the way; the game logic in `packages/shared` would port unchanged. |
| **Supabase / Firebase realtime**                       | Fast to start, but clients talk to the database directly; enforcing "never reveal ownership" through row-level security rules on every query is error-prone. Server-authoritative is a better fit for a hidden-information game.                     |
| **Expo / React Native (+ web)**                        | Native feel, but web output is weaker for a chat/canvas-heavy app, and it forces native-first UI patterns now. Capacitor keeps one web codebase.                                                                                                     |
| **Next.js**                                            | SSR/SEO adds nothing behind a room code; Vite is simpler.                                                                                                                                                                                            |
| **Liveblocks / Ably / Pusher**                         | Hosted realtime is great for collaboration, but game logic would still need an authoritative server, plus per-connection pricing.                                                                                                                    |

## Consequences

- ✅ One language end to end; shared, testable game logic; near-zero ops; low cost; rooms map naturally onto Durable Objects.
- ✅ Secrecy enforced in one place (server serializers) with automated tests.
- ⚠ Cloudflare-specific runtime (Workers isn't full Node). Mitigation: keep game logic platform-agnostic in `packages/shared`.
- ⚠ Owner needs a **Cloudflare account** before the first real deploy (not needed for local dev or CI: `wrangler dev` runs locally, Windows included).
- ⚠ A Durable Object has a per-object throughput ceiling (~1k req/s), far above a 10-player chat room.

## Review outcome (2026-12-14)

1. Cloudflare Durable Objects: **accepted**.
2. Styling: **CSS Modules**.
3. Lint/format: **Biome**.
4. A PR is opened automatically for each milestone.
5. Implementation note: no router library for now. The app has two routes (`/` and `/r/:code`), handled by a tiny History-API router, which is one less dependency to review.
