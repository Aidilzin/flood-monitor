/**
 * Weather, wind, MET Malaysia 7-day forecast, and Copernicus GloFAS river discharge flood forecast adapter.
 * Every upstream call is isolated and time-bounded so partial failures degrade cleanly.
 */
import { MALAYSIA_WIND_POINTS } from "../../shared/constants";
import type {
  FloodDischargeDay,
  FloodOutlookLevel,
  HourlyWeatherPoint,
  LocationForecastResult,
  MetDailyForecast,
  WindGridResult,
  WindPoint,
} from "../../shared/types";

export const MET_FORECAST_URL = "https://api.data.gov.my/weather/forecast?limit=350";
export const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
export const GLOFAS_URL = "https://flood-api.open-meteo.com/v1/flood";

/** Classify GloFAS 7-day forecast discharge against its recent 3-day baseline. */
export function classifyFloodOutlook(
  baselineMean: number | null,
  peakMean: number | null,
  peakMax: number | null,
): { level: FloodOutlookLevel; ratio: number | null } {
  if (peakMean === null && peakMax === null) return { level: "NORMAL", ratio: null };
  const base = baselineMean !== null && baselineMean > 0.5 ? baselineMean : null;
  const ratio = base && peakMean !== null ? Math.round((peakMean / base) * 100) / 100 : null;
  const maxRatio = base && peakMax !== null ? peakMax / base : null;

  if ((ratio !== null && ratio >= 2.2) || (maxRatio !== null && maxRatio >= 3.2 && (peakMax ?? 0) >= 20)) {
    return { level: "HIGH", ratio };
  }
  if ((ratio !== null && ratio >= 1.45) || (maxRatio !== null && maxRatio >= 2.0 && (peakMax ?? 0) >= 10)) {
    return { level: "ELEVATED", ratio };
  }
  return { level: "NORMAL", ratio };
}

interface RawMetForecast {
  location?: { location_id?: string; location_name?: string };
  date?: string;
  morning_forecast?: string;
  afternoon_forecast?: string;
  night_forecast?: string;
  summary_forecast?: string;
  min_temp?: number;
  max_temp?: number;
}

const STATE_CAPITALS: Record<string, string[]> = {
  SELANGOR: ["shah alam", "petaling", "klang", "selangor"],
  "KUALA LUMPUR": ["kuala lumpur"],
  PUTRAJAYA: ["putrajaya"],
  "PULAU PINANG": ["george town", "pulau pinang", "penang", "timur laut"],
  PERAK: ["ipoh", "kinta", "perak"],
  KEDAH: ["alor setar", "kota setar", "kedah"],
  PERLIS: ["kangar", "perlis"],
  "NEGERI SEMBILAN": ["seremban", "negeri sembilan"],
  MELAKA: ["melaka", "melaka tengah"],
  JOHOR: ["johor bahru", "johor"],
  PAHANG: ["kuantan", "pahang"],
  TERENGGANU: ["kuala terengganu", "terengganu"],
  KELANTAN: ["kota bharu", "kelantan"],
  SABAH: ["kota kinabalu", "sabah"],
  SARAWAK: ["kuching", "sarawak"],
  LABUAN: ["labuan"],
};

export function matchMetForecast(
  rows: RawMetForecast[],
  district: string | null | undefined,
  state: string | null | undefined,
): { locationName: string; days: MetDailyForecast[] } | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim();
  const candidates: string[] = [];
  if (district) candidates.push(norm(district));
  const stKey = (state ?? "").toUpperCase();
  if (STATE_CAPITALS[stKey]) candidates.push(...STATE_CAPITALS[stKey]!);
  if (state) candidates.push(norm(state));
  candidates.push("kuala lumpur");

  const byLoc = new Map<string, MetDailyForecast[]>();
  for (const r of rows) {
    const loc = r.location?.location_name?.trim();
    const date = r.date?.trim();
    if (!loc || !date) continue;
    const list = byLoc.get(loc) ?? [];
    list.push({
      date,
      locationName: loc,
      morning: r.morning_forecast?.trim() || "—",
      afternoon: r.afternoon_forecast?.trim() || "—",
      night: r.night_forecast?.trim() || "—",
      summary: r.summary_forecast?.trim() || null,
      minTemp: typeof r.min_temp === "number" ? r.min_temp : null,
      maxTemp: typeof r.max_temp === "number" ? r.max_temp : null,
    });
    byLoc.set(loc, list);
  }

  let matchedName: string | null = null;
  for (const cand of candidates) {
    if (!cand) continue;
    for (const loc of byLoc.keys()) {
      const nl = norm(loc);
      if (nl === cand || nl.includes(cand) || cand.includes(nl)) {
        matchedName = loc;
        break;
      }
    }
    if (matchedName) break;
  }
  if (!matchedName) matchedName = byLoc.keys().next().value ?? null;
  if (!matchedName) return null;

  const days = (byLoc.get(matchedName) ?? [])
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 7);
  return days.length ? { locationName: matchedName, days } : null;
}

export async function fetchLocationForecast(
  lat: number,
  lng: number,
  district?: string | null,
  state?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<LocationForecastResult> {
  const omParams = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lng.toFixed(3),
    current: "temperature_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m",
    hourly: "precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m",
    forecast_days: "2",
    timezone: "Asia/Singapore",
  });
  const glofasParams = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lng.toFixed(3),
    daily: "river_discharge_mean,river_discharge_max",
    past_days: "3",
    forecast_days: "7",
  });

  const [omRes, glofasRes, metRes] = await Promise.allSettled([
    fetchImpl(`${OPEN_METEO_URL}?${omParams.toString()}`, { signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`OM ${r.status}`)))),
    fetchImpl(`${GLOFAS_URL}?${glofasParams.toString()}`, { signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`GloFAS ${r.status}`)))),
    fetchImpl(MET_FORECAST_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8_000) }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`MET ${r.status}`)))),
  ]);

  let current: LocationForecastResult["current"] = null;
  let hourly: HourlyWeatherPoint[] = [];
  if (omRes.status === "fulfilled" && omRes.value && typeof omRes.value === "object") {
    const d = omRes.value as {
      current?: Record<string, number | null>;
      hourly?: {
        time?: string[];
        precipitation?: (number | null)[];
        precipitation_probability?: (number | null)[];
        wind_speed_10m?: (number | null)[];
        wind_gusts_10m?: (number | null)[];
        wind_direction_10m?: (number | null)[];
      };
    };
    if (d.current) {
      current = {
        tempC: typeof d.current.temperature_2m === "number" ? d.current.temperature_2m : null,
        rainMm: typeof d.current.precipitation === "number" ? d.current.precipitation : null,
        windSpeedKmh: typeof d.current.wind_speed_10m === "number" ? d.current.wind_speed_10m : null,
        windGustsKmh: typeof d.current.wind_gusts_10m === "number" ? d.current.wind_gusts_10m : null,
        windDirDeg: typeof d.current.wind_direction_10m === "number" ? d.current.wind_direction_10m : null,
        weatherCode: typeof d.current.weather_code === "number" ? d.current.weather_code : null,
      };
    }
    const times = d.hourly?.time ?? [];
    const nowMyt = Date.now() + 8 * 3600_000;
    const nowIsoPrefix = new Date(nowMyt).toISOString().slice(0, 13);
    const startIdx = Math.max(0, times.findIndex((t) => t.slice(0, 13) >= nowIsoPrefix));
    hourly = times.slice(startIdx, startIdx + 24).map((time, idx) => {
      const i = startIdx + idx;
      return {
        time,
        rainMm: Number(d.hourly?.precipitation?.[i] ?? 0),
        rainProb: d.hourly?.precipitation_probability?.[i] ?? null,
        windSpeedKmh: Number(d.hourly?.wind_speed_10m?.[i] ?? 0),
        windGustsKmh: Number(d.hourly?.wind_gusts_10m?.[i] ?? 0),
        windDirDeg: Number(d.hourly?.wind_direction_10m?.[i] ?? 0),
      };
    });
  }

  let floodOutlook: LocationForecastResult["floodOutlook"] = null;
  if (glofasRes.status === "fulfilled" && glofasRes.value && typeof glofasRes.value === "object") {
    const g = glofasRes.value as {
      daily?: { time?: string[]; river_discharge_mean?: (number | null)[]; river_discharge_max?: (number | null)[] };
    };
    const dates = g.daily?.time ?? [];
    const means = g.daily?.river_discharge_mean ?? [];
    const maxes = g.daily?.river_discharge_max ?? [];
    if (dates.length > 0) {
      const todayUtc = new Date().toISOString().slice(0, 10);
      const days: FloodDischargeDay[] = dates.map((date, i) => ({
        date,
        mean: typeof means[i] === "number" && Number.isFinite(means[i]) ? Math.round(means[i]! * 10) / 10 : null,
        max: typeof maxes[i] === "number" && Number.isFinite(maxes[i]) ? Math.round(maxes[i]! * 10) / 10 : null,
        isPast: date < todayUtc,
      }));
      const pastVals = days.filter((d) => d.isPast && d.mean !== null).map((d) => d.mean!);
      const futureDays = days.filter((d) => !d.isPast);
      const futureMeans = futureDays.map((d) => d.mean).filter((v): v is number => v !== null);
      const futureMaxes = futureDays.map((d) => d.max).filter((v): v is number => v !== null);
      const baselineMean = pastVals.length ? Math.round((pastVals.reduce((a, b) => a + b, 0) / pastVals.length) * 10) / 10 : null;
      const peakMean = futureMeans.length ? Math.max(...futureMeans) : null;
      const peakMax = futureMaxes.length ? Math.max(...futureMaxes) : null;
      const { level, ratio } = classifyFloodOutlook(baselineMean, peakMean, peakMax);
      floodOutlook = { level, baselineMean, peakMean, peakMax, ratio, days };
    }
  }

  let metForecast: LocationForecastResult["metForecast"] = null;
  if (metRes.status === "fulfilled" && Array.isArray(metRes.value)) {
    metForecast = matchMetForecast(metRes.value as RawMetForecast[], district, state);
  }

  return {
    lat,
    lng,
    updatedUtc: new Date().toISOString(),
    current,
    hourly,
    metForecast,
    floodOutlook,
  };
}

export async function fetchMalaysiaWindGrid(fetchImpl: typeof fetch = fetch): Promise<WindGridResult> {
  const lats = MALAYSIA_WIND_POINTS.map((p) => p.lat).join(",");
  const lngs = MALAYSIA_WIND_POINTS.map((p) => p.lng).join(",");
  const params = new URLSearchParams({
    latitude: lats,
    longitude: lngs,
    current: "temperature_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m",
    timezone: "Asia/Singapore",
  });
  const res = await fetchImpl(`${OPEN_METEO_URL}?${params.toString()}`, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`Open-Meteo wind HTTP ${res.status}`);
  const raw = (await res.json()) as unknown;
  const list = Array.isArray(raw) ? raw : [raw];
  const points: WindPoint[] = [];
  for (let i = 0; i < MALAYSIA_WIND_POINTS.length; i++) {
    const meta = MALAYSIA_WIND_POINTS[i]!;
    const item = list[i] as { current?: Record<string, number | null> } | undefined;
    const cur = item?.current;
    if (!cur || typeof cur.wind_speed_10m !== "number") continue;
    points.push({
      id: meta.id,
      name: meta.name,
      state: meta.state,
      lat: meta.lat,
      lng: meta.lng,
      windSpeedKmh: Math.round(cur.wind_speed_10m * 10) / 10,
      windGustsKmh: Math.round(Number(cur.wind_gusts_10m ?? cur.wind_speed_10m) * 10) / 10,
      windDirDeg: Math.round(Number(cur.wind_direction_10m ?? 0)),
      tempC: typeof cur.temperature_2m === "number" ? Math.round(cur.temperature_2m * 10) / 10 : null,
      rainMm: typeof cur.precipitation === "number" ? Math.round(cur.precipitation * 10) / 10 : null,
      weatherCode: typeof cur.weather_code === "number" ? cur.weather_code : null,
    });
  }
  return { source: "Open-Meteo", updatedUtc: new Date().toISOString(), points };
}
