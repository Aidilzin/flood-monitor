import type { Lang } from "./i18n";
import type { Feature, StationProps } from "./types";

export type StationFeature = Feature<StationProps>;

/** Zones as Malaysians usually group the states. Values are the upper-case `state` names JPS uses in the snapshot. */
export const ZONES = {
  north: ["PERLIS", "KEDAH", "PULAU PINANG", "PERAK"],
  central: ["SELANGOR", "KUALA LUMPUR", "PUTRAJAYA", "NEGERI SEMBILAN"],
  south: ["MELAKA", "JOHOR"],
  east: ["KELANTAN", "TERENGGANU", "PAHANG"],
  sabah: ["SABAH", "LABUAN"],
  sarawak: ["SARAWAK"],
} as const;
export type ZoneId = keyof typeof ZONES;
export const ZONE_IDS = Object.keys(ZONES) as ZoneId[];
export const ZONE_LABEL: Record<ZoneId, Record<Lang, string>> = {
  north: { en: "North", bm: "Utara" }, central: { en: "Central", bm: "Tengah" }, south: { en: "South", bm: "Selatan" },
  east: { en: "East Coast", bm: "Pantai Timur" }, sabah: { en: "Sabah", bm: "Sabah" }, sarawak: { en: "Sarawak", bm: "Sarawak" },
};

const STATE_SPECIAL: Record<string, Record<Lang, string>> = {
  "PULAU PINANG": { en: "Penang", bm: "Pulau Pinang" },
  "KUALA LUMPUR": { en: "Kuala Lumpur", bm: "Kuala Lumpur" },
  LABUAN: { en: "Labuan", bm: "Labuan" },
};
export function stateLabel(state: string, lang: Lang): string {
  return STATE_SPECIAL[state]?.[lang] ?? state.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export type Area = { kind: "all" } | { kind: "zone"; id: ZoneId } | { kind: "state"; state: string };
export const ALL: Area = { kind: "all" };
export const areaKey = (a: Area) => (a.kind === "all" ? "all" : a.kind === "zone" ? `zone:${a.id}` : `state:${a.state}`);
export function areaLabel(a: Area, lang: Lang): string {
  return a.kind === "all" ? (lang === "bm" ? "Seluruh Malaysia" : "All Malaysia") : a.kind === "zone" ? ZONE_LABEL[a.id][lang] : stateLabel(a.state, lang);
}
/** The zone a state belongs to (for grouping the state list). */
export const zoneOf = (state: string): ZoneId | undefined => ZONE_IDS.find((z) => (ZONES[z] as readonly string[]).includes(state));

export function inArea(f: StationFeature, a: Area): boolean {
  if (a.kind === "all") return true;
  const st = (f.properties.state ?? "").toUpperCase();
  return a.kind === "state" ? st === a.state : (ZONES[a.id] as readonly string[]).includes(st);
}

/** Parse the stored choice; anything unknown (including the old `region` keys) falls back to all of Malaysia. */
export function readArea(raw: string | null): Area {
  try {
    const a = JSON.parse(raw ?? "") as Area;
    if (a?.kind === "all") return ALL;
    if (a?.kind === "zone" && ZONE_IDS.includes(a.id)) return a;
    if (a?.kind === "state" && typeof a.state === "string" && zoneOf(a.state)) return a;
  } catch { /* old format or empty */ }
  return ALL;
}

/** West, south, east, north. Whole of Malaysia, used before data arrives and for "All". */
export const MALAYSIA_BBOX: [number, number, number, number] = [99.6, 0.85, 119.3, 7.4];
/** Peninsular Malaysia (Perlis to Johor, Penang to the east coast). */
export const PENINSULA_BBOX: [number, number, number, number] = [99.6, 1.25, 104.5, 6.75];
/**
 * "All Malaysia" camera box. Malaysia is ~3x wider than tall, so on a narrow viewport fitting all of it
 * leaves the Peninsula (where most gauges and people are) squeezed into the left ~80 px over a view of
 * China and the sea. Narrow screens frame the Peninsula; Sabah & Sarawak stay one tap away (region picker,
 * Alerts list, severity cycling) and the counts remain national.
 */
export const NARROW_MAX_W = 640;
/** Phones held sideways (e.g. 667×375) are wide but short: the full-country box leaves the Peninsula in a corner too. */
export const SHORT_MAX_H = 500;
export function initialAllBbox(
  width = typeof innerWidth === "number" ? innerWidth : 1280,
  height = typeof innerHeight === "number" ? innerHeight : 800,
): [number, number, number, number] {
  return width < NARROW_MAX_W || height < SHORT_MAX_H ? PENINSULA_BBOX : MALAYSIA_BBOX;
}
const inMalaysia = (c: number[]) => c[0]! > 94 && c[0]! < 124 && c[1]! > -2 && c[1]! < 11;
export function areaBbox(stations: StationFeature[], a: Area): [number, number, number, number] {
  if (a.kind === "all") return MALAYSIA_BBOX;
  // Some JPS gauges come with 0,0 coordinates: ignore anything outside Malaysia or the box would stretch to the Gulf of Guinea ("Central" zoomed to Central Asia).
  const pts = stations.filter((f) => inArea(f, a)).map((f) => f.geometry.coordinates).filter(inMalaysia);
  if (!pts.length) return MALAYSIA_BBOX;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Squared planar distance (good enough for ordering within Malaysia). */
export const dist2 = (aLng: number, aLat: number, bLng: number, bLat: number) => (aLng - bLng) ** 2 + (aLat - bLat) ** 2;

/** Great-circle distance in km (haversine). */
export function distKm(aLng: number, aLat: number, bLng: number, bLat: number): number {
  const r = (d: number) => (d * Math.PI) / 180, dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The state of the gauge nearest to a point: used to pick the user's area after "locate". */
export function stateNear(stations: StationFeature[], lng: number, lat: number): string | null {
  let best: StationFeature | null = null, bd = Infinity;
  for (const f of stations) { if (!inMalaysia(f.geometry.coordinates)) continue; const d = dist2(f.geometry.coordinates[0], f.geometry.coordinates[1], lng, lat); if (d < bd) { bd = d; best = f; } }
  const st = best?.properties.state?.toUpperCase();
  return st && zoneOf(st) ? st : null;
}

/** One colour per zone for the region outline; the dark set is lighter so it stays visible on the dark basemap. */
export const ZONE_COLOR: Record<ZoneId, { light: string; dark: string }> = {
  north: { light: "#7c3aed", dark: "#a78bfa" }, central: { light: "#0891b2", dark: "#22d3ee" }, south: { light: "#db2777", dark: "#f472b6" },
  east: { light: "#2563eb", dark: "#60a5fa" }, sabah: { light: "#0d9488", dark: "#2dd4bf" }, sarawak: { light: "#92400e", dark: "#fb923c" },
};
export type Outlines = { zones: Record<string, number[][][]>; states: Record<string, number[][][]> };
/** Edge lines and colour for an area (a state takes its zone's colour); null for all of Malaysia or before the file has loaded. */
export function areaOutline(o: Outlines | null, a: Area, theme: "light" | "dark"): { lines: number[][][]; color: string } | null {
  if (!o || a.kind === "all") return null;
  const zone = a.kind === "zone" ? a.id : zoneOf(a.state);
  const lines = a.kind === "zone" ? o.zones[a.id] : o.states[a.state];
  return zone && lines ? { lines, color: ZONE_COLOR[zone][theme] } : null;
}
