/**
 * Worker entry point. Routes:
 *   POST /api/rooms                 create a room          → { code }
 *   GET  /api/rooms/:code           does it exist?         → { exists, joinable }
 *   POST /api/rooms/:code/avatar    upload profile photo   (Authorization: Bearer <device token>, body: image/jpeg)
 *   GET  /media/:code/:file         serve an uploaded image
 *   WS   /parties/room/:code        the room's realtime connection (?token=<device token>)
 * Everything else is the web app (static assets, SPA fallback; see wrangler.jsonc).
 */
import { generateRoomCode, LIMITS, normalizeRoomCode } from "@ai/shared";
import { getServerByName, routePartykitRequest } from "partyserver";
import { isValidDeviceToken, sha256Hex } from "./crypto";
import type { Env } from "./env";
import type { RoomServer } from "./room/RoomServer";

export { RoomServer } from "./room/RoomServer";

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/rooms" && request.method === "POST") {
      return createRoom(request, env);
    }

    const roomMatch = path.match(/^\/api\/rooms\/([A-Za-z]+)(\/avatar)?$/);
    if (roomMatch) {
      const code = normalizeRoomCode(roomMatch[1] ?? "");
      if (!code) return json({ error: "invalid_code" }, 400);
      const stub = await getServerByName(env.Room, code);
      if (!roomMatch[2] && request.method === "GET") return json(await stub.getInfo());
      if (roomMatch[2] && request.method === "POST") return uploadAvatar(request, stub);
      return json({ error: "method_not_allowed" }, 405);
    }

    const mediaMatch = path.match(/^\/media\/([A-Z]+)\/([A-Za-z0-9_-]+\.jpg)$/);
    if (mediaMatch && request.method === "GET") {
      const obj = await env.MEDIA.get(`${mediaMatch[1]}/${mediaMatch[2]}`);
      if (!obj) return new Response("Not found", { status: 404 });
      return new Response(obj.body, {
        headers: {
          "content-type": "image/jpeg",
          "cache-control": "private, max-age=86400, immutable",
          "x-content-type-options": "nosniff",
        },
      });
    }

    const partyResponse = await routePartykitRequest(request, env, {
      // Only WebSocket upgrades may reach a room directly. Plain HTTP to the
      // Durable Object is refused, so internal-only paths can't be called from outside.
      onBeforeRequest: () => new Response("Not found", { status: 404 }),
      onBeforeConnect: (_req, { name }) => {
        if (normalizeRoomCode(name) !== name) return new Response("Invalid room", { status: 400 });
      },
    });
    return partyResponse ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

async function createRoom(request: Request, env: Env): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : null;
  if (!isValidDeviceToken(token)) return json({ error: "invalid_token" }, 400);
  const tokenHash = await sha256Hex(token);
  // Codes are random; retry on the (rare) collision with a live room.
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateRoomCode();
    const stub = await getServerByName(env.Room, code);
    if (await stub.createRoom(tokenHash)) return json({ code }, 201);
  }
  return json({ error: "try_again" }, 503);
}

async function uploadAvatar(request: Request, stub: DurableObjectStub<RoomServer>): Promise<Response> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!isValidDeviceToken(token)) return json({ error: "invalid_token" }, 401);
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > LIMITS.avatarMaxBytes) return json({ error: "too_large" }, 413);
  const body = await request.arrayBuffer();
  const result = await stub.uploadAvatar(await sha256Hex(token), body);
  return result.ok ? json({ avatarUrl: result.avatarUrl }) : json({ error: result.error }, result.status);
}
