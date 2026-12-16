import { getDeviceToken } from "./device";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code);
  }
}

async function parse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? "request_failed", res.status);
  return data;
}

/**
 * Creates a room. During playtests the server may require a room-creation code
 * (ADR 0004): it throws ApiError `create_code_required` / `create_code_invalid` then.
 */
export async function createRoom(createCode?: string): Promise<string> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: getDeviceToken(), createCode }),
  });
  return (await parse<{ code: string }>(res)).code;
}

export async function getRoomInfo(code: string): Promise<{ exists: boolean; joinable: boolean }> {
  return parse(await fetch(`/api/rooms/${code}`));
}

/** Uploads an already-prepared JPEG; the server strips metadata and returns its URL. */
async function uploadJpeg(path: string, jpeg: Blob): Promise<string> {
  const res = await fetch(path, {
    method: "POST",
    headers: { authorization: `Bearer ${getDeviceToken()}`, "content-type": "image/jpeg" },
    body: jpeg,
  });
  return (await parse<{ url: string }>(res)).url;
}

/** Your profile photo (lobby). */
export function uploadAvatar(code: string, jpeg: Blob): Promise<string> {
  return uploadJpeg(`/api/rooms/${code}/avatar`, jpeg);
}

/** Your persona's photo (setup). */
export function uploadPersonaAvatar(code: string, jpeg: Blob): Promise<string> {
  return uploadJpeg(`/api/rooms/${code}/persona-avatar`, jpeg);
}

/** Your drawing in the running drawing round (ADR 0007). Only you see it until the gallery. */
export function uploadDrawing(code: string, jpeg: Blob): Promise<string> {
  return uploadJpeg(`/api/rooms/${code}/drawing`, jpeg);
}

/** An image message in a channel you're in (playing). It arrives over the socket like any message. */
export function uploadChatImage(code: string, channelId: string, jpeg: Blob): Promise<string> {
  return uploadJpeg(`/api/rooms/${code}/channels/${channelId}/images`, jpeg);
}
