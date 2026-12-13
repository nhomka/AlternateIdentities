# UI Reference: what the show's screens tell us

> Screenshots: kept in the private workspace under `reference-ui/` (7 frames from the episode), **not in this repo**. **Keep these out of any public repo.** They're Dropout's copyrighted frames, for internal reference only.
>
> Goal: a design that clearly *feels* like this (dark, warm, game-show-meets-messaging-app), built from our own assets, fonts and slightly adjusted proportions and colors. The building blocks themselves (dark UI, condensed type, chat bubbles, circular avatars) are generic and fine to use.

## 1. Screen-by-screen

| # | Screen | What we see | What it means for us |
|---|---|---|---|
| 01 | **Persona profile card** | Large rounded square photo on a saturated solid background (mustard). Right side: big condensed bold name, then labeled fields: **PRONOUNS · AGE** (two columns), **PROFESSION**, **LOCATION**, **BIO**, separated by thin orange rules. | The default persona template: **name, avatar, pronouns, age, profession, location, bio**. Comedy comes from filling "serious" fields with absurd answers ("Pronouns: It", "Profession: Side Table"). Make every field free text. |
| 02 | **General chat with an image** | Left sidebar headed "GENERAL CHAT": a roster of pill buttons (round avatar + persona name). Right side: chat. Bubbles are light, with a teal persona name label, a tail pointing to a round avatar, and an image message (a painting). Dark pill input with a teal circular send button (paper plane). | Image messages are core (this is where **drawing-pad output lands**). The sidebar roster = everyone in this chat. |
| 03 | **General chat, answers to a prompt** | Everyone answers the same question ("favorite weekend activity"). One-line answers, hashtags rendered in teal. | Validates **prompts as a game mechanic**: the host asks, everyone answers in the main chat. Hashtags/emphasis styling is a nice touch. |
| 04 | **Private chat + typing indicator** | Header "PRIVATE CHAT"; the sidebar lists only the participants (graNma sWeetie, Sam Reich). Host (Sam) typing "•••". | Side chats reuse the same layout. **The host talks to players privately in DMs.** On the show the typing indicator was part of the drama. |
| 05 | **Private results message** | Host DM: "Number of cast members correct: 5 / Number of cast as characters correct: 1… for a total of 8 POINTS!" | **Results arrive privately as a chat message from the host.** That's exactly decision 3(b), and we can automate it with a "Host" system sender. Show scoring hint: 1 pt per cast member, 3 pts per correct character match (5 + 3 = 8). |
| 06 | **Vote: picking one** | Top left: the voter's own persona. Center: the persona being guessed (big circle) overlapping a "?" circle, name in an orange-outlined pill. Right column: progress list of every persona paired with the guess so far, or "?". | The vote is a **step-through wizard, one persona at a time**, with a progress rail. On phones the rail becomes a horizontal strip. |
| 07 | **Vote: review and submit** | Grid of persona avatar + guessed real person pairs, names in outlined pills. Big teal **SUBMIT** pill. | Review step before submitting. Lets players fix mistakes; the matching should stop you assigning the same friend twice, or warn you. |

## 2. Design language (first-pass tokens; our own values, not sampled)

| Token | Direction | Draft value |
|---|---|---|
| Background | Near-black with a warm gradient (black → deep brown → rust/maroon glow at the edges) | `#0E0B09` → `#3A1A0E` → `#5A2410` |
| Surface (pills, input) | Slightly lifted near-black, very rounded | `#1B1714`, radius 999px |
| Section label | Small, bold, all-caps, muted orange | `#C76A35` |
| Field label | All-caps, brighter red-orange | `#E2552B` |
| Dividers | Hairline, orange at low opacity | `rgba(226,85,43,.35)` |
| Primary accent | Teal (send button, submit, names in bubbles, hashtags) | `#1F7F7A` |
| Bubble | Off-white with a tail | `#ECEDEE`, text `#1A1A1A` |
| Display type | Condensed bold sans (names, headings) | Free options: **Oswald**, **Antonio**, **League Gothic**, **Barlow Condensed** (we'll pick one; not the show's font) |
| Body type | Clean sans | **Inter** / system UI |
| Avatars | Circles with a thin warm outline; persona photos sit on bold flat color backgrounds | Generate a color for each persona |

## 3. Adapting from TV to phone

The show's screens were 16:9, run by staff, and shown on TVs. Ours are typed into by the players themselves, mostly on phones.

- **Phone:** the roster sidebar becomes a horizontal avatar strip or a slide-out drawer. Chat takes the full width. Tabs for **General · Private · Profile**. Events (prompts, votes) arrive as full-screen takeovers.
- **Tablet/desktop:** keep the show's two-pane layout (roster left, chat right). It looks great and matches the reference.
- **Possible later "TV mode":** a spectator display (shared screen) that shows the general chat, profile-card spotlights and reveal animations, as on the show. Strong fit for in-person play. ⚠ This is Jackbox-adjacent territory (a shared screen plus phones). If we build it, keep it optional and keep the phone experience complete on its own.

## 4. Additions the show doesn't need but we do

- **Persona builder** (players fill in the profile card themselves, with a live preview of card 01)
- **Profile-card viewer:** tap any roster pill to see that persona's card
- **Composer:** text, image upload, and "attach drawing" (opens the drawing pad)
- **"Host" system sender:** an automated DM sender for prompts, results and nudges. The human host's controls go in a separate host panel, never shown as a chat identity.
- **Unread badges** on the private-chat list
- **Typing indicators:** persona-level typing indicators are safe for remote play (they show only the persona). Make it a room setting: on for remote groups, off when everyone's in the same room.
