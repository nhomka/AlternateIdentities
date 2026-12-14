import { expect, type Page, test } from "@playwright/test";
import { buildPersona, castVote, openChat, roomWith, say, takeCard } from "./helpers";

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
  host.once("dialog", (d) => d.accept());
  await host.getByRole("button", { name: "Start game" }).click();
  const names = ["Moth", "The Landlord", "Grandma"];
  for (const [i, page] of pages.entries()) {
    await expect(page.getByRole("heading", { name: "Create your alternate identity" })).toBeVisible();
    await buildPersona(page, { name: names[i] as string });
  }
  await host.getByRole("button", { name: "Begin game" }).click();
}

test("a full game: prompts, two votes, private results, and the reveal", async ({ browser }) => {
  const { pages } = await roomWith(browser, ["Hana", "Ben", "Cai"]);
  const [host, ben, cai] = pages as [Page, Page, Page];

  // Settings: 2 rounds; results private (the default).
  await host.getByLabel("Rounds").selectOption("2");
  await expect(ben.getByLabel("Rounds")).toHaveValue("2");
  await expect(ben.getByLabel("Rounds")).toBeDisabled();
  await begin(pages);

  for (const p of pages) await takeCard(p, "roundStarted", "Let the chatting begin");
  await expect(ben.getByTestId("game-bar")).toContainText("Round 1 of 2");
  await expect(ben.getByRole("button", { name: "Host tools" })).toHaveCount(0);

  // The host sends a custom prompt; everyone gets a card, and it stays in General.
  await host.getByRole("button", { name: "Host tools" }).click();
  await host.getByLabel("Custom prompt").fill("Describe your ideal Sunday");
  await host.getByRole("button", { name: "Send", exact: true }).last().click();
  for (const p of pages) await takeCard(p, "prompt", "Describe your ideal Sunday");
  await openChat(ben, "General chat");
  await expect(ben.getByTestId("host-message").last()).toContainText("Describe your ideal Sunday");
  await say(ben, "Collecting rent, obviously.");

  // Round 1 vote. Chat is closed meanwhile.
  await host.getByRole("button", { name: "Start the vote" }).click();
  for (const p of pages) await takeCard(p, "voteOpened", "Voting is open");
  await ben.getByRole("button", { name: "View chats" }).click();
  await openChat(ben, "General chat");
  await expect(ben.getByTestId("chat-closed")).toContainText("Chat reopens after the vote.");
  await ben.getByRole("button", { name: "Back to the vote" }).click();

  await castVote(ben, RIGHT.Ben);
  await expect(host.getByTestId("vote-count")).toHaveText("1 of 3 voted");
  // Changing your mind is allowed until the vote closes (picking Hana for Grandma frees up Moth).
  await ben
    .getByTestId("vote-review")
    .getByRole("button", { name: /^Grandma/ })
    .click();
  await castVote(ben, { Grandma: "Hana", Moth: "Cai" });
  await castVote(cai, WRONG_CAI);
  await expect(host.getByTestId("vote-count")).toHaveText("2 of 3 voted");
  await castVote(host, RIGHT.Hana, true); // the last ballot closes the vote

  // Everyone sees only their own score.
  await takeCard(ben, "results", "You matched 0 of 2");
  await takeCard(cai, "results", "You matched 0 of 2");
  await takeCard(host, "results", "You matched 2 of 2");
  await openChat(cai, "Host");
  await expect(cai.getByTestId("host-message").last()).toContainText(
    "Round 1: you matched 0 of 2 personas correctly.",
  );
  await expect(cai.getByTestId("chat-closed")).toContainText("Only the Host posts here");

  // Round 2 is the final one.
  await host.getByRole("button", { name: "Start round 2" }).click();
  for (const p of pages) await takeCard(p, "roundStarted", "Chat is open again");
  await expect(cai.getByTestId("game-bar")).toContainText("Final round");
  await host.getByRole("button", { name: "Start the final vote" }).click();
  for (const p of pages) await takeCard(p, "voteOpened", "This vote counts double");
  await castVote(host, RIGHT.Hana);
  await castVote(ben, RIGHT.Ben);
  await castVote(cai, RIGHT.Cai, true);
  for (const p of pages) await takeCard(p, "results", "The host can now reveal who was who");

  // The reveal.
  await host.getByRole("button", { name: "Reveal who was who" }).click();
  for (const p of pages) {
    await expect(p.getByRole("heading", { name: "Who was who" })).toBeVisible();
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
  await expect(ben.getByRole("heading", { name: "Who was who" })).toBeVisible();
});
