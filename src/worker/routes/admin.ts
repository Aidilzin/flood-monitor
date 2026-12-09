import { Hono } from "hono";
import { JpsSchemaError, parseJpsRainfallRows, parseJpsRows, validateTrimmedRows } from "../adapters/jps";
import { runSync } from "../services/sync";
import { safeEqual } from "../services/turnstile";

export const adminRoutes = new Hono<{ Bindings: Env }>();

function authorised(c: { env: Env; req: { header(n: string): string | undefined } }): "ok" | "disabled" | "denied" {
  const token = c.env.ADMIN_SYNC_TOKEN;
  if (!token) return "disabled";
  const given = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return safeEqual(given, token) ? "ok" : "denied";
}

adminRoutes.post("/admin/sync", async (c) => {
  const a = authorised(c);
  if (a === "disabled") return c.json({ error: "ADMIN_SYNC_TOKEN is not configured" }, 503);
  if (a === "denied") return c.json({ error: "unauthorized" }, 401);
  return c.json(await runSync(c.env));
});

/**
 * CPU fallback: an external script fetches + trims the JPS file and uploads the water-level rows here.
 * The Worker still runs the full health classification on them, so an uploader cannot bypass the data-hygiene rules,
 * then follows the exact same D1 upsert + R2 publish path as the cron.
 */
adminRoutes.post("/admin/ingest-jps", async (c) => {
  const a = authorised(c);
  if (a === "disabled") return c.json({ error: "ADMIN_SYNC_TOKEN is not configured" }, 503);
  if (a === "denied") return c.json({ error: "unauthorized" }, 401);
  if (Number(c.req.header("content-length") ?? 0) > 1_500_000) return c.json({ error: "payload too large" }, 413);
  let rows;
  try {
    const text = await c.req.text();
    if (text.length > 1_500_000) return c.json({ error: "payload too large" }, 413);
    rows = validateTrimmedRows(JSON.parse(text));
  } catch (e) {
    return c.json({ error: e instanceof JpsSchemaError ? e.message : "body must be a JSON array of station rows" }, 400);
  }
  const nowMs = Date.now();
  return c.json(await runSync(c.env, nowMs, { jpsStations: parseJpsRows(rows, nowMs), jpsRainfallStations: parseJpsRainfallRows(rows, nowMs) }));
});
