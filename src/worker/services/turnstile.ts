import { REPORT_RATE_LIMIT } from "../../shared/constants";

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

/**
 * PDPA: the raw IP is never stored. We keep only a truncated SHA-256 of IP + daily salt, and only in
 * KV with a short TTL. The salt rotates daily and derives from the Turnstile secret + UTC date, so
 * hashes cannot be linked across days or reversed without the secret.
 */
export async function clientHash(ip: string, secret: string, now = new Date()): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  return (await sha256Hex(`${secret}|${day}|${ip}`)).slice(0, 24);
}

export async function verifyTurnstile(
  token: string | null, secret: string, ip: string | null, fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body, signal: AbortSignal.timeout(6_000),
    });
    const j = (await res.json()) as { success?: boolean };
    return j.success === true;
  } catch { return false; }
}

/** Fixed-window counter in KV. KV is eventually consistent, so this is anti-spam, not a hard guarantee. */
export async function rateLimitCheck(kv: KVNamespace, hash: string): Promise<{ allowed: boolean; count: number }> {
  const n = Number(await kv.get(`rl:${hash}`)) || 0;
  return { allowed: n < REPORT_RATE_LIMIT.max, count: n };
}
export async function rateLimitHit(kv: KVNamespace, hash: string, count: number): Promise<void> {
  await kv.put(`rl:${hash}`, String(count + 1), { expirationTtl: REPORT_RATE_LIMIT.windowSec });
}

/** One report per client per cell per 45 min keeps "independent reports" meaningful. */
export async function cellSeen(kv: KVNamespace, hash: string, geohash6: string): Promise<boolean> {
  return (await kv.get(`cell:${hash}:${geohash6}`)) !== null;
}
export async function cellMark(kv: KVNamespace, hash: string, geohash6: string): Promise<void> {
  await kv.put(`cell:${hash}:${geohash6}`, "1", { expirationTtl: 45 * 60 });
}

export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let d = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) d |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return d === 0;
}
