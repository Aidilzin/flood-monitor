import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import worker from "../src/worker/index";
import { runSync } from "../src/worker/services/sync";
import { TRIM_KEYS } from "../src/worker/adapters/jps";

let env: Env;
let dispose: () => Promise<void>;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const auth = { authorization: "Bearer dev-sync-token-change-me", "content-type": "application/json" };

/** "dd/MM/yyyy HH:mm" in MYT for `minAgo` minutes ago. */
function jpsTime(minAgo: number): string {
  const d = new Date(Date.now() + 8 * 3600_000 - minAgo * 60_000), p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
function rows(n = 120) {
  const out: Record<string, string>[] = Array.from({ length: n }, (_, i) => ({
    a: `ING${i}`, b: `Gauge ${i}`, c: "3.1", d: "101.6", e: "Klang", f: "SELANGOR", i: "RF,WL", m: "2.0", n: "Normal", o: "1.5", q: jpsTime(10), s: "Rising", u: "0", x: "No Rainfall",
  }));
  out.push({ ...out[0]!, a: "FAKE-DANGER", b: "Fake danger", n: "Danger", m: "-9999", o: "19", q: "23/05/2025 11:45" }); // must be neutralised
  out.push({ ...out[0]!, a: "RAIN-ONLY", i: "RF" });
  return out;
}
const post = (body: unknown, headers: Record<string, string> = auth) =>
  worker.fetch(new Request("https://x.test/api/admin/ingest-jps", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) }), env, ctx);

beforeAll(async () => {
  const p = await getPlatformProxy<Env>({ persist: false });
  env = p.env; dispose = p.dispose;
  const sql = readFileSync("migrations/0001_init.sql", "utf8").replace(/--.*$/gm, "");
  for (const stmt of sql.split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)) await env.DB.exec(stmt);
  // The cron's warnings fetch must not hit the network in tests.
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json([])));
});
afterAll(async () => { vi.unstubAllGlobals(); await dispose?.(); });

describe("POST /api/admin/ingest-jps", () => {
  it("requires the bearer token", async () => {
    expect((await post(rows(), { "content-type": "application/json" })).status).toBe(401);
    expect((await post(rows(), { authorization: "Bearer nope" })).status).toBe(401);
  });

  it("rejects malformed bodies without touching D1", async () => {
    expect((await post("not json")).status).toBe(400);
    expect((await post([{ a: "1" }])).status).toBe(400); // too few rows
    expect((await post(rows().map((r, i) => (i === 7 ? { ...r, m: { evil: true } } : r)))).status).toBe(400); // non-string value
    expect((await env.DB.prepare("SELECT count(*) c FROM stations").first<{ c: number }>())!.c).toBe(0);
  });

  it("classifies uploaded rows server-side, persists pilot stations and publishes the R2 snapshot", async () => {
    const res = await post(rows());
    expect(res.status).toBe(200);
    const sum = (await res.json()) as { ok: boolean; jps: string; stations: number; persisted: number; stationRowsWritten: number; historyRowsWritten: number };
    expect(sum).toMatchObject({ ok: true, jps: "ok", stations: 121, persisted: 121 }); // 120 + the fake; rain-only skipped
    expect(sum.stationRowsWritten).toBe(121); expect(sum.historyRowsWritten).toBe(120); // faulty gauge gets no history row
    const fake = await env.DB.prepare("SELECT status,health FROM stations WHERE station_id='FAKE-DANGER'").first<{ status: string; health: string }>();
    expect(fake).toEqual({ status: "UNKNOWN", health: "FAULTY" });
    const latest = (await (await env.BUCKET.get("snapshots/latest.json"))!.json()) as { meta: { counts: Record<string, number> } };
    expect(latest.meta.counts).toMatchObject({ live: 120, faulty: 1, danger: 0 });
  });

  it("same data again writes nothing (same diffing as the cron)", async () => {
    const sum = (await (await post(rows())).json()) as { stationRowsWritten: number; historyRowsWritten: number };
    expect(sum.stationRowsWritten).toBe(0); expect(sum.historyRowsWritten).toBe(0);
  });
});

describe("JPS_MODE=external", () => {
  it("the cron skips the JPS fetch and keeps serving the last ingested stations", async () => {
    const fetched: string[] = [];
    vi.stubGlobal("fetch", (u: RequestInfo | URL) => { fetched.push(String(u)); return Promise.resolve(Response.json([])); });
    const sum = await runSync({ ...env, JPS_MODE: "external" } as unknown as Env);
    expect(sum.jps).toBe("external");
    expect(sum.ok).toBe(true);
    expect(fetched.some((u) => u.includes("publicinfobanjir"))).toBe(false);
    expect(await env.BUCKET.head("snapshots/latest.json")).not.toBeNull();
  });
  it("TRIM_KEYS matches the external script", () => {
    const m = /const KEYS = (\[[^\]]+\])/.exec(readFileSync("scripts/external-jps-sync.mjs", "utf8"))!;
    expect(JSON.parse(m[1]!)).toEqual([...TRIM_KEYS]);
  });
});
