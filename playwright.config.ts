import { defineConfig, devices } from "@playwright/test";

const executablePath = process.env.PW_CHROMIUM_PATH || undefined;
/** Set by `pnpm e2e:prod <url>` to smoke-test a deployment instead of the local dev server. */
const prodUrl = process.env.E2E_BASE_URL || undefined;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: prodUrl ?? "http://localhost:5173",
    trace: "off",
    launchOptions: { executablePath },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], launchOptions: { executablePath } } },
    { name: "mobile", use: { ...devices["Pixel 7"], launchOptions: { executablePath } } },
  ],
  webServer: prodUrl
    ? undefined
    : {
        // Like `pnpm dev`, plus a test room-creation code so the e2e suite covers that gate.
        command: "pnpm dev:e2e",
        // An API route, so we wait for the Worker behind Vite's proxy, not just Vite.
        url: "http://localhost:5173/api/rooms/AAAAA",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: { WRANGLER_SEND_METRICS: "false" },
      },
});
