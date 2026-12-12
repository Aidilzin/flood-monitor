import type {
  ClusterRecord, ElevatedStation, EonetEventRecord, EonetSource, RainfallStationRecord, ReportRow, SnapshotMeta, StationRecord, WarningRecord,
} from "../../shared/types";
import { HISTORY_KEEP_MS, R2_KEYS, REPORT_RETAIN_MS } from "../../shared/constants";
import { fetchJpsAll, mergeThresholds } from "../adapters/jps";
import { dedupeWarnings, fetchWarnings, isActive, isDisplayableWarning, isRelevant, supersedeWarnings, warningCategory } from "../adapters/met-warnings";
import { fetchEonetEvents } from "../adapters/nasa-eonet";
import { buildClusters, type Place } from "./clustering";
import { computeRiseRate } from "./rise";
import {
  LATEST_CACHE, activeEonetJson, activeWarningsJson, clustersFeatureCollection, composeLatest, countStations,
  elevatedStations, putJson, rainfallStationsFeatureCollection, stationsFeatureCollection,
} from "./snapshot";

interface StoredMeta {
  jps_last_sync_utc: string | null;
  warnings_last_sync_utc: string | null;
  eonet_last_sync_utc?: string | null;
  counts: Omit<SnapshotMeta["counts"], "active_clusters">;
}
export interface Corroboration { generated: string; elevated: ElevatedStation[]; places: [number, number, string, string | null][] }

export interface SyncSummary {
  ok: boolean; jps: string; warnings: string; eonet: string;
  stations: number; rainfallStations: number; persisted: number; stationRowsWritten: number; historyRowsWritten: number;
  warningsStored: number; warningsDeactivated: number; eonetEvents: number; clusters: number; reportsPurged: number; ms: number; errors: string[];
}

const chunk = <T,>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const placeholders = (n: number) => Array(n).fill("?").join(",");

export function persistedFilter(raw: string): (state: string) => boolean {
  const v = raw.trim();
  if (v === "*") return () => true;
  const set = new Set(v.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
  return (state) => set.has(state);
}

async function getText(b: R2Bucket, key: string): Promise<string | null> {
  const o = await b.get(key);
  return o ? await o.text() : null;
}

const UPSERT_STATION = `INSERT INTO stations (station_id,name,district,state,lat,lng,geohash6,water_level,normal_level,alert_level,warning_level,danger_level,rainfall_1h,rainfall_status,trend,rise_rate_m_per_hr,status,health,health_reason,last_updated_utc,ingested_at_utc)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(station_id) DO UPDATE SET name=excluded.name,district=excluded.district,state=excluded.state,lat=excluded.lat,lng=excluded.lng,geohash6=excluded.geohash6,
water_level=excluded.water_level,normal_level=COALESCE(excluded.normal_level,normal_level),alert_level=COALESCE(excluded.alert_level,alert_level),
warning_level=COALESCE(excluded.warning_level,warning_level),danger_level=COALESCE(excluded.danger_level,danger_level),
rainfall_1h=excluded.rainfall_1h,rainfall_status=excluded.rainfall_status,trend=excluded.trend,rise_rate_m_per_hr=excluded.rise_rate_m_per_hr,
status=excluded.status,health=excluded.health,health_reason=excluded.health_reason,last_updated_utc=excluded.last_updated_utc,ingested_at_utc=excluded.ingested_at_utc`;

function stationBinds(s: StationRecord): (string | number | null)[] {
  return [s.station_id, s.name, s.district, s.state, s.lat, s.lng, s.geohash6, s.water_level, s.normal_level, s.alert_level,
    s.warning_level, s.danger_level, s.rainfall_1h, s.rainfall_status, s.trend, s.rise_rate_m_per_hr, s.status, s.health,
    s.health_reason, s.last_updated_utc, s.ingested_at_utc];
}

interface PrevRow {
  station_id: string; last_updated_utc: string | null; health: string; status: string; rise_rate_m_per_hr: number | null;
  normal_level: number | null; alert_level: number | null; warning_level: number | null; danger_level: number | null;
}

/** Step 2-3: write only stations whose reading, health or status actually changed. */
async function syncStations(env: Env, all: StationRecord[], nowMs: number, sum: SyncSummary): Promise<StationRecord[]> {
  const isPersisted = persistedFilter(String(env.PERSIST_STATES));
  const persisted = all.filter((s) => isPersisted(s.state));
  sum.persisted = persisted.length;
  if (!persisted.length) return all;

  const prevRows = (await env.DB.prepare(
    "SELECT station_id,last_updated_utc,health,status,rise_rate_m_per_hr,normal_level,alert_level,warning_level,danger_level FROM stations",
  ).all<PrevRow>()).results;
  const prev = new Map(prevRows.map((r) => [r.station_id, r]));

  const since = new Date(nowMs - 130 * 60_000).toISOString();
  const hist = (await env.DB.prepare(
    "SELECT station_id,water_level,recorded_at_utc FROM station_readings_history WHERE recorded_at_utc >= ? ORDER BY recorded_at_utc",
  ).bind(since).all<{ station_id: string; water_level: number; recorded_at_utc: string }>()).results;
  const histBy = new Map<string, { t: number; v: number }[]>();
  for (const h of hist) (histBy.get(h.station_id) ?? histBy.set(h.station_id, []).get(h.station_id)!).push({ t: Date.parse(h.recorded_at_utc), v: h.water_level });

  const stmts: D1PreparedStatement[] = [];
  const out = new Map<string, StationRecord>();
  for (const raw of persisted) {
    const p = prev.get(raw.station_id);
    let s = mergeThresholds(raw, p);
    const isNewReading = !p || p.last_updated_utc !== s.last_updated_utc;
    if (s.water_level !== null && s.last_updated_utc && s.health !== "FAULTY") {
      const pts = [...(histBy.get(s.station_id) ?? [])];
      if (isNewReading) pts.push({ t: Date.parse(s.last_updated_utc), v: s.water_level });
      s = { ...s, rise_rate_m_per_hr: isNewReading ? computeRiseRate(pts) : p?.rise_rate_m_per_hr ?? computeRiseRate(pts) };
    }
    out.set(s.station_id, s);
    const changed = isNewReading || p!.health !== s.health || p!.status !== s.status;
    if (changed) {
      stmts.push(env.DB.prepare(UPSERT_STATION).bind(...stationBinds(s)));
      sum.stationRowsWritten++;
      if (isNewReading && s.health !== "FAULTY" && s.water_level !== null && s.last_updated_utc) {
        stmts.push(env.DB.prepare("INSERT OR IGNORE INTO station_readings_history (station_id,water_level,recorded_at_utc) VALUES (?,?,?)")
          .bind(s.station_id, s.water_level, s.last_updated_utc));
        sum.historyRowsWritten++;
      }
    }
  }
  // Deleting nothing writes nothing, so this is free on quiet runs.
  stmts.push(env.DB.prepare("DELETE FROM station_readings_history WHERE recorded_at_utc < ?").bind(new Date(nowMs - HISTORY_KEEP_MS).toISOString()));
  for (const part of chunk(stmts, 60)) await env.DB.batch(part);
  return all.map((s) => out.get(s.station_id) ?? mergeThresholds(s, undefined));
}

/**
 * Idempotent: the fetched list is de-duplicated by id first, and the write is an upsert, so a feed that repeats a
 * warning (or a concurrent sync) can never abort the batch with a UNIQUE violation. Before this, one repeated MET
 * row failed the whole batch and no warning was stored at all. Only new ids, changed end times and rows coming back
 * from is_active=0 are written.
 *
 * Retirement (MET re-issues and cancels warnings; rows used to linger until valid_to):
 * - Supersession, on every successful fetch: an active row with the same heading and valid_from as a kept record
 *   but an older (or unknown) issued time is retired. Only the latest issue is current.
 * - Reconciliation, only when `opts.reconcile` (a clean, complete feed; see fetchWarnings): every active row whose id
 *   is not in the feed is retired. This also retires rows stored under the legacy id scheme.
 * Never on a failed fetch: the caller does not call this at all, and `fetched === null` writes nothing.
 */
export async function syncWarnings(
  env: Env, fetched: WarningRecord[] | null, nowIso: string, sum: SyncSummary, opts: { reconcile?: boolean } = {},
): Promise<void> {
  if (!fetched) return;
  const rel = supersedeWarnings(dedupeWarnings(fetched.filter(isDisplayableWarning)));
  const known = new Map((await env.DB.prepare("SELECT id, valid_to_utc, is_active FROM weather_warnings")
    .all<{ id: string; valid_to_utc: string | null; is_active: number }>()).results.map((r) => [r.id, r]));
  const stmts: D1PreparedStatement[] = rel.filter((w) => {
    const k = known.get(w.id);
    return !k || k.valid_to_utc !== w.valid_to_utc || k.is_active !== 1;
  }).map((w) =>
    env.DB.prepare(`INSERT INTO weather_warnings (id,heading_en,heading_bm,text_en,text_bm,instruction_en,instruction_bm,valid_from_utc,valid_to_utc,issued_at_utc,is_active,updated_at_utc) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)
       ON CONFLICT(id) DO UPDATE SET heading_en=excluded.heading_en,heading_bm=excluded.heading_bm,text_en=excluded.text_en,text_bm=excluded.text_bm,
       instruction_en=excluded.instruction_en,instruction_bm=excluded.instruction_bm,valid_from_utc=excluded.valid_from_utc,valid_to_utc=excluded.valid_to_utc,
       issued_at_utc=excluded.issued_at_utc,is_active=1,updated_at_utc=excluded.updated_at_utc`)
      .bind(w.id, w.heading_en, w.heading_bm, w.text_en, w.text_bm, w.instruction_en, w.instruction_bm, w.valid_from_utc, w.valid_to_utc, w.issued_at_utc, nowIso));
  sum.warningsStored = stmts.length;
  const retire: D1PreparedStatement[] = [];
  // Supersession: a matching UPDATE writes 0 rows on quiet runs. Mirrors supersedeWarnings (null issued = oldest).
  for (const w of rel) {
    if (!w.heading_en || !w.valid_from_utc || !w.issued_at_utc) continue;
    retire.push(env.DB.prepare(
      "UPDATE weather_warnings SET is_active=0, updated_at_utc=? WHERE is_active=1 AND upper(trim(heading_en))=? AND valid_from_utc=? AND (issued_at_utc IS NULL OR issued_at_utc < ?)",
    ).bind(nowIso, w.heading_en.trim().toUpperCase(), w.valid_from_utc, w.issued_at_utc));
  }
  if (opts.reconcile) {
    retire.push(env.DB.prepare("UPDATE weather_warnings SET is_active=0, updated_at_utc=? WHERE is_active=1 AND id NOT IN (SELECT value FROM json_each(?))")
      .bind(nowIso, JSON.stringify(rel.map((w) => w.id))));
  }
  const tail = [
    env.DB.prepare("UPDATE weather_warnings SET is_active=0, updated_at_utc=? WHERE is_active=1 AND valid_to_utc < ?").bind(nowIso, nowIso),
    env.DB.prepare("DELETE FROM weather_warnings WHERE valid_to_utc < ?").bind(new Date(Date.parse(nowIso) - 7 * 864e5).toISOString()),
  ];
  const results = await env.DB.batch([...stmts, ...retire, ...tail]);
  sum.warningsDeactivated = results.slice(stmts.length, stmts.length + retire.length).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
}

export async function activeWarningsFromDb(env: Env, nowIso: string): Promise<WarningRecord[]> {
  const rows = (await env.DB.prepare(
    "SELECT * FROM weather_warnings WHERE is_active = 1 AND valid_from_utc <= ? AND valid_to_utc >= ? ORDER BY issued_at_utc DESC",
  ).bind(nowIso, nowIso).all<Record<string, string | null>>()).results;
  // Rows stored under the previous id scheme (issued|title|valid_from) can coexist with their re-keyed twin until they
  // expire: collapse identical content, keeping the latest end time.
  const byContent = new Map<string, WarningRecord>();
  for (const r of rows) {
    const rec: WarningRecord = { ...(r as unknown as WarningRecord), title_en: r.heading_en ?? null };
    rec.category = warningCategory(rec);
    if (!isDisplayableWarning(rec) || !isActive(rec, Date.parse(nowIso))) continue;
    const key = `${rec.issued_at_utc ?? ""}|${rec.valid_from_utc ?? ""}|${rec.heading_en ?? ""}|${rec.text_en ?? ""}`;
    const prev = byContent.get(key);
    if (!prev || (rec.valid_to_utc ?? "") > (prev.valid_to_utc ?? "")) byContent.set(key, rec);
  }
  return [...byContent.values()];
}

/** Fail-open D1 persistence for NASA EONET v3 events (isolated so missing migration or upstream outage never breaks sync). */
async function syncEonetEvents(env: Env, fetched: EonetEventRecord[], nowIso: string): Promise<void> {
  const activeIds = new Set(fetched.map((e) => e.id));
  const stmts: D1PreparedStatement[] = [];
  for (const e of fetched) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO eonet_events (id,title,category,category_title,lat,lng,event_date_utc,magnitude_value,magnitude_unit,sources_json,link,is_active,updated_at_utc)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title,category=excluded.category,category_title=excluded.category_title,
         lat=excluded.lat,lng=excluded.lng,event_date_utc=excluded.event_date_utc,magnitude_value=excluded.magnitude_value,
         magnitude_unit=excluded.magnitude_unit,sources_json=excluded.sources_json,link=excluded.link,is_active=1,updated_at_utc=excluded.updated_at_utc`,
      ).bind(
        e.id, e.title, e.category, e.category_title, e.lat, e.lng, e.event_date_utc,
        e.magnitude_value, e.magnitude_unit, JSON.stringify(e.sources), e.link, nowIso,
      ),
    );
  }
  const existing = (await env.DB.prepare("SELECT id FROM eonet_events WHERE is_active = 1").all<{ id: string }>()).results;
  for (const row of existing) {
    if (!activeIds.has(row.id)) {
      stmts.push(env.DB.prepare("UPDATE eonet_events SET is_active=0, updated_at_utc=? WHERE id=?").bind(nowIso, row.id));
    }
  }
  stmts.push(env.DB.prepare("DELETE FROM eonet_events WHERE is_active=0 AND updated_at_utc < ?").bind(new Date(Date.parse(nowIso) - 14 * 864e5).toISOString()));
  for (const part of chunk(stmts, 50)) await env.DB.batch(part);
}

export async function activeEonetFromDb(env: Env): Promise<EonetEventRecord[]> {
  try {
    const rows = (await env.DB.prepare(
      "SELECT id,title,category,category_title,lat,lng,event_date_utc,magnitude_value,magnitude_unit,sources_json,link FROM eonet_events WHERE is_active = 1 ORDER BY event_date_utc DESC",
    ).all<{
      id: string; title: string; category: string; category_title: string | null;
      lat: number; lng: number; event_date_utc: string | null;
      magnitude_value: number | null; magnitude_unit: string | null; sources_json: string; link: string | null;
    }>()).results;
    return rows.map((r) => {
      let sources: EonetSource[] = [];
      try { sources = JSON.parse(r.sources_json) as EonetSource[]; } catch { sources = []; }
      return {
        id: r.id,
        title: r.title,
        category: r.category === "severeStorms" ? "severeStorms" : "floods",
        category_title: r.category_title,
        lat: r.lat,
        lng: r.lng,
        event_date_utc: r.event_date_utc,
        magnitude_value: r.magnitude_value,
        magnitude_unit: r.magnitude_unit,
        sources,
        link: r.link,
      };
    });
  } catch {
    // Fail open if migration 0003 has not been applied yet.
    return [];
  }
}

/** Expire reports (hidden at expires_at, purged with their photo after 7 days) and rewrite only changed clusters. */
export async function recomputeClusters(
  env: Env, nowIso: string, warnings: WarningRecord[], corr: Corroboration, sum?: SyncSummary,
): Promise<{ clusters: ClusterRecord[]; reports: ReportRow[] }> {
  const old = (await env.DB.prepare("SELECT id,media_r2_key FROM citizen_reports WHERE expires_at_utc < ?")
    .bind(new Date(Date.parse(nowIso) - REPORT_RETAIN_MS).toISOString()).all<{ id: string; media_r2_key: string | null }>()).results;
  if (old.length) {
    const keys = old.map((r) => r.media_r2_key).filter((k): k is string => !!k);
    if (keys.length) await env.BUCKET.delete(keys);
    for (const part of chunk(old, 50)) await env.DB.prepare(`DELETE FROM citizen_reports WHERE id IN (${placeholders(part.length)})`).bind(...part.map((r) => r.id)).run();
    if (sum) sum.reportsPurged = old.length;
  }
  const reports = (await env.DB.prepare("SELECT * FROM citizen_reports WHERE expires_at_utc > ?").bind(nowIso).all<ReportRow>()).results;
  const places: Place[] = corr.places.map(([lat, lng, state, district]) => ({ lat, lng, state, district }));
  // Only land rain/thunderstorm/flood warnings corroborate citizen flood reports (never marine/wind warnings).
  const landWarnings = warnings.filter(isRelevant);
  const clusters = buildClusters(reports, { warnings: landWarnings, elevated: corr.elevated, places }, nowIso);

  const existing = (await env.DB.prepare("SELECT * FROM incident_clusters").all<ClusterRecord>()).results;
  const exMap = new Map(existing.map((c) => [c.cluster_id, c]));
  const same = (a: ClusterRecord, b: ClusterRecord) => a.report_count === b.report_count && a.trust_tier === b.trust_tier &&
    a.max_depth === b.max_depth && a.corroboration_summary === b.corroboration_summary && a.center_lat === b.center_lat && a.center_lng === b.center_lng;
  const stmts: D1PreparedStatement[] = [];
  for (const c of clusters) {
    const e = exMap.get(c.cluster_id);
    if (e && same(e, c)) continue;
    stmts.push(env.DB.prepare("INSERT OR REPLACE INTO incident_clusters (cluster_id,geohash6,center_lat,center_lng,label,report_count,max_depth,trust_tier,corroboration_summary,updated_at_utc) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(c.cluster_id, c.geohash6, c.center_lat, c.center_lng, c.label, c.report_count, c.max_depth, c.trust_tier, c.corroboration_summary, c.updated_at_utc));
  }
  const live = new Set(clusters.map((c) => c.cluster_id));
  for (const e of existing) if (!live.has(e.cluster_id)) stmts.push(env.DB.prepare("DELETE FROM incident_clusters WHERE cluster_id=?").bind(e.cluster_id));
  for (const part of chunk(stmts, 60)) await env.DB.batch(part);
  return { clusters, reports };
}

/** Assemble latest.json from the pre-serialised station parts and the current clusters/warnings/EONET events. */
export async function publishLatest(
  env: Env,
  nowIso: string,
  meta: StoredMeta,
  stationsFc: string,
  warnings: WarningRecord[],
  clusters: ClusterRecord[],
  reports: ReportRow[],
  eonetEvents: EonetEventRecord[] = [],
  rainfallFc = '{"type":"FeatureCollection","features":[]}',
): Promise<void> {
  const full: SnapshotMeta = {
    generated_at_utc: nowIso,
    jps_last_sync_utc: meta.jps_last_sync_utc,
    warnings_last_sync_utc: meta.warnings_last_sync_utc,
    eonet_last_sync_utc: meta.eonet_last_sync_utc ?? null,
    counts: {
      ...meta.counts,
      active_clusters: clusters.length,
      eonet_events: eonetEvents.length,
    },
  };
  await putJson(
    env.BUCKET,
    R2_KEYS.latest,
    composeLatest(full, activeWarningsJson(warnings), stationsFc, clustersFeatureCollection(clusters, reports), activeEonetJson(eonetEvents), rainfallFc),
    LATEST_CACHE,
  );
}

/** Used after a citizen report: no JPS fetch, no station re-serialisation. */
export async function refreshSnapshotFromState(env: Env, nowMs = Date.now()): Promise<void> {
  const nowIso = new Date(nowMs).toISOString();
  const [fc, rfFc, metaTxt, corrTxt] = await Promise.all([
    getText(env.BUCKET, R2_KEYS.stationsFc),
    getText(env.BUCKET, R2_KEYS.rainfallFc),
    getText(env.BUCKET, R2_KEYS.stationsMeta),
    getText(env.BUCKET, R2_KEYS.corroboration),
  ]);
  if (!fc || !metaTxt || !corrTxt) return; // no cron has run yet; nothing to refresh
  const [warnings, eonetEvents] = await Promise.all([activeWarningsFromDb(env, nowIso), activeEonetFromDb(env)]);
  const corr = JSON.parse(corrTxt) as Corroboration;
  const { clusters, reports } = await recomputeClusters(env, nowIso, warnings, corr);
  await publishLatest(env, nowIso, JSON.parse(metaTxt) as StoredMeta, fc, warnings, clusters, reports, eonetEvents, rfFc ?? '{"type":"FeatureCollection","features":[]}');
}

export async function loadCorroboration(env: Env): Promise<Corroboration> {
  const t = await getText(env.BUCKET, R2_KEYS.corroboration);
  return t ? (JSON.parse(t) as Corroboration) : { generated: "", elevated: [], places: [] };
}

export interface SyncOptions {
  /** Already-classified stations from an external ingester: skips the JPS fetch and parse entirely. */
  jpsStations?: StationRecord[];
  /** Optional rainfall-only stations parsed from the same upload. */
  jpsRainfallStations?: RainfallStationRecord[];
}

export async function runSync(env: Env, nowMs = Date.now(), opts: SyncOptions = {}): Promise<SyncSummary> {
  const t0 = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sum: SyncSummary = {
    ok: true, jps: "skipped", warnings: "skipped", eonet: "skipped",
    stations: 0, rainfallStations: 0, persisted: 0, stationRowsWritten: 0,
    historyRowsWritten: 0, warningsStored: 0, warningsDeactivated: 0, eonetEvents: 0, clusters: 0, reportsPurged: 0, ms: 0, errors: [],
  };

  // 1. All upstreams concurrently; EONET is strictly fail-open and never blocks JPS or MET warnings.
  const external = String(env.JPS_MODE) === "external" && !opts.jpsStations;
  const jpsSource: Promise<{ stations: StationRecord[]; rainfallStations: RainfallStationRecord[] }> | null =
    opts.jpsStations
      ? Promise.resolve({ stations: opts.jpsStations, rainfallStations: opts.jpsRainfallStations ?? [] })
      : external
        ? null
        : fetchJpsAll(nowMs);
  const [jpsR, warnR, eonetR] = await Promise.allSettled([
    jpsSource ?? Promise.reject(new Error("__external__")),
    fetchWarnings(),
    fetchEonetEvents(),
  ]);
  const prevMetaTxt = await getText(env.BUCKET, R2_KEYS.stationsMeta);
  const prevMeta: StoredMeta = prevMetaTxt ? JSON.parse(prevMetaTxt) : { jps_last_sync_utc: null, warnings_last_sync_utc: null, eonet_last_sync_utc: null, counts: { live: 0, stale: 0, faulty: 0, alert: 0, warning: 0, danger: 0 } };
  const meta: StoredMeta = { ...prevMeta };

  let corr = await loadCorroboration(env);
  let stationsFc: string | null = null;
  let rainfallFc: string | null = null;

  if (jpsR.status === "fulfilled") {
    sum.jps = "ok";
    try {
      const stations = await syncStations(env, jpsR.value.stations, nowMs, sum);
      const rf = jpsR.value.rainfallStations;
      sum.stations = stations.length;
      sum.rainfallStations = rf.length;
      stationsFc = stationsFeatureCollection(stations);
      rainfallFc = rainfallStationsFeatureCollection(rf);
      meta.jps_last_sync_utc = nowIso;
      meta.counts = { ...countStations(stations), rainfall_stations: rf.length };
      corr = {
        generated: nowIso,
        elevated: elevatedStations(stations),
        places: stations.filter((s) => s.health !== "FAULTY").map((s) => [s.lat, s.lng, s.state, s.district]),
      };
    } catch (e) { sum.ok = false; sum.jps = "db-error"; sum.errors.push(`stations: ${(e as Error).message}`); }
  } else if (external) { sum.jps = "external"; }
  else { sum.ok = false; sum.jps = "failed"; sum.errors.push(`jps: ${(jpsR.reason as Error).message}`); }

  if (warnR.status === "fulfilled") {
    try { await syncWarnings(env, warnR.value.records, nowIso, sum, { reconcile: warnR.value.complete }); sum.warnings = "ok"; meta.warnings_last_sync_utc = nowIso; }
    catch (e) { sum.ok = false; sum.warnings = "db-error"; sum.errors.push(`warnings: ${(e as Error).message}`); }
  } else { sum.ok = false; sum.warnings = "failed"; sum.errors.push(`warnings: ${(warnR.reason as Error).message}`); }

  // NASA EONET v3: strictly fail-open (never sets sum.ok = false on timeout/error/missing table).
  let liveEonet: EonetEventRecord[] | null = null;
  if (eonetR.status === "fulfilled") {
    liveEonet = eonetR.value;
    sum.eonet = "ok";
    meta.eonet_last_sync_utc = nowIso;
    try {
      await syncEonetEvents(env, eonetR.value, nowIso);
    } catch (e) {
      sum.eonet = "memory-only";
      sum.errors.push(`eonet-db: ${(e as Error).message}`);
    }
  } else {
    sum.eonet = "failed";
    sum.errors.push(`eonet: ${(eonetR.reason as Error).message}`);
  }

  // 4-6. Clusters, then the single R2 bundle (stale station data is reused if JPS failed).
  const warnings = await activeWarningsFromDb(env, nowIso);
  const eonetEvents = liveEonet ?? (await activeEonetFromDb(env));
  sum.eonetEvents = eonetEvents.length;
  const { clusters, reports } = await recomputeClusters(env, nowIso, warnings, corr, sum);
  sum.clusters = clusters.length;
  if (stationsFc) {
    const writes = [
      putJson(env.BUCKET, R2_KEYS.stationsFc, stationsFc, "private, max-age=0"),
      putJson(env.BUCKET, R2_KEYS.corroboration, JSON.stringify(corr), "private, max-age=0"),
    ];
    if (rainfallFc) writes.push(putJson(env.BUCKET, R2_KEYS.rainfallFc, rainfallFc, "private, max-age=0"));
    await Promise.all(writes);
  }
  await putJson(env.BUCKET, R2_KEYS.stationsMeta, JSON.stringify(meta), "private, max-age=0");
  const fc = stationsFc ?? (await getText(env.BUCKET, R2_KEYS.stationsFc));
  const rfOut = rainfallFc ?? (await getText(env.BUCKET, R2_KEYS.rainfallFc)) ?? '{"type":"FeatureCollection","features":[]}';
  if (fc) await publishLatest(env, nowIso, meta, fc, warnings, clusters, reports, eonetEvents, rfOut);
  else sum.errors.push("no station snapshot available yet; latest.json not written");
  sum.ms = Date.now() - t0;
  return sum;
}
