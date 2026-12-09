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
  rainfallFc: "snapshots/rainfall.fc.json",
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

/** NASA EONET v3 Malaysia regional bounding box (Peninsular Malaysia, Sabah & Sarawak). */
export const EONET_BOUNDS = { minLon: 99.0, maxLat: 7.8, maxLon: 119.5, minLat: 0.5 } as const;

/** Verified keyless NASA GIBS WMTS EPSG:3857 layers (default time segment resolves latest available granule). */
export const GIBS_LAYERS = {
  imergPrecip: {
    id: "IMERG_Precipitation_Rate",
    tileMatrixSet: "GoogleMapsCompatible_Level6",
    maxzoom: 6,
    tileUrl: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png",
    opacity: 0.62,
  },
  nrtFlood3Day: {
    id: "MODIS_Combined_Flood_3-Day",
    tileMatrixSet: "GoogleMapsCompatible_Level9",
    maxzoom: 9,
    tileUrl: "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Combined_Flood_3-Day/default/default/GoogleMapsCompatible_Level9/{z}/{y}/{x}.png",
    opacity: 0.68,
  },
} as const;

/** Representative stations across Malaysia for batched Open-Meteo regional 10m wind & weather overlay. */
export const MALAYSIA_WIND_POINTS = [
  { id: "alor-setar", name: "Alor Setar", state: "KEDAH", lat: 6.12, lng: 100.37 },
  { id: "george-town", name: "George Town", state: "PULAU PINANG", lat: 5.41, lng: 100.33 },
  { id: "ipoh", name: "Ipoh", state: "PERAK", lat: 4.60, lng: 101.09 },
  { id: "kuala-lumpur", name: "Kuala Lumpur", state: "KUALA LUMPUR", lat: 3.14, lng: 101.69 },
  { id: "seremban", name: "Seremban", state: "NEGERI SEMBILAN", lat: 2.73, lng: 101.94 },
  { id: "melaka", name: "Melaka", state: "MELAKA", lat: 2.19, lng: 102.25 },
  { id: "johor-bahru", name: "Johor Bahru", state: "JOHOR", lat: 1.49, lng: 103.74 },
  { id: "mersing", name: "Mersing", state: "JOHOR", lat: 2.43, lng: 103.84 },
  { id: "kuantan", name: "Kuantan", state: "PAHANG", lat: 3.81, lng: 103.33 },
  { id: "kuala-terengganu", name: "Kuala Terengganu", state: "TERENGGANU", lat: 5.33, lng: 103.14 },
  { id: "kota-bharu", name: "Kota Bharu", state: "KELANTAN", lat: 6.13, lng: 102.24 },
  { id: "kuching", name: "Kuching", state: "SARAWAK", lat: 1.55, lng: 110.34 },
  { id: "sibu", name: "Sibu", state: "SARAWAK", lat: 2.29, lng: 111.83 },
  { id: "bintulu", name: "Bintulu", state: "SARAWAK", lat: 3.17, lng: 113.04 },
  { id: "miri", name: "Miri", state: "SARAWAK", lat: 4.40, lng: 113.99 },
  { id: "kota-kinabalu", name: "Kota Kinabalu", state: "SABAH", lat: 5.98, lng: 116.07 },
  { id: "sandakan", name: "Sandakan", state: "SABAH", lat: 5.84, lng: 118.12 },
  { id: "tawau", name: "Tawau", state: "SABAH", lat: 4.24, lng: 117.89 },
] as const;

