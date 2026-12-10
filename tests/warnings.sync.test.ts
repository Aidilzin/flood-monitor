import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import sample from "./fixtures/met-warning.sample.json";
import { parseWarnings } from "../src/worker/adapters/met-warnings";
import { activeWarningsFromDb, syncWarnings, type SyncSummary } from "../src/worker/services/sync";

let env: Env;
let dispose: () => Promise<void>;
const thunder = sample.find((w) => /thunderstorm/i.test(w.warning_issue.title_en ?? ""))!;
const NOW = "2026-12-04T02:00:00.000Z"; // 10:00 MYT: inside the sample thunderstorm warning (08:00–13:00 MYT)
const summary = (): SyncSummary => ({
  ok: true, jps: "", warnings: "", eonet: "", stations: 0, rainfallStations: 0, persisted: 0, stationRowsWritten: 0,
  historyRowsWritten: 0, warningsStored: 0, eonetEvents: 0, clusters: 0, reportsPurged: 0, ms: 0, errors: [],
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
