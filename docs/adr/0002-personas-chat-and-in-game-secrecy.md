# ADR 0002: Personas, chat, and in-game secrecy (Milestone 2)

- **Status:** Accepted (2026-12-14)
- **Date:** 2026-12-14
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0001 (RoomCore + Effects, serialize.ts as the only path to the wire)

## Context

Milestone 2 turns the lobby into a playable chat game (no voting yet; that's M3):

1. The host starts the game; every player privately builds a **persona**.
2. When everyone is ready, the host begins play: everyone sees all personas, chats in the **general chat**, and opens **private side chats**.

This is where the core secrecy requirement becomes real. From the moment personas exist, the server holds a secret (**which player owns which persona**) and every message, list order, timestamp, presence signal and host power has to be checked for leaks.

## Decision (proposed)

### 1. Phases

```
lobby ──(host: Start game, ≥3 players)──► setup ──(host: Begin, all ready)──► playing
```

| Phase     | Who can join         | What players do                               | Host powers                                    |
| --------- | -------------------- | --------------------------------------------- | ---------------------------------------------- |
| `lobby`   | anyone with the code | real profile                                  | kick, settings, **Start game**                 |
| `setup`   | nobody new           | build their persona privately, mark **Ready** | kick, settings, **Begin** (when all are ready) |
| `playing` | nobody new           | chat as personas                              | kick (if the setting allows it); more in M3    |

- Real profiles (name/photo) are **frozen** once the game starts. A rename mid-game would happen at the same moment as other activity and could correlate with a persona.
- **The host can always remove someone** (owner decision: kick is essential for streamers and other semi-public games). How it works after the lobby:
  - **Setting:** `allowKickInGame`, a host setting, **on by default**. Kick in the lobby is always available.
  - **In `setup`:** kick removes the player and their draft. Personas aren't public yet, so nothing is revealed; the ready count just drops by one.
  - **In `playing`:** the host can kick **from the Players list (a real person) or from a persona's profile card**. The second matters most: in a public game the host sees a disruptive _persona_ but doesn't know who is behind it. Either way the server removes the player, closes their connection, and posts a Host message to the general chat: _"Ben has been removed. They were playing The Landlord."_ The persona stays listed, marked **Removed**, with its past messages kept; it can't send anything or be added to new side chats.
  - **Why reveal openly:** hiding it isn't possible anyway. The persona going silent at the same moment a real person disappears from the Players list gives the pairing away, so we say it plainly rather than leave a half-secret. It also keeps M3 voting consistent (the removed pair is out of the vote).
  - **Host and secrecy:** the host learns the pairing at the same moment as everyone else, never before. A host _could_ kick someone just to learn who they were, but it costs that player the game and is visible to everyone, so it isn't an inside-information channel.
  - A kicked device can't rejoin the same room.
- **Leave** stays lobby-only. Someone who drops out mid-game just goes quiet; the host can remove them if needed.
- **Rejoin on a different device** is a later nice-to-have (owner decision), not a planned M3 item.
- If the host goes offline, nothing breaks in M2 (no host actions are needed during play). M3 will add a host hand-off for timers and votes.

### 2. Persona

Modeled on the show's profile card:

| Field                                       | Rules                                                                                                                                                     |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                      | required, 1–32 chars, unique among personas (case/space-insensitive). **May match a real player's name**, which keeps the "Brennan" double-bluff possible |
| `avatar`                                    | uploaded photo (same JPEG pipeline as real avatars) **or** generated initials                                                                             |
| `color`                                     | background color for the avatar/card, picked from a palette (the show's bold flat backgrounds)                                                            |
| `pronouns`, `age`, `profession`, `location` | optional free text, ≤40 chars each (free text on purpose: "Pronouns: It", "Age: 2'5"–3'5"")                                                               |
| `bio`                                       | optional, ≤280 chars                                                                                                                                      |

- Persona IDs are random (never derived from player ID or join order).
- During `setup`, a player receives **only their own draft**. Others' personas aren't sent at all, so nobody can see who finished first or what they wrote.
- At `begin`, personas become public **all at once** and are listed **alphabetically by name** (as on the show), which is deterministic and reveals nothing about join order.
- Personas are locked once play begins.
- Readiness _is_ shown per real player during setup ("Ben ✓"). That's harmless: persona content is still hidden then, and it lets the group nudge stragglers.

### 3. Chat model

- **Channels:** one `general` channel (all personas), plus **side chats** with 2+ members. Any persona can create one by picking members. Creating a chat with exactly the same members as an existing one reopens the existing one (no duplicate DMs).
- **Side-chat existence is visible only to its members** (default). A host setting to make existence public ("Steven and The Landlord are talking…") is a possible later variant, not M2.
- No leaving or adding members in M2 (keeps the model simple; create a new chat instead).
- **Messages:** `{ id, channelId, sender, kind: "text" | "image", text?, imageUrl?, at }`, where `sender` is `{ personaId }` or `{ host: true }` (the automated Host sender: used in M2 for removal notices, and in M3 for prompts and results).
- Text ≤ 1000 chars. Image messages go through `POST /api/rooms/:code/channels/:channelId/images`, using the same sanitize-and-store pipeline as avatars (client resizes to ≤1280px). This is also where drawings will land in M4.
- **Delivery:** a message is sent only to connections whose player owns a persona that is a member of the channel. The general channel = everyone.
- **Optimistic send:** the client attaches a `clientMsgId`; the server echoes it **only to the sender**, so their UI can swap the pending bubble for the real one.
- **Rate limit:** per player, ~5 messages per 5 seconds (token bucket in RoomCore), so a stuck key can't flood the room.
- **History:** on (re)connect the server sends the visible channels and the last 300 messages of each. A cap of 5,000 messages per room keeps storage bounded.

### 4. Storage

- Room state (players, personas, channels, settings) stays in the single `state` record.
- Messages go in a **SQLite table** in the Durable Object (`ctx.storage.sql`), appended row by row, so the state record doesn't grow with chat. RoomCore keeps messages in memory and emits new ones in `Effects.appendMessages`; the adapter writes them, and loads them back into the core in `onStart`. (10 players × a few thousand short messages is small.)
- Expiry (3 days after the last activity) deletes the table along with everything else.

### 5. Secrecy rules for this milestone (enforced and tested)

| Possible leak                       | Rule                                                                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Ownership in payloads               | `toPublicPersona` has no owner field. The client learns **only its own** `selfPersonaId`.                                        |
| Join order → persona order          | Random IDs; alphabetical listing                                                                                                 |
| Drafts during setup                 | Only your own draft is ever sent to you                                                                                          |
| **Presence**                        | During `setup`/`playing`, real players' `connected` flag is **not sent** (it's lobby-only). Personas have no presence at all.    |
| Profile edits correlating with chat | Real profiles are frozen after the lobby                                                                                         |
| Kick revealing the mapping          | Mid-game kick reveals the pair openly, to everyone at once, via a Host message (host learns nothing early). Leave is lobby-only. |
| Side-chat membership                | Only members learn a side chat exists, who's in it, or its messages                                                              |
| Media                               | Random file names, metadata stripped, shared `/media` path for real and persona images                                           |
| Host                                | Host gets exactly what every other player gets; no host-only data exists in M2                                                   |
| Typing indicators                   | Persona-level only, **host setting** (on by default for remote play; turn off when everyone's in the same room)                  |
| Server timestamps                   | Messages carry the server's time (to the second); no per-player clocks or IDs                                                    |

**Tests:** the secrecy suite grows to play a full scripted game (lobby → setup → playing, with side chats, images and typing) and asserts, for every payload to every connection:

- no other player's persona ID is linked to their player ID anywhere
- no draft of another player is ever received
- side-chat messages and channel info only reach members
- no `connected` field after the lobby

### 6. Protocol additions

Client → server (Zod-validated):

```
startGame                                   host, lobby → setup
updateSettings { typingIndicators, allowKickInGame }   host, lobby/setup
kick { playerId } | kick { personaId }      host; in playing only if allowKickInGame (extends the M1 message)
savePersona { name, color, pronouns?, age?, profession?, location?, bio?, clearAvatar? }   setup
setReady { ready }                          setup
beginGame                                   host, setup → playing (all ready)
sendMessage { channelId, text, clientMsgId }
createSideChat { memberPersonaIds }         returns the new or existing channel
typing { channelId }                        throttled client-side to 1 per 2s
```

HTTP: `POST /api/rooms/:code/persona-avatar` (setup only), `POST /api/rooms/:code/channels/:id/images` (playing).

Server → client:

```
room      { room (+phase, settings, personas when playing, ready flags in setup), self: { playerId, personaId? }, draft? }
chat      { channels: Channel[], messages: Message[] }      full snapshot on connect / when play begins
message   { message, clientMsgId? }                         new message (clientMsgId only to its sender)
channel   { channel }                                       you were added to a new side chat
typing    { channelId, personaId }                          transient
```

### 7. UI (from `docs/ui-reference.md`)

- **Persona builder:** form on one side and a live **profile card preview** on the other (the show's card layout: big photo on a color block; PRONOUNS · AGE / PROFESSION / LOCATION / BIO). On phones the preview sits above the form.
- **Setup waiting screen:** "4 of 6 ready" + real roster with ✓ marks; the host's **Begin** unlocks when everyone is ready.
- **Game screen (desktop/tablet):** the show's two-pane layout. Left: section label ("GENERAL CHAT" / "PRIVATE CHAT") + roster pills of the channel's personas, plus a chat list. Right: bubbles with the teal persona name, round avatar with a tail, dark pill composer with a teal send button.
- **Game screen (phone):** header with the channel name + avatar strip; bottom tabs **General · Private · Profiles**; side chats as a list with unread badges.
- Tap any persona → profile card sheet. Your own persona is always marked **You**.
- A **Players** view lists the real friends (name + photo, no presence), the people you'll be matching personas to in M3.

### 8. Out of scope for M2

Votes, scoring, results, the Host sender's prompts, timers (M3) · drawing pad (M4) · rejoin on a different device (a later nice-to-have) · moderation, report and block (before any app store release).

## Alternatives considered

| Option                                  | Why not                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Messages inside the single state record | Simple, but every message rewrites the whole record and history grows unbounded. A SQLite table is append-only and cheap. |
| One Durable Object per channel          | Unnecessary at 10 players; makes membership and secrecy checks cross-object.                                              |
| No kick after the lobby                 | Keeps the secret perfectly, but leaves a host with no way to remove a disruptive player. Rejected by the owner.           |
| Mid-game kick that hides the pairing    | The persona going quiet as the player vanishes reveals it anyway; an open reveal is honest and keeps M3 votes consistent. |
| Show presence for personas              | Directly mirrors a real person's connection; the main leak vector.                                                        |
| Shuffle persona order randomly          | Also safe, but alphabetical is easier to scan and matches the show.                                                       |

## Owner answers (2026-12-14)

1. **Typing indicators:** host setting, on by default. Accepted as proposed.
2. **Side-chat existence:** hidden from non-members; a public variant may come later. Accepted as proposed.
3. **Kick after the lobby:** **changed.** The host must always be able to remove someone. Mid-game kick is allowed behind the `allowKickInGame` host setting (on by default); see section 1 for how it works.
4. **Persona fields:** accepted as proposed (name required; pronouns, age, profession, location, bio optional free text).
5. **Persona avatars:** upload or initials + color for M2; a preset library later. Accepted as proposed.
6. **Rejoin on a new device:** deferred; a nice-to-have, not scheduled.
