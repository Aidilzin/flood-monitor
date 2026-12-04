import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import worker from "../src/worker/index";
import { sniffImage } from "../src/worker/routes/reports";

// Real local D1 / KV / R2 from wrangler's platform proxy, with Turnstile's siteverify stubbed.
let env: Env;
let dispose: () => Promise<void>;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

const PNG = (seed: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed, seed + 1, 3, 4, 5, 6, 7, 8]);
let ip = "203.0.113.1";

function post(fields: Record<string, string>, image?: Uint8Array, mime = "image/png") {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  if (image) f.set("image", new File([image as BlobPart], "p.png", { type: mime }));
  return worker.fetch(new Request("https://x.test/api/reports", { method: "POST", body: f, headers: { "cf-connecting-ip": ip } }), env, ctx);
}
const ok = { lat: "3.139", lng: "101.687", depth: "knee", "cf-turnstile-response": "tok" };

beforeAll(async () => {
  const p = await getPlatformProxy<Env>({ persist: false });
  env = p.env; dispose = p.dispose;
  const sql = readFileSync("migrations/0001_init.sql", "utf8").replace(/--.*$/gm, "");
  for (const stmt of sql.split(";").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)) await env.DB.exec(stmt);
});
afterAll(async () => { vi.unstubAllGlobals(); await dispose?.(); });
beforeEach(() => {
  ip = `203.0.113.${Math.floor(Math.random() * 200) + 1}`; // fresh client so rate limits do not leak between tests
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (u: RequestInfo | URL, i?: RequestInit) =>
    String(u).includes("turnstile/v0/siteverify")
      ? Promise.resolve(Response.json({ success: String((i?.body as URLSearchParams).get("response")) !== "bad" }))
      : real(u, i));
});

describe("POST /api/reports", () => {
  it("accepts a report with a photo, stores the SHA-256, and saves no IP anywhere", async () => {
    const res = await post(ok, PNG(10));
    expect(res.status).toBe(201);
    const row = await env.DB.prepare("SELECT * FROM citizen_reports").first<Record<string, unknown>>();
    expect(row!.image_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(String(row!.media_r2_key)).toMatch(/^reports\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.png$/);
    expect(JSON.stringify(row)).not.toContain(ip);
    expect(row!.trust_tier).toBe("UNVERIFIED"); // no snapshot/warnings in the empty test world
    const media = await worker.fetch(new Request(`https://x.test/api/media/${row!.media_r2_key}`), env, ctx);
    expect(media.status).toBe(200); expect(media.headers.get("content-type")).toBe("image/png");
  });

  it("rejects an exact duplicate photo (same SHA-256) submitted from elsewhere", async () => {
    expect((await post(ok, PNG(20))).status).toBe(201);
    ip = "198.51.100.77";
    const dup = await post({ ...ok, lat: "3.20", lng: "101.70" }, PNG(20));
    expect(dup.status).toBe(409);
    expect((await post({ ...ok, lat: "3.21", lng: "101.71" }, PNG(21))).status).toBe(201); // a different photo is fine
  });

  it("verifies Turnstile server-side", async () => {
    expect((await post({ ...ok, "cf-turnstile-response": "bad" })).status).toBe(403);
    expect((await post({ lat: ok.lat, lng: ok.lng, depth: ok.depth })).status).toBe(403);
  });

  it("rejects fake images by magic bytes, oversized files, bad depth and out-of-Malaysia points", async () => {
    expect((await post(ok, new Uint8Array(64).fill(65), "image/png")).status).toBe(415);
    expect((await post(ok, new Uint8Array(5 * 1024 * 1024 + 1).map(() => 0).fill(0x89, 0, 1))).status).toBe(413);
    expect((await post({ ...ok, depth: "ocean" })).status).toBe(400);
    expect((await post({ ...ok, lat: "51.5", lng: "-0.12" })).status).toBe(400);
  });

  it("limits a client to 5 reports per window and one report per cell", async () => {
    for (let i = 0; i < 5; i++) expect((await post({ ...ok, lat: String(3.3 + i * 0.05), lng: "101.9" })).status).toBe(201);
    expect((await post({ ...ok, lat: "3.9", lng: "101.9" })).status).toBe(429);
    ip = "198.51.100.200";
    expect((await post({ ...ok, lat: "2.5", lng: "102.5" })).status).toBe(201);
    expect((await post({ ...ok, lat: "2.5", lng: "102.5" })).status).toBe(429); // same cell again
  });
});

describe("misc API", () => {
  it("media route refuses keys that are not report uploads", async () => {
    const r = await worker.fetch(new Request("https://x.test/api/media/snapshots/latest.json"), env, ctx);
    expect(r.status).toBe(404);
  });
  it("admin sync requires the bearer token", async () => {
    expect((await worker.fetch(new Request("https://x.test/api/admin/sync", { method: "POST" }), env, ctx)).status).toBe(401);
  });
  it("sniffImage recognises JPEG / PNG / WebP only", () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImage(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull();
  });
});
