/**
 * Radar providers behind one interface so MetMalaysia can replace RainViewer without UI changes.
 *
 * RainViewer, probed live 2026-12-04: GET https://api.rainviewer.com/public/weather-maps.json
 *   -> { version, generated, host: "https://tilecache.rainviewer.com",
 *        radar: { past: [{ time (epoch s), path: "/v2/radar/<id>" } x13, 10-min steps] } }
 *   Tile: {host}{path}/256/{z}/{x}/{y}/{color}/{smooth}_{snow}.png. Every colour scheme returns the
 *   same bytes on the free tier (Universal Blue, scheme 2). z=7 serves tiles, z=8 serves a nearly empty
 *   tile, so the map source uses maxzoom 7 and MapLibre overzooms. CORS is `*`, so browsers load tiles
 *   directly (RainViewer's 100 req/IP/min applies per visitor, not to our Worker).
 *   Attribution is mandatory: "Weather data by RainViewer" -> https://www.rainviewer.com
 */
export interface RadarFrame { time: number; tileUrl: string } // time = epoch seconds
export interface RadarResult {
  provider: string;
  attribution: { text: string; href: string };
  maxzoom: number;
  frames: RadarFrame[];
}
export interface RadarProvider { id: string; getRadar(): Promise<RadarResult> }

export const rainViewer: RadarProvider = {
  id: "rainviewer",
  async getRadar() {
    const res = await fetch("https://api.rainviewer.com/public/weather-maps.json", { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`RainViewer HTTP ${res.status}`);
    const j = (await res.json()) as { host?: string; radar?: { past?: { time: number; path: string }[] } };
    const past = j.radar?.past;
    if (!j.host || !Array.isArray(past)) throw new Error("RainViewer payload shape changed");
    return {
      provider: "rainviewer",
      attribution: { text: "Weather data by RainViewer", href: "https://www.rainviewer.com" },
      maxzoom: 7,
      frames: past.map((f) => ({ time: f.time, tileUrl: `${j.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png` })),
    };
  },
};

/** Stub: activates once a MET_API_KEY exists. The V2.1 endpoint and field names are not verified yet. */
export const metMalaysia: RadarProvider = {
  id: "metmalaysia",
  async getRadar() {
    throw new Error("MetMalaysia API V2.1 adapter is not implemented yet (needs a verified endpoint and MET_API_KEY)");
  },
};

export function pickRadarProvider(env: { MET_API_KEY?: string }): RadarProvider[] {
  // Prefer MetMalaysia when a key is present, fall back to RainViewer if it fails.
  return env.MET_API_KEY ? [metMalaysia, rainViewer] : [rainViewer];
}
