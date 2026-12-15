# AlternateIdentities

A party game for friends: everyone secretly plays a made-up persona in a shared group chat, schemes in private side chats, plays host-triggered minigames, and votes on **which friend is behind each persona**.

Status: **Milestone 5** (playtest polish: picks count without Submit, in-app dialogs, friendlier results). Milestone 4 put it on Cloudflare for real playtests and made the game move on by itself; Milestone 3 added rounds, votes, private results and the final reveal; Milestone 2 added secret personas, group chat and private side chats; Milestone 1 added rooms, the lobby and real profiles. Web first; iOS and Android later.

## Quick start

Requires Node 22+ and pnpm (`corepack enable`).

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. To test with several players, use separate browser profiles or a private window (each gets its own anonymous device identity). Phones on the same Wi-Fi can use the "Network" URL that Vite prints. See `CLAUDE.md` for all commands and the code layout.

- [Project plan](docs/project-plan.md)
- [UI reference](docs/ui-reference.md)
- [Market research](docs/market-research.md)
- [Dev environment & Claude Code guide](docs/dev-environment-guide.md)
- [Architecture decisions](docs/adr/)
- [Deploying](docs/deploy.md)

Inspired by the _Game Changer_ episode "Ratfish" (Dropout) and _The Circle_. Not affiliated with or endorsed by either.
