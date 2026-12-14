/**
 * Anonymous device identity. A random token in localStorage identifies this
 * browser to rooms it has joined (no login). The server only stores its hash.
 *
 * Uses getRandomValues rather than crypto.randomUUID because the latter is
 * unavailable on plain-HTTP LAN addresses (e.g. testing on a phone over Wi-Fi).
 */
const KEY = "ai.deviceToken";

export function getDeviceToken(): string {
  let token = localStorage.getItem(KEY);
  if (!token || !/^[A-Za-z0-9-]{20,64}$/.test(token)) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    token = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(KEY, token);
  }
  return token;
}
