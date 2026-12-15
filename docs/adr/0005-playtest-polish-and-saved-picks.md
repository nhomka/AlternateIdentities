# ADR 0005: Playtest polish and picks that count without Submit (Milestone 5)

- **Status:** Accepted (2026-12-15; PR #34 merged without comments, so the recommended answers below apply)
- **Date:** 2026-12-15
- **Deciders:** project owner (review/approve), Claude (author)
- **Builds on:** ADR 0003 (votes, scoring, secrecy of ballots), ADR 0004 (auto-advance, banners)
- **Addresses:** #16, #17, #18, #19, #20, #27, #28, #29, #30, #32, #33

## Context

The first real playtest on the deployed site went smoothly: no broken features except one way to get stuck (#16). The owner filed 18 notes (#16–#33). This milestone takes the small, high-impact ones. Bigger ideas wait: photo cropping (#21), the how-to-play guide (#24), a more festive results page (#31), the emoji picker (#26), and the older #6, #8, #9, #13.

Only one item changes the rules: **#27, picks should count even if the player never pressed Submit.** Today a ballot exists only after Submit, and it must be complete. A player still deliberating when the timer runs out scores nothing, which feels punishing. That change touches ballots, so it touches secrecy, and it is the main subject of this ADR. The rest are listed in §2 so the scope is visible in one place.

## Decision (proposed)

### 1. Saved picks (#27)

**The server keeps your picks as you make them.** Each pick on the vote screen sends a new `savePicks` message with your current picks, which may be incomplete. The server stores them as your **saved picks** for this vote, replacing the previous set. **Submit stays.** It means "I'm done": it locks in a complete ballot as today, and it is still what lets the vote close early when everyone has submitted.

**When the vote closes** (timer, host, or everyone submitted), each player's ballot is:

1. their submitted ballot, if they submitted; otherwise
2. their saved picks, even if incomplete. Each pick is scored like any other; a persona left unpicked scores nothing, and counts as "not identified" for that persona's owner (stealth points, ADR 0003); otherwise
3. nothing, as today ("you didn't vote").

**Validation.** Saved picks must refer to real personas (not your own) and real players (not you), with no player picked twice, exactly like a ballot except that it may be incomplete. Anything else is refused with `invalid_vote`.

**Secrecy (CLAUDE.md rules 1 and 2):**

- Saved picks are stored only on the server and are **never broadcast**. Saving sends nothing to anyone else: no count change, no "is deciding" signal, no timing information. The public vote count still counts **submitted** ballots only.
- They come back **only to their owner**: on reconnect, the existing `myVote` message carries them, marked as not submitted. That way a reload doesn't wipe your picks.
- After the vote closes they are part of the history like any ballot, and are revealed only at the end (`toReveal`, unchanged). The host sees nothing more than before.
- Removing a player mid-vote cleans saved picks the same way it cleans ballots (`dropFromBallots`).
- New secrecy tests: another player's saved picks never appear in any payload; saving never triggers a broadcast; a removed player's picks are dropped.

**Cost.** One small Durable Object write per pick, about 30 per player per game. That is far inside the free plan.

**Results message.** If your saved picks were used, your private result says so, e.g. "Time's up! We counted the picks you'd made."

### 2. Polish (fixes, no rule changes)

- **#16 Back to the vote on mobile:** while a player is looking at chats during the vote (or after the reveal), the **chat list** shows the "Back to the vote" / "Back to the reveal" bar too, not just an open chat. Covered by an e2e step on the mobile project.
- **#17 In-app confirmations:** one `ConfirmDialog` component (centered, styled like the game cards, Esc and outside click cancel, focus trapped) replaces all 8 browser `confirm()` calls. The wording stays the same.
- **#33 Leaving the reveal unseen:** "Back to home" asks first if you haven't flipped every card yet: "You haven't seen the scores yet, and you won't be able to come back to them. Go home anyway?" (Strictly, the same link still reopens the room until it expires; the copy keeps it simple.)
- **#28 Host during the vote:** the game bar shows the vote in progress (count and countdown). The host's main button no longer reads "Close the vote": it becomes a quieter "End vote early", still with its confirmation.
- **#18 Placeholder avatar color:** derived from the player's id, not the name being typed, so it stops flashing.
- **#19 Looser profile copy:** "Your name and photo, or anything the others will recognize you by." Every "real name / real photo" in UI copy changes.
- **#20 Join field:** a brighter border, a visible label and focus ring. Before/after screenshots in the PR. Easy to tune.
- **#32 Odd number of reveal cards on mobile:** the last card centers in its row.
- **#29 Fun results lines:** each private result gets a playful line picked at random from a pool for its score band (all right, most, some, none, didn't vote, saved picks counted). The server picks the line and sends the same text to the Host channel and the results card, so a reload shows the same line. The plain numbers stay. The line depends only on the player's own score, so it leaks nothing. The pools live in `packages/shared/src/copy.ts`, easy for the owner to edit in review.
- **#30 Final-vote copy:** lighter and still clear, e.g. "Final vote! Lock in who's behind each persona. No turning back now. (Counts double.)"

### 3. Tests

- Unit (`core.loop.test.ts`): saved picks count when the timer or the host closes the vote; a submitted ballot wins over saved picks; incomplete picks score per pick and give stealth points for unpicked personas; invalid picks are refused; saving doesn't change the vote count or broadcast anything.
- Secrecy (`core.secrecy.test.ts`): the rules in §1.
- e2e: a player picks without submitting, the vote times out, and their result shows the picks counted. Also the mobile back-to-vote step, the in-app dialog in the lobby, and the reveal warning.

## Alternatives considered

- **Drop Submit and only auto-save:** simpler, but then "everyone's done" can't close the vote early, and players lose the satisfying lock-in. Keeping both costs little.
- **Save picks only in the browser, send them at the deadline:** no extra writes, but a phone that's asleep, offline or closed at the deadline loses the picks, which is exactly the punishing case. Server-side is reliable.
- **Count saved picks only when the timer runs out, not when the host closes the vote:** the two feel the same to a player who's mid-pick. Treat them the same.

## Consequences

- Nobody loses a round to indecision or a sleeping phone. Submit still matters for closing early.
- The server holds one more piece of per-player secret state per vote, with the same protections and tests as ballots.
- The rest of the milestone is visible polish with no protocol risk.

## Open questions for the owner

1. **Host closes the vote:** should saved picks count then too, not only when the timer runs out? (Recommended: yes, same for both.)
2. **Incomplete picks:** count the picks made (recommended), or count only if the player picked for every persona?
3. **Reveal history:** in the "Every vote" table, mark ballots that came from saved picks (e.g. a small "not submitted" note)? Recommended: **no**. It's noise, and the player already got told privately.
4. **Fun results lines:** OK for them to be gently teasing on low scores (e.g. "Zero for two. Bold strategy.")? I'll write about 4 lines per band for you to edit in the PR.

## Owner answers (2026-12-15, PR #34)

PR #34 was merged with no comments, so the recommendations stand:

1. **Host closes the vote:** saved picks count then too, the same as on the timer.
2. **Incomplete picks:** each pick made counts.
3. **Reveal history:** no marker for ballots that came from saved picks.
4. **Fun results lines:** gentle teasing is fine; the pools are in `packages/shared/src/copy.ts` for the owner to edit.

Implementation note: the private result says "The vote closed before you submitted, so we counted the picks you'd made." rather than "Time's up", because the host can also end the vote.
