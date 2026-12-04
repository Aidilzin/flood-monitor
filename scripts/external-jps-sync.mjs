#!/usr/bin/env node
// Zero-dependency JPS fallback uploader (Node 18+). Fetches the JPS file, keeps only water-level rows and the
// keys the Worker reads, and POSTs them to /api/admin/ingest-jps so the Worker never parses the 1.3 MB file.
//
//   FLOOD_URL=https://flood-monitor.<you>.workers.dev ADMIN_SYNC_TOKEN=... node scripts/external-jps-sync.mjs
//   node scripts/external-jps-sync.mjs --dry-run      # fetch + trim only, prints sizes, uploads nothing
const JPS = "https://publicinfobanjir.water.gov.my/wp-content/themes/enlighten/data/latestreadingstrendabc.json";
const KEYS = ["a", "b", "c", "d", "e", "f", "i", "m", "n", "o", "q", "s", "u", "x"]; // keep in sync with TRIM_KEYS in jps.ts
const dry = process.argv.includes("--dry-run");

const fail = (m) => { console.error(`external-jps-sync: ${m}`); process.exit(1); };

const res = await fetch(JPS, { headers: { "user-agent": "Mozilla/5.0 (compatible; MalaysiaFloodMonitor-fallback/0.1)", accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
if (!res.ok) fail(`JPS HTTP ${res.status}`);
const all = await res.json();
if (!Array.isArray(all) || all.length < 100) fail("JPS payload is not a plausible station array");

const rows = all
  .filter((r) => typeof r?.i === "string" && r.i.includes("WL") && r.a)
  .map((r) => Object.fromEntries(KEYS.filter((k) => typeof r[k] === "string").map((k) => [k, r[k]])));
const body = JSON.stringify(rows);
console.log(`JPS rows ${all.length} -> water-level rows ${rows.length}, upload ${(body.length / 1024).toFixed(0)} KB`);
if (dry) process.exit(0);

const base = process.env.FLOOD_URL?.replace(/\/+$/, "");
const token = process.env.ADMIN_SYNC_TOKEN;
if (!base || !token) fail("set FLOOD_URL and ADMIN_SYNC_TOKEN");
if (!/^https?:\/\//.test(base)) fail("FLOOD_URL must start with https://");

const up = await fetch(`${base}/api/admin/ingest-jps`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body, signal: AbortSignal.timeout(60_000) });
const out = await up.text();
console.log(`ingest-jps -> HTTP ${up.status}`, out.slice(0, 600));
if (!up.ok) process.exit(1);
