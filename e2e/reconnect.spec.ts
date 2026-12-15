import { expect, test } from "@playwright/test";
import { joinAs, newPlayer, roomWith } from "./helpers";

/**
 * A phone that sleeps or changes networks can leave its old socket half-open on
 * the server, then reconnect under the same connection id. These tests open two
 * sockets with one id straight from a player's page to recreate that.
 */

type Probe = { gotRoom: boolean; closed: boolean };

/** Opens a socket to the room with the given connection id and device token; records what happens to it. */
async function openProbe(page: import("@playwright/test").Page, code: string, id: string, token?: string) {
  await page.evaluate(
    ({ code, id, token }) => {
      const t = token ?? (localStorage.getItem("ai.deviceToken") as string);
      const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/parties/room/${code}?_pk=${id}&token=${t}`;
      const probe = { gotRoom: false, closed: false };
      const ws = new WebSocket(url);
      ws.addEventListener("message", (e) => {
        if (typeof e.data === "string" && JSON.parse(e.data).type === "room") probe.gotRoom = true;
      });
      ws.addEventListener("close", () => {
        probe.closed = true;
      });
      const w = window as unknown as { probes: Record<string, Probe> };
      w.probes ??= {};
      w.probes[`${id}:${t.slice(0, 6)}`] = probe;
    },
    { code, id, token },
  );
}

async function probe(page: import("@playwright/test").Page, key: string): Promise<Probe> {
  return page.evaluate(
    (k) => (window as unknown as { probes: Record<string, Probe> }).probes[k] as Probe,
    key,
  );
}

test("a reconnect under the same connection id replaces the stale socket", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "socket-level test; one project is enough");
  const { code, pages } = await roomWith(browser, ["Hana", "Ben"]);
  const [hana, ben] = pages as [import("@playwright/test").Page, import("@playwright/test").Page];
  const benToken = (await ben.evaluate(() => localStorage.getItem("ai.deviceToken"))) as string;
  const key = `stale-id:${benToken.slice(0, 6)}`;

  await openProbe(ben, code, "stale-id");
  await expect.poll(async () => (await probe(ben, key)).gotRoom).toBe(true);
  // Same id again, while the first socket is still open (the half-open case).
  await openProbe(hana, code, "stale-id", benToken);
  const second = `stale-id:${benToken.slice(0, 6)}`;
  await expect.poll(async () => (await probe(hana, second)).gotRoom).toBe(true);
  await expect.poll(async () => (await probe(ben, key)).closed).toBe(true);

  // The room keeps working for everyone: a new player shows up on every screen.
  const cai = await newPlayer(browser);
  await cai.goto(`/r/${code}`);
  await joinAs(cai, "Cai");
  for (const p of [hana, ben, cai]) await expect(p.getByTestId("player-pill")).toHaveCount(3);
});

test("someone else's device can't take over a connection id", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "socket-level test; one project is enough");
  const { code, pages } = await roomWith(browser, ["Hana", "Ben"]);
  const [hana, ben] = pages as [import("@playwright/test").Page, import("@playwright/test").Page];
  const benToken = (await ben.evaluate(() => localStorage.getItem("ai.deviceToken"))) as string;
  const hanaToken = (await hana.evaluate(() => localStorage.getItem("ai.deviceToken"))) as string;

  await openProbe(ben, code, "taken-id");
  await expect.poll(async () => (await probe(ben, `taken-id:${benToken.slice(0, 6)}`)).gotRoom).toBe(true);
  await openProbe(hana, code, "taken-id");
  const intruder = `taken-id:${hanaToken.slice(0, 6)}`;
  await expect.poll(async () => (await probe(hana, intruder)).closed).toBe(true);
  expect((await probe(hana, intruder)).gotRoom).toBe(false);
  expect((await probe(ben, `taken-id:${benToken.slice(0, 6)}`)).closed).toBe(false);
});
