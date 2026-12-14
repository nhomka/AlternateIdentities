// Smoke-tests a deployment: plays one full game (desktop) against the given URL.
//   pnpm e2e:prod https://alternate-identities.<you>.workers.dev
// Asks for the room-creation code (not stored, not echoed in shell history).
// The test room deletes itself 3 days after its last activity.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";

const url = process.argv[2];
if (!url || !/^https?:\/\//.test(url)) {
  console.error("Usage: pnpm e2e:prod <deployed URL, e.g. https://….workers.dev>");
  process.exit(1);
}
let code = process.env.E2E_CREATE_CODE ?? "";
if (!code) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  code = (await rl.question("Room-creation code (leave empty if none): ")).trim();
  rl.close();
}
const child = spawn("pnpm", ["exec", "playwright", "test", "e2e/game-loop.spec.ts", "--project=desktop"], {
  stdio: "inherit",
  shell: process.platform === "win32", // pnpm is a .cmd shim on Windows
  env: { ...process.env, E2E_BASE_URL: url.replace(/\/$/, ""), E2E_CREATE_CODE: code },
});
child.on("exit", (status) => process.exit(status ?? 1));
