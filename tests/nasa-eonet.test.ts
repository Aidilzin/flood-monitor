import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { EONET_BBOX_PARAM, EONET_URL, fetchEonetEvents, inEonetRegion, parseEonetEvents } from "../src/worker/adapters/nasa-eonet";
import { runSync } from "../src/worker/services/sync";

const sampleEonet = JSON.parse(readFileSync("tests/fixtures/nasa-eonet.sample.json", "utf8"));

describe("NASA EONET v3 adapter", () => {
  it("uses verified EONET v3 bbox order (minLon,maxLat,maxLon,minLat) and category/status params", () => {
    expect(EONET_BBOX_PARAM).toBe("99.0,7.8,119.5,0.5");
    const url = new URL(EONET_URL);
    expect(url.origin + url.pathname).toBe("https://eonet.gsfc.nasa.gov/api/v3/events");
    expect(url.searchParams.get("category")).toBe("floods,severeStorms");
    expect(url.searchParams.get("status")).toBe("open");
    expect(url.searchParams.get("bbox")).toBe("99.0,7.8,119.5,0.5");
  });

  it("normalizes open Malaysia floods & severe storms, extracts latest point and polygon centroid, and skips invalid entries", () => {
    const events = parseEonetEvents(sampleEonet);
    expect(events).toHaveLength(2);

    const flood = events.find((e) => e.id === "EONET_9001")!;
    expect(flood).toMatchObject({
      id: "EONET_9001",
      title: "Floods in Kelantan and Terengganu, Malaysia",
      category: "floods",
      category_title: "Floods",
      lat: 5.82, // picked the 2026-12-03 geometry over 2026-12-01
      lng: 102.31,
      event_date_utc: "2026-12-03T12:00:00.000Z",
      link: "https://eonet.gsfc.nasa.gov/api/v3/events/EONET_9001",
    });
    // javascript: URL must be stripped while valid HTTPS source is kept
    expect(flood.sources).toEqual([{ id: "ReliefWeb", url: "https://reliefweb.int/report/malaysia/sample-flood" }]);

    const storm = events.find((e) => e.id === "EONET_9002")!;
    expect(storm).toMatchObject({
      id: "EONET_9002",
      category: "severeStorms",
      lat: 3, // polygon ring centroid
      lng: 111,
      magnitude_value: 45,
      magnitude_unit: "kts",
    });
  });

  it("handles malformed root payloads gracefully and enforces bounding box", () => {
    expect(parseEonetEvents([])).toEqual([]);
    expect(parseEonetEvents(null)).toEqual([]);
    expect(inEonetRegion(3.14, 101.69)).toBe(true);
    expect(inEonetRegion(5.98, 116.07)).toBe(true);
    expect(inEonetRegion(-16.9, 145.7)).toBe(false);
  });

  it("throws on non-2xx HTTP status when fetching", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response("down", { status: 503 }));
    await expect(fetchEonetEvents(mockFetch as unknown as typeof fetch)).rejects.toThrow("NASA EONET HTTP 503");
  });
});

describe("NASA EONET sync + fail-open integration", () => {
  let env: Env;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    const p = await getPlatformProxy<Env>({ persist: false });
    env = p.env;
    dispose = p.dispose;
    for (const file of ["migrations/0001_init.sql", "migrations/0003_nasa_eonet.sql"]) {
      const sql = readFileSync(file, "utf8").replace(/--.*$/gm, "");
      for (const stmt of sql.split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)) {
        await env.DB.exec(stmt);
      }
    }
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await dispose?.();
  });

  it("persists active EONET events to D1 and publishes them in snapshots/latest.json", async () => {
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("eonet.gsfc.nasa.gov")) return Promise.resolve(Response.json(sampleEonet));
      return Promise.resolve(Response.json([]));
    });

    const seedStation = {
      station_id: "EONET_SEED_1",
      name: "Sg. Kelantan",
      district: "Kota Bharu",
      state: "KELANTAN",
      lat: 6.12,
      lng: 102.24,
      water_level: 2.1,
      normal_level: 1.5,
      alert_level: 3.0,
      warning_level: 4.0,
      danger_level: 5.0,
      status: "NORMAL" as const,
      health: "LIVE" as const,
      trend: "STEADY" as const,
      rainfall_1h: 0,
      rainfall_status: "No Rainfall",
      rise_rate_m_per_hr: 0,
      geohash6: "w30700",
      health_reason: null,
      last_updated_utc: new Date().toISOString(),
      ingested_at_utc: new Date().toISOString(),
    };

    const sum = await runSync(env, Date.now(), { jpsStations: [seedStation] });
    expect(sum.ok).toBe(true);
    expect(sum.eonet).toBe("ok");
    expect(sum.eonetEvents).toBe(2);

    const dbCount = await env.DB.prepare("SELECT count(*) c FROM eonet_events WHERE is_active = 1").first<{ c: number }>();
    expect(dbCount?.c).toBe(2);

    const latest = (await (await env.BUCKET.get("snapshots/latest.json"))!.json()) as {
      meta: { counts: { eonet_events?: number } };
      eonetEvents?: Array<{ id: string; category: string }>;
    };
    expect(latest.meta.counts.eonet_events).toBe(2);
    expect(latest.eonetEvents?.map((e) => e.id).sort()).toEqual(["EONET_9001", "EONET_9002"]);
  });

  it("fails open when NASA EONET times out or errors without breaking the sync job", async () => {
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("eonet.gsfc.nasa.gov")) return Promise.reject(new Error("EONET timeout"));
      return Promise.resolve(Response.json([]));
    });

    const sum = await runSync({ ...env, JPS_MODE: "external" } as unknown as Env);
    expect(sum.ok).toBe(true);
    expect(sum.eonet).toBe("failed");
    // Previously persisted active EONET events remain available from D1 rather than wiping the snapshot
    const latest = (await (await env.BUCKET.get("snapshots/latest.json"))!.json()) as {
      eonetEvents?: Array<{ id: string }>;
    };
    expect(latest.eonetEvents?.length).toBe(2);
  });
});
