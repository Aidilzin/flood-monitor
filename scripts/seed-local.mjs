#!/usr/bin/env node
// Seeds the LOCAL dev stack (npm run dev) with a deterministic, populated snapshot for UI work and audits.
//
//   npm run dev            # in another terminal (Vite + @cloudflare/vite-plugin, http://localhost:5173)
//   npm run seed:local     # or: node scripts/seed-local.mjs [--url http://localhost:5173] [--dry-run]
//
// What it does, in order (re-runnable: every run resets the same tables first):
//   1. Refuses any target that is not loopback (localhost / 127.0.0.1 / [::1]). D1 writes are hard-wired to --local.
//   2. Resets local D1 (stations, history, reports, clusters, warnings, EONET) and inserts 6 h of
//      station_readings_history plus the fixture's citizen reports, all stamped relative to "now".
//   3. POSTs the fixture's stations as trimmed JPS rows to /api/admin/ingest-jps. The Worker runs its real
//      pipeline: classification, D1 upsert + history, rise rate, clustering of the reports above, R2 latest.json.
//   4. Reads /api/snapshot and one station's /history back and fails loudly if they are not populated.
//
// The admin token comes from ADMIN_SYNC_TOKEN or .dev.vars and is never printed.
// MET warnings and NASA EONET are still fetched live by the Worker (fail-open): offline, they are simply empty.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const dryRun = args.includes("--dry-run");
const fail = (msg) => { console.error(`seed-local: ${msg}`); process.exit(1); };

// ---------- 1. Target guard ----------
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
let base;
try { base = new URL(arg("--url", process.env.SEED_URL ?? "http://localhost:5173")); } catch { fail("--url is not a valid URL"); }
if (!/^https?:$/.test(base.protocol) || !LOOPBACK.has(base.hostname)) {
  fail(`refusing to seed ${base.origin}: only localhost, 127.0.0.1 or [::1] are allowed. This script never targets a deployed Worker.`);
}
const origin = base.origin;

function devVar(key) {
  if (process.env[key]) return process.env[key];
  const file = path.join(root, ".dev.vars");
  if (!existsSync(file)) return null;
  const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return line ? line.slice(key.length + 1).trim().replace(/^"(.*)"$/, "$1") : null;
}
const token = devVar("ADMIN_SYNC_TOKEN");
if (!token) fail("ADMIN_SYNC_TOKEN is not set (copy .dev.vars.example to .dev.vars).");

const fixture = JSON.parse(readFileSync(path.join(root, "scripts/fixtures/local-seed.json"), "utf8"));

// ---------- Time helpers (all relative to now) ----------
const STEP_MS = 15 * 60_000;
const nowMs = Date.now();
const readingMs = Math.floor(nowMs / STEP_MS) * STEP_MS; // JPS publishes on a 15-min grid; never in the future
const iso = (ms) => new Date(ms).toISOString();
/** "dd/MM/yyyy HH:mm" in MYT (UTC+8), the JPS format. */
function jpsTime(ms) {
  const d = new Date(ms + 8 * 3600_000);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

// Same encoder as src/shared/geo.ts (kept here so the script has no build step).
const B32 = "0123456789bcdefghjkmnpqrstuvwxyz";
function geohash6(lat, lng) {
  let latLo = -90, latHi = 90, lngLo = -180, lngHi = 180, hash = "", bit = 0, ch = 0, even = true;
  while (hash.length < 6) {
    if (even) { const m = (lngLo + lngHi) / 2; if (lng >= m) { ch = (ch << 1) | 1; lngLo = m; } else { ch <<= 1; lngHi = m; } }
    else { const m = (latLo + latHi) / 2; if (lat >= m) { ch = (ch << 1) | 1; latLo = m; } else { ch <<= 1; latHi = m; } }
    even = !even;
    if (++bit === 5) { hash += B32[ch]; bit = 0; ch = 0; }
  }
  return hash;
}

// ---------- 2. D1 reset + history + reports ----------
const sq = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const HISTORY_POINTS = 24; // 6 h at 15 min, excluding the current reading (the Worker inserts that one)
const sql = [
  "DELETE FROM citizen_reports;",
  "DELETE FROM incident_clusters;",
  "DELETE FROM station_readings_history;",
  "DELETE FROM stations;",
  "DELETE FROM weather_warnings;",
  "DELETE FROM eonet_events;",
];
let historyRows = 0;
for (const s of fixture.stations) {
  if (!s.history) continue;
  for (let k = HISTORY_POINTS; k >= 1; k--) {
    const f = 1 - k / (HISTORY_POINTS + 1); // 0 → 1 towards the current reading
    const curve = s.history.shape === "rising" ? f * f : f; // rising gauges accelerate into the current band
    const wobble = s.history.shape === "steady" ? (k % 3 === 0 ? 0.02 : k % 3 === 1 ? -0.01 : 0) : 0;
    const v = Math.round((s.history.start + (s.level - s.history.start) * curve + wobble) * 100) / 100;
    sql.push(`INSERT INTO station_readings_history (station_id,water_level,recorded_at_utc) VALUES (${sq(s.id)},${v},${sq(iso(readingMs - k * STEP_MS))});`);
    historyRows++;
  }
}
const cells = new Map();
for (const r of fixture.reports) {
  const created = nowMs - r.minutesAgo * 60_000;
  const gh = geohash6(r.lat, r.lng);
  cells.set(gh, (cells.get(gh) ?? 0) + 1);
  // trust_tier here is only the intake-time value; buildClusters re-derives each cluster's tier during ingest.
  sql.push(`INSERT INTO citizen_reports (id,source,lat,lng,geohash6,location_label,depth_level,description,media_r2_key,image_sha256,corroborated_by_weather,corroborated_by_station,trust_tier,created_at_utc,expires_at_utc) VALUES (${[
    r.id, "web_user", r.lat, r.lng, gh, r.label, r.depth, r.description, null, null, 0, 0, "UNVERIFIED", iso(created), iso(created + 4 * 3600_000),
  ].map(sq).join(",")});`);
}

// ---------- 3. Trimmed JPS rows ----------
const rows = fixture.stations.map((s) => ({
  a: s.id, b: s.name, c: String(s.lat), d: String(s.lng), e: s.district, f: s.state, i: s.type,
  m: String(s.level), n: s.status, o: String(s.threshold), q: jpsTime(readingMs), s: s.trend,
  u: s.rain1h === undefined ? "-9999" : String(s.rain1h), x: s.rainStatus ?? "",
}));
// /api/admin/ingest-jps requires 100-4000 rows. Padding rows have no type (i: ""), so both parsers skip them.
for (let n = rows.length; n < 100; n++) rows.push({ a: `SEED-PAD-${String(n).padStart(3, "0")}`, b: "", c: "", d: "", e: "", f: "", i: "", m: "", n: "", q: "" });

console.log(`seed-local: target ${origin} (LOCAL), reading time ${iso(readingMs)}`);
console.log(`  stations ${fixture.stations.length}, history rows ${historyRows}, reports ${fixture.reports.length} in ${cells.size} cells`);
if (dryRun) { console.log("  --dry-run: nothing written."); process.exit(0); }

// The dev server must be up before we touch D1, so a missing server fails before the reset.
try {
  const r = await fetch(`${origin}/api/config`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) fail(`${origin}/api/config answered HTTP ${r.status}. Is \`npm run dev\` running?`);
} catch { fail(`cannot reach ${origin}. Start \`npm run dev\` first.`); }

const tmp = mkdtempSync(path.join(tmpdir(), "flood-seed-"));
try {
  const sqlFile = path.join(tmp, "seed.sql");
  writeFileSync(sqlFile, sql.join("\n") + "\n");
  const wrangler = path.join(root, "node_modules/wrangler/bin/wrangler.js");
  // --local is hard-coded: this script can never write to the remote D1 database.
  const res = spawnSync(process.execPath, [wrangler, "d1", "execute", "flood-db", "--local", `--file=${sqlFile}`], {
    cwd: root, encoding: "utf8", env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
  });
  if (res.status !== 0) fail(`wrangler d1 execute --local failed:\n${(res.stderr || res.stdout || "").slice(-1500)}`);
  console.log("  D1 (local): reset + history + reports written");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const ingest = await fetch(`${origin}/api/admin/ingest-jps`, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  body: JSON.stringify(rows),
});
const summary = await ingest.json().catch(() => ({}));
if (!ingest.ok) fail(`ingest-jps answered HTTP ${ingest.status}: ${summary.error ?? "unknown error"}`);
console.log(`  ingest-jps: jps=${summary.jps} stations=${summary.stations} history+=${summary.historyRowsWritten} clusters=${summary.clusters} warnings=${summary.warnings} eonet=${summary.eonet}`);
if (summary.errors?.length) console.log(`  (non-fatal upstream notes: ${summary.errors.join("; ").slice(0, 300)})`);

// ---------- 4. Fallback local MET warning if live MET returned 0 ----------
let snap = await (await fetch(`${origin}/api/snapshot?v=${Date.now()}`)).json();
if ((snap?.warnings?.length ?? 0) === 0) {
  const metFx = JSON.parse(readFileSync(path.join(root, "tests/fixtures/met-multiclause.json"), "utf8"));
  const validFrom = iso(nowMs - 3600_000);
  const validTo = iso(nowMs + 4 * 3600_000);
  const issued = iso(nowMs - 3600_000);
  const fallbackWarning = {
    id: "SEED-MET-MARINE-001",
    title: "Thunderstorms Warning",
    headingEn: "Thunderstorms, heavy rain and strong winds over Malaysian waters & shipping",
    headingBm: "Amaran ribut petir, hujan lebat dan angin kencang di perairan Malaysia & perkapalan",
    textEn: metFx.marine.textEn,
    textBm: metFx.marine.textBm,
    instructionEn: "Small boats and coastal vessels should avoid open waters until conditions improve.",
    instructionBm: "Bot-bot kecil dan kapal pesisir dinasihatkan mengelak perairan terbuka sehingga keadaan reda.",
    validFrom,
    validTo,
    issued,
    category: "wind",
  };
  const warnTmp = mkdtempSync(path.join(tmpdir(), "flood-seed-warn-"));
  try {
    const wrangler = path.join(root, "node_modules/wrangler/bin/wrangler.js");
    const warnSql = path.join(warnTmp, "warn.sql");
    writeFileSync(
      warnSql,
      `INSERT OR REPLACE INTO weather_warnings (id,heading_en,heading_bm,text_en,text_bm,instruction_en,instruction_bm,valid_from_utc,valid_to_utc,issued_at_utc,is_active,updated_at_utc) VALUES (${[
        fallbackWarning.id, fallbackWarning.headingEn, fallbackWarning.headingBm,
        fallbackWarning.textEn, fallbackWarning.textBm, fallbackWarning.instructionEn, fallbackWarning.instructionBm,
        validFrom, validTo, issued, 1, iso(nowMs),
      ].map(sq).join(",")});\n`,
    );
    const d1Res = spawnSync(process.execPath, [wrangler, "d1", "execute", "flood-db", "--local", `--file=${warnSql}`], {
      cwd: root, encoding: "utf8", env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    });
    if (d1Res.status !== 0) fail(`fallback warning D1 insert failed:\n${(d1Res.stderr || d1Res.stdout || "").slice(-800)}`);

    snap.warnings = [fallbackWarning];
    const snapFile = path.join(warnTmp, "latest.json");
    writeFileSync(snapFile, JSON.stringify(snap));
    const r2Res = spawnSync(process.execPath, [wrangler, "r2", "object", "put", "flood-snapshots/latest.json", "--local", `--file=${snapFile}`, "--content-type=application/json"], {
      cwd: root, encoding: "utf8", env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    });
    if (r2Res.status !== 0) fail(`fallback warning R2 update failed:\n${(r2Res.stderr || r2Res.stdout || "").slice(-800)}`);
    console.log("  fallback MET warning seeded locally (live MET returned 0 active warnings)");
  } finally {
    rmSync(warnTmp, { recursive: true, force: true });
  }
  snap = await (await fetch(`${origin}/api/snapshot?v=${Date.now()}`)).json();
}

// ---------- 5. Read back ----------
const features = snap?.stations?.features ?? [];
const statuses = new Set(features.map((f) => f.properties.status));
const clusters = snap?.clusters?.features?.length ?? 0;
const warningsCount = snap?.warnings?.length ?? 0;
const probeId = fixture.stations.find((s) => s.history)?.id;
const hist = await (await fetch(`${origin}/api/stations/${encodeURIComponent(probeId)}/history`)).json();
const problems = [];
if (features.length !== fixture.stations.length) problems.push(`snapshot has ${features.length} stations, expected ${fixture.stations.length}`);
for (const st of ["NORMAL", "ALERT", "WARNING", "DANGER"]) if (!statuses.has(st)) problems.push(`no ${st} station in snapshot`);
if (clusters < 2) problems.push(`snapshot has ${clusters} report clusters, expected >= 2`);
if (warningsCount < 1) problems.push(`snapshot has ${warningsCount} warnings, expected >= 1`);
if ((hist.points?.length ?? 0) < 20) problems.push(`${probeId} history has ${hist.points?.length ?? 0} points, expected ~25`);
if (problems.length) fail(`read-back failed:\n  - ${problems.join("\n  - ")}`);
console.log(`  read-back OK: ${features.length} stations (${[...statuses].sort().join("/")}), ${clusters} clusters, ${warningsCount} warning(s), ${hist.points.length} history points for ${probeId}`);
