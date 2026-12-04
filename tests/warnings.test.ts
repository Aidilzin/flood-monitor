import { describe, expect, it } from "vitest";
import sample from "./fixtures/met-warning.sample.json";
import { isActive, isRelevant, parseWarnings } from "../src/worker/adapters/met-warnings";

describe("MET warnings", () => {
  const ws = parseWarnings(sample);
  it("converts naive MYT timestamps to UTC and derives stable ids", () => {
    expect(ws[0]!.valid_from_utc).toBe("2026-12-02T16:00:00.000Z"); // 2026-12-03T00:00 MYT
    expect(parseWarnings(sample)[0]!.id).toBe(ws[0]!.id);
    expect(new Set(ws.map((w) => w.id)).size).toBe(ws.length);
  });
  it("only rain/thunderstorm warnings are relevant; marine warnings are not", () => {
    const rel = ws.filter(isRelevant).map((w) => w.title_en);
    expect(rel.every((t) => /thunderstorm/i.test(t ?? ""))).toBe(true);
    expect(ws.some((w) => /rough seas/i.test(w.title_en ?? "") && isRelevant(w))).toBe(false);
  });
  it("active only between valid_from and valid_to; null dates (No Advisory) are inactive", () => {
    const t = ws.find((w) => /thunderstorm/i.test(w.title_en ?? ""))!;
    expect(isActive(t, Date.parse("2026-12-04T01:00:00Z"))).toBe(true);
    expect(isActive(t, Date.parse("2026-12-04T09:00:00Z"))).toBe(false);
    expect(isActive({ ...t, valid_from_utc: null, valid_to_utc: null }, Date.now())).toBe(false);
  });
  it("tolerates a malformed record without dropping the rest", () => {
    expect(parseWarnings([{ nonsense: true }, ...sample]).length).toBe(ws.length);
  });
});
