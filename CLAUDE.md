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
4. Never commit secrets (`.env*`, API keys).

## Commands
_To be filled in when the monorepo is scaffolded (Milestone 1)._
