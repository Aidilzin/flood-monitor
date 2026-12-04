import type { Bundle, RadarData } from "./types";

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { msg = ((await r.json()) as { error?: string }).error ?? msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return (await r.json()) as T;
}

let inflightSnapshot: Promise<Bundle> | null = null;
export const fetchSnapshot = (bust?: boolean) => {
  if (bust) return json<Bundle>(`/api/snapshot?v=${Date.now()}`);
  if (!inflightSnapshot) {
    inflightSnapshot = json<Bundle>("/api/snapshot").finally(() => { inflightSnapshot = null; });
  }
  return inflightSnapshot;
};
export const fetchRadar = () => json<RadarData>("/api/radar");
export const fetchConfig = () => json<{ turnstileSiteKey: string }>("/api/config");
export const fetchHistory = (id: string) =>
  json<{ points: { t: string; v: number }[] }>(`/api/stations/${encodeURIComponent(id)}/history`);
export const postReport = (form: FormData) =>
  json<{ id: string; trust_tier: string; summary: string }>("/api/reports", { method: "POST", body: form });

export const fetchOutlines = () => json<import("./regions").Outlines>("/geo/outlines.json");
