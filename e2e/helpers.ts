import type { Browser, Page } from "@playwright/test";

/** Each player gets their own browser context = their own device token. */
export async function newPlayer(browser: Browser, opts: { mobile?: boolean } = {}): Promise<Page> {
  const context = await browser.newContext(opts.mobile ? { viewport: { width: 412, height: 915 } } : {});
  return context.newPage();
}

export async function createRoom(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a room" }).click();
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
