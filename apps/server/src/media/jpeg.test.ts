import { describe, expect, it } from "vitest";
import { sanitizeJpeg } from "./jpeg";

function seg(marker: number, payload: number[]): number[] {
  const len = payload.length + 2;
  return [0xff, marker, len >> 8, len & 0xff, ...payload];
}

const exifPayload = [...new TextEncoder().encode("Exif\0\0GPS:51.5,-0.1 iPhone")];
const jfif = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const dqt = seg(0xdb, [0, ...new Array(64).fill(1)]);
const sos = [...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0x34, 0xff, 0x00, 0x56];
const eoi = [0xff, 0xd9];

function jpeg(...parts: number[][]): Uint8Array {
  return new Uint8Array([0xff, 0xd8, ...parts.flat()]);
}

describe("sanitizeJpeg", () => {
  it("removes EXIF (APP1) and comments but keeps image data", () => {
    const input = jpeg(jfif, seg(0xe1, exifPayload), seg(0xfe, [65, 66]), dqt, sos, eoi);
    const result = sanitizeJpeg(input);
    if (!result.ok) throw new Error(result.reason);
    const text = new TextDecoder("latin1").decode(result.bytes);
    expect(text).not.toContain("Exif");
    expect(text).not.toContain("GPS");
    expect(result.bytes).toEqual(jpeg(jfif, dqt, sos, eoi));
  });

  it("rejects non-JPEG data", () => {
    expect(sanitizeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47])).ok).toBe(false);
    expect(sanitizeJpeg(new TextEncoder().encode("<svg onload=alert(1)>")).ok).toBe(false);
  });

  it("rejects truncated files", () => {
    expect(sanitizeJpeg(jpeg(jfif, dqt)).ok).toBe(false);
    expect(sanitizeJpeg(jpeg([0xff, 0xe1, 0x00, 0xff])).ok).toBe(false);
  });
});
