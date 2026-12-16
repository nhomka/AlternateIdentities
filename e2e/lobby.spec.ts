import { expect, test } from "@playwright/test";
import { CREATE_CODE, confirmDialog, createRoom, joinAs, makeJpeg, newPlayer } from "./helpers";

test("host creates a room and friends join by code and by link", async ({ browser }) => {
  const host = await newPlayer(browser);
  await host.goto("/");
  await expect(host).toHaveTitle("Whomst");
  await expect(host.getByRole("heading", { level: 1 })).toHaveText("whomst?");
  await expect(host.getByText("Everyone's someone else. But whomst?")).toBeVisible();
  const code = await createRoom(host);
  const photo = await makeJpeg(host, "#d9a43a");
  await joinAs(host, "Hana", photo);
  await expect(host.getByTestId("room-code")).toHaveText(code);
  await expect(host.getByTestId("player-pill")).toHaveCount(1);
  await expect(host.getByTestId("player-pill").first()).toContainText("Host");
  // Uploaded photo is served from our media route.
  await expect(host.getByTestId("player-pill").first().locator("img")).toHaveAttribute(
    "src",
    new RegExp(`^/media/${code}/[A-Za-z0-9_-]+\\.jpg$`),
  );

  // Friend 1 joins by typing the code.
  const ben = await newPlayer(browser);
  await ben.goto("/");
  await ben.getByLabel("Room code").fill(code.toLowerCase());
  await ben.getByRole("button", { name: "Join", exact: true }).click();
  await joinAs(ben, "Ben");

  // Friend 2 joins with the invite link.
  const cai = await newPlayer(browser);
  await cai.goto(`/r/${code}`);
  await joinAs(cai, "Cai");

  for (const p of [host, ben, cai]) await expect(p.getByTestId("player-pill")).toHaveCount(3);
});

test("duplicate names are refused", async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host);
  await joinAs(host, "Dee");
  const other = await newPlayer(browser);
  await other.goto(`/r/${code}`);
  await other.getByPlaceholder("What your friends call you").fill("dee");
  await other.getByRole("button", { name: "Join room" }).click();
  await expect(other.getByRole("alert")).toContainText("already has that name");
});

test("a player who reloads is still in the room", async ({ browser }) => {
  const host = await newPlayer(browser);
  await createRoom(host);
  await joinAs(host, "Eve");
  await host.reload();
  await expect(host.getByText("Waiting for everyone…")).toBeVisible();
  await expect(host.getByTestId("player-pill")).toContainText(["Eve"]);
});

test("the host can remove a player, who can't rejoin", async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host);
  await joinAs(host, "Fay");
  const gus = await newPlayer(browser);
  await gus.goto(`/r/${code}`);
  await joinAs(gus, "Gus");

  await host.getByRole("button", { name: "Remove Gus" }).click();
  await confirmDialog(host, "Remove");
  await expect(gus.getByRole("heading", { name: "You were removed" })).toBeVisible();
  await expect(host.getByTestId("player-pill")).toHaveCount(1);

  await gus.goto(`/r/${code}`);
  await expect(gus.getByRole("heading", { name: "You can't rejoin" })).toBeVisible();
});

test("non-hosts see no host controls", async ({ browser }) => {
  const host = await newPlayer(browser);
  const code = await createRoom(host);
  await joinAs(host, "Hal");
  const ivy = await newPlayer(browser);
  await ivy.goto(`/r/${code}`);
  await joinAs(ivy, "Ivy");
  await expect(ivy.getByText("Host controls")).toHaveCount(0);
  await expect(ivy.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await expect(host.getByText("Host controls")).toBeVisible();
});

test("unknown room codes are handled", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Room code").fill("ZZZZZ");
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("No room with that code");
  await page.goto("/r/ZZZZZ");
  await expect(page.getByRole("heading", { name: "Room not found" })).toBeVisible();
});

test("during playtests, creating a room needs the room-creation code", async ({ browser }) => {
  const page = await newPlayer(browser);
  await page.goto("/");
  await page.getByRole("button", { name: "Create a room" }).click();
  const field = page.getByLabel(/Room-creation code/);
  // A plain `pnpm dev` server has no code configured; `pnpm dev:e2e` (what Playwright starts) does.
  const asked = await field.waitFor({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );
  test.skip(!asked, "this server has no room-creation code configured");

  await field.fill("not the code");
  await page.getByRole("button", { name: "Create a room" }).click();
  await expect(page.getByRole("alert")).toHaveText("That room-creation code isn't right.");
  await field.fill(` ${CREATE_CODE.toUpperCase()} `); // case and spaces don't matter
  await page.getByRole("button", { name: "Create a room" }).click();
  await page.waitForURL(/\/r\/[A-Z]{5}$/);

  // Remembered on this device: the next room needs no typing.
  await page.goto("/");
  await page.getByRole("button", { name: "Create a room" }).click();
  await page.waitForURL(/\/r\/[A-Z]{5}$/);
});
