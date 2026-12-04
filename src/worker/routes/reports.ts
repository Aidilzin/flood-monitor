import { Hono } from "hono";
import { z } from "zod";
import type { DepthLevel, ReportRow } from "../../shared/types";
import { MAX_IMAGE_BYTES, REPORT_RATE_LIMIT, REPORT_RETAIN_MS, REPORT_TTL_MS } from "../../shared/constants";
import { geohashEncode, inMalaysia } from "../../shared/geo";
import { corroborate, nearestPlace, trustTier, type Place } from "../services/clustering";
import { activeWarningsFromDb, loadCorroboration, refreshSnapshotFromState } from "../services/sync";
import {
  cellMark, cellSeen, clientHash, rateLimitCheck, rateLimitHit, sha256Hex, verifyTurnstile,
} from "../services/turnstile";

export const reportRoutes = new Hono<{ Bindings: Env }>();

const fields = z.object({
  lat: z.coerce.number().refine((n) => Number.isFinite(n)),
  lng: z.coerce.number().refine((n) => Number.isFinite(n)),
  depth: z.enum(["ankle", "knee", "waist", "impassable"]),
  description: z.string().trim().max(280).optional(),
});

const MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Trust magic bytes, not the client's Content-Type. */
export function sniffImage(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

reportRoutes.post("/reports", async (c) => {
  const env = c.env;
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const hash = await clientHash(ip, env.TURNSTILE_SECRET_KEY);

  const rl = await rateLimitCheck(env.GEO_CACHE, hash);
  if (!rl.allowed) return c.json({ error: `Too many reports. Limit is ${REPORT_RATE_LIMIT.max} per ${REPORT_RATE_LIMIT.windowSec / 60} minutes.` }, 429);
  if (Number(c.req.header("content-length") ?? 0) > MAX_IMAGE_BYTES + 64 * 1024) return c.json({ error: "Upload too large (max 5 MB image)." }, 413);

  let form: FormData;
  try { form = await c.req.formData(); } catch { return c.json({ error: "Expected multipart form data." }, 400); }

  const parsed = fields.safeParse({
    lat: form.get("lat"), lng: form.get("lng"), depth: form.get("depth"), description: (form.get("description") as string | null) || undefined,
  });
  if (!parsed.success) return c.json({ error: "Invalid report fields." }, 400);
  const f = parsed.data;
  if (!inMalaysia(f.lat, f.lng)) return c.json({ error: "Location is outside Malaysia." }, 400);

  if (!(await verifyTurnstile(form.get("cf-turnstile-response") as string | null, env.TURNSTILE_SECRET_KEY, ip === "unknown" ? null : ip))) {
    return c.json({ error: "Human verification failed. Please retry." }, 403);
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const geohash6 = geohashEncode(f.lat, f.lng, 6);
  if (await cellSeen(env.GEO_CACHE, hash, geohash6)) {
    return c.json({ error: "You already reported this spot recently. Others nearby can add their own reports." }, 429);
  }

  // Optional photo.
  let mediaKey: string | null = null, sha: string | null = null, bytes: ArrayBuffer | null = null, mime: string | null = null;
  const file = form.get("image");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_IMAGE_BYTES) return c.json({ error: "Image is larger than 5 MB." }, 413);
    bytes = await file.arrayBuffer();
    mime = sniffImage(new Uint8Array(bytes.slice(0, 16)));
    if (!mime || !MIME_EXT[mime]) return c.json({ error: "Only JPEG, PNG or WebP images are accepted." }, 415);
    sha = await sha256Hex(bytes);
    const dup = await env.DB.prepare("SELECT 1 AS x FROM citizen_reports WHERE image_sha256 = ? AND created_at_utc > ? LIMIT 1")
      .bind(sha, new Date(nowMs - REPORT_RETAIN_MS).toISOString()).first();
    if (dup) return c.json({ error: "This exact photo was already submitted in the last 7 days." }, 409);
    mediaKey = `reports/${nowIso.slice(0, 10)}/${crypto.randomUUID()}.${MIME_EXT[mime]}`;
  }

  // Cross-check against what we already know (R2 + one small D1 read).
  const [corr, warnings] = await Promise.all([loadCorroboration(env), activeWarningsFromDb(env, nowIso)]);
  const places: Place[] = corr.places.map(([lat, lng, state, district]) => ({ lat, lng, state, district }));
  const place = nearestPlace(f.lat, f.lng, places);
  const c1 = corroborate({ lat: f.lat, lng: f.lng, state: place?.state ?? null, district: place?.district ?? null }, warnings, corr.elevated);
  const cellTimes = (await env.DB.prepare("SELECT created_at_utc FROM citizen_reports WHERE geohash6 = ? AND expires_at_utc > ?")
    .bind(geohash6, nowIso).all<{ created_at_utc: string }>()).results.map((r) => r.created_at_utc);
  const tier = trustTier(c1.weather || c1.station, [...cellTimes, nowIso]);

  const row: ReportRow = {
    id: crypto.randomUUID(), source: "web_user", lat: f.lat, lng: f.lng, geohash6,
    location_label: place ? [place.district, place.state].filter(Boolean).join(", ") : null,
    depth_level: f.depth as DepthLevel,
    description: f.description ? f.description.replace(/[\u0000-\u001f\u007f]/g, " ") : null,
    media_r2_key: mediaKey, image_sha256: sha,
    corroborated_by_weather: c1.weather ? 1 : 0, corroborated_by_station: c1.station ? 1 : 0,
    trust_tier: tier, created_at_utc: nowIso, expires_at_utc: new Date(nowMs + REPORT_TTL_MS).toISOString(),
  };

  if (mediaKey && bytes && mime) await env.BUCKET.put(mediaKey, bytes, { httpMetadata: { contentType: mime, cacheControl: "public, max-age=86400" } });
  await env.DB.prepare(
    "INSERT INTO citizen_reports (id,source,lat,lng,geohash6,location_label,depth_level,description,media_r2_key,image_sha256,corroborated_by_weather,corroborated_by_station,trust_tier,created_at_utc,expires_at_utc) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
  ).bind(row.id, row.source, row.lat, row.lng, row.geohash6, row.location_label, row.depth_level, row.description, row.media_r2_key,
    row.image_sha256, row.corroborated_by_weather, row.corroborated_by_station, row.trust_tier, row.created_at_utc, row.expires_at_utc).run();

  await Promise.all([rateLimitHit(env.GEO_CACHE, hash, rl.count), cellMark(env.GEO_CACHE, hash, geohash6)]);
  // Rebuild the R2 snapshot now so the reporter sees the pin within seconds.
  try { await refreshSnapshotFromState(env, nowMs); } catch (e) { console.error("snapshot refresh failed", (e as Error).message); }
  return c.json({ id: row.id, trust_tier: tier, summary: tier === "UNVERIFIED" ? "Saved. No official corroboration yet." : "Saved and corroborated." }, 201);
});

const MEDIA_KEY = /^reports\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
reportRoutes.get("/media/*", async (c) => {
  const key = decodeURIComponent(new URL(c.req.url).pathname.replace(/^\/api\/media\//, ""));
  if (!MEDIA_KEY.test(key)) return c.json({ error: "not found" }, 404);
  const obj = await c.env.BUCKET.get(key);
  if (!obj) return c.json({ error: "not found" }, 404);
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
});
