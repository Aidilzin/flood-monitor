/**
 * NASA POWER Daily Point catchment rainfall baseline adapter.
 *
 * Endpoint: https://power.larc.nasa.gov/api/temporal/daily/point
 * Parameters: PRECTOTCORR (bias-corrected satellite precipitation, mm/day), community=AG, format=JSON.
 * Requests the most recent 14 UTC days so ~7 valid days remain after POWER's 2–4 day satellite latency.
 * Missing-data sentinels (-999 / <= -900) are filtered out before summing.
 */
import { z } from "zod";
import type { RainfallBaselineDaily, RainfallBaselineResult } from "../../shared/types";

export const POWER_BASE_URL = "https://power.larc.nasa.gov/api/temporal/daily/point";
export const POWER_GRID_STEP = 0.25;
export const POWER_LOOKBACK_DAYS = 14;
export const POWER_TARGET_DAYS = 7;

const powerSchema = z.object({
  properties: z.object({
    parameter: z.object({
      PRECTOTCORR: z.record(z.string(), z.number()),
    }),
  }),
});

/** Quantize coordinates to 0.25° grid cells to maximize cache reuse across nearby gauges. */
export function quantizeCoord(value: number, step = POWER_GRID_STEP): number {
  return Math.round(value / step) * step;
}

function fmtYyyymmddUtc(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

function yyyymmddToIso(raw: string): string | null {
  if (!/^\d{8}$/.test(raw)) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

export function buildPowerUrl(
  gridLat: number,
  gridLng: number,
  nowMs = Date.now(),
  lookbackDays = POWER_LOOKBACK_DAYS,
): string {
  const end = fmtYyyymmddUtc(nowMs);
  const start = fmtYyyymmddUtc(nowMs - lookbackDays * 86_400_000);
  const params = new URLSearchParams({
    parameters: "PRECTOTCORR",
    community: "AG",
    longitude: gridLng.toFixed(2),
    latitude: gridLat.toFixed(2),
    start,
    end,
    format: "JSON",
  });
  return `${POWER_BASE_URL}?${params.toString()}`;
}

/**
 * Parse NASA POWER JSON response, strip -999 sentinels, take the most recent up to 7 valid days,
 * and return cumulative rainfall plus explicit UTC date bounds.
 */
export function parsePowerResponse(
  json: unknown,
  lat: number,
  lng: number,
  gridLat: number,
  gridLng: number,
  cachedAtUtc: string,
): RainfallBaselineResult {
  const parsed = powerSchema.safeParse(json);
  if (!parsed.success) throw new Error("NASA POWER payload shape invalid");

  const entries = Object.entries(parsed.data.properties.parameter.PRECTOTCORR)
    .map(([k, v]) => ({ key: k, date: yyyymmddToIso(k), mm: v }))
    .filter((row): row is { key: string; date: string; mm: number } =>
      row.date !== null && Number.isFinite(row.mm) && row.mm > -900 && row.mm >= 0,
    )
    .sort((a, b) => a.key.localeCompare(b.key));

  const recent: RainfallBaselineDaily[] = entries
    .slice(-POWER_TARGET_DAYS)
    .map((e) => ({ date: e.date, mm: Math.round(e.mm * 10) / 10 }));

  const totalMm = Math.round(recent.reduce((acc, d) => acc + d.mm, 0) * 10) / 10;

  return {
    lat: Math.round(lat * 1e4) / 1e4,
    lng: Math.round(lng * 1e4) / 1e4,
    gridLat,
    gridLng,
    unit: "mm",
    totalMm,
    daysCount: recent.length,
    startDate: recent[0]?.date ?? null,
    endDate: recent[recent.length - 1]?.date ?? null,
    daily: recent,
    source: "NASA POWER",
    cachedAtUtc,
  };
}

export async function fetchRainfallBaseline(
  lat: number,
  lng: number,
  nowMs = Date.now(),
  fetchImpl: typeof fetch = fetch,
): Promise<RainfallBaselineResult> {
  const gridLat = quantizeCoord(lat);
  const gridLng = quantizeCoord(lng);
  const url = buildPowerUrl(gridLat, gridLng, nowMs);
  const res = await fetchImpl(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`NASA POWER HTTP ${res.status}`);
  return parsePowerResponse(await res.json(), lat, lng, gridLat, gridLng, new Date(nowMs).toISOString());
}
