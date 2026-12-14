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
