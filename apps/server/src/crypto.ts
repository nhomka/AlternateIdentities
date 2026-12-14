/** SHA-256 hex digest. Device tokens are only ever stored hashed. */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Device tokens are client-generated UUIDs. Reject anything else early. */
export function isValidDeviceToken(token: string | null | undefined): token is string {
  return typeof token === "string" && /^[A-Za-z0-9-]{20,64}$/.test(token);
}
