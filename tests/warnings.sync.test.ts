import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import sample from "./fixtures/met-warning.sample.json";
import { fetchWarnings, parseWarnings } from "../src/worker/adapters/met-warnings";
import { activeWarningsFromDb, syncWarnings, type SyncSummary } from "../src/worker/services/sync";

let env: Env;
let dispose: () => Promise<void>;
const thunder = sample.find((w) => /thunderstorm/i.test(w.warning_issue.title_en ?? ""))!;
const NOW = "2026-12-04T02:00:00.000Z"; // 10:00 MYT: inside the sample thunderstorm warning (08:00–13:00 MYT)
const summary = (): SyncSummary => ({
  ok: true, jps: "", warnings: "", eonet: "", stations: 0, rainfallStations: 0, persisted: 0, stationRowsWritten: 0,
  historyRowsWritten: 0, warningsStored: 0, warningsDeactivated: 0, eonetEvents: 0, clusters: 0, reportsPurged: 0, ms: 0, errors: [],
});
const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM weather_warnings").first<{ n: number }>())!.n;

beforeAll(async () => {
  const p = await getPlatformProxy<Env>({ persist: false });
  env = p.env; dispose = p.dispose;
  const sql = readFileSync("migrations/0001_init.sql", "utf8").replace(/--.*$/gm, "");
  for (const stmt of sql.split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)) await env.DB.exec(stmt);
});
afterAll(async () => { await dispose?.(); });
beforeEach(async () => { await env.DB.exec("DELETE FROM weather_warnings"); });

describe("syncWarnings with duplicate MET rows", () => {
  it("stores a repeated warning once, with the latest end, instead of aborting the batch", async () => {
    const extended = { ...thunder, valid_to: "2026-12-04T15:00:00" };
    // Bypass parseWarnings' own de-duplication to prove the D1 write path is safe by itself.
    const raw = [...parseWarnings([thunder]), ...parseWarnings([extended])];
    expect(raw[0]!.id).toBe(raw[1]!.id);
    await expect(syncWarnings(env, raw, NOW, summary())).resolves.toBeUndefined();
    expect(await count()).toBe(1);
    const row = await env.DB.prepare("SELECT valid_to_utc FROM weather_warnings").first<{ valid_to_utc: string }>();
    expect(row!.valid_to_utc).toBe("2026-12-04T07:00:00.000Z");
  });

  it("is idempotent across runs and picks up an extension", async () => {
    await syncWarnings(env, parseWarnings([thunder]), NOW, summary());
    await syncWarnings(env, parseWarnings([thunder]), NOW, summary());
    expect(await count()).toBe(1);
    const s = summary();
    await syncWarnings(env, parseWarnings([{ ...thunder, valid_to: "2026-12-04T15:00:00" }]), NOW, s);
    expect(s.warningsStored).toBe(1);
    expect(await count()).toBe(1);
    expect((await activeWarningsFromDb(env, NOW))[0]!.valid_to_utc).toBe("2026-12-04T07:00:00.000Z");
  });

  it("shows one warning when a legacy-id row and its re-keyed twin coexist", async () => {
    const [w] = parseWarnings([thunder]);
    await syncWarnings(env, [w!], NOW, summary());
    await env.DB.prepare("INSERT INTO weather_warnings (id,heading_en,heading_bm,text_en,text_bm,instruction_en,instruction_bm,valid_from_utc,valid_to_utc,issued_at_utc,is_active,updated_at_utc) VALUES ('legacy-id',?,?,?,?,?,?,?,?,?,1,?)")
      .bind(w!.heading_en, w!.heading_bm, w!.text_en, w!.text_bm, w!.instruction_en, w!.instruction_bm, w!.valid_from_utc, "2026-12-04T04:00:00.000Z", w!.issued_at_utc, NOW).run();
    const active = await activeWarningsFromDb(env, NOW);
    expect(active).toHaveLength(1);
    expect(active[0]!.valid_to_utc).toBe(w!.valid_to_utc); // 05:00Z beats the legacy 04:00Z
  });
});

describe("syncWarnings retires reissued and cancelled warnings", () => {
  // Same warning (heading + valid_from), issued earlier with different wording: MET has since reissued it.
  const older = { ...thunder, warning_issue: { ...thunder.warning_issue, issued: "2026-12-04T08:15:00" }, text_en: "Earlier wording: thunderstorms over Selangor." };
  const wind = sample.find((w) => /strong wind/i.test(w.warning_issue.title_en ?? "") && w.valid_from === "2026-12-04T08:00:00")!;
  const noAdvisory = sample.find((w) => w.heading_en === "No Advisory")!;
  const idOf = (raw: unknown) => parseWarnings([raw])[0]!.id;
  const activeFlag = async (id: string) =>
    (await env.DB.prepare("SELECT is_active FROM weather_warnings WHERE id = ?").bind(id).first<{ is_active: number }>())?.is_active;
  const activeIds = async () => (await activeWarningsFromDb(env, NOW)).map((w) => w.id).sort();
  const insertRaw = (id: string, w: ReturnType<typeof parseWarnings>[number], issued: string | null) =>
    env.DB.prepare("INSERT INTO weather_warnings (id,heading_en,heading_bm,text_en,text_bm,instruction_en,instruction_bm,valid_from_utc,valid_to_utc,issued_at_utc,is_active,updated_at_utc) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)")
      .bind(id, w.heading_en, w.heading_bm, w.text_en, w.text_bm, w.instruction_en, w.instruction_bm, w.valid_from_utc, w.valid_to_utc, issued, NOW).run();

  it("a newer issue retires the older one already in D1, even without reconciliation", async () => {
    await syncWarnings(env, parseWarnings([older]), NOW, summary());
    expect(await activeIds()).toEqual([idOf(older)]);
    const s = summary();
    await syncWarnings(env, parseWarnings([thunder]), NOW, s);
    expect(await activeFlag(idOf(older))).toBe(0);
    expect(await activeFlag(idOf(thunder))).toBe(1);
    expect(s.warningsDeactivated).toBe(1);
    expect(await activeIds()).toEqual([idOf(thunder)]);
  });

  it("stores only the latest issue when one feed carries both", async () => {
    // Bypass parseWarnings' own supersession to prove syncWarnings applies it too.
    await syncWarnings(env, [...parseWarnings([older]), ...parseWarnings([thunder])], NOW, summary());
    expect(await count()).toBe(1);
    expect(await activeIds()).toEqual([idOf(thunder)]);
  });

  it("supersedes a legacy row whose issued time is unknown (NULL)", async () => {
    await insertRaw("legacy-null", parseWarnings([older])[0]!, null);
    await syncWarnings(env, parseWarnings([thunder]), NOW, summary());
    expect(await activeFlag("legacy-null")).toBe(0);
    expect(await activeIds()).toEqual([idOf(thunder)]);
  });

  it("a clean feed retires a warning MET dropped, and reactivates it if it comes back", async () => {
    await syncWarnings(env, parseWarnings([thunder, wind]), NOW, summary(), { reconcile: true });
    expect(await activeIds()).toEqual([idOf(thunder), idOf(wind)].sort());
    const s = summary();
    await syncWarnings(env, parseWarnings([thunder]), NOW, s, { reconcile: true });
    expect(await activeFlag(idOf(wind))).toBe(0);
    expect(s.warningsDeactivated).toBe(1);
    expect(await activeIds()).toEqual([idOf(thunder)]);
    const back = summary();
    await syncWarnings(env, parseWarnings([thunder, wind]), NOW, back, { reconcile: true });
    expect(back.warningsStored).toBe(1);
    expect(await activeIds()).toEqual([idOf(thunder), idOf(wind)].sort());
  });

  it("a clean feed of only \"No Advisory\" retires every warning", async () => {
    await syncWarnings(env, parseWarnings([thunder, wind]), NOW, summary(), { reconcile: true });
    await syncWarnings(env, parseWarnings([noAdvisory]), NOW, summary(), { reconcile: true });
    expect(await activeIds()).toEqual([]);
  });

  it("retires a legacy-id twin on a clean feed", async () => {
    const [w] = parseWarnings([thunder]);
    await syncWarnings(env, [w!], NOW, summary());
    await insertRaw("legacy-id", w!, w!.issued_at_utc);
    await syncWarnings(env, [w!], NOW, summary(), { reconcile: true });
    expect(await activeFlag("legacy-id")).toBe(0);
    expect(await activeIds()).toEqual([w!.id]);
  });

  it("a failed or incomplete fetch leaves active warnings untouched", async () => {
    await syncWarnings(env, parseWarnings([thunder, wind]), NOW, summary(), { reconcile: true });
    const both = [idOf(thunder), idOf(wind)].sort();
    // Timeout / HTTP error / parse failure: fetchWarnings throws, so the sync passes null (or never calls it).
    await syncWarnings(env, null, NOW, summary());
    expect(await activeIds()).toEqual(both);
    // A 200 with a malformed row is incomplete: the caller passes reconcile: feed.complete (false).
    const stub = (async () => new Response(JSON.stringify([{ nonsense: true }, thunder]))) as unknown as typeof fetch;
    const feed = await fetchWarnings(stub);
    expect(feed.complete).toBe(false);
    await syncWarnings(env, feed.records, NOW, summary(), { reconcile: feed.complete });
    expect(await activeIds()).toEqual(both);
    // So is an empty array.
    const empty = await fetchWarnings((async () => new Response("[]")) as unknown as typeof fetch);
    await syncWarnings(env, empty.records, NOW, summary(), { reconcile: empty.complete });
    expect(await activeIds()).toEqual(both);
  });
});
