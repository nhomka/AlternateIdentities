import { expect, type Page, test } from "@playwright/test";
import {
  buildPersona,
  castVote,
  confirmDialog,
  dragFriend,
  openChat,
  pinFriend,
  roomWith,
  takeCard,
} from "./helpers";

test.describe.configure({ timeout: 120_000 });

// Hana plays Moth, Ben plays The Landlord, Cai plays Grandma.
const RIGHT = {
  Hana: { Grandma: "Cai", "The Landlord": "Ben" },
  Ben: { Grandma: "Cai", Moth: "Hana" },
  Cai: { Moth: "Hana", "The Landlord": "Ben" },
};
const WRONG_CAI = { Moth: "Ben", "The Landlord": "Hana" };

async function begin(pages: Page[]): Promise<void> {
  const [host] = pages as [Page];
  await host.getByRole("button", { name: "Start game" }).click();
  await confirmDialog(host, "Start game");
  const names = ["Moth", "The Landlord", "Grandma"];
  for (const [i, page] of pages.entries()) {
    await expect(page.getByRole("heading", { name: "Create your persona" })).toBeVisible();
    await buildPersona(page, { name: names[i] as string });
  }
  await host.getByRole("button", { name: "Begin game" }).click();
}

test("a full game: prompts, two votes, private results, and the reveal", async ({ browser }) => {
  test.setTimeout(150_000); // includes the real 15 s results intermission and 5 s drumroll
  const { pages } = await roomWith(browser, ["Hana", "Ben", "Cai"]);
  const [host, ben, cai] = pages as [Page, Page, Page];

  // Settings: 2 rounds; results private (the default).
  // They live behind a short summary (ADR 0008 §8): the host changes them in a dialog, others can look.
  await expect(host.getByTestId("settings-summary")).toContainText("3 rounds");
  await host.getByRole("button", { name: "Change settings" }).click();
  await host.getByLabel("Rounds").selectOption("2");
  await host.getByRole("button", { name: "Done" }).click();
  await expect(ben.getByTestId("settings-summary")).toContainText("2 rounds");
  await ben.getByRole("button", { name: "See settings" }).click();
  await expect(ben.getByLabel("Rounds")).toHaveValue("2");
  await expect(ben.getByLabel("Rounds")).toBeDisabled();
  await ben.getByRole("button", { name: "Done" }).click();
  await begin(pages);

  for (const p of pages) await expectBanner(p, "Let the chatting begin");
  await expect(ben.getByTestId("game-bar")).toContainText("Round 1 of 2");
  await expect(ben.getByRole("button", { name: "Host tools" })).toHaveCount(0);

  // The host sends a custom prompt. It arrives as a banner that doesn't interrupt typing,
  // and it stays in General.
  await openChat(ben, "General chat");
  const composer = ben.getByLabel("Message", { exact: true });
  await composer.fill("Collecting rent, obvi");
  await host.getByRole("button", { name: "Host tools" }).click();
  await host.getByRole("button", { name: /^Send a prompt/ }).click();
  await host.getByLabel("Custom prompt").fill("Describe your ideal Sunday");
  await host.getByRole("button", { name: "Send", exact: true }).last().click();
  for (const p of pages) await expectBanner(p, "Describe your ideal Sunday");
  await expect(composer).toBeFocused();
  await composer.pressSequentially("ously.");
  await ben.getByRole("button", { name: "Send", exact: true }).click();
  await expect(ben.getByTestId("message").last()).toContainText("Collecting rent, obviously.");
  await expect(ben.getByTestId("host-message").last()).toContainText("Describe your ideal Sunday");

  // Round 1 vote. Chat is closed meanwhile.
  await host.getByRole("button", { name: "Start the vote" }).click();
  for (const p of pages) await takeCard(p, "voteOpened", "Voting is open");
  await ben.getByRole("button", { name: "View chats" }).click();
  // The way back is on screen even before opening a chat (on phones the chat list shows first, #16).
  await expect(ben.getByTestId("return-bar")).toBeVisible();
  await openChat(ben, "General chat");
  await expect(ben.getByTestId("chat-closed")).toContainText("Chat reopens after the vote.");
  await ben.getByRole("button", { name: "Back to the vote" }).click();

  // The board: holding a friend tilts their chip in the accent color; Esc lets go.
  await expect(ben.getByTestId("pin-count")).toHaveText("0 of 2 pinned");
  const cai4Ben = ben.getByTestId("friend").filter({ hasText: "Cai" });
  await cai4Ben.click();
  await expect(cai4Ben).toHaveAttribute("aria-pressed", "true");
  await expect(ben.getByRole("button", { name: "Pin Cai on Moth", exact: true })).toBeVisible();
  await ben.keyboard.press("Escape");
  await expect(cai4Ben).toHaveAttribute("aria-pressed", "false");
  await expect(ben.getByRole("button", { name: "Moth: nobody yet", exact: true })).toBeVisible();
  // Lock in is enabled only once every persona has a pin.
  await pinFriend(ben, "Grandma", "Cai");
  await expect(ben.getByRole("button", { name: "Lock in my guesses" })).toBeDisabled();
  await castVote(ben, { Moth: "Hana" });
  await expect(ben.getByTestId("pin-count")).toHaveText("2 of 2 pinned");
  await expect(host.getByTestId("vote-count")).toHaveText("1 of 3 voted");
  // Changing your mind is allowed until the vote closes. Pinning Hana on Grandma moves her off Moth,
  // and Cai goes back to the tray.
  await pinFriend(ben, "Grandma", "Hana");
  await expect(ben.getByRole("button", { name: "Moth: nobody yet", exact: true })).toBeVisible();
  await expect(ben.getByTestId("pin-count")).toHaveText("1 of 2 pinned");
  // Tapping placed pins takes them off, one by one, without holding anyone (ADR 0008 §9): pin
  // Hana and Cai, tap Hana's pin, tap Cai's pin, and both personas are empty (Hana never lands on Moth).
  await pinFriend(ben, "Moth", "Cai");
  await ben.getByRole("button", { name: "Grandma: Hana", exact: true }).click();
  await expect(ben.getByTestId("friend").filter({ hasText: "Hana" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await ben.getByRole("button", { name: "Moth: Cai", exact: true }).click();
  await expect(ben.getByRole("button", { name: "Moth: nobody yet", exact: true })).toBeVisible();
  await expect(ben.getByRole("button", { name: "Grandma: nobody yet", exact: true })).toBeVisible();
  await expect(ben.getByTestId("pin-count")).toHaveText("0 of 2 pinned");
  // Dragging works with a finger as well as a mouse (ADR 0008 §5).
  await dragFriend(ben, "Hana", "Grandma", true);
  await expect(ben.getByRole("button", { name: "Grandma: Hana", exact: true })).toBeVisible();
  await dragFriend(ben, "Cai", "Moth", false);
  await expect(ben.getByRole("button", { name: "Moth: Cai", exact: true })).toBeVisible();
  await expect(ben.getByTestId("friend").filter({ hasText: "Cai" })).toHaveAttribute("aria-pressed", "false");
  await ben.getByRole("button", { name: /Lock in my guesses|Update my guesses/ }).click();
  await ben.getByTestId("vote-status").getByText("Your guesses are locked in").waitFor();
  // Cai makes one (wrong) pick and never submits: it's saved on the server and still counts (ADR 0005).
  const first = (await cai
    .getByTestId("vote-card")
    .first()
    .getByRole("heading")
    .textContent()) as keyof typeof WRONG_CAI;
  await pinFriend(cai, first, WRONG_CAI[first]);
  await cai.waitForTimeout(500); // the save has no visible echo; give it a moment before reloading
  await cai.reload();
  // After a reload the pin is still there.
  await expect(cai.getByRole("button", { name: `${first}: ${WRONG_CAI[first]}`, exact: true })).toBeVisible();
  await castVote(host, RIGHT.Hana);
  await expect(host.getByTestId("vote-count")).toHaveText("2 of 3 voted");
  // The host ends it early (a quiet button now, #28); unsubmitted picks count.
  await host.getByRole("button", { name: "End vote early" }).click();
  await confirmDialog(host, "End vote");
  await expect(cai.getByTestId("result-line")).toContainText("we counted the picks you'd made");

  // Everyone sees only their own score.
  await takeCard(ben, "results", "You matched 0 of 2");
  await takeCard(cai, "results", "You matched 0 of 2");
  await takeCard(host, "results", "You matched 2 of 2");
  await openChat(cai, "Host");
  await expect(cai.getByTestId("host-message").last()).toContainText("You matched 0 of 2.");
  await expect(cai.getByTestId("chat-closed")).toContainText("Only the Host posts here");
  // Chat stays closed during the short results intermission.
  await openChat(cai, "General chat");
  await expect(cai.getByTestId("chat-closed")).toContainText("Chat reopens when the next round starts.");
  await expect(host.getByTestId("countdown")).toContainText("Next round in");

  // Round 2 (the final one) starts by itself after the intermission.
  for (const p of pages) await expectBanner(p, "Chat is open again", 25_000);
  await expect(cai.getByLabel("Message", { exact: true })).toBeVisible();
  await expect(cai.getByTestId("game-bar")).toContainText("Final round");
  await host.getByRole("button", { name: "Start the final vote" }).click();
  // The default schedule has a drawing round in the final round (ADR 0007): skipping it asks first.
  await confirmDialog(host, "Start the vote");
  for (const p of pages) await takeCard(p, "voteOpened", "This vote counts double");
  await castVote(host, RIGHT.Hana);
  await castVote(ben, RIGHT.Ben);
  await castVote(cai, RIGHT.Cai, true);
  for (const p of pages) await takeCard(p, "results", "Revealing who was who in a moment");

  // The reveal starts by itself after a short drumroll (5 s from the last ballot). The wait is
  // generous because local Durable Object alarms can fire a few seconds late on slow CI machines.
  for (const p of pages) {
    await expect(p.getByRole("heading", { name: "And whomst was behind it all…" })).toBeVisible({
      timeout: 20_000,
    });
    await expect(p.getByText("Flip every card to see the scores.")).toBeVisible();
  }
  await ben.getByRole("button", { name: "Reveal Moth" }).click();
  await expect(ben.getByRole("button", { name: "Moth was Hana" })).toBeVisible();
  await ben.getByRole("button", { name: "Reveal all" }).click();
  await expect(ben.getByTestId("flip-player")).toHaveText(["Cai", "Hana", "Ben"]); // Grandma, Moth, The Landlord
  // Scores: Hana 2 + 4; Ben and Cai 0 + 4 (no stealth points: everyone found everyone in the final).
  await expect(ben.getByTestId("scoreboard").locator("tbody tr")).toHaveText([
    /Hana.*6$/,
    /(Ben|Cai).*4$/,
    /(Ben|Cai).*4$/,
  ]);
  await expect(ben.getByTestId("history")).toContainText("✓ Cai");

  // Round 1 history shows Cai's wrong guesses.
  await ben.getByRole("tab", { name: "Round 1" }).click();
  await expect(ben.getByTestId("history").locator("tbody tr").filter({ hasText: /^Cai/ })).toContainText(
    "✗ Ben",
  );

  // Chats are read-only now; the reveal survives a reload.
  await ben.getByRole("button", { name: "View chats" }).click();
  await openChat(ben, "General chat");
  await expect(ben.getByTestId("chat-closed")).toContainText("The game is over");
  await ben.reload();
  await expect(ben.getByRole("heading", { name: "And whomst was behind it all…" })).toBeVisible();

  // And there's a way out. Leaving before seeing the scores asks first (#33); Cai hasn't flipped the cards.
  await cai.getByRole("button", { name: "Back to home" }).click();
  await cai.getByTestId("confirm-dialog").getByRole("button", { name: "Stay" }).click();
  await expect(cai.getByRole("heading", { name: "And whomst was behind it all…" })).toBeVisible();
  await cai.getByRole("button", { name: "Back to home" }).click();
  await confirmDialog(cai, "Go home");
  await expect(cai.getByRole("button", { name: "Create a room" })).toBeVisible();
  // Ben has seen everything, so no question.
  await ben.getByRole("button", { name: "Back to home" }).click();
  await expect(ben.getByRole("button", { name: "Create a room" })).toBeVisible();
});

async function expectBanner(page: Page, text: string, timeout?: number): Promise<void> {
  await expect(page.getByTestId("banner")).toContainText(text, { timeout });
}
