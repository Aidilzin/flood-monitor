import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import worker from "../src/worker/index";
import { parseJpsRainfallRows } from "../src/worker/adapters/jps";
import { isDisplayableWarning, isRelevant, isWindWarning, warningCategory } from "../src/worker/adapters/met-warnings";
import { buildPowerUrl, parsePowerResponse, quantizeCoord } from "../src/worker/adapters/nasa-power";
import { classifyFloodOutlook } from "../src/worker/adapters/weather-forecast";

const samplePower = JSON.parse(readFileSync("tests/fixtures/nasa-power.sample.json", "utf8"));

describe("NASA POWER catchment rainfall baseline adapter", () => {
  it("quantizes coordinates to 0.25-degree grid cells", () => {
    expect(quantizeCoord(3.1415)).toBe(3.25);
    expect(quantizeCoord(101.6869)).toBe(101.75);
    expect(quantizeCoord(5.88)).toBe(6);
  });

  it("builds a 14-day UTC NASA POWER Daily Point URL for PRECTOTCORR", () => {
    const nowMs = Date.parse("2026-12-04T12:00:00Z");
    const url = new URL(buildPowerUrl(3.25, 101.75, nowMs));
    expect(url.origin + url.pathname).toBe("https://power.larc.nasa.gov/api/temporal/daily/point");
    expect(url.searchParams.get("parameters")).toBe("PRECTOTCORR");
    expect(url.searchParams.get("community")).toBe("AG");
    expect(url.searchParams.get("format")).toBe("JSON");
    expect(url.searchParams.get("latitude")).toBe("3.25");
    expect(url.searchParams.get("longitude")).toBe("101.75");
    expect(url.searchParams.get("start")).toBe("20261120");
    expect(url.searchParams.get("end")).toBe("20261204");
  });

  it("strips -999 missing-data sentinels, slices latest 7 valid days, and computes exact total and date bounds", () => {
    const res = parsePowerResponse(samplePower, 3.1415, 101.6869, 3.25, 101.75, "2026-12-04T12:00:00.000Z");
    expect(res.daysCount).toBe(7);
    expect(res.startDate).toBe("2026-11-25");
    expect(res.endDate).toBe("2026-12-01");
    // 24.6 + 18.3 (18.25 rounded) + 42.1 + 15.0 + 3.8 + 31.4 + 9.5 = 144.7
    expect(res.totalMm).toBe(144.7);
    expect(res.daily.every((d) => d.mm >= 0)).toBe(true);
    expect(res.source).toBe("NASA POWER");
  });
});

describe("GET /api/rainfall-baseline route", () => {
  let env: Env;
  let dispose: () => Promise<void>;
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

  beforeAll(async () => {
    const p = await getPlatformProxy<Env>({ persist: false });
    env = p.env;
    dispose = p.dispose;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await dispose?.();
  });

  it("rejects missing or out-of-Malaysia coordinates with 400", async () => {
    const missing = await worker.fetch(new Request("https://x.test/api/rainfall-baseline"), env, ctx);
    expect(missing.status).toBe(400);

    const outOfBounds = await worker.fetch(new Request("https://x.test/api/rainfall-baseline?lat=40.7&lon=-74.0"), env, ctx);
    expect(outOfBounds.status).toBe(400);
  });

  it("returns cached 7-day baseline from quantized grid cell with 8-hour cache-control", async () => {
    const fetchedUrls: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      fetchedUrls.push(String(input));
      return Promise.resolve(Response.json(samplePower));
    });

    const res = await worker.fetch(
      new Request("https://x.test/api/rainfall-baseline?lat=3.14&lon=101.69"),
      env,
      ctx,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("max-age=28800");
    expect(fetchedUrls[0]).toContain("power.larc.nasa.gov/api/temporal/daily/point");
    expect(fetchedUrls[0]).toContain("latitude=3.25");
    expect(fetchedUrls[0]).toContain("longitude=101.75");

    const body = (await res.json()) as {
      gridLat: number;
      gridLng: number;
      totalMm: number;
      daysCount: number;
      startDate: string;
      endDate: string;
    };
    expect(body).toMatchObject({
      gridLat: 3.25,
      gridLng: 101.75,
      totalMm: 144.7,
      daysCount: 7,
      startDate: "2026-11-25",
      endDate: "2026-12-01",
    });
  });

  it("fails open with 502 JSON error when NASA POWER upstream is unreachable", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("NASA POWER timeout")));
    const res = await worker.fetch(
      new Request("https://x.test/api/rainfall-baseline?lat=5.41&lon=100.33"),
      env,
      ctx,
    );
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("rainfall baseline unavailable");
  });
});

describe("Weather, wind, and JPS rainfall extensions", () => {
  it("classifies GloFAS river discharge forecast ratios", () => {
    expect(classifyFloodOutlook(10, 12, 15).level).toBe("NORMAL");
    expect(classifyFloodOutlook(10, 16, 20)).toEqual({ level: "ELEVATED", ratio: 1.6 });
    expect(classifyFloodOutlook(10, 25, 40)).toEqual({ level: "HIGH", ratio: 2.5 });
  });

  it("separates MET wind/marine advisories from land-flood corroboration warnings", () => {
    const windWarn = {
      id: "wind-1",
      title_en: "Warning on Strong Winds and Rough Seas",
      heading_en: "Strong Winds and Rough Seas (Category 1)",
      heading_bm: "Amaran Angin Kencang dan Laut Bergelora",
      text_en: "Strong northeasterly winds of 40-50 km/h over South China Sea.",
      text_bm: "Angin kencang timur laut.",
      instruction_en: null,
      instruction_bm: null,
      valid_from_utc: null,
      valid_to_utc: null,
      issued_at_utc: "2026-12-01T00:00:00.000Z",
    };
    expect(isRelevant(windWarn)).toBe(false);
    expect(isWindWarning(windWarn)).toBe(true);
    expect(isDisplayableWarning(windWarn)).toBe(true);
    expect(warningCategory(windWarn)).toBe("wind");
  });

  it("parses JPS RF-only rainfall stations without breaking WL gauge filters", () => {
    const nowMs = Date.parse("2026-12-04T04:00:00Z"); // 12:00 MYT
    const rows = [
      { a: "RF001", b: "Stesen Hujan Klang", c: "3.05", d: "101.45", e: "Klang", f: "SELANGOR", i: "RF", q: "04/12/2026 11:45", u: "28.5", x: "Heavy" },
      { a: "WL001", b: "Sg. Klang", c: "3.05", d: "101.45", e: "Klang", f: "SELANGOR", i: "RF,WL", m: "2.1", n: "Normal", o: "1.5", q: "04/12/2026 11:45", u: "5.0", x: "Light" },
    ];
    const parsed = parseJpsRainfallRows(rows, nowMs);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      station_id: "RF001",
      rainfall_1h: 28.5,
      rainfall_status: "Heavy",
    });
  });
});
