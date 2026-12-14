# ADR 0003: Game loop, votes, results and the final reveal (Milestone 3)

- **Status:** Accepted (2026-12-14; owner answers recorded below, PR #4 merged)
- **Date:** 2026-12-14
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0001 (RoomCore + Effects, `serialize.ts` as the only path to the wire), ADR 0002 (phases, personas, chat, in-game kick)

## Context

After M2, a room can chat as personas indefinitely, but there is no game: nobody guesses, nothing ends. Milestone 3 (plan §9) adds the loop from plan §4:

```
playing ─► ROUND n: chat (+ prompts) ─► vote ─► results ─► … ─► final vote ─► REVEAL ─► scoreboard
```

It ends with the **first friends playtest**, so the goal is a complete, fair, tunable game, not every bell and whistle.

Three new secrets appear, and each needs rules:

1. **Votes.** Nobody (host included) may see anyone's guesses before the reveal.
2. **Results.** Each player's own score is private; only aggregates are public.
3. **The mapping.** It is revealed to everyone at the end, and only then.

## Decision (proposed)

### 1. Phases and rounds

A new final phase, `finished`. During `playing`, a round moves through three stages:

```
lobby ─► setup ─► playing ─────────────────────────────────────────► finished
                    │                                                  (reveal, scoreboard)
                    └─ round 1: chat ─► voting ─► results ─┐
                       round 2: chat ─► voting ─► results ─┤  (host: Next round)
                       …                                    │
                       last round:  chat ─► voting ─► (host: Reveal) ─► finished
```

| Stage     | Chat               | What players do                             | Host powers (flow only)                                     |
| --------- | ------------------ | ------------------------------------------- | ----------------------------------------------------------- |
| `chat`    | open               | talk, answer prompts                        | send prompt, **Start vote**, end the game                   |
| `voting`  | **closed**         | fill in and submit their matches            | **Close vote** (or wait for the timer / everyone to submit) |
| `results` | open               | read private score (+ public summary if on) | **Next round**, or **Reveal** after the last round          |
| finished  | read-only, history | see the reveal and scoreboard               | none (a new game is a new room for M3)                      |

- **Number of rounds:** a room setting, **1–5, default 3** (plan §6.10). The UI shows "Round 2 of 3". The host can end early: "End game" makes the _current/next_ vote the final one.
- **Chat is closed while voting** (owner, Q3): no messages, images, side chats or typing in any channel. Voting is meant to be short and based on the longer conversation before it, and last-minute chat invites piling on. Revisit after playtests.

### 2. The vote

Each **non-removed** player matches **every other non-removed persona** to **one other non-removed player**:

- You never guess your own persona, and you are never a candidate. You know you're not behind anyone else.
- The two lists have the same length (N−1 personas, N−1 players), so a complete vote is a one-to-one matching. The UI enforces **one-to-one**: picking a player already used moves them. This mirrors the reference "review" step, and a guess you know is wrong is wasted.
- You can submit only a complete matching. You can **change it until the vote closes**.
- The vote closes when: the host clicks **Close vote**, the optional vote timer runs out, or **everyone has submitted** (auto-close, so nobody waits on the host).
- A player who never submits scores 0 for that round. Their partial draft is never stored on the server; drafts live only in their browser.

**Removed players** (ADR 0002 kick): their pairing is public, so they are dropped from both lists and from scoring. A kick during `voting` drops their persona and player from every ballot, and the server discards that part of already-submitted votes.

### 3. Results after each round

Proposed per plan §6.3: options **(b) + (c)**.

Owner (Q2): what's revealed is a **pre-game setting**, `publicResults`, **off by default**.

- **(b) Private, always:** each player gets a Host DM: "Round 1: you matched **2 of 5** personas correctly." It doesn't say _which_ two. That is the deduction game.
- **(c) Public, only if `publicResults` is on**, posted in General by the Host: for each persona, how many players identified it correctly, e.g. "The Landlord: 3 of 5 · Side Table: 0 of 5 · …". Personas in alphabetical order, as everywhere.

Host DMs are a new channel kind, `host`: one per player, created at Begin. Its only member is that player's persona, and nobody can post in it. It appears as **Host** at the top of the chat list. It is also where M4's minigame instructions and future nudges go.

Results never include individual guesses before the reveal.

### 4. Final reveal and scoreboard (`finished`)

On **Reveal**, the phase becomes `finished` and the server publishes the mapping. It is the only point where a persona carries `ownerPlayerId` to clients. It shows:

1. **Reveal sequence:** persona cards flip one at a time, each showing the player behind it and **who guessed it correctly** in the final vote, by name (owner, Q5: full payoff). Every client runs the sequence itself from the same data. Tap to advance; the host can't control it (no inside powers, no waiting).
2. **Scoreboard:** players ranked by total points, with a per-round breakdown.
3. **Vote history:** every player's ballot from every round, browsable by round and by player (owner, Q5: "revisit individual players' votes through each round").

Chat becomes read-only in `finished`. The room still expires 3 days after the last activity.

### 5. Scoring

Plan §6.4 says "start simple; tune after playtests". Proposal:

| What                                                                                | Points |
| ----------------------------------------------------------------------------------- | ------ |
| Each correct match in a normal round                                                | 1      |
| Each correct match in the **final** vote                                            | 2      |
| **Stealth bonus:** each other player who failed to identify _you_ in the final vote | 1      |

The stealth bonus rewards playing your persona well, not just guessing. Scoring lives in one pure function, `score(rounds, mapping)`, in `packages/shared`, unit-tested and easy to tweak after the playtest. The numbers sit in a `SCORING` constant.

### 6. Events and prompts (the "event engine", kept small)

An event is a server-side action that posts a **Host message** and, optionally, shows a **takeover** (a full-screen card that announces something, like the show's TV moments; dismissable, and also kept in the chat):

| Event kind     | Fired by                          | Shows                                      |
| -------------- | --------------------------------- | ------------------------------------------ |
| `prompt`       | host, or the auto-prompt schedule | takeover + Host message in General         |
| `announcement` | host (free text)                  | takeover + Host message in General         |
| `voteOpened`   | Start vote                        | takeover that opens the vote screen        |
| `results`      | vote closes                       | takeover with your private score + summary |
| `roundStarted` | Next round                        | small banner                               |

- **Prompts:** a built-in library of about 50 original prompts, in the house voice (e.g. "Describe your perfect Sunday", "What's in your fridge right now?", "Confess a minor crime"). It lives in `packages/shared/src/prompts.ts`. The host can pick one, shuffle, or write their own.
- **Auto-prompts:** an optional setting, "send a prompt every N minutes during the chat stage" (off by default; 3, 5 or 10). The host asked for control over prompt frequency.
- **Plugin shape for M4:** each event kind is a small handler module on the server (`events/prompt.ts`, …) with one interface: `fire(core, params) → Effects`. The M4 drawing minigame is added as another handler, with no changes to the core loop.

### 7. Timers (round, vote, auto-prompt)

All timers are **server-side**. The Durable Object has a single alarm, which today is used for room expiry. M3 makes it a tiny scheduler: `state.deadlines` holds `{roundEnd?, voteEnd?, nextPrompt?, expiry}`, the alarm is always set to the earliest, and `RoomCore.tick(now)` returns the effects of whatever is due.

Owner (Q6): **separate** timers for the conversation and the vote, both **room settings, off by default**. Timers will probably make the game better (especially votes), so they're built now and tuned after playtests.

- **Round timer** (setting: off, 5, 10, 15 or 20 min): when it runs out, the vote starts automatically.
- **Vote timer** (setting: off, 1, 2, 3 or 5 min): when it runs out, the vote closes.
- Clients get **deadlines** (server time) and show a countdown. Deadlines are the same for everyone, so they leak nothing.

### 8. Secrecy rules for this milestone (enforced and tested)

| Data                                         | Who receives it                                | When            |
| -------------------------------------------- | ---------------------------------------------- | --------------- |
| your ballot                                  | only you (echo of your own submit)             | while voting    |
| who has submitted                            | everyone, **as a count only** ("4 of 6 voted") | while voting    |
| your round score                             | only you (Host DM)                             | results         |
| per-persona "identified by k of n"           | everyone, only if `publicResults` is on        | results         |
| mapping, every ballot of every round, scores | everyone                                       | `finished` only |

- The host gets nothing extra: the host's room snapshot stays byte-identical to other players' (the existing test is extended to every stage).
- Submit order and timing are not exposed. Only a count is broadcast, and it updates as a whole.
- The secrecy suite's scripted game is extended through two rounds, a kick during voting, and the reveal. It asserts that no payload before `finished` contains an `ownerPlayerId`, another player's ballot or score, or a linked playerId and personaId pair (except the announced kick). After `finished`, the mapping must be present and correct for everyone.
- Planted-leak checks (as in M2): owner exposed during results; someone else's ballot echoed to a third player; per-player correctness in the public summary. Each must make the suite fail.

### 9. Protocol additions

Client → server (Zod):

| Message                                                                                                        | Who        | Stage                      |
| -------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------- |
| `startVote`                                                                                                    | host       | chat                       |
| `closeVote`                                                                                                    | host       | voting                     |
| `nextRound`                                                                                                    | host       | results                    |
| `reveal`                                                                                                       | host       | results of the final round |
| `endGame` (makes the next vote the final one)                                                                  | host       | chat                       |
| `submitVote { guesses: {personaId: playerId}[] }`                                                              | any player | voting                     |
| `sendPrompt { promptId? , text? }`                                                                             | host       | chat                       |
| `updateSettings` gains `rounds`, `publicResults`, `roundTimerMinutes`, `voteTimerMinutes`, `autoPromptMinutes` | host       | lobby/setup                |

Server → client: `room` gains `game: {round, totalRounds, stage, deadlines, votedCount, eligibleCount, final}`. New messages: `myVote` (your ballot echo), `takeover` (the event card), and `reveal` (mapping, every round's ballots, scores; `finished` only).

### 10. UI

- **Host panel:** a "Host" button in the game header opens a drawer with the round status and the one obvious next action (Start vote / Close vote / Next round / Reveal), plus prompt picker and players. Game settings (rounds, results visibility, timers, auto-prompts) are set in the lobby/setup and shown read-only once play begins. Every other player sees the same status line without the buttons.
- **Vote screen** (reference frames 06–07): a step-through, one persona at a time. Big persona avatar, then a row of real-player photos to pick from, and a progress rail (a horizontal strip on phones). Then a review grid with **Submit**. Editable until the vote closes.
- **Takeover cards:** full-screen, big condensed type, persona or Host styling, a gentle entrance animation (full polish in M5).
- **Results:** a takeover with your private score, then the public per-persona summary if it's on.
- **Voting:** the composer is replaced by "Chat reopens after the vote" in every channel.
- **Reveal and scoreboard:** card flips, then a ranked list with a per-round breakdown, and a vote-history view (by round, by player).

### 11. Out of scope for M3

Scripted or fully automatic games, minigames (M4), emoji reactions, showing that side chats exist (plan §6.7 option), a "play again" with the same group, and sound.

**Deferred but required later (owner, Q7):** what happens if the host's device dies mid-game. For M3 the game waits for the host to reconnect. A later milestone must handle it without leaking presence (e.g. a "pass host" button, or a group vote to reassign the host).

## Alternatives considered

- **Votes as a free grid (duplicates allowed).** Simpler UI, but lets people hedge, and it doesn't match the reference flow. One-to-one is stricter and makes each guess count.
- **The host runs the reveal step by step.** It's more TV-like, but the host then controls pacing of secret data and everyone waits on one phone. A client-side sequence from public data is fairer and simpler.
- **Client-side timers.** Clients would drift and could cheat; a server deadline is the single source of truth.
- **Generic rules engine / scripting language for events.** Too much for M3; a handler-per-kind interface is enough for M4 and can grow into scripts later.

## Questions for the owner

Answered below (Owner answers). Kept for the record.

- **Q1. Rounds:** default 3, host-settable 1–5, host can end early. → _Rec:_ yes.
- **Q2. Results after each round:** (b) private "you got k right" + (c) public "each persona identified by k of n". → _Rec:_ yes (plan §6.3).
- **Q3. Chat during voting:** open (lobbying is fun) or closed (focus)? → _Rec:_ open.
- **Q4. Scoring:** 1 point per correct match, 2 in the final vote, and +1 stealth bonus per player who failed to identify you in the final. → _Rec:_ yes, tune after the playtest.
- **Q5. At the reveal, show _who_ guessed each persona correctly** (names), or only counts? → _Rec:_ names. It's the payoff moment, and the game is over.
- **Q6. Timers:** optional round timer (auto-starts the vote), vote timer and auto-prompt frequency, all off by default. → _Rec:_ yes; the host button stays the main way to move on.
- **Q7. If the host's phone dies mid-game,** the game waits for them to reconnect. Auto-transferring host on disconnect would leak presence, so I'd skip it for M3. → _Rec:_ accept for now; revisit with a "pass host" button later.

## Owner answers (2026-12-14)

From the PR comment; the decision sections above are updated to match.

- **Q1.** Default 3 rounds, setting for 1–5.
- **Q2.** Results visibility is a pre-game setting; **private by default** (public per-persona counts off unless enabled).
- **Q3.** **No chat during voting.** Voting should be short and based on a longer round of conversation; talking during voting could encourage piling on at the last minute. Revisit after playtests.
- **Q4.** Scoring as proposed.
- **Q5.** Full payoff at the reveal: show who guessed whom for each persona; ideally individual players' votes can be revisited for every round.
- **Q6.** Timers off by default. Separate timers for conversation rounds and voting rounds. Timers will likely improve gameplay (especially voting); tune after playtests.
- **Q7.** Skip for now, but the host-device-dies case must be handled in a later milestone.
