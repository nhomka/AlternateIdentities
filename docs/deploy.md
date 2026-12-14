# Deploying

The whole app is **one Cloudflare Worker**: it serves the web app, the API, the room WebSockets (one Durable Object per room) and the images (R2). Decisions behind this page: [ADR 0001](adr/0001-core-architecture-and-stack.md) and [ADR 0004](adr/0004-hosting-and-playtest-readiness.md).

Deploys are **manual and owner-only** for now. Automatic deploys on merge to `main` come after the first playtests (ADR 0004, Q5).

All commands run from the repo root in PowerShell or any other terminal.

## First time (about 10 minutes)

1. Create a free Cloudflare account at https://dash.cloudflare.com/sign-up. No card needed.
2. Log Wrangler in. This opens the browser:

   ```bash
   pnpm --filter @ai/server exec wrangler login
   ```

3. Create the bucket for images:

   ```bash
   pnpm --filter @ai/server exec wrangler r2 bucket create alternate-identities-media
   ```

   If Cloudflare asks you to enable R2 first, do that in the dashboard (R2 → enable; the free tier doesn't charge) and run the command again.

4. Set the **room-creation code** that friends need to create a room. Pick something short and easy to say, like `toast-otter`. Case and spaces don't matter. It's stored as a Worker secret, never in the repo:

   ```bash
   pnpm --filter @ai/server exec wrangler secret put ROOM_CREATE_CODE
   ```

   Wrangler asks for the value. If it offers to create the Worker because it doesn't exist yet, say yes.

5. Build and deploy:

   ```bash
   pnpm run deploy
   ```

   Wrangler prints the URL, e.g. `https://alternate-identities.<your-subdomain>.workers.dev`.

6. Smoke-test the real deployment. This runs the full-game browser test against it and asks for the room-creation code. It takes about a minute and leaves one test room, which deletes itself after 3 days:

   ```bash
   pnpm e2e:prod https://alternate-identities.<your-subdomain>.workers.dev
   ```

Share the URL and the room-creation code with friends. Joining a room needs only the 5-letter room code or link.

## Every deploy after that

```bash
pnpm run deploy
```

Then, if you like, repeat step 6.

## Handy commands

| What                                            | Command                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| Change the room-creation code                   | `pnpm --filter @ai/server exec wrangler secret put ROOM_CREATE_CODE`    |
| Turn the code off (anyone with the URL creates) | `pnpm --filter @ai/server exec wrangler secret delete ROOM_CREATE_CODE` |
| Watch live errors                               | `pnpm --filter @ai/server exec wrangler tail`                           |
| Roll back to the previous version               | `pnpm --filter @ai/server exec wrangler rollback`                       |

## Free-plan limits

From Cloudflare's pricing docs (checked December 2026):

- **Durable Objects (SQLite):** 100,000 requests/day, 13,000 GB-s of duration/day, 5M rows read and 100,000 rows written per day, 5 GB storage. Incoming WebSocket messages count 20 to 1, so chat is cheap.
- **R2:** 10 GB-month of storage, 1M writes and 10M reads per month.
- **Workers:** 100,000 requests/day.

Going over a daily limit **doesn't cost money**: requests fail until 00:00 UTC, when the counters reset. A few games a week are far below all of these. If we ever get close, the Workers Paid plan ($5/month) lifts them.

**Rate limits.** Room creation is limited to 5 per minute and image uploads to 60 per minute per IP address (`ratelimits` in `apps/server/wrangler.jsonc`). Friends on the same Wi-Fi share an IP, which is why the upload limit is generous. If a deploy ever rejects the `ratelimits` block, delete it: the code allows everything when the limiters are missing.

## Logs

Errors and anything the Worker logs show up in the Cloudflare dashboard (Workers → alternate-identities → Logs). **Per-request logs are off** (`invocation_logs: false`), because the room WebSocket URL still carries the device token. The code never logs message text, persona fields, ballots, tokens or the mapping (see CLAUDE.md).

## Before a public launch

Playtest shortcuts that must go first:

- [ ] Remove the room-creation code, or replace it with a real bot check (e.g. Cloudflare Turnstile).
- [ ] Move the device token out of the WebSocket URL (e.g. send it as the first message), then consider turning per-request logs back on.
- [ ] Upgrade to Workers Paid if usage needs it, and set a budget alert.
- [ ] Automatic deploys on merge to `main` (needs a Cloudflare API token stored as a GitHub secret). Planned right after the first playtests.
- [ ] Optional: a custom domain (no code change).
