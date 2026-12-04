import { describe, expect, it } from "vitest";
import { computeRiseRate, estMinutesToDanger } from "../src/worker/services/rise";

const min = 60_000, T0 = Date.parse("2026-12-04T00:00:00Z");
describe("rise velocity", () => {
  it("is null with fewer than 2 readings or a span under 15 minutes", () => {
    expect(computeRiseRate([])).toBeNull();
    expect(computeRiseRate([{ t: T0, v: 1 }])).toBeNull();
    expect(computeRiseRate([{ t: T0, v: 1 }, { t: T0 + 10 * min, v: 2 }])).toBeNull();
  });
  it("uses earliest and latest readings: +0.15 m over 1 h = 0.15 m/hr", () => {
    expect(computeRiseRate([{ t: T0 + 60 * min, v: 2.15 }, { t: T0, v: 2.0 }])).toBe(0.15);
  });
  it("ignores readings older than 120 min before the latest", () => {
    const r = computeRiseRate([{ t: T0, v: 0 }, { t: T0 + 150 * min, v: 5 }, { t: T0 + 210 * min, v: 5.3 }]);
    expect(r).toBe(0.3); // window is 150..210 min only (0.3 m in 1 h)
  });
  it("falling water gives a negative rate", () => {
    expect(computeRiseRate([{ t: T0, v: 3 }, { t: T0 + 30 * min, v: 2.9 }])).toBe(-0.2);
  });
  it("estimates minutes to danger only when rising, below danger and within 24 h", () => {
    expect(estMinutesToDanger(2.0, 2.5, 0.25)).toBe(120);
    expect(estMinutesToDanger(2.0, 2.5, -0.1)).toBeNull();
    expect(estMinutesToDanger(2.6, 2.5, 0.2)).toBeNull();
    expect(estMinutesToDanger(2.0, null, 0.2)).toBeNull();
    expect(estMinutesToDanger(1, 9, 0.05)).toBeNull(); // 160 h away
  });
});
