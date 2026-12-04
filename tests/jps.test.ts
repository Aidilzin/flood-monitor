import { describe, expect, it } from "vitest";
import fixture from "./fixtures/jps-latestreadings.sample.json";
import { mergeThresholds, num, parseJpsPayload, parseJpsRow, JpsSchemaError, type JpsRow } from "../src/worker/adapters/jps";

const NOW = Date.parse("2026-12-04T03:00:00Z"); // = 11:00 MYT
const rows = fixture as JpsRow[];
const byId = (id: string) => parseJpsRow(rows.find((r) => r.a === id)!, NOW, "x")!;
const base: JpsRow = { a: "T1", b: "Test", c: "3.1", d: "101.6", e: "Klang", f: "SELANGOR", i: "RF,WL", m: "2.0", n: "Normal", o: "1.5", q: "04/12/2026 10:45", s: "Rising", u: "0", x: "No Rainfall" };
const row = (o: JpsRow) => parseJpsRow({ ...base, ...o }, NOW, "x")!;

describe("JPS parsing and data hygiene", () => {
  it("coerces sentinels to null, not 0", () => {
    expect(num("")).toBeNull(); expect(num("-9999")).toBeNull(); expect(num("NA")).toBeNull();
    expect(num("0")).toBe(0); expect(num("-0.43")).toBe(-0.43);
  });

  it("a healthy elevated station is LIVE and keeps its status; threshold lands in the matching column", () => {
    const s = byId("27808");
    expect(s).toMatchObject({ health: "LIVE", status: "WARNING", water_level: 2.8, warning_level: 2.5, danger_level: null, state: "SELANGOR" });
    expect(s.last_updated_utc).toBe("2026-12-04T02:30:00.000Z"); // 10:30 MYT -> 02:30 UTC
    expect(s.geohash6).toHaveLength(6);
  });

  it("FAULTY: JPS says Danger but the level is -9999 and the data is from 2025 -> never an alarm", () => {
    const s = byId("25322");
    expect(s.health).toBe("FAULTY"); expect(s.status).toBe("UNKNOWN"); expect(s.danger_level).toBeNull();
    expect(s.health_reason).toContain("JPS said Danger");
  });

  it("FAULTY: danger threshold of 0 cannot create a permanent DANGER", () => {
    const s = row({ n: "Danger", m: "5", o: "0" });
    expect(s.health).toBe("FAULTY"); expect(s.status).toBe("UNKNOWN");
  });

  it("FAULTY: elevated status whose level is below its own threshold", () => {
    expect(row({ n: "Alert", m: "1.0", o: "3.0" }).health).toBe("FAULTY");
  });

  it("FAULTY: JPS Error status, empty level, absurd level, bad coordinates, future timestamp", () => {
    expect(byId("27203").health).toBe("FAULTY");
    expect(row({ m: "" }).health).toBe("FAULTY");
    expect(row({ m: "900" }).health).toBe("FAULTY");
    expect(row({ m: "-12" }).health).toBe("FAULTY");
    expect(byId("235902330321").health).toBe("FAULTY");
    expect(row({ c: "40", d: "101" }).health).toBe("FAULTY");
    expect(row({ q: "05/12/2026 10:45" }).health).toBe("FAULTY");
    expect(row({ q: "garbage" }).health).toBe("FAULTY");
  });

  it("STALE when the last reading is older than 2 hours; LIVE just inside", () => {
    expect(byId("25823").health).toBe("STALE");
    expect(row({ q: "04/12/2026 08:59" }).health).toBe("STALE"); // 121 min
    expect(row({ q: "04/12/2026 09:01" }).health).toBe("LIVE");  // 119 min
    expect(row({ q: "04/12/2026 08:59", n: "Danger", m: "9", o: "8" }).status).toBe("DANGER"); // stale keeps status, UI greys it
  });

  it("small negative levels are LIVE but flagged as assumed below-datum", () => {
    const s = byId("26677");
    expect(s.health).toBe("LIVE"); expect(s.health_reason).toMatch(/below-datum/); expect(s.water_level).toBe(-0.43);
  });

  it("rain-only gauges are not water-level stations and are skipped", () => {
    expect(parseJpsRow(rows.find((r) => r.a === "26646")!, NOW, "x")).toBeNull();
  });

  it("trims the Wilayah Persekutuan state names", () => {
    expect(byId("3217002_").state).toBe("KUALA LUMPUR");
  });

  it("threshold accumulation: merged thresholds must stay ordered", () => {
    const s = row({ n: "Alert", m: "3", o: "2.5" });
    const ok = mergeThresholds(s, { normal_level: 1, alert_level: null, warning_level: 4, danger_level: 5 });
    expect(ok).toMatchObject({ normal_level: 1, alert_level: 2.5, warning_level: 4, danger_level: 5, health: "LIVE" });
    const bad = mergeThresholds(s, { normal_level: null, alert_level: null, warning_level: 2, danger_level: 5 });
    expect(bad.health).toBe("FAULTY"); expect(bad.status).toBe("UNKNOWN");
  });

  it("payload-level guard: schema drift is reported, not silently parsed", () => {
    expect(() => parseJpsPayload("not json", NOW)).toThrow(JpsSchemaError);
    expect(() => parseJpsPayload("[]", NOW)).toThrow(JpsSchemaError);
    const drifted = JSON.stringify(Array.from({ length: 150 }, () => ({ x: 1 })));
    expect(() => parseJpsPayload(drifted, NOW)).toThrow(/shape changed/);
  });

  it("parses a full payload and de-duplicates ids", () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ ...base, a: `S${i % 100}` }));
    expect(parseJpsPayload(JSON.stringify(many), NOW)).toHaveLength(100);
  });
});
