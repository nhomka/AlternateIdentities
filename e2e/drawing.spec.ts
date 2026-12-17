import { expect, type Page, test } from "@playwright/test";
import { buildPersona, confirmDialog, openChat, roomWith, takeCard } from "./helpers";

test.describe.configure({ timeout: 120_000 });

/** Draws a zigzag on the sketch pad with the mouse (pointer events, like a finger or pen). */
async function scribble(page: Page, offset = 0): Promise<void> {
  const box = await page.getByTestId("sketch-canvas").boundingBox();
  if (!box) throw new Error("no canvas");
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  await page.mouse.move(...at(0.2, 0.3 + offset));
  await page.mouse.down();
  for (let i = 1; i <= 8; i++)
    await page.mouse.move(...at(0.2 + i * 0.075, i % 2 ? 0.6 + offset : 0.3 + offset), { steps: 4 });
  await page.mouse.up();
}

test("a drawing round: sketch pad, a resend, auto-send at the buzzer, and the gallery", async ({
  browser,
}) => {
  const { pages } = await roomWith(browser, ["Hana", "Ben", "Cai"]);
  const [host, ben, cai] = pages as [Page, Page, Page];

  // The schedule (owner Q3): one drawing round in the final round by default.
  await expect(host.getByTestId("settings-summary")).toContainText("Drawing: final round");
  await host.getByRole("button", { name: "Change settings" }).click();
  await host.getByLabel("Rounds").selectOption("1");
  await expect(host.getByRole("button", { name: "Final round" })).toHaveAttribute("aria-pressed", "true");
  await host.getByLabel("Time to draw").selectOption("60");
  await host.getByRole("button", { name: "Done" }).click();
  await ben.getByRole("button", { name: "See settings" }).click();
  await expect(ben.getByLabel("Time to draw")).toHaveValue("60");
  await expect(ben.getByRole("button", { name: "Final round" })).toBeDisabled();
  await ben.getByRole("button", { name: "Done" }).click();

  await host.getByRole("button", { name: "Start game" }).click();
  await confirmDialog(host, "Start game");
  const names = ["Moth", "The Landlord", "Grandma"];
  for (const [i, page] of pages.entries()) {
    await expect(page.getByRole("heading", { name: "Create your persona" })).toBeVisible();
    await buildPersona(page, { name: names[i] as string });
  }
  await host.getByRole("button", { name: "Begin game" }).click();
  for (const p of pages) await expect(p.getByTestId("next-drawing")).toContainText("Drawing round in");

  // The host also starts one by hand, with their own prompt.
  await host.getByRole("button", { name: "Host tools" }).click();
  await host.getByRole("button", { name: /^Start a drawing round/ }).click();
  await host.getByRole("button", { name: "90 s" }).click();
  await host.getByLabel("Custom drawing prompt").fill("Draw your persona's spoon");
  await host.getByTestId("host-drawing").locator("form").getByRole("button", { name: "Start" }).click();

  const card = (p: Page) => p.locator('[data-testid="takeover"][data-kind="drawingStarted"]');
  for (const p of pages) await expect(card(p)).toContainText("Draw your persona's spoon");
  await card(host).getByRole("button", { name: "Start drawing" }).click();
  await card(ben).getByRole("button", { name: "Start drawing" }).click();
  await card(cai).getByRole("button", { name: "Not now" }).click();
  // Chat stays open while drawing.
  await openChat(cai, "General chat");
  await expect(cai.getByLabel("Message", { exact: true })).toBeVisible();
  await expect(cai.getByTestId("drawing-count")).toContainText("0 of 3 sent");

  // Ben draws, undoes, draws again, and sends. Only a count reaches the others.
  const benPad = ben.getByTestId("sketch-pad");
  await expect(benPad.getByRole("button", { name: "Send drawing" })).toBeDisabled();
  await scribble(ben);
  await benPad.getByRole("button", { name: "Undo" }).click();
  await expect(benPad.getByRole("button", { name: "Send drawing" })).toBeDisabled();
  await benPad.getByRole("button", { name: "Red ink" }).click();
  await benPad.getByRole("button", { name: "Bold brush" }).click();
  await scribble(ben);
  await benPad.getByRole("button", { name: "Send drawing" }).click();
  await expect(ben.getByTestId("sketch-status")).toContainText("Sent!");
  await expect(cai.getByTestId("drawing-count")).toContainText("1 of 3 sent");
  // A change can be sent again (it replaces the first).
  await scribble(ben, 0.2);
  await benPad.getByRole("button", { name: "Send again" }).click();
  await expect(ben.getByTestId("sketch-status")).toContainText("Sent!");
  await benPad.getByRole("button", { name: "Back to chat" }).click();
  await expect(ben.getByRole("button", { name: "Edit drawing" })).toBeVisible();

  // The host draws and sends.
  await scribble(host);
  await host.getByTestId("sketch-pad").getByRole("button", { name: "Send drawing" }).click();
  await expect(host.getByTestId("sketch-status")).toContainText("Sent!");
  await host.getByTestId("sketch-pad").getByRole("button", { name: "Back to chat" }).click();

  // Cai draws but never presses Send, and steps back to chat; the drawing is kept.
  await cai.getByRole("button", { name: "Open pad" }).click();
  await scribble(cai);
  await cai.getByTestId("sketch-pad").getByRole("button", { name: "Back to chat" }).click();
  await expect(cai.getByTestId("drawing-count")).toContainText("2 of 3 sent");

  // The host ends the drawing now: Cai's drawing is sent at the buzzer, and the gallery goes up.
  await host.getByRole("button", { name: "End drawing now" }).click();
  for (const p of pages) {
    await expect(p.getByTestId("banner")).toContainText("3 drawings are up in General");
    await expect(p.getByTestId("drawing-line")).toHaveCount(0);
  }
  await openChat(ben, "General chat");
  await expect(
    ben.getByTestId("host-message").filter({ hasText: "Gallery: Draw your persona's spoon" }),
  ).toBeVisible();
  await expect(ben.getByTestId("message").locator("img")).toHaveCount(3);

  // The scheduled drawing round hasn't happened yet: starting the vote asks first.
  await host.getByRole("button", { name: "Start the final vote" }).click();
  await confirmDialog(host, "Start the vote");
  for (const p of pages) await takeCard(p, "voteOpened", "This vote counts double");
});
