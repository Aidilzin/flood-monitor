/**
 * JPS Public InfoBanjir adapter. Probed live 2026-12-04.
 *
 * URL (found in the JS of https://publicinfobanjir.water.gov.my/, `$.getJSON(...)`):
 *   https://publicinfobanjir.water.gov.my/wp-content/themes/enlighten/data/latestreadingstrendabc.json
 * ~1.3 MB, 2,720 rows, refreshed by JPS about every 15 min. A bare GET works; we still send a
 * browser User-Agent. No CORS headers, so it must be fetched server-side. A sibling file,
 * `.../latestreadingstrend.json` (used by /full/), has descriptive key names but identical data.
 *
 * Keys (cryptic a..nn). PROVEN by the site's own popup labels in the page JS:
 *   a id, b name, c lat, d lng, e district, f state, h main basin, g sub basin,
 *   i type "RF" | "WL" | "RF,WL" | "",
 *   m water level (m), q water-level time, u rain last 1 h (mm), v rain 3 h, w rain today,
 *   y rain time.
 * PROVEN by the descriptive twin file: n = wl_severity_level (Normal/Alert/Warning/Danger/Error/""),
 *   o = `level`, p = `wl_diff`, s = `trend` (Rising/Receding/No Change), x = rf_severity_level.
 * INFERRED: for p = m - o, `o` is the threshold of the band the station is currently in
 *   (Alert row: m 33.03, o 33, p 0.03). JPS publishes NO per-station Normal/Alert/Warning/Danger
 *   table, so only one threshold is known per observation; sync.ts accumulates the rest over time.
 * Sentinels: "-9999" and "" (and "NA") mean "no data". Times are "dd/MM/yyyy HH:mm", MYT (UTC+8).
 * Gotchas seen live: state "WILAYAH PERSEKUTUAN KUALA LUMPUR " has a trailing space; a row can say
 * "Danger" with m = -9999 and a timestamp from 2025 (the classifier must NOT trust JPS's status).
 */
import { z } from "zod";
import type { StationRecord, StationStatus, Trend } from "../../shared/types";
import { geohashEncode } from "../../shared/geo";
import { jpsTimeToUtcIso } from "../../shared/time";
import {
  MAX_WATER_LEVEL_M, MIN_BELOW_DATUM_M, MY_BOUNDS, STALE_AFTER_MS, normalizeState,
} from "../../shared/constants";

export const JPS_URL =
  "https://publicinfobanjir.water.gov.my/wp-content/themes/enlighten/data/latestreadingstrendabc.json";
export const JPS_UA = "Mozilla/5.0 (compatible; MalaysiaFloodMonitor/0.1; +https://example.invalid)";

/** Shape probe only: validating all ~110k fields with zod would burn the CPU budget. */
const rowProbe = z.object({
  a: z.string(), b: z.string(), c: z.string(), d: z.string(), f: z.string(), i: z.string(),
  m: z.string(), n: z.string(), q: z.string(),
});

export type JpsRow = Record<string, string | undefined>;

export function num(s: string | undefined | null): number | null {
  if (s == null) return null;
  const t = s.trim();
  if (t === "" || t === "NA" || t === "-9999" || t === "-9999.0") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const STATUS_MAP: Record<string, StationStatus> = {
  Normal: "NORMAL", Alert: "ALERT", Warning: "WARNING", Danger: "DANGER",
};
const TREND_MAP: Record<string, Trend> = { Rising: "RISING", Receding: "FALLING", "No Change": "STEADY" };

export function hasWaterLevel(r: JpsRow): boolean {
  const i = r.i;
  return i === "WL" || i === "RF,WL" || (!!i && i.includes("WL"));
}

/** Per-payload memo: ~1,300 rows share a handful of timestamps and ~16 state names. */
export interface ParseCache { times: Map<string, { iso: string | null; ms: number }>; states: Map<string, string> }
export const newParseCache = (): ParseCache => ({ times: new Map(), states: new Map() });

/** Classify one JPS row. Returns null for rows that are not water-level gauges. */
export function parseJpsRow(r: JpsRow, nowMs: number, ingestedAt: string, cache: ParseCache = newParseCache()): StationRecord | null {
  if (!hasWaterLevel(r) || !r.a) return null;

  const lat = Number(r.c), lng = Number(r.d);
  const coordsOk = Number.isFinite(lat) && Number.isFinite(lng) &&
    lat >= MY_BOUNDS.latMin && lat <= MY_BOUNDS.latMax && lng >= MY_BOUNDS.lngMin && lng <= MY_BOUNDS.lngMax;

  const rawStatus = (r.n ?? "").trim();
  const jpsStatus = STATUS_MAP[rawStatus] ?? "UNKNOWN";
  const level = num(r.m);
  const o = num(r.o);
  const qs = r.q ?? "";
  let tm = cache.times.get(qs);
  if (!tm) { const iso = jpsTimeToUtcIso(qs); tm = { iso, ms: iso ? Date.parse(iso) : NaN }; cache.times.set(qs, tm); }
  const updated = tm.iso;
  const updatedMs = tm.ms;

  let health = "LIVE" as StationRecord["health"];
  let reason: string | null = null;
  const faulty = (why: string) => { health = "FAULTY" as StationRecord["health"]; reason = why; };

  if (!coordsOk) faulty("invalid or out-of-Malaysia coordinates");
  else if (rawStatus === "Error") faulty("JPS flags the sensor as Error");
  else if (level === null) faulty("no valid water level (empty or -9999)");
  else if (level > MAX_WATER_LEVEL_M) faulty(`implausible water level ${level} m`);
  else if (level < MIN_BELOW_DATUM_M) faulty(`implausible negative water level ${level} m`);
  else if (updated === null) faulty("missing or unparseable timestamp");
  else if (updatedMs > nowMs + 10 * 60_000) faulty("timestamp is in the future");
  else if (jpsStatus === "DANGER" || jpsStatus === "WARNING" || jpsStatus === "ALERT") {
    // An elevated band must carry a sane threshold the level actually reached; otherwise it is a
    // permanent false alarm (e.g. danger threshold 0, or status contradicting the numbers).
    if (o === null || o <= 0) faulty(`JPS reports ${rawStatus} but threshold is ${o ?? "missing"}`);
    else if (level < o - 0.005) faulty(`JPS reports ${rawStatus} but level ${level} m is below its threshold ${o} m`);
  }

  if ((health as string) === "LIVE" && updated && nowMs - updatedMs > STALE_AFTER_MS) {
    health = "STALE";
    reason = `last reading ${Math.round((nowMs - updatedMs) / 60_000)} min ago`;
  }
  if ((health as string) === "LIVE" && level !== null && level < 0) {
    reason = "negative level: assumed below-datum gauge";
  }

  const usable = (health as string) !== "FAULTY";
  // Never publish a status from a gauge we do not trust: a faulty "Danger" must not alarm anyone.
  const status: StationStatus = usable ? jpsStatus : "UNKNOWN";
  if (!usable && jpsStatus !== "UNKNOWN" && reason) reason += ` (JPS said ${rawStatus})`;

  const thresholdOk = usable && o !== null && o > 0;
  return {
    station_id: r.a.trim(),
    name: (r.b ?? "").trim() || r.a.trim(),
    district: (r.e ?? "").trim() || null,
    state: cachedState(cache, r.f ?? ""),
    lat: coordsOk ? lat : 0,
    lng: coordsOk ? lng : 0,
    geohash6: coordsOk ? geohashEncode(lat, lng, 6) : "000000",
    water_level: level,
    normal_level: thresholdOk && status === "NORMAL" ? o : null,
    alert_level: thresholdOk && status === "ALERT" ? o : null,
    warning_level: thresholdOk && status === "WARNING" ? o : null,
    danger_level: thresholdOk && status === "DANGER" ? o : null,
    rainfall_1h: num(r.u),
    rainfall_status: (r.x ?? "").trim() && !/^error$/i.test(r.x!.trim()) ? r.x!.trim() : null,
    trend: TREND_MAP[(r.s ?? "").trim()] ?? null,
    rise_rate_m_per_hr: null,
    status,
    health,
    health_reason: reason,
    last_updated_utc: updated,
    ingested_at_utc: ingestedAt,
  };
}

function cachedState(cache: ParseCache, raw: string): string {
  let v = cache.states.get(raw);
  if (v === undefined) { v = normalizeState(raw); cache.states.set(raw, v); }
  return v;
}

export class JpsSchemaError extends Error {}

/** Keys the classifier reads. An external ingester may drop every other key before uploading. */
export const TRIM_KEYS = ["a", "b", "c", "d", "e", "f", "i", "m", "n", "o", "q", "s", "u", "x"] as const;

/** Classify rows (full or trimmed). Single pass: rain-only rows are skipped first and conversions are memoised. */
export function parseJpsRows(list: JpsRow[], nowMs: number): StationRecord[] {
  const ingestedAt = new Date(nowMs).toISOString();
  const out: StationRecord[] = [];
  const seen = new Set<string>();
  const cache = newParseCache();
  for (let k = 0; k < list.length; k++) {
    const r = list[k]!;
    if (!hasWaterLevel(r)) continue;
    const s = parseJpsRow(r, nowMs, ingestedAt, cache);
    if (s && !seen.has(s.station_id)) { seen.add(s.station_id); out.push(s); }
  }
  return out;
}

/** Cheap structural check for rows uploaded by an external ingester (no per-row zod: CPU budget). */
export function validateTrimmedRows(v: unknown): JpsRow[] {
  if (!Array.isArray(v) || v.length < 100 || v.length > 4000) throw new JpsSchemaError("expected an array of 100-4000 station rows");
  const probe = z.array(rowProbe).safeParse(v.slice(0, 5));
  if (!probe.success) throw new JpsSchemaError(`row shape invalid: ${probe.error.issues[0]?.path.join(".")}`);
  for (let i = 0; i < v.length; i++) {
    const r = v[i] as Record<string, unknown> | null;
    if (r === null || typeof r !== "object") throw new JpsSchemaError(`row ${i} is not an object`);
    for (const k of TRIM_KEYS) {
      const x = r[k];
      if (x !== undefined && (typeof x !== "string" || x.length > 160)) throw new JpsSchemaError(`row ${i}: key ${k} must be a short string`);
    }
  }
  return v as JpsRow[];
}

/** Parse a rainfall-only (RF) JPS row into a compact rainfall station record. */
export function parseJpsRainfallRow(r: JpsRow, nowMs: number, cache: ParseCache = newParseCache()): import("../../shared/types").RainfallStationRecord | null {
  if (hasWaterLevel(r) || !r.a) return null;
  const type = (r.i ?? "").trim();
  if (!type.includes("RF")) return null;
  const lat = Number(r.c), lng = Number(r.d);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < MY_BOUNDS.latMin || lat > MY_BOUNDS.latMax || lng < MY_BOUNDS.lngMin || lng > MY_BOUNDS.lngMax) return null;
  const rain1h = num(r.u);
  const rainStatus = (r.x ?? "").trim();
  if (rain1h === null || rain1h < 0 || /^error$/i.test(rainStatus)) return null;
  const qs = r.y ?? r.q ?? "";
  let tm = cache.times.get(qs);
  if (!tm) { const iso = jpsTimeToUtcIso(qs); tm = { iso, ms: iso ? Date.parse(iso) : NaN }; cache.times.set(qs, tm); }
  if (!tm.iso || nowMs - tm.ms > STALE_AFTER_MS) return null;
  return {
    station_id: r.a.trim(),
    name: (r.b ?? "").trim() || r.a.trim(),
    district: (r.e ?? "").trim() || null,
    state: cachedState(cache, r.f ?? ""),
    lat,
    lng,
    rainfall_1h: rain1h,
    rainfall_status: rainStatus || null,
    last_updated_utc: tm.iso,
  };
}

/** Extract valid live rainfall-only stations from a JPS payload. */
export function parseJpsRainfallRows(list: JpsRow[], nowMs: number): import("../../shared/types").RainfallStationRecord[] {
  const out: import("../../shared/types").RainfallStationRecord[] = [];
  const seen = new Set<string>();
  const cache = newParseCache();
  for (let k = 0; k < list.length; k++) {
    const r = list[k]!;
    if (hasWaterLevel(r)) continue;
    const s = parseJpsRainfallRow(r, nowMs, cache);
    if (s && !seen.has(s.station_id)) { seen.add(s.station_id); out.push(s); }
  }
  return out;
}

/** Parse the raw payload text. Throws JpsSchemaError if the upstream shape changed. */
export function parseJpsPayload(text: string, nowMs: number): StationRecord[] {
  let rows: unknown;
  try { rows = JSON.parse(text); } catch { throw new JpsSchemaError("JPS payload is not valid JSON"); }
  if (!Array.isArray(rows) || rows.length < 100) throw new JpsSchemaError("JPS payload is not a plausible station array");
  const probe = z.array(rowProbe).safeParse(rows.slice(0, 5));
  if (!probe.success) throw new JpsSchemaError(`JPS row shape changed: ${probe.error.issues[0]?.path.join(".")}`);
  return parseJpsRows(rows as JpsRow[], nowMs);
}

export async function fetchJps(nowMs: number, fetchImpl: typeof fetch = fetch): Promise<StationRecord[]> {
  const res = await fetchImpl(JPS_URL, {
    headers: { "user-agent": JPS_UA, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`JPS HTTP ${res.status}`);
  return parseJpsPayload(await res.text(), nowMs);
}

export async function fetchJpsAll(
  nowMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<{ stations: StationRecord[]; rainfallStations: import("../../shared/types").RainfallStationRecord[] }> {
  const res = await fetchImpl(JPS_URL, {
    headers: { "user-agent": JPS_UA, accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`JPS HTTP ${res.status}`);
  const text = await res.text();
  let rows: unknown;
  try { rows = JSON.parse(text); } catch { throw new JpsSchemaError("JPS payload is not valid JSON"); }
  if (!Array.isArray(rows) || rows.length < 100) throw new JpsSchemaError("JPS payload is not a plausible station array");
  const probe = z.array(rowProbe).safeParse(rows.slice(0, 5));
  if (!probe.success) throw new JpsSchemaError(`JPS row shape changed: ${probe.error.issues[0]?.path.join(".")}`);
  const list = rows as JpsRow[];
  return {
    stations: parseJpsRows(list, nowMs),
    rainfallStations: parseJpsRainfallRows(list, nowMs),
  };
}

/**
 * Merge thresholds seen earlier (from D1) with this observation, then re-check ordering.
 * JPS shows one threshold per observation, so the table fills in as bands change.
 */
export function mergeThresholds(
  s: StationRecord,
  prev: Pick<StationRecord, "normal_level" | "alert_level" | "warning_level" | "danger_level"> | undefined,
): StationRecord {
  const m = {
    normal_level: s.normal_level ?? prev?.normal_level ?? null,
    alert_level: s.alert_level ?? prev?.alert_level ?? null,
    warning_level: s.warning_level ?? prev?.warning_level ?? null,
    danger_level: s.danger_level ?? prev?.danger_level ?? null,
  };
  const chain = [m.normal_level, m.alert_level, m.warning_level, m.danger_level].filter((v): v is number => v !== null);
  const ordered = chain.every((v, i) => i === 0 || v >= chain[i - 1]!);
  if (!ordered && s.health !== "FAULTY") {
    return { ...s, ...m, status: "UNKNOWN", health: "FAULTY", health_reason: "thresholds not ordered normal <= alert <= warning <= danger" };
  }
  return { ...s, ...m };
}
