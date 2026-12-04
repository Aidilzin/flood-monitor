/** Malaysia bounding box used to reject junk coordinates. */
export const MY_BOUNDS = { latMin: 0.8, latMax: 7.5, lngMin: 99.5, lngMax: 119.5 } as const;

export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;
export const HISTORY_KEEP_MS = 6 * 60 * 60 * 1000;
export const REPORT_TTL_MS = 4 * 60 * 60 * 1000;
export const REPORT_RETAIN_MS = 7 * 24 * 60 * 60 * 1000; // rows + photos kept 7 days so duplicate-image checks work
export const CONFIRM_WINDOW_MS = 45 * 60 * 1000;
export const NEARBY_STATION_KM = 10;
export const MAX_WATER_LEVEL_M = 500;
export const MIN_BELOW_DATUM_M = -5;

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const REPORT_RATE_LIMIT = { max: 5, windowSec: 15 * 60 } as const;

export const R2_KEYS = {
  latest: "snapshots/latest.json",
  stationsFc: "snapshots/stations.fc.json",
  stationsMeta: "snapshots/stations.meta.json",
  corroboration: "snapshots/corroboration.json",
} as const;

export const DEPTH_ORDER = ["ankle", "knee", "waist", "impassable"] as const;

/** Canonical state names (JPS spelling without the "Wilayah Persekutuan" prefix). */
export function normalizeState(raw: string): string {
  const s = raw.trim().toUpperCase().replace(/\s+/g, " ");
  return s.replace(/^WILAYAH PERSEKUTUAN\s+/, "").replace(/^W\.?P\.?\s+/, "");
}

/** Extra spellings used in MET warning prose, keyed by canonical state. */
export const STATE_ALIASES: Record<string, string[]> = {
  "PULAU PINANG": ["penang"],
  "KUALA LUMPUR": ["kuala lumpur", "wilayah persekutuan kuala lumpur", "w.p. kuala lumpur"],
  PUTRAJAYA: ["putrajaya"],
  LABUAN: ["labuan"],
  "NEGERI SEMBILAN": ["negeri sembilan"],
};

export const REGIONS = {
  klang_valley: { label: "Klang Valley", center: [101.55, 3.08] as [number, number], zoom: 10.5 },
  peninsular: { label: "Peninsular", center: [102.2, 4.4] as [number, number], zoom: 6.6 },
  borneo: { label: "Sabah & Sarawak", center: [114.6, 3.6] as [number, number], zoom: 6.2 },
  all: { label: "All Malaysia", center: [109.8, 4.2] as [number, number], zoom: 5.2 },
} as const;
