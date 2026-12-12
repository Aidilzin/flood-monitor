import { describe, expect, it } from "vitest";
import { extractMetConditions, metStateKey, parseMetFallback, parseMetText } from "../src/web/metText";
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

import multi from "./fixtures/met-multiclause.json";

describe("parseMetText with several clauses (real 2026-12-11 texts)", () => {
  it("splits a sectioned marine warning into sections; a clock time is never read as 'State: districts'", () => {
    const p = parseMetText(multi.marine.textEn)!;
    expect(p).not.toBeNull();
    expect(p.sections).toHaveLength(2);
    const [a, b] = p.sections;
    expect(a!.label).toBe("Section A · Malaysian Waters (within 24 Nautical Miles)");
    expect(a!.title).toBe("THUNDERSTORMS WARNING");
    expect(a!.intro).toMatch(/over the waters of$/);
    expect(a!.areas.map((x) => x.state)).toEqual(["Perlis & Kedah", "Penang", "Perak", "Selangor", "East Johor", "Pahang", "Terengganu", "Kelantan", "Northern Sarawak", "Eastern Sabah", "Lahad Datu"]);
    expect(a!.until).toBe("5:00 AM; Friday, 11 December 2026");
    expect(a!.note).toMatch(/^This condition may cause strong winds up to 50 kmph .* small boats\.$/);
    expect(b!.label).toBe("Section B · Shipping");
    expect(b!.areas[0]!.state).toBe("Eastern part of Phuket");
    expect(b!.areas.at(-1)!.state).toBe("Palawan");
    for (const s of p.sections) for (const x of s.areas) {
      expect(x.state).not.toMatch(/\d|until|;/);
      expect(x.districts).toEqual([]);
    }
  });
  it("parses the Malay marine text with the same shape (the note's 'sehingga 50 kmsj' is not the end time)", () => {
    const p = parseMetText(multi.marine.textBm)!;
    expect(p.sections.map((s) => s.areas.length)).toEqual(parseMetText(multi.marine.textEn)!.sections.map((s) => s.areas.length));
    expect(p.sections[0]!.until).toBe("5:00 Pagi; Jumaat, 11 Disember 2026");
    expect(p.sections[0]!.note).toMatch(/^Keadaan ini boleh menyebabkan angin kencang sehingga 50 kmsj/);
  });
  it("keeps each numbered clause's state and end time", () => {
    for (const text of [multi.numbered.textEn, multi.numbered.textBm]) {
      const p = parseMetText(text)!;
      expect(p.sections).toHaveLength(2);
      expect(p.sections[0]!.areas).toEqual([{ state: "Pahang", districts: ["Cameron Highlands", "Lipis"] }]);
      expect(p.sections[1]!.areas).toEqual([{ state: "Sarawak", districts: ["Miri (Marudi, Beluru, Miri and Subis)".replace(" and ", /dan/.test(text) ? " dan " : " and ")] }]);
      expect(p.sections[0]!.until).toMatch(/^2:00/);
      expect(p.sections[1]!.until).toMatch(/^4:00/);
      expect(p.areas.map((a) => a.state)).toEqual(["Pahang", "Sarawak"]);
    }
  });
  it("falls back (null) rather than turn sentence text into a place", () => {
    expect(parseMetText("Strong winds are expected over the waters of Lahad Datu until 5: 00 AM; Friday • Samui")).toBeNull();
  });
  it("extracts structured wind, wave, and boat hazard metrics from EN and BM notes", () => {
    const en = extractMetConditions(parseMetText(multi.marine.textEn)!.sections[0]!.note);
    expect(en.conditions).toEqual([
      { kind: "wind", label: "Wind speed", value: "≤ 50 km/h" },
      { kind: "wave", label: "Wave height", value: "≤ 3.5 m" },
      { kind: "hazard", label: "Hazard", value: "Dangerous to small boats" },
    ]);
    expect(en.rest).toBeUndefined();

    const bm = extractMetConditions(parseMetText(multi.marine.textBm)!.sections[0]!.note);
    expect(bm.conditions).toEqual([
      { kind: "wind", label: "Angin kencang", value: "≤ 50 km/j" },
      { kind: "wave", label: "Ketinggian ombak", value: "≤ 3.5 m" },
      { kind: "hazard", label: "Risiko", value: "Berbahaya kepada bot-bot kecil" },
    ]);
  });
  it("structures fallback text by calming ALL-CAPS, splitting sections, and extracting bullets & conditions", () => {
    const fb = parseMetFallback("SECTION A: FOR MALAYSIAN WATERS 1) STRONG WIND AND ROUGH SEAS WARNING OVER EASTERN WATERS. Perlis • Kedah • Penang. This condition may cause strong winds up to 50 kmph and rough seas with wave height up to 3.5 metres.");
    expect(fb).toHaveLength(1);
    expect(fb[0]!.label).toBe("Section A · Malaysian Waters");
    expect(fb[0]!.conditions.map((c) => c.kind)).toEqual(["wind", "wave"]);
    expect(fb[0]!.items.length).toBeGreaterThanOrEqual(2);
  });
});
