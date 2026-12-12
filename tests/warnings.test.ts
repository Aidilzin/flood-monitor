import { describe, expect, it } from "vitest";
import sample from "./fixtures/met-warning.sample.json";
import { fetchWarnings, isActive, isRelevant, parseWarnings, parseWarningsFeed, supersedeWarnings } from "../src/worker/adapters/met-warnings";

const thunder = sample.find((w) => /thunderstorm/i.test(w.warning_issue.title_en ?? ""))!;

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
  it("merges a repeated MET row (same warning, extended valid_to) into one id with the latest end", () => {
    // Seen live 2026-12-11: two rows identical except valid_to (02:00 vs 04:00 MYT).
    const extended = { ...thunder, valid_to: "2026-12-04T15:00:00" };
    const ws2 = parseWarnings([thunder, extended]);
    expect(ws2).toHaveLength(1);
    expect(ws2[0]!.valid_to_utc).toBe("2026-12-04T07:00:00.000Z"); // 15:00 MYT, the later end wins
    expect(parseWarnings([extended, thunder])[0]!.valid_to_utc).toBe("2026-12-04T07:00:00.000Z"); // order-independent
  });
  it("keeps warnings issued together for different areas apart", () => {
    const other = { ...thunder, text_en: "Thunderstorms, heavy rain and strong winds are expected over the states of Kelantan (Tumpat and Pasir Mas) until 1:00 PM." };
    const ws2 = parseWarnings([thunder, other]);
    expect(ws2).toHaveLength(2);
    expect(new Set(ws2.map((w) => w.id)).size).toBe(2);
  });
});

describe("MET reissues (supersession)", () => {
  // Seen live 2026-12-12: one strong-winds warning valid from 15 Dec was issued at 12:50, 17:40 and 21:00 MYT.
  const older = { ...thunder, warning_issue: { ...thunder.warning_issue, issued: "2026-12-04T08:15:00" }, text_en: "Earlier wording: thunderstorms over Selangor." };
  it("keeps only the latest issue of the same heading + valid_from, in either order", () => {
    for (const feed of [[older, thunder], [thunder, older]]) {
      const ws = parseWarnings(feed);
      expect(ws).toHaveLength(1);
      expect(ws[0]!.issued_at_utc).toBe("2026-12-04T01:00:00.000Z"); // 09:00 MYT beats 08:15 MYT
    }
  });
  it("keeps warnings with a different validity start apart", () => {
    expect(parseWarnings([{ ...older, valid_from: "2026-12-04T09:00:00" }, thunder])).toHaveLength(2);
  });
  it("treats a null issued time as oldest, and never supersedes equal issued times", () => {
    const [w] = parseWarnings([thunder]);
    const unknown = { ...w!, id: "x", issued_at_utc: null, text_en: "legacy" };
    expect(supersedeWarnings([unknown, w!]).map((r) => r.id)).toEqual([w!.id]);
    const twin = { ...w!, id: "y", text_en: "other area" };
    expect(supersedeWarnings([w!, twin])).toHaveLength(2);
  });
  it("parseWarningsFeed counts rejected and total rows", () => {
    const feed = parseWarningsFeed([{ nonsense: true }, ...sample]);
    expect(feed.rejected).toBe(1);
    expect(feed.total).toBe(sample.length + 1);
    expect(feed.records).toEqual(parseWarnings(sample));
  });
});

describe("fetchWarnings: only a clean, complete feed may retire warnings", () => {
  const stub = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
  it("throws on HTTP errors, invalid JSON, a non-array payload and timeouts", async () => {
    await expect(fetchWarnings(stub("oops", 500))).rejects.toThrow(/HTTP 500/);
    await expect(fetchWarnings(stub("<html>maintenance</html>"))).rejects.toThrow();
    await expect(fetchWarnings(stub(JSON.stringify({ error: "rate limited" })))).rejects.toThrow();
    const timeout = (async () => { throw new DOMException("The operation timed out.", "TimeoutError"); }) as unknown as typeof fetch;
    await expect(fetchWarnings(timeout)).rejects.toThrow(/timed out/);
  });
  it("marks a feed with a malformed row, or an empty array, as incomplete", async () => {
    expect((await fetchWarnings(stub(JSON.stringify([{ nonsense: true }, ...sample])))).complete).toBe(false);
    expect(await fetchWarnings(stub("[]"))).toEqual({ records: [], complete: false });
  });
  it("marks a clean feed as complete", async () => {
    const feed = await fetchWarnings(stub(JSON.stringify(sample)));
    expect(feed.complete).toBe(true);
    expect(feed.records).toEqual(parseWarnings(sample));
  });
});
