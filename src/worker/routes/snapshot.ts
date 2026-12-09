import { Hono } from "hono";
import { R2_KEYS } from "../../shared/constants";
import { inMalaysia } from "../../shared/geo";
import { fetchRainfallBaseline, quantizeCoord } from "../adapters/nasa-power";
import { pickRadarProvider, type RadarResult } from "../adapters/radar";
import { fetchLocationForecast, fetchMalaysiaWindGrid } from "../adapters/weather-forecast";

const edgeCache = (): Cache | null => {
  try {
    return (caches as unknown as { default?: Cache }).default ?? null;
  } catch {
    return null;
  }
};

export const snapshotRoutes = new Hono<{ Bindings: Env }>();

snapshotRoutes.get("/config", (c) => c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY }));

// Serves the pre-built R2 bundle. D1 is never touched, so map page views stay cheap.
snapshotRoutes.get("/snapshot", async (c) => {
  const cache = edgeCache();
  const key = new Request(new URL("/api/snapshot", c.req.url).toString() + (c.req.query("v") ? `?v=${c.req.query("v")}` : ""));
  const hit = cache ? await cache.match(key) : null;
  if (hit) return hit;
  const obj = await c.env.BUCKET.get(R2_KEYS.latest);
  if (!obj) return c.json({ error: "No snapshot yet. The first cron run (or POST /api/admin/sync) builds it." }, 503);
  const res = new Response(obj.body, {
    headers: { "content-type": "application/json", "cache-control": "public, max-age=15, stale-while-revalidate=45", etag: obj.httpEtag },
  });
  if (cache) c.executionCtx.waitUntil(cache.put(key, res.clone()));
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
  const hit = cache ? await cache.match(key) : null;
  if (hit) return hit;
  let result: RadarResult | null = null;
  let lastErr = "";
  for (const p of pickRadarProvider(c.env)) {
    try { result = await p.getRadar(); break; } catch (e) { lastErr = (e as Error).message; }
  }
  if (!result) return c.json({ error: "radar unavailable", detail: lastErr }, 502);
  const res = Response.json(result, { headers: { "cache-control": "public, max-age=120" } });
  if (cache) c.executionCtx.waitUntil(cache.put(key, res.clone()));
  return res;
});

/**
 * NASA POWER 7-day catchment rainfall baseline (quantized to 0.25° and edge-cached for 8 hours).
 * Fails open with 502 if NASA POWER times out so station inspection stays responsive.
 */
snapshotRoutes.get("/rainfall-baseline", async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon") ?? c.req.query("lng"));
  if (!inMalaysia(lat, lon)) {
    return c.json({ error: "lat and lon must be valid coordinates within Malaysia" }, 400);
  }
  const gridLat = quantizeCoord(lat);
  const gridLng = quantizeCoord(lon);
  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/rainfall-baseline?lat=${gridLat.toFixed(2)}&lon=${gridLng.toFixed(2)}`, c.req.url).toString());
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) return hit;

  try {
    const result = await fetchRainfallBaseline(lat, lon);
    const res = Response.json(result, {
      headers: { "cache-control": "public, max-age=28800, stale-while-revalidate=7200" },
    });
    if (cache) c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  } catch (e) {
    return c.json({ error: "rainfall baseline unavailable", detail: (e as Error).message }, 502);
  }
});

/** Regional Malaysia 10m live wind grid (batched Open-Meteo call, edge-cached 15 min). */
snapshotRoutes.get("/wind", async (c) => {
  const cache = edgeCache();
  const key = new Request(new URL("/api/wind", c.req.url).toString());
  const hit = cache ? await cache.match(key) : null;
  if (hit) return hit;
  try {
    const grid = await fetchMalaysiaWindGrid();
    const res = Response.json(grid, { headers: { "cache-control": "public, max-age=900, stale-while-revalidate=300" } });
    if (cache) c.executionCtx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    return c.json({ error: "wind data unavailable", detail: (e as Error).message }, 502);
  }
});

/** On-demand location forecast (Open-Meteo 48h rain/wind + MET Malaysia 7-day + GloFAS 7-day discharge). */
snapshotRoutes.get("/forecast", async (c) => {
  const lat = Number(c.req.query("lat"));
  const lon = Number(c.req.query("lon") ?? c.req.query("lng"));
  if (!inMalaysia(lat, lon)) {
    return c.json({ error: "lat and lon must be valid coordinates within Malaysia" }, 400);
  }
  const district = c.req.query("district") ?? null;
  const state = c.req.query("state") ?? null;
  const qLat = Math.round(lat * 10) / 10;
  const qLon = Math.round(lon * 10) / 10;
  const cache = edgeCache();
  const cacheKey = new Request(
    new URL(`/api/forecast?lat=${qLat.toFixed(1)}&lon=${qLon.toFixed(1)}&s=${encodeURIComponent(state ?? "")}&d=${encodeURIComponent(district ?? "")}`, c.req.url).toString(),
  );
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) return hit;
  try {
    const data = await fetchLocationForecast(lat, lon, district, state);
    const res = Response.json(data, { headers: { "cache-control": "public, max-age=1800, stale-while-revalidate=600" } });
    if (cache) c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  } catch (e) {
    return c.json({ error: "forecast unavailable", detail: (e as Error).message }, 502);
  }
});
