/**
 * Minimal JPEG sanitizer: validates the structure and drops every metadata
 * segment (APP1–APP15: EXIF, XMP, ICC, maker notes…; and COM comments).
 *
 * Clients already re-encode photos through a canvas (which drops EXIF), but the
 * server must not trust that. Uploaded photos can contain GPS coordinates,
 * device names and timestamps, which would leak identity.
 *
 * APP0 (JFIF) is kept: it holds only pixel density, no identifying data.
 */

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;

export type JpegResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: string };

export function sanitizeJpeg(input: Uint8Array): JpegResult {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== SOI) {
    return { ok: false, reason: "not a JPEG" };
  }
  const out: Uint8Array[] = [new Uint8Array([0xff, SOI])];
  let i = 2;
  while (i < input.length) {
    if (input[i] !== 0xff) return { ok: false, reason: "corrupt marker" };
    // Skip fill bytes (0xFF padding).
    while (input[i] === 0xff) i++;
    const marker = input[i];
    if (marker === undefined) return { ok: false, reason: "truncated" };
    i++;

    if (marker === EOI) {
      out.push(new Uint8Array([0xff, EOI]));
      return { ok: true, bytes: concat(out) };
    }
    // Standalone markers without a length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(new Uint8Array([0xff, marker]));
      continue;
    }
    if (i + 2 > input.length) return { ok: false, reason: "truncated" };
    const len = ((input[i] as number) << 8) | (input[i + 1] as number);
    if (len < 2 || i + len > input.length) return { ok: false, reason: "bad segment length" };
    const segment = input.subarray(i - 2, i + len); // includes FF + marker

    if (marker === SOS) {
      // Start of scan: the rest is entropy-coded image data up to EOI. Keep it verbatim.
      out.push(input.subarray(i - 2));
      const bytes = concat(out);
      return hasTrailingEoi(bytes) ? { ok: true, bytes } : { ok: false, reason: "missing EOI" };
    }

    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) out.push(segment);
    i += len;
  }
  return { ok: false, reason: "missing image data" };
}

function hasTrailingEoi(bytes: Uint8Array): boolean {
  // Allow a little trailing garbage after EOI, as some encoders write.
  const start = Math.max(0, bytes.length - 64);
  for (let k = bytes.length - 2; k >= start; k--) {
    if (bytes[k] === 0xff && bytes[k + 1] === EOI) return true;
  }
  return false;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
