# Project Plan — Persona Chat Party Game (working title: "Ratfish")

> Status: Draft v0.2 · 2026-12-13 (updated with your decisions and the show's UI screenshots)
> Repo: AlternateIdentities. "Ratfish" is an internal codename only; see the legal notes (kept in the private workspace, not in this repo) before using any name publicly.
> Working name: **Whomst** (ADR 0006); "Burner" is held in reserve.

---

## 1. Vision

A party game for a group of friends who already know each other and know who's playing. Each friend secretly plays a made-up **persona**. Everyone talks in a shared group chat as their persona and can open private side chats. Through the game, a host's prompts trigger conversations and minigames, like drawing. At set points everyone votes on **which friend is behind each persona**. You score by guessing right and by staying hidden.

It takes the core of Dropout's _Game Changer_ episode "Ratfish" (itself built on _The Circle_). We leave out the mole ("Ratfish") role for now, and since every player is a known friend, the guessing is about style and behavior, not about who's in the game.

**Platform strategy:** web first, built so the same product can later ship on iOS and Android.

**Business stance (decided):** a public product, free to start. Don't rule out paying later: keep a thin "entitlements" layer (e.g., max players, minigame packs, cosmetic avatar packs) so a paid tier could be added without restructuring. Keep running costs low.

**Adjacent products to watch** (see `market-research.md`): Chat Detective (anonymous chat guessing), Alias, Jackbox-style party packs (shared screen + phones, drawing games), and Imposter-style social deduction. If the design drifts toward their core (e.g., a TV-first Jackbox clone, or short anonymous-chat rounds with no personas), we pause and refocus on our differentiators: **persona creation, sustained in-character chat, private scheming, and matching votes.**

---

## 2. Reference: what "Ratfish" was

Confirmed from episode listings and fan-wiki snippets:

- _Game Changer_ Season 6, Ep. 8–9 (June 2024), hosted by Sam Reich. Seven contestants.
- Players "choose to not be true to themselves, and to be someone else": each plays a fake character.
- Goal: work out **who** is playing the other characters while not being identified yourself.
- Scoring: points for working out _which cast members_ are playing, and more points for matching each person to the **right character**.
- Host-run segments included **icebreaker questions** and **Two Truths and a Lie**.
- One player (Ally) played a persona called "Brennan Lee Mulligan," pretending the real Brennan hadn't bothered to make a fake persona. That kind of double-bluff is a big part of the fun, and the design should allow it.
- Part 2: the remaining players hunt for the **Ratfish**, a hidden extra player (out of scope for us).

**From your screenshots** (full analysis in `ui-reference.md`):

- Persona profile card fields: **name, pronouns, age, profession, location, bio**.
- General chat: roster sidebar + bubbles; image posts (a painting) appear in chat.
- Private chats use the same layout; the **host DMs players**, including a typing indicator.
- **Results are sent privately by the host as a chat message** ("cast members correct: 5, cast as characters correct: 1, total 8 POINTS"), which suggests 1 pt per cast member and 3 pts per correct match.
- Vote = step through each persona and pick who's behind it, with a progress rail, then a review grid and **SUBMIT**.

**Key difference in our version:** on the show, players didn't know who was in the cast. In ours, everyone knows the roster, so the vote is purely a **matching problem** (persona ↔ friend). That makes the game simpler and better suited to friends.

---

## 3. Glossary (the domain model)

| Term               | Meaning                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| **Room**           | One game session. Joined with a short code or link.                                                                 |
| **Host**           | The person who created the room. Controls when things happen. Can also play (default) or act only as game master.   |
| **Player**         | A real person in the room. Has a **real profile**: name and photo/avatar, which everyone can see.                   |
| **Persona**        | A player's secret identity: name, avatar, optional bio. Everyone sees it; nobody knows its owner.                   |
| **Main Chat**      | The group chat where all personas talk.                                                                             |
| **Side Chat**      | A private chat between 2+ personas, started by any persona. Persona to persona, never player to player.             |
| **Event / Prompt** | Something the host fires or a schedule triggers: an announcement, a question, a minigame, a vote, results.          |
| **Minigame**       | A self-contained activity (drawing pad, Two Truths and a Lie, caption this, etc.) that plugs into the event system. |
| **Vote**           | Each player matches every persona (except their own) to a player.                                                   |
| **Reveal**         | Showing vote results, and finally the true persona ↔ player mapping.                                                |

---

## 4. Core game loop

```
CREATE ROOM (host) ──► LOBBY: players join by code/link
                         │  each player sets real name + photo
                         ▼
                   PERSONA CREATION (private, each player)
                         │  name, avatar, optional bio
                         │  host sees "ready" ticks, not content ownership
                         ▼
                   HOST STARTS GAME
                         ▼
          ┌──────── ROUND n ─────────────────────────────┐
          │  CHAT PHASE: main chat + side chats open      │
          │     ↳ host/scheduled EVENTS fire:             │
          │        • prompt ("Describe your perfect day") │
          │        • minigame (drawing pad…)              │
          │  ROUND ENDS: by timer, # of prompts, or host  │
          │  VOTE PHASE: match personas → players         │
          │  RESULTS: partial info revealed (see §6)      │
          └───────────────────────┬──────────────────────┘
                                  ▼ (repeat N rounds)
                   FINAL VOTE ──► FULL REVEAL ──► SCOREBOARD / RECAP
```

---

## 5. Feature list and phases

### MVP (Phase 1–3): "we can play a real game with friends"

- Create a room, join by code or link, **no login** (device token, see §7.3)
- Host role with a host control panel
- Real profile: name + photo (upload, or pick or generate a default avatar)
- Persona builder: name, avatar (upload or preset library), pronouns, age, profession, location, bio (the show's profile card), with a live card preview
- Profile-card viewer (tap a persona in the roster)
- Image messages in chat (uploads; later drawings)
- Main chat (text + emoji reactions)
- Side chats (DM and small groups), persona to persona
- Event system with host-fired events: announcement, chat prompt, vote, results
- Vote screen (matching grid) + results screen + final reveal + scoreboard
- Reconnect and rejoin (people's phones lock)
- Mobile-first responsive web UI

### Phase 4: first minigame

- **Drawing pad.** Players draw for a prompt; drawings are posted under the persona; optional voting on drawings. This proves the minigame plugin system works.

### Later

- Scheduled and auto-run events (timer-driven rounds, a "game script" picked before the game)
- More minigames: Two Truths and a Lie, caption this, "which persona said it," polls
- Persona avatar drawn with the drawing pad, or AI-generated
- Elimination / "blocking" variant (_The Circle_-style)
- Mole / Ratfish role
- Game recap export (shareable highlight reel of the chat)
- Optional accounts (history, friend groups, cross-device)
- Native app wrappers (iOS/Android), push notifications

---

## 6. Game design decisions (need your input)

These shape the code. A recommendation follows each.

1. ✅ **Decided: the host is always a player and has zero inside information.** Host powers are limited to the _flow_: start game, trigger votes, set round timers, trigger prompts and set their frequency, start minigames, end the game, kick/manage the lobby. The host panel never shows ownership, vote contents before the reveal, or private-chat contents. Results and prompts are delivered by an automated **"Host" system sender** (as Sam's DMs were on the show), so no human needs to see secret data. (A non-playing "game master" mode is dropped from scope.)
2. **How does a round end?** Timer / number of prompts / host button. → _Rec:_ host button for MVP; build the event engine so timers and scripts fit in later.
3. **What do players learn after each vote?** (The show sent each player their own score privately, i.e. option (b).) This is the most important tuning knob. Options:
   - (a) Nothing until the end
   - (b) Each player privately learns how many of their guesses were right (Mastermind-style)
   - (c) Public: how many people guessed each persona correctly
   - (d) Public: whether the majority guess for each persona was right
   - (e) Individual reveal of the most-guessed persona (Circle-style "blocking")
     → _Rec:_ (b) + (c). It keeps tension up and gives people things to deduce.
4. **Scoring.** E.g., +1 per correct match, plus a "hidden" bonus for each player who failed to identify you. Do later votes count more? → _Rec:_ start simple; tune after playtests.
5. **Can you change persona mid-game?** → _Rec:_ no.
6. **Can personas impersonate real players** (the "Brennan" double-bluff, which is in the screenshots)? → _Rec:_ yes, it's the best part. Maybe the persona can't use another player's actual uploaded photo.
7. **Who can start side chats, and can others see they exist?** E.g., "Persona A and Persona B are talking privately." → _Rec:_ any persona can start one; existence is hidden by default; host option to show it (that creates paranoia, which is fun).
8. **In-person vs. remote play?** In the same room, a face gives you away. → _Rec:_ design for remote and for "same room with phones," and add a "type in silence" tip on the start screen.
9. **Group size?** → _Rec:_ 4–10 for MVP.
10. **Game length?** → _Rec:_ aim for 30–60 minutes with 3 rounds by default.

---

## 7. Technical plan

### 7.1 The non-negotiable: secrecy is enforced by the server

The whole game depends on **nobody being able to find out who owns a persona**, including friends who open browser dev tools. That means:

- The persona → player mapping lives **only on the server**. Clients get messages tagged with `personaId`, never `playerId`.
- A client only ever knows **its own** persona.
- Watch for **metadata leaks**:
  - Presence: "Persona X went offline" right after Dave's phone died. Persona presence must not mirror connection state.
  - Typing indicators: shown at the persona level only. Make it a room setting (safe for remote play, risky in person).
  - Message timing: the same moment as a player's real-profile action. Keep real-profile activity mostly invisible during the game.
  - Upload metadata: strip EXIF and rename files. Serve avatars from neutral URLs.
  - Ordering and IDs: persona IDs must not be derived from player IDs or join order.
  - The host panel must never show the mapping, vote contents or private chats. The host is a normal player with flow controls only.
- This rules out "dumb" realtime databases where clients query tables directly, unless access rules are very carefully written. An **authoritative game server** per room is the cleaner model.

### 7.2 Recommended stack

| Layer           | Recommendation                                                                                                              | Why                                                                                        | Alternatives                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Language        | **TypeScript** everywhere                                                                                                   | Shared types between client and server; one language                                       | —                                                                                |
| Client (web)    | **React + Vite**, installable PWA                                                                                           | Fast to build; chat and canvas UIs are easy on the web                                     | Next.js (SSR isn't needed for an app behind a room code)                         |
| Mobile, later   | **Capacitor** wrapping the same web app                                                                                     | Reuses ~100% of the code; canvas drawing works in the webview; push and camera via plugins | Expo / React Native (more native feel, but a partial rewrite of the UI)          |
| Realtime server | **One stateful process per room**: Cloudflare Durable Objects (via PartyKit/PartyServer) **or** Node + Socket.IO / Colyseus | A room is a natural single-owner state machine; server-authoritative secrecy               | Supabase/Firebase realtime (possible, but secrecy rules are harder to get right) |
| Persistence     | Room state in the room process. Postgres (e.g., Neon/Supabase) only if we want history                                      | MVP rooms can be short-lived                                                               | —                                                                                |
| Media           | Object storage (Cloudflare R2 / S3) with server-issued upload URLs; EXIF stripped                                           | Avatars and drawings                                                                       | —                                                                                |
| Drawing         | HTML canvas + pointer events (or `perfect-freehand` for nice strokes)                                                       | Works on touch and mouse                                                                   | tldraw (heavier)                                                                 |

_Decision needed:_ Cloudflare (Durable Objects) vs. a classic Node server. → _Rec:_ **Cloudflare Durable Objects**. Each room is one object with built-in WebSockets, hosting is cheap, scaling and maintenance are minimal, and it fits "rooms" exactly. A classic Node + Socket.IO server is the fallback if you want something more familiar.

### 7.3 Identity without logins

- On first visit, the device gets a random **session token** (stored in localStorage) that is bound to a player in the room.
- Rejoining = same device + room code → back in as the same player and persona.
- The host also gets a **host token**; host powers follow the token.
- A **rejoin code / magic link** per player covers phone switches or a cleared browser.
- Rooms expire after N days, and their data (photos, chat) is deleted. That's good for privacy and costs.

**Why add accounts later?** Game history, reusable friend groups and profiles, cross-device play, and abuse handling. App stores also matter: Apple requires **in-app account deletion** when an app has accounts, and an app with user-generated content must offer **report/block** tools and content filtering (Guideline 1.2). Even a friends-only game will need a minimal version of this before it ships to the App Store.

### 7.4 Architecture sketch

```
 Browser/PWA (React)                Room server (one per room)
 ┌────────────────────┐   WS       ┌───────────────────────────────┐
 │ Screens / UI       │◄──────────►│ Game state machine            │
 │ Local state store  │  events    │  phase: lobby|setup|chat|vote… │
 │ Minigame clients   │            │ Players (private)             │
 └────────────────────┘            │ Personas (public)             │
          │ upload URL             │ Mapping persona→player (SECRET)│
          ▼                        │ Chats: main + side            │
   Object storage  ◄───────────────│ Event engine + minigame hosts │
   (avatars, drawings)             │ Vote tally & scoring          │
                                   └───────────────────────────────┘
```

**Minigame plugin interface** (so new games don't touch the core):

```ts
interface Minigame<Config, Submission, Result> {
  id: string; // "drawing-pad"
  start(ctx, config): void; // server: set up state, timers
  submit(ctx, personaId, s): void; // server: validate, store
  finish(ctx): Result; // server: compute results
  // client: <Play/> component and <Results/> component
}
```
Every minigame submission is stored under the **persona**, so the core secrecy rule holds automatically.

**Event engine:** a queue of typed events (`announcement`, `prompt`, `minigame`, `vote`, `results`, `reveal`). The host fires them by hand now; a "script" (a timed list) can fire them later. Same code path either way.

---

## 8. Screens (UX inventory)

1. **Landing:** Create room / Join with code
2. **Join / profile setup:** real name + photo
3. **Lobby:** roster of real profiles, room code/QR, host's Start button
4. **Persona builder:** private; name, avatar, bio, preview "how others see you"
5. **Main chat:** persona avatars and names; event banners appear inline
6. **Side-chat list + side chat:** start a chat by picking personas
7. **Event takeover:** full-screen prompt or minigame announcement (TV-show feel)
8. **Minigame screens:** e.g., drawing pad → gallery
9. **Vote screen:** grid or drag-to-match persona cards onto friend photos
10. **Results screen:** per-round reveal animation
11. **Final reveal:** persona cards flip one by one to show the friend behind each
12. **Host control panel:** a drawer or tab; fire events, end round, kick, settings
13. **Scoreboard / recap**

**Design direction:** mobile-first. Game-show energy for the event takeovers and reveals (big type, animation, sound), and a familiar messaging-app feel for chat. **This is where your graphics come in.**

---

## 9. Milestones

| #   | Milestone                   | Outcome                                                                                    |
| --- | --------------------------- | ------------------------------------------------------------------------------------------ |
| 0   | Plan + decisions (this doc) | Answers to §6 and §11, name direction, visual references                                   |
| 1   | Skeleton                    | Repo, TS monorepo, room server, create/join room, lobby, real profiles                     |
| 2   | Personas + chat             | Persona builder, main chat, side chats, reconnect, secrecy rules + tests                   |
| 3   | Game loop                   | Host panel, event engine, vote, results, final reveal, scoring. **First friends playtest** |
| 4   | Drawing minigame            | Plugin interface proven                                                                    |
| 5   | Polish                      | Visual design, animations, sound, PWA install, room expiry/cleanup                         |
| 6   | Mobile + compliance         | Capacitor builds, push notifications, report/block, privacy policy, store listing          |

Secrecy gets **automated tests** from Milestone 2 on: assert that no payload sent to a client contains another player's mapping.

---

## 10. What I need from you

- **Screenshots or graphics** of the Ratfish chat UI, persona cards, vote screen, and any reveal moments, plus any visual style you like.
- Your answers on the §6 game design decisions (rough instincts are fine).
- Answers to the §11 questions.

---

## 11. Open questions

**Product**

- ✅ Public product, free-first, paid not ruled out (see §1).
- **Name:** start brainstorming an original name (needed before any public deploy).
- Must-have minigames beyond drawing?
- Voice or video, ever? (Probably never during play, since voices give you away. Maybe for the final reveal.)
- Should a finished game be replayable or saved as a "recap"?

**Technical**

- Hosting/vendor preference (Cloudflare vs. AWS vs. Vercel, etc.) and budget expectations?
- ✅ You review all code and architecture; I write it. → Every architecture choice gets a short ADR in `docs/adr/` for you to approve.
- ✅ GitHub repo: `nhomka/AlternateIdentities`. Private workspace: `C:\Source\Claude Code Projects\Ratfish Idea`.

**Policy**

- Minimum age (COPPA applies under 13)?
- How long do photos and chats live after a game ends?
