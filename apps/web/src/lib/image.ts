import { LIMITS } from "@ai/shared";

/*
 * Images are re-encoded through a canvas before upload. That drops EXIF
 * metadata (GPS, device, timestamps) and keeps uploads small. The server
 * strips metadata again regardless.
 */

async function encode(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob> {
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= maxBytes) return blob;
  }
  throw new Error("Image is too large");
}

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  return [canvas, ctx];
}

/** Center-crops to a square and resizes (real and persona photos). */
export async function prepareAvatar(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(LIMITS.avatarSizePx, side);
  const [canvas, ctx] = canvasOf(size, size);
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return encode(canvas, LIMITS.avatarMaxBytes);
}

/** Keeps the aspect ratio, shrinking so the longest side fits (chat images). */
export async function prepareChatImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, LIMITS.chatImageMaxPx / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const [canvas, ctx] = canvasOf(w, h);
  ctx.fillStyle = "#fff"; // transparent PNGs would otherwise turn black
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return encode(canvas, LIMITS.chatImageMaxBytes);
}
