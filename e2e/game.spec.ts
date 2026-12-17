import { expect, type Page, test } from "@playwright/test";
import {
  buildPersona,
  confirmDialog,
  dismissCards,
  makeJpeg,
  openChat,
  openPersona,
  roomWith,
  say,
  showList,
} from "./helpers";

// Three players, each in their own browser context: these flows need more than the default 30s.
test.describe.configure({ timeout: 90_000 });

/** Starts the game: host starts setup, everyone builds a persona, host begins. */
async function startGame(pages: Page[], personas: string[]): Promise<void> {
  const [host] = pages as [Page];
  await host.getByRole("button", { name: "Start game" }).click();
  await confirmDialog(host, "Start game");
  for (const [i, page] of pages.entries()) {
    await expect(page.getByRole("heading", { name: "Create your persona" })).toBeVisible();
    await buildPersona(page, { name: personas[i] as string, profession: "Side table" });
  }
  await host.getByRole("button", { name: "Begin game" }).click();
  for (const page of pages) await expect(page.getByTestId("persona-pill")).toHaveCount(personas.length);
}

test("setup: drafts stay private, and the host begins once everyone is ready", async ({ browser }) => {
  const { pages } = await roomWith(browser, ["Hana", "Ben", "Cai"]);
  const [host, ben, cai] = pages as [Page, Page, Page];

  await expect(ben.getByRole("button", { name: "Start game" })).toHaveCount(0);
  await host.getByRole("button", { name: "Start game" }).click();
  await confirmDialog(host, "Start game");
  await expect(ben.getByRole("heading", { name: "Create your persona" })).toBeVisible();

  // The live preview shows your own draft; others only see a ready tick.
  await buildPersona(ben, { name: "The Landlord", bio: "I own this chat." });
  await expect(ben.getByTestId("profile-card")).toContainText("The Landlord");
  await expect(host.getByTestId("ready")).toHaveCount(1);
  await expect(host.getByText("The Landlord")).toHaveCount(0);
  await expect(host.getByRole("button", { name: "Begin game" })).toBeDisabled();

  // Persona names must be unique.
  await cai.getByLabel("Persona name").fill("the landlord");
  await cai.getByRole("button", { name: "Save persona" }).click();
  await expect(cai.getByRole("alert")).toContainText("already has that name");

  // Editing un-readies you.
  await ben.getByLabel("Profession").fill("Landlord");
  await ben.getByRole("button", { name: "Save persona" }).click();
  await expect(ben.getByRole("button", { name: "I'm ready" })).toBeEnabled();
  await expect(host.getByTestId("ready")).toHaveCount(0);

  await buildPersona(cai, { name: "Grandma" });
  await ben.getByRole("button", { name: "I'm ready" }).click();
  await buildPersona(host, { name: "Moth" });
  await host.getByRole("button", { name: "Begin game" }).click();
  for (const p of pages) await dismissCards(p);

  // Everyone sees every persona, alphabetically, and knows only their own.
  for (const p of pages) {
    await expect(p.getByTestId("persona-pill")).toHaveText([/Grandma/, /Moth/, /The Landlord/]);
  }
  await expect(ben.getByTestId("persona-pill").filter({ hasText: "You" })).toHaveText(/The Landlord/);
  await expect(host.getByTestId("persona-pill").filter({ hasText: "You" })).toHaveText(/Moth/);
});

test("chat: general messages, private side chats, typing, and images", async ({ browser }) => {
  const { code, pages } = await roomWith(browser, ["Hana", "Ben", "Cai"]);
  const [host, ben, cai] = pages as [Page, Page, Page];
  await startGame(pages, ["Moth", "The Landlord", "Grandma"]);

  // General chat reaches everyone, labeled with the persona.
  for (const p of pages) await openChat(p, "General chat");
  await say(ben, "Hello, tenants. #rent");
  for (const p of [host, cai]) {
    await expect(p.getByTestId("message").last()).toContainText("The Landlord");
    await expect(p.getByTestId("message").last()).toContainText("Hello, tenants. #rent");
  }

  // Typing indicator (on by default).
  await cai.getByLabel("Message", { exact: true }).fill("hmm");
  await expect(ben.getByTestId("typing")).toHaveText("Grandma is typing…");

  // A private chat between Grandma and the Landlord; the host's persona can't see it.
  await openPersona(cai, "The Landlord");
  await cai.getByRole("button", { name: "Message privately" }).click();
  await expect(cai.getByTestId("chat-title")).toHaveText("The Landlord");
  await say(cai, "I know it's you.");
  if (test.info().project.name === "mobile") {
    // On a phone Ben is inside General, so the chat list's badges are hidden: a toast and the
    // back button say there's something new elsewhere (ADR 0008 §2), without moving focus.
    await expect(ben.getByTestId("activity-toast")).toContainText("Grandma");
    await expect(ben.getByTestId("back-badge")).toHaveText("1");
    await ben.getByTestId("activity-toast").getByRole("button", { name: "Open" }).click();
    await expect(ben.getByTestId("chat-title")).toHaveText("Grandma");
  } else {
    await showList(ben);
    await expect(ben.getByTestId("channel").filter({ hasText: "Grandma" })).toContainText("1");
    await openChat(ben, "Grandma");
  }
  await expect(ben.getByTestId("message").last()).toContainText("I know it's you.");
  await showList(host);
  await expect(host.getByTestId("channel")).toHaveText([/Host/, /General chat/]);
  // Nobody posts in the Host chat, so its empty state doesn't invite you to (ADR 0008 §3).
  await openChat(host, "Host");
  await expect(host.getByTestId("empty-chat")).toHaveText(
    "Nothing from the Host yet. Your score lands here after each vote.",
  );

  // Image messages land in the chat, served from our media route.
  const jpeg = await makeJpeg(ben, "#5b7fd1");
  await ben
    .getByTestId("chat-image-input")
    .setInputFiles({ name: "art.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await expect(cai.getByTestId("message").last().locator("img")).toHaveAttribute(
    "src",
    new RegExp(`^/media/${code}/[A-Za-z0-9_-]+\\.jpg$`),
  );

  // History survives a reload.
  await cai.reload();
  await openChat(cai, "The Landlord");
  await expect(cai.getByTestId("message")).toHaveCount(2);
});

test("the host can remove a persona mid-game, which reveals who it was", async ({ browser }) => {
  const { pages } = await roomWith(browser, ["Hana", "Ben", "Cai"]);
  const [host, ben, cai] = pages as [Page, Page, Page];
  await startGame(pages, ["Moth", "The Landlord", "Grandma"]);

  await expect(ben.getByRole("button", { name: "Remove from game" })).toHaveCount(0);
  await openPersona(host, "The Landlord");
  await host.getByRole("button", { name: "Remove from game" }).click();
  await confirmDialog(host, "Remove");

  await expect(ben.getByRole("heading", { name: "You were removed" })).toBeVisible();
  await openChat(cai, "General chat");
  await expect(cai.getByTestId("host-message").last()).toContainText(
    "Ben has been removed. They were playing The Landlord.",
  );
  await showList(cai);
  await expect(cai.getByTestId("persona-pill").filter({ hasText: "The Landlord" })).toContainText("Removed");
});
