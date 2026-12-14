import { LIMITS } from "@ai/shared";

/**
 * Center-crops an image file to a square, resizes it, and re-encodes it as JPEG.
 * Re-encoding through a canvas drops EXIF metadata (GPS, device, timestamps).
 * The server strips metadata again regardless; this keeps uploads small.
 */
export async function prepareAvatar(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(LIMITS.avatarSizePx, side);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= LIMITS.avatarMaxBytes) return blob;
  }
  throw new Error("Image is too large");
}
