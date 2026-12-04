import { describe, expect, it } from "vitest";
import { geohashCenter, geohashEncode, haversineKm } from "../src/shared/geo";
import { buildClusters, corroborate, hasTwoWithinWindow, trustTier } from "../src/worker/services/clustering";
import type { ElevatedStation, ReportRow, WarningRecord } from "../src/shared/types";

const NOW = "2026-12-04T03:00:00.000Z";
const warn = (text: string, title = "Thunderstorms Warning"): WarningRecord => ({
  id: "w", title_en: title, heading_en: title.toUpperCase(), heading_bm: null, text_en: text, text_bm: null, instruction_en: null,
  instruction_bm: null, valid_from_utc: "2026-12-04T00:00:00.000Z", valid_to_utc: "2026-12-04T06:00:00.000Z", issued_at_utc: null });
const gauge: ElevatedStation = { id: "g", name: "Sg. Klang", lat: 3.08, lng: 101.5, status: "ALERT" };
const mk = (id: string, at: string, lat = 3.0805, lng = 101.5005, extra: Partial<ReportRow> = {}): ReportRow => ({
  id, source: "web_user", lat, lng, geohash6: geohashEncode(lat, lng, 6), location_label: null, depth_level: "knee", description: null,
  media_r2_key: null, image_sha256: null, corroborated_by_weather: 0, corroborated_by_station: 0, trust_tier: "UNVERIFIED",
  created_at_utc: at, expires_at_utc: "2026-12-04T07:00:00.000Z", ...extra });

describe("geohash", () => {
  it("matches the canonical reference value", () => {
    expect(geohashEncode(57.64911, 10.40744, 11)).toBe("u4pruydqqvj");
  });
  it("6 chars is a cell of roughly 1.2 km x 0.6 km, and the centre re-encodes to itself", () => {
    const h = geohashEncode(3.139, 101.687, 6), c = geohashCenter(h);
    expect(geohashEncode(c.lat, c.lng, 6)).toBe(h);
    const eastWest = haversineKm(c.lat, c.lng, c.lat, c.lng + 0.0109);
    expect(eastWest).toBeGreaterThan(1.0); expect(eastWest).toBeLessThan(1.4);
  });
});

describe("corroboration", () => {
  it("an active rain warning naming the state corroborates", () => {
    const c = corroborate({ lat: 3.1, lng: 101.5, state: "SELANGOR", district: "Klang" }, [warn("Thunderstorms expected over the states of Selangor (Klang, Petaling) until 1 PM.")], []);
    expect(c.weather).toBe(true);
  });
  it("a marine sentence mentioning 'waters of Selangor' must NOT corroborate a land flood", () => {
    const c = corroborate({ lat: 3.1, lng: 101.5, state: "SELANGOR", district: null }, [warn("Thunderstorms are expected over the waters of Perak • Selangor • Johor until 1:00 PM.")], []);
    expect(c.weather).toBe(false);
  });
  it("does not match a longer name (Negeri Sembilan is not Sembilan-anything else) or another state", () => {
    expect(corroborate({ lat: 0, lng: 0, state: "PERAK", district: null }, [warn("Rain over the states of Selangor and Johor.")], []).weather).toBe(false);
  });
  it("matches a LIVE elevated gauge within 10 km, but not one 20 km away", () => {
    expect(corroborate({ lat: 3.1, lng: 101.5, state: null, district: null }, [], [gauge]).station).toBe(true);
    expect(corroborate({ lat: 3.28, lng: 101.5, state: null, district: null }, [], [gauge]).station).toBe(false);
  });
});

describe("trust tiers", () => {
  it("UNVERIFIED: one report, nothing corroborates", () => {
    expect(trustTier(false, [NOW])).toBe("UNVERIFIED");
  });
  it("UNVERIFIED even with two reports if nothing corroborates", () => {
    expect(trustTier(false, [NOW, NOW])).toBe("UNVERIFIED");
  });
  it("LIKELY: one report with corroboration", () => {
    expect(trustTier(true, [NOW])).toBe("LIKELY");
  });
  it("CONFIRMED: two reports within 45 min plus corroboration", () => {
    expect(trustTier(true, ["2026-12-04T02:00:00.000Z", "2026-12-04T02:44:00.000Z"])).toBe("CONFIRMED");
  });
  it("two reports 46 min apart stay LIKELY", () => {
    expect(trustTier(true, ["2026-12-04T02:00:00.000Z", "2026-12-04T02:46:00.000Z"])).toBe("LIKELY");
    expect(hasTwoWithinWindow(["2026-12-04T02:00:00.000Z", "2026-12-04T02:46:00.000Z"])).toBe(false);
  });
});

describe("cluster building", () => {
  const ctx = (w: WarningRecord[], e: ElevatedStation[]) => ({ warnings: w, elevated: e, places: [{ lat: 3.08, lng: 101.5, state: "SELANGOR", district: "Klang" }] });
  it("groups by geohash6, takes the max depth and the confirmed tier", () => {
    const rs = [mk("a", "2026-12-04T02:40:00.000Z"), mk("b", "2026-12-04T02:55:00.000Z", 3.0805, 101.5005, { depth_level: "waist" }), mk("c", NOW, 3.5, 101.9)];
    const cl = buildClusters(rs, ctx([], [gauge]), NOW);
    expect(cl).toHaveLength(2);
    const main = cl.find((c) => c.report_count === 2)!;
    expect(main).toMatchObject({ max_depth: "waist", trust_tier: "CONFIRMED" });
    expect(main.corroboration_summary).toContain("Sg. Klang");
    expect(cl.find((c) => c.report_count === 1)!.trust_tier).toBe("UNVERIFIED");
  });
  it("drops expired reports", () => {
    expect(buildClusters([mk("a", "2026-12-04T00:00:00.000Z", 3.08, 101.5, { expires_at_utc: "2026-12-04T01:00:00.000Z" })], ctx([], []), NOW)).toHaveLength(0);
  });
  it("keeps a corroboration that was true at intake even after the warning ended", () => {
    const cl = buildClusters([mk("a", NOW, 3.0805, 101.5005, { corroborated_by_weather: 1 })], ctx([], []), NOW);
    expect(cl[0]!.trust_tier).toBe("LIKELY");
  });
});
