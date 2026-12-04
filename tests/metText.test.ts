import { describe, expect, it } from "vitest";
import { metStateKey, parseMetText } from "../src/web/metText";
import fx from "./fixtures/met-warning.json";

describe("parseMetText", () => {
  it("splits the real English warning into intro, states and end time", () => {
    const p = parseMetText(fx.textEn)!;
    expect(p).not.toBeNull();
    expect(p.intro).toMatch(/expected over the states of$/);
    expect(p.areas.length).toBeGreaterThanOrEqual(10);
    expect(p.areas[0]).toEqual({ state: "Kedah", districts: ["Bandar Baharu", "Kulim", "Baling"] });
    expect(p.areas.find((a) => a.state === "Penang")?.districts).toEqual([]);
    const sarawak = p.areas.find((a) => a.state === "Sarawak")!;
    expect(sarawak.districts).toContain("Bintulu (Tatau)");
    expect(sarawak.districts).toContain("Kapit (Song and Kapit)");
    expect(p.until).toMatch(/^9:00 PM/);
  });
  it("splits the real Malay warning the same way", () => {
    const p = parseMetText(fx.textBm)!;
    expect(p.intro).toMatch(/di negeri$/);
    expect(p.areas[0]!.districts).toEqual(["Bandar Baharu", "Kulim", "Baling"]);
    expect(p.until).toMatch(/^9:00 Malam/);
    expect(p.areas.length).toBe(parseMetText(fx.textEn)!.areas.length);
  });
  it("returns null for text it does not understand", () => {
    expect(parseMetText("Heavy rain expected.")).toBeNull();
    expect(parseMetText("")).toBeNull();
    expect(parseMetText(null)).toBeNull();
  });
  it("matches MET state names to JPS state keys", () => {
    expect(metStateKey("W.P. Kuala Lumpur")).toBe("KUALA LUMPUR");
    expect(metStateKey("Penang")).toBe("PULAU PINANG");
    expect(metStateKey("Negeri Sembilan")).toBe("NEGERI SEMBILAN");
  });
});
