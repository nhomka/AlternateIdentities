import { type Browser, expect, type Page } from "@playwright/test";

/** Each player gets their own browser context = their own device token. */
export async function newPlayer(browser: Browser, opts: { mobile?: boolean } = {}): Promise<Page> {
  const context = await browser.newContext(opts.mobile ? { viewport: { width: 412, height: 915 } } : {});
  return context.newPage();
}

/** The room-creation code: `pnpm dev:e2e` sets "e2e-code"; `pnpm e2e:prod` passes the real one. */
export const CREATE_CODE = process.env.E2E_CREATE_CODE || "e2e-code";

export async function createRoom(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a room" }).click();
  // During playtests the server may ask for the room-creation code (ADR 0004).
  const codeField = page.getByLabel(/Room-creation code/);
  await Promise.race([page.waitForURL(/\/r\/[A-Z]{5}$/), codeField.waitFor()]);
  if (await codeField.isVisible()) {
    await codeField.fill(CREATE_CODE);
    await page.getByRole("button", { name: "Create a room" }).click();
  }
  await page.waitForURL(/\/r\/[A-Z]{5}$/);
  return new URL(page.url()).pathname.split("/").pop() as string;
}

export async function joinAs(page: Page, name: string, photo?: Buffer): Promise<void> {
  await page.getByPlaceholder("What your friends call you").fill(name);
  if (photo) {
    await page
      .getByTestId("photo-input")
      .setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: photo });
    await page.getByRole("button", { name: "Change photo" }).waitFor();
  }
  await page.getByRole("button", { name: "Join room" }).click();
  await page.getByText("Waiting for everyone…").waitFor();
}

/** Renders a simple test image in the browser and returns it as a JPEG buffer. */
export async function makeJpeg(page: Page, color: string): Promise<Buffer> {
  const dataUrl = await page.evaluate((c) => {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 200;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, 300, 200);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(150, 90, 50, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL("image/jpeg", 0.9);
  }, color);
  return Buffer.from(dataUrl.split(",")[1] as string, "base64");
}

/** Host creates a room and the named players join it. Returns pages in order (host first). */
export async function roomWith(browser: Browser, names: string[]): Promise<{ code: string; pages: Page[] }> {
  const [hostName, ...others] = names;
  const host = await newPlayer(browser);
  const code = await createRoom(host);
  await joinAs(host, hostName as string);
  const pages = [host];
  for (const name of others) {
    const p = await newPlayer(browser);
    await p.goto(`/r/${code}`);
    await joinAs(p, name);
    pages.push(p);
  }
  return { code, pages };
}

/** Fills in and saves a persona during setup, then marks the player ready. */
export async function buildPersona(
  page: Page,
  persona: { name: string; profession?: string; bio?: string },
  opts: { ready?: boolean } = {},
): Promise<void> {
  await page.getByLabel("Persona name").fill(persona.name);
  if (persona.profession) await page.getByLabel("Profession").fill(persona.profession);
  if (persona.bio) await page.getByLabel(/^Bio/).fill(persona.bio);
  await page.getByRole("button", { name: "Save persona" }).click();
  await page.getByRole("button", { name: "Saved" }).waitFor();
  if (opts.ready !== false) {
    await page.getByRole("button", { name: "I'm ready" }).click();
    await page.getByRole("button", { name: "Not ready" }).waitFor();
  }
}

/** On phones the chat list and a chat are separate views: go back to the list. */
export async function showList(page: Page): Promise<void> {
  const back = page.getByRole("button", { name: "Back to chats" });
  if (await back.isVisible()) await back.click();
}

/** Opens a chat from the chat list. */
export async function openChat(page: Page, title: string | RegExp): Promise<void> {
  await showList(page);
  await page.getByTestId("channel").filter({ hasText: title }).click();
}

/** Opens a persona's profile card from the persona list. */
export async function openPersona(page: Page, name: string): Promise<void> {
  await showList(page);
  await page.getByTestId("persona-pill").filter({ hasText: name }).click();
}

export async function say(page: Page, text: string): Promise<void> {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
}

/** Closes every Host announcement card currently queued on this page. */
export async function dismissCards(page: Page): Promise<void> {
  const card = page.getByTestId("takeover");
  while (await card.isVisible()) {
    await card.getByRole("button").click();
    await page.waitForTimeout(50);
  }
}

/** Waits for a Host announcement card of this kind, checks it, and closes it. */
export async function takeCard(page: Page, kind: string, text?: string | RegExp): Promise<void> {
  const card = page.locator(`[data-testid="takeover"][data-kind="${kind}"]`);
  await card.waitFor();
  if (text) await card.getByText(text).first().waitFor();
  await card.getByRole("button").click();
  await card.waitFor({ state: "detached" });
}

/** On the vote board, holds a friend by tapping their chip and pins them on a persona. */
export async function pinFriend(page: Page, persona: string, player: string): Promise<void> {
  await page.getByTestId("friend").filter({ hasText: player }).click();
  await page.getByRole("button", { name: `Pin ${player} on ${persona}`, exact: true }).click();
  await page.getByRole("button", { name: `${persona}: ${player}`, exact: true }).waitFor();
}

/**
 * Drags a friend's chip from the tray onto a persona (ADR 0008 §5). `touch` drives real touch
 * events through the Chrome DevTools Protocol, as a finger on a phone would; otherwise the mouse.
 */
export async function dragFriend(page: Page, player: string, persona: string, touch: boolean): Promise<void> {
  const from = await page.getByTestId("friend").filter({ hasText: player }).boundingBox();
  const card = page.getByTestId("vote-card").filter({ has: page.getByRole("heading", { name: persona }) });
  await card.scrollIntoViewIfNeeded();
  const to = await card.getByTestId("slot").boundingBox();
  if (!from || !to) throw new Error("drag target not on screen");
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const steps = 8;
  const at = (i: number) => ({
    x: start.x + ((end.x - start.x) * i) / steps,
    y: start.y + ((end.y - start.y) * i) / steps,
  });
  if (!touch) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) await page.mouse.move(at(i).x, at(i).y);
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const touchAt = (type: string, p: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: Math.round(p.x), y: Math.round(p.y) }],
    });
  await touchAt("touchStart", start);
  for (let i = 1; i <= steps; i++) await touchAt("touchMove", at(i));
  await touchAt("touchEnd", end);
  await cdp.detach();
}

/**
 * Pins every pick (persona name → player name) on the vote board and locks them in.
 * `last`: this is the final ballot, so the vote closes instead of confirming.
 */
export async function castVote(page: Page, picks: Record<string, string>, last = false): Promise<void> {
  for (const [persona, player] of Object.entries(picks)) await pinFriend(page, persona, player);
  await page.getByRole("button", { name: /Lock in my guesses|Update my guesses/ }).click();
  if (last) await page.getByTestId("friend-tray").waitFor({ state: "detached" });
  else await page.getByTestId("vote-status").getByText("Your guesses are locked in").waitFor();
}

/** Answers the in-app confirmation dialog (#17) by clicking its confirm button. */
export async function confirmDialog(page: Page, label: string): Promise<void> {
  const dialog = page.getByTestId("confirm-dialog");
  await dialog.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
}
