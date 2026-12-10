import { EONET_URL, parseEonetEvents } from "../worker/adapters/nasa-eonet";
import { fetchRainfallBaseline as fetchPowerDirect, quantizeCoord } from "../worker/adapters/nasa-power";
import { WARNINGS_URL, isActive, isDisplayableWarning, parseWarnings, warningCategory } from "../worker/adapters/met-warnings";
import { fetchLocationForecast as fetchForecastDirect, fetchMalaysiaWindGrid as fetchWindDirect } from "../worker/adapters/weather-forecast";
import type { Bundle, EonetEventItem, LocationForecastResult, RadarData, RainfallBaselineResult, WarningItem, WindGridResult } from "./types";

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { msg = ((await r.json()) as { error?: string }).error ?? msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return (await r.json()) as T;
}

/**
 * Live browser fallback when the Cloudflare Worker R2 snapshot is unseeded (e.g. fresh dev/preview).
 * Fetches official MET Malaysia warnings and NASA EONET events directly while keeping the UI honest about JPS sync.
 */
async function fetchLiveFallbackBundle(): Promise<Bundle> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  // Bounded: a slow upstream must not hold the first view hostage (it waited ~35s before this).
  const signal = AbortSignal.timeout(FALLBACK_TIMEOUT_MS);
  const [warnR, eonetR] = await Promise.allSettled([
    fetch(WARNINGS_URL, { headers: { accept: "application/json" }, signal }).then((r) => (r.ok ? r.json() : [])),
    fetch(EONET_URL, { headers: { accept: "application/json" }, signal }).then((r) => (r.ok ? r.json() : { events: [] })),
  ]);

  let warnings: WarningItem[] = [];
  if (warnR.status === "fulfilled") {
    try {
      const parsed = parseWarnings(warnR.value).filter((w) => isDisplayableWarning(w) && isActive(w, nowMs));
      warnings = parsed.map((w) => ({
        id: w.id, title: w.title_en, headingEn: w.heading_en, headingBm: w.heading_bm,
        textEn: w.text_en, textBm: w.text_bm, instructionEn: w.instruction_en, instructionBm: w.instruction_bm,
        validFrom: w.valid_from_utc, validTo: w.valid_to_utc, issued: w.issued_at_utc,
        category: w.category ?? warningCategory(w),
      }));
    } catch { warnings = []; }
  }

  let eonetEvents: EonetEventItem[] = [];
  if (eonetR.status === "fulfilled") {
    try {
      eonetEvents = parseEonetEvents(eonetR.value).map((e) => ({
        id: e.id, title: e.title, category: e.category, categoryTitle: e.category_title,
        lat: e.lat, lng: e.lng, eventDate: e.event_date_utc,
        magnitudeValue: e.magnitude_value, magnitudeUnit: e.magnitude_unit,
        sources: e.sources, link: e.link,
      }));
    } catch { eonetEvents = []; }
  }

  return {
    meta: {
      generated_at_utc: nowIso,
      jps_last_sync_utc: null,
      warnings_last_sync_utc: warnR.status === "fulfilled" ? nowIso : null,
      eonet_last_sync_utc: eonetR.status === "fulfilled" ? nowIso : null,
      counts: { live: 0, stale: 0, faulty: 0, alert: 0, warning: 0, danger: 0, active_clusters: 0, rainfall_stations: 0, eonet_events: eonetEvents.length },
    },
    warnings,
    eonetEvents,
    stations: { type: "FeatureCollection", features: [] },
    rainfallStations: { type: "FeatureCollection", features: [] },
    clusters: { type: "FeatureCollection", features: [] },
    fallbackMode: true,
  };
}

const FALLBACK_TIMEOUT_MS = 8000;

/** Minimal runtime contract for /api/snapshot. A 200 with any other shape (empty body, `[]`, a proxy page) is treated as unavailable. */
export function isBundle(v: unknown): v is Bundle {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const b = v as Partial<Bundle>;
  return !!b.meta && typeof b.meta === "object" && typeof b.meta.generated_at_utc === "string" && Array.isArray(b.stations?.features);
}

let inflightSnapshot: Promise<Bundle> | null = null;
export const fetchSnapshot = async (bust?: boolean): Promise<Bundle> => {
  const run = async (): Promise<Bundle> => {
    try {
      const snap = await json<unknown>(bust ? `/api/snapshot?v=${Date.now()}` : "/api/snapshot");
      if (!isBundle(snap)) throw new Error("Snapshot payload invalid");
      return snap;
    } catch {
      return await fetchLiveFallbackBundle();
    }
  };
  if (bust) return run();
  if (!inflightSnapshot) {
    inflightSnapshot = run().finally(() => { inflightSnapshot = null; });
  }
  return inflightSnapshot;
};

export const fetchRadar = async (): Promise<RadarData> => {
  try {
    return await json<RadarData>("/api/radar");
  } catch {
    const r = await fetch("https://api.rainviewer.com/public/weather-maps.json");
    if (!r.ok) throw new Error(`RainViewer HTTP ${r.status}`);
    const j = (await r.json()) as { host?: string; radar?: { past?: { time: number; path: string }[] } };
    if (!j.host || !Array.isArray(j.radar?.past)) throw new Error("RainViewer payload invalid");
    return {
      provider: "rainviewer",
      attribution: { text: "Weather data by RainViewer", href: "https://www.rainviewer.com" },
      maxzoom: 7,
      frames: j.radar.past.map((f) => ({ time: f.time, tileUrl: `${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png` })),
    };
  }
};

export const fetchConfig = () => json<{ turnstileSiteKey: string }>("/api/config");

export const fetchHistory = (id: string) =>
  json<{ points: { t: string; v: number }[] }>(`/api/stations/${encodeURIComponent(id)}/history`);

export const postReport = (form: FormData) =>
  json<{ id: string; trust_tier: string; summary: string }>("/api/reports", { method: "POST", body: form });

export const fetchOutlines = () => json<import("./regions").Outlines>("/geo/outlines.json");

// Client-side coordinate cache (0.25° cell) so nearby stations reuse NASA POWER responses instantaneously.
const powerCache = new Map<string, Promise<RainfallBaselineResult>>();
export function fetchRainfallBaseline(lat: number, lng: number): Promise<RainfallBaselineResult> {
  const qLat = quantizeCoord(lat);
  const qLng = quantizeCoord(lng);
  const key = `${qLat.toFixed(2)},${qLng.toFixed(2)}`;
  const cached = powerCache.get(key);
  if (cached) return cached;
  const req = (async () => {
    try {
      return await json<RainfallBaselineResult>(`/api/rainfall-baseline?lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`);
    } catch {
      return await fetchPowerDirect(lat, lng);
    }
  })().catch((e) => {
    powerCache.delete(key);
    throw e;
  });
  powerCache.set(key, req);
  return req;
}

let windCache: { at: number; promise: Promise<WindGridResult> } | null = null;
export function fetchWindGrid(): Promise<WindGridResult> {
  if (windCache && Date.now() - windCache.at < 10 * 60_000) return windCache.promise;
  const promise = (async () => {
    try {
      return await json<WindGridResult>("/api/wind");
    } catch {
      return await fetchWindDirect();
    }
  })().catch((e) => {
    windCache = null;
    throw e;
  });
  windCache = { at: Date.now(), promise };
  return promise;
}

const forecastCache = new Map<string, { at: number; promise: Promise<LocationForecastResult> }>();
export function fetchLocationForecast(
  lat: number,
  lng: number,
  district?: string | null,
  state?: string | null,
): Promise<LocationForecastResult> {
  const qLat = Math.round(lat * 10) / 10;
  const qLon = Math.round(lng * 10) / 10;
  const key = `${qLat.toFixed(1)},${qLon.toFixed(1)},${state ?? ""},${district ?? ""}`;
  const hit = forecastCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.promise;
  const qs = new URLSearchParams({ lat: lat.toFixed(4), lon: lng.toFixed(4) });
  if (state) qs.set("state", state);
  if (district) qs.set("district", district);
  const promise = (async () => {
    try {
      return await json<LocationForecastResult>(`/api/forecast?${qs.toString()}`);
    } catch {
      return await fetchForecastDirect(lat, lng, district, state);
    }
  })().catch((e) => {
    forecastCache.delete(key);
    throw e;
  });
  forecastCache.set(key, { at: Date.now(), promise });
  return promise;
}
