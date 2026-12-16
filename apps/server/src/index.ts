/**
 * Worker entry point. Routes:
 *   POST /api/rooms                 create a room          → { code }
 *     (body: { token, createCode? }; 403 create_code_required/invalid if the room-creation
 *     code is set and missing/wrong; 429 rate_limited)
 *   GET  /api/rooms/:code           does it exist?         → { exists, joinable }
 *   POST /api/rooms/:code/avatar                  real profile photo (lobby)
 *   POST /api/rooms/:code/persona-avatar          persona photo (setup)
 *   POST /api/rooms/:code/channels/:id/images     image message (playing)
 *   POST /api/rooms/:code/drawing                 your drawing in a drawing round (playing)
 *     (uploads: Authorization: Bearer <device token>, body: image/jpeg)
 *   GET  /media/:code/:file         serve an uploaded image
 *   WS   /parties/room/:code        the room's realtime connection (?token=<device token>)
 * Everything else is the web app (static assets, SPA fallback; see wrangler.jsonc).
 */
import { generateRoomCode, LIMITS, normalizeRoomCode } from "@ai/shared";
import { getServerByName, routePartykitRequest } from "partyserver";
import { isValidDeviceToken, sha256Hex } from "./crypto";
import type { Env } from "./env";
import { allowed, checkCreateCode } from "./guard";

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

    const roomMatch = path.match(
      /^\/api\/rooms\/([A-Za-z]+)(?:\/(avatar|persona-avatar|drawing|channels\/([A-Za-z0-9_-]{1,64})\/images))?$/,
    );
    if (roomMatch) {
      const code = normalizeRoomCode(roomMatch[1] ?? "");
      if (!code) return json({ error: "invalid_code" }, 400);
      const stub = await getServerByName(env.Room, code);
      const action = roomMatch[2];
      if (!action) {
        return request.method === "GET"
          ? json(await stub.getInfo())
          : json({ error: "method_not_allowed" }, 405);
      }
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      if (!(await allowed(env.UPLOAD_LIMITER, request, env.RATE_LIMITS)))
        return json({ error: "rate_limited" }, 429);
      if (action === "avatar")
        return upload(request, LIMITS.avatarMaxBytes, (t, b) => stub.uploadAvatar(t, b));
      if (action === "persona-avatar") {
        return upload(request, LIMITS.avatarMaxBytes, (t, b) => stub.uploadPersonaAvatar(t, b));
      }
      if (action === "drawing")
        return upload(request, LIMITS.drawingMaxBytes, (t, b) => stub.uploadDrawing(t, b));
      const channelId = roomMatch[3] as string;
      return upload(request, LIMITS.chatImageMaxBytes, (t, b) => stub.uploadChatImage(t, channelId, b));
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
  if (!(await allowed(env.CREATE_LIMITER, request, env.RATE_LIMITS)))
    return json({ error: "rate_limited" }, 429);
  const body = (await request.json().catch(() => null)) as { token?: unknown; createCode?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : null;
  if (!isValidDeviceToken(token)) return json({ error: "invalid_token" }, 400);
  const gate = await checkCreateCode(env.ROOM_CREATE_CODE, body?.createCode);
  if (gate !== "ok") return json({ error: `create_code_${gate}` }, 403);
  const tokenHash = await sha256Hex(token);
  // Codes are random; retry on the (rare) collision with a live room.
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateRoomCode();
    const stub = await getServerByName(env.Room, code);
    if (await stub.createRoom(tokenHash)) return json({ code }, 201);
  }
  return json({ error: "try_again" }, 503);
}

type UploadResult = { ok: true; url: string } | { ok: false; status: number; error: string };

async function upload(
  request: Request,
  maxBytes: number,
  call: (tokenHash: string, body: ArrayBuffer) => Promise<UploadResult>,
): Promise<Response> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!isValidDeviceToken(token)) return json({ error: "invalid_token" }, 401);
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) return json({ error: "too_large" }, 413);
  const body = await request.arrayBuffer();
  const result = await call(await sha256Hex(token), body);
  return result.ok ? json({ url: result.url }) : json({ error: result.error }, result.status);
}
