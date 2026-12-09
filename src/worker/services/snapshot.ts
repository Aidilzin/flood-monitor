import type {
  ClusterRecord, ElevatedStation, EonetEventRecord, RainfallStationRecord, ReportRow, SnapshotMeta, StationRecord, WarningRecord,
} from "../../shared/types";
import { R2_KEYS } from "../../shared/constants";
import { warningCategory } from "../adapters/met-warnings";
import { estMinutesToDanger } from "./rise";

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
/** Drop null/undefined keys: ~1,300 stations x ~12 null fields is most of the payload otherwise. */
const compact = <T extends Record<string, unknown>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;

export function stationsFeatureCollection(stations: StationRecord[]): string {
  const features = stations.map((s) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [r5(s.lng), r5(s.lat)] },
    properties: compact({
      id: s.station_id, name: s.name, district: s.district, state: s.state,
      status: s.status, health: s.health, reason: s.health_reason,
      level: s.water_level, normal: s.normal_level, alert: s.alert_level, warning: s.warning_level, danger: s.danger_level,
      rain1h: s.rainfall_1h, rainStatus: s.rainfall_status, trend: s.trend,
      rise: s.rise_rate_m_per_hr, etaMin: estMinutesToDanger(s.water_level, s.danger_level, s.rise_rate_m_per_hr),
      updated: s.last_updated_utc,
    }),
  }));
  return JSON.stringify({ type: "FeatureCollection", features });
}

export function rainfallStationsFeatureCollection(stations: RainfallStationRecord[]): string {
  const features = stations.map((s) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [r5(s.lng), r5(s.lat)] },
    properties: compact({
      id: s.station_id,
      name: s.name,
      district: s.district,
      state: s.state,
      rain1h: s.rainfall_1h,
      rainStatus: s.rainfall_status,
      updated: s.last_updated_utc,
    }),
  }));
  return JSON.stringify({ type: "FeatureCollection", features });
}

export function countStations(stations: StationRecord[]): Omit<SnapshotMeta["counts"], "active_clusters"> {
  const c = { live: 0, stale: 0, faulty: 0, alert: 0, warning: 0, danger: 0 };
  for (const s of stations) {
    if (s.health === "LIVE") {
      c.live++;
      if (s.status === "ALERT") c.alert++;
      else if (s.status === "WARNING") c.warning++;
      else if (s.status === "DANGER") c.danger++;
    } else if (s.health === "STALE") c.stale++;
    else c.faulty++;
  }
  return c;
}

/** Only LIVE gauges at ALERT or above may corroborate a report. */
export function elevatedStations(stations: StationRecord[]): ElevatedStation[] {
  const out: ElevatedStation[] = [];
  for (const s of stations) {
    if (s.health === "LIVE" && (s.status === "ALERT" || s.status === "WARNING" || s.status === "DANGER")) {
      out.push({ id: s.station_id, name: s.name, lat: r5(s.lat), lng: r5(s.lng), status: s.status });
    }
  }
  return out;
}

export function clustersFeatureCollection(clusters: ClusterRecord[], reports: ReportRow[]): string {
  const features = clusters.map((c) => {
    const rs = reports
      .filter((r) => r.geohash6 === c.geohash6)
      .sort((a, b) => b.created_at_utc.localeCompare(a.created_at_utc))
      .slice(0, 4)
      .map((r) => ({ depth: r.depth_level, created: r.created_at_utc, note: r.description, media: r.media_r2_key ? `/api/media/${r.media_r2_key}` : null }));
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [c.center_lng, c.center_lat] },
      properties: {
        id: c.cluster_id, label: c.label, count: c.report_count, maxDepth: c.max_depth,
        tier: c.trust_tier, summary: c.corroboration_summary, updated: c.updated_at_utc, reports: rs,
      },
    };
  });
  return JSON.stringify({ type: "FeatureCollection", features });
}

export function activeWarningsJson(ws: WarningRecord[]): string {
  return JSON.stringify(ws.map((w) => ({
    id: w.id, title: w.title_en, headingEn: w.heading_en, headingBm: w.heading_bm,
    textEn: w.text_en, textBm: w.text_bm, instructionEn: w.instruction_en, instructionBm: w.instruction_bm,
    validFrom: w.valid_from_utc, validTo: w.valid_to_utc, issued: w.issued_at_utc,
    category: w.category ?? warningCategory(w),
  })));
}

export function activeEonetJson(events: EonetEventRecord[]): string {
  return JSON.stringify(events.map((e) => ({
    id: e.id,
    title: e.title,
    category: e.category,
    categoryTitle: e.category_title,
    lat: r5(e.lat),
    lng: r5(e.lng),
    eventDate: e.event_date_utc,
    magnitudeValue: e.magnitude_value,
    magnitudeUnit: e.magnitude_unit,
    sources: e.sources,
    link: e.link,
  })));
}

/** Concatenate pre-serialised parts so a report-triggered refresh never re-stringifies 1,300 stations. */
export function composeLatest(
  meta: SnapshotMeta,
  warningsJson: string,
  stationsFc: string,
  clustersFc: string,
  eonetJson = "[]",
  rainfallFc = '{"type":"FeatureCollection","features":[]}',
): string {
  return `{"meta":${JSON.stringify(meta)},"warnings":${warningsJson},"eonetEvents":${eonetJson},"stations":${stationsFc},"rainfallStations":${rainfallFc},"clusters":${clustersFc}}`;
}

export async function putJson(bucket: R2Bucket, key: string, body: string, cache: string): Promise<void> {
  await bucket.put(key, body, { httpMetadata: { contentType: "application/json", cacheControl: cache } });
}

export const LATEST_CACHE = "public, max-age=60, stale-while-revalidate=240";
export { R2_KEYS };
