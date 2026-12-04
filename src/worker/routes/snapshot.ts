import { Hono } from "hono";
import { R2_KEYS } from "../../shared/constants";
import { pickRadarProvider, type RadarResult } from "../adapters/radar";

const edgeCache = () => (caches as unknown as { default: Cache }).default;

export const snapshotRoutes = new Hono<{ Bindings: Env }>();

snapshotRoutes.get("/config", (c) => c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY }));

// Serves the pre-built R2 bundle. D1 is never touched, so map page views stay cheap.
snapshotRoutes.get("/snapshot", async (c) => {
  const cache = edgeCache();
  const key = new Request(new URL("/api/snapshot", c.req.url).toString() + (c.req.query("v") ? `?v=${c.req.query("v")}` : ""));
  const hit = await cache.match(key);
  if (hit) return hit;
  const obj = await c.env.BUCKET.get(R2_KEYS.latest);
  if (!obj) return c.json({ error: "No snapshot yet. The first cron run (or POST /api/admin/sync) builds it." }, 503);
  const res = new Response(obj.body, {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=15, stale-while-revalidate=45", etag: obj.httpEtag },
  });
  c.executionCtx.waitUntil(cache.put(key, res.clone()));
  return res;
});

snapshotRoutes.get("/stations/:id/history", async (c) => {
  const id = c.req.param("id");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return c.json({ error: "bad station id" }, 400);
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const rows = (await c.env.DB.prepare(
    "SELECT recorded_at_utc AS t, water_level AS v FROM station_readings_history WHERE station_id = ? AND recorded_at_utc >= ? ORDER BY recorded_at_utc",
  ).bind(id, since).all<{ t: string; v: number }>()).results;
  // Only pilot states keep history; an empty list for others is expected, not an error.
  return c.json({ station_id: id, points: rows }, 200, { "cache-control": "public, max-age=120" });
});

snapshotRoutes.get("/radar", async (c) => {
  const cache = edgeCache();
  const key = new Request(new URL("/api/radar", c.req.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  let result: RadarResult | null = null;
  let lastErr = "";
  for (const p of pickRadarProvider(c.env)) {
    try { result = await p.getRadar(); break; } catch (e) { lastErr = (e as Error).message; }
  }
  if (!result) return c.json({ error: "radar unavailable", detail: lastErr }, 502);
  const res = Response.json(result, { headers: { "cache-control": "public, max-age=120" } });
  c.executionCtx.waitUntil(cache.put(key, res.clone()));
  return res;
});
