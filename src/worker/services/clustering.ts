import type {
  ClusterRecord, DepthLevel, ElevatedStation, ReportRow, TrustTier, WarningRecord,
} from "../../shared/types";
import { CONFIRM_WINDOW_MS, DEPTH_ORDER, NEARBY_STATION_KM } from "../../shared/constants";
import { geohashCenter, haversineKm } from "../../shared/geo";
import { warningMentions } from "../adapters/met-warnings";

export interface Place { lat: number; lng: number; state: string; district: string | null }
export interface Corroboration {
  weather: boolean;
  station: boolean;
  weatherTitle: string | null;
  stationName: string | null;
  stationStatus: string | null;
}

/** Nearest gauge gives a report its state/district without any geocoding service. */
export function nearestPlace(lat: number, lng: number, places: Place[], maxKm = 30): Place | null {
  let best: Place | null = null, bestKm = maxKm;
  for (const p of places) {
    const km = haversineKm(lat, lng, p.lat, p.lng);
    if (km <= bestKm) { best = p; bestKm = km; }
  }
  return best;
}

/**
 * A point is corroborated by (a) an active rain/thunderstorm warning naming its state or district, or
 * (b) a LIVE gauge within 10 km at ALERT/WARNING/DANGER. `warnings` must already be active + relevant.
 */
export function corroborate(
  pt: { lat: number; lng: number; state: string | null; district: string | null },
  warnings: WarningRecord[],
  elevated: ElevatedStation[],
): Corroboration {
  const w = warnings.find((x) => warningMentions(x, pt.state, pt.district));
  let near: ElevatedStation | null = null, nearKm = NEARBY_STATION_KM;
  for (const s of elevated) {
    const km = haversineKm(pt.lat, pt.lng, s.lat, s.lng);
    if (km <= nearKm) { near = s; nearKm = km; }
  }
  return {
    weather: !!w, station: !!near,
    weatherTitle: w?.title_en ?? null, stationName: near?.name ?? null, stationStatus: near?.status ?? null,
  };
}

/** True when two reports fall inside one 45-minute window (sliding window over sorted times). */
export function hasTwoWithinWindow(times: string[], windowMs = CONFIRM_WINDOW_MS): boolean {
  const t = times.map((x) => Date.parse(x)).filter(Number.isFinite).sort((a, b) => a - b);
  for (let i = 1; i < t.length; i++) if (t[i]! - t[i - 1]! <= windowMs) return true;
  return false;
}

/**
 * UNVERIFIED: no corroboration.
 * LIKELY: corroborated by an active warning or a nearby elevated gauge.
 * CONFIRMED: corroborated AND >= 2 independent reports in the same geohash6 cell within 45 min.
 * (Independence is enforced at intake: one client may report a cell once per window, and a duplicate
 * photo is rejected.)
 */
export function trustTier(corroborated: boolean, reportTimes: string[]): TrustTier {
  if (!corroborated) return "UNVERIFIED";
  return hasTwoWithinWindow(reportTimes) ? "CONFIRMED" : "LIKELY";
}

export function summarize(c: Corroboration, tier: TrustTier): string {
  const parts: string[] = [];
  if (c.weather) parts.push(`active MET warning (${c.weatherTitle ?? "weather"})`);
  if (c.station) parts.push(`JPS gauge ${c.stationName} at ${c.stationStatus} within ${NEARBY_STATION_KM} km`);
  if (!parts.length) return "Awaiting corroboration: no active MET warning or elevated gauge nearby";
  return `Corroborated by ${parts.join(" and ")}${tier === "CONFIRMED" ? "; multiple independent reports" : ""}`;
}

export function maxDepth(depths: DepthLevel[]): DepthLevel {
  return depths.reduce((a, b) => (DEPTH_ORDER.indexOf(b) > DEPTH_ORDER.indexOf(a) ? b : a), depths[0] ?? "ankle");
}

/** One cluster per geohash6 cell that holds >= 1 live (unexpired) report. */
export function buildClusters(
  reports: ReportRow[],
  ctx: { warnings: WarningRecord[]; elevated: ElevatedStation[]; places: Place[] },
  nowIso: string,
): ClusterRecord[] {
  const byCell = new Map<string, ReportRow[]>();
  for (const r of reports) {
    if (r.expires_at_utc <= nowIso) continue;
    (byCell.get(r.geohash6) ?? byCell.set(r.geohash6, []).get(r.geohash6)!).push(r);
  }
  const out: ClusterRecord[] = [];
  for (const [cell, rs] of byCell) {
    const c = geohashCenter(cell);
    const lat = rs.reduce((a, r) => a + r.lat, 0) / rs.length;
    const lng = rs.reduce((a, r) => a + r.lng, 0) / rs.length;
    const place = nearestPlace(lat, lng, ctx.places);
    const corr = corroborate({ lat, lng, state: place?.state ?? null, district: place?.district ?? null }, ctx.warnings, ctx.elevated);
    // Flags stored at intake still count: the warning may have ended while the pin is still live.
    const stored = { weather: rs.some((r) => r.corroborated_by_weather === 1), station: rs.some((r) => r.corroborated_by_station === 1) };
    const merged: Corroboration = { ...corr, weather: corr.weather || stored.weather, station: corr.station || stored.station };
    const tier = trustTier(merged.weather || merged.station, rs.map((r) => r.created_at_utc));
    out.push({
      cluster_id: cell,
      geohash6: cell,
      center_lat: Math.round(lat * 1e5) / 1e5 || c.lat,
      center_lng: Math.round(lng * 1e5) / 1e5 || c.lng,
      label: rs.find((r) => r.location_label)?.location_label ?? (place ? [place.district, place.state].filter(Boolean).join(", ") : null),
      report_count: rs.length,
      max_depth: maxDepth(rs.map((r) => r.depth_level)),
      trust_tier: tier,
      corroboration_summary: summarize(merged, tier),
      updated_at_utc: nowIso,
    });
  }
  return out.sort((a, b) => a.cluster_id.localeCompare(b.cluster_id));
}
