import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { REGIONS } from "../../shared/constants";
import type { RegionKey } from "../regions";
import { BASEMAP, type Theme } from "../theme";
import type { Bundle, ClusterProps, RadarData, Selection } from "../types";

// Self-hosted worker file: works under Vite dev and under a strict CSP (worker-src 'self').
maplibregl.setWorkerUrl(workerUrl);

export type { RegionKey };
export interface MapHandle {
  flyToRegion(r: RegionKey): void;
  flyToPoint(lng: number, lat: number, zoom?: number, bottomPad?: number): void;
  /** Location under the crosshair (accounts for the bottom bar covering part of the map). */
  crosshairPoint(): { lat: number; lng: number };
  center(): { lng: number; lat: number };
  zoomIn(): void;
  zoomOut(): void;
  /** Centre on the user's position; resolves with it, rejects when geolocation is unavailable or denied. */
  locate(): Promise<{ lng: number; lat: number } | void>;
}

const PALETTE = {
  light: { halo: "#ffffff", ring: "#0f172a" },
  dark: { halo: "#0b0f17", ring: "#f8fafc" },
} as const;
/** Marker radius at the default zoom (~10): normal 5, alert 7.5, warning 9.5, danger 11.5; scaled gently with zoom. */
const radius = (base: number) => ["interpolate", ["linear"], ["zoom"], 5, base * 0.6, 10, base, 14, base * 1.3] as never;

const TIER_COLOR = { UNVERIFIED: "#64748b", LIKELY: "#f59e0b", CONFIRMED: "#dc2626" } as const;
const DEPTH_WAVES = { ankle: 1, knee: 2, waist: 3, impassable: 0 } as const;

function clusterElement(p: ClusterProps, selected: boolean): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "cluster-pin";
  el.setAttribute("aria-label", `${p.tier} flood report cluster, ${p.count} report(s), ${p.maxDepth}`);
  const color = TIER_COLOR[p.tier];
  const dashed = p.tier === "UNVERIFIED" ? 'stroke-dasharray="3 2"' : "";
  const waves = DEPTH_WAVES[p.maxDepth];
  const icon = waves === 0
    ? `<path d="M9 9l10 10M19 9L9 19" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`
    : Array.from({ length: waves }, (_, i) => `<path d="M7 ${20 - i * 5}c2-2 3 2 5 0s3 2 5 0 3 2 4 0" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>`).join("");
  el.dataset.selected = String(selected);
  el.innerHTML = `<svg width="44" height="44" viewBox="0 0 28 28"><circle class="sel-ring" cx="14" cy="14" r="13.4" fill="none" style="stroke:var(--cta-bg)" stroke-width="1.6"/><circle cx="14" cy="14" r="11.2" fill="${color}" stroke="#fff" stroke-width="1.4" ${dashed}/>${icon}</svg>`;
  const badge = document.createElement("span");
  badge.textContent = p.count > 1 ? `${p.count}` : p.tier[0]!;
  badge.style.cssText = "position:absolute;right:-2px;top:-2px;min-width:16px;height:16px;border-radius:8px;background:#0f172a;color:#fff;font:700 10px/16px system-ui;text-align:center;padding:0 3px";
  el.style.cssText = "position:relative;background:none;border:0;padding:0;width:44px;height:44px";
  el.appendChild(badge);
  return el;
}

interface Props {
  ref?: Ref<MapHandle>;
  bundle: Bundle | null;
  showStaleFaulty: boolean;
  showNormal: boolean;
  radar: RadarData | null;
  radarOn: boolean;
  radarFrame: number;
  theme: Theme;
  selectedId: string | null;
  /** Readings older than an hour: dim and hollow the gauge dots. */
  stale: boolean;
  onSelect: (s: Selection | null) => void;
  crosshair: boolean;
  initialRegion: RegionKey;
  /** px of the map bottom covered by the report bar; the crosshair centres in what is left. */
  inset: number;
}

const STATUS_LAYERS = [
  { id: "st-normal", status: "NORMAL", color: "#10b981", opacity: 0.7, base: 5, halo: 1 },
  { id: "st-alert", status: "ALERT", color: "#eab308", opacity: 1, base: 7.5, halo: 1.5 },
  { id: "st-warning", status: "WARNING", color: "#f97316", opacity: 1, base: 9.5, halo: 2 },
  { id: "st-danger", status: "DANGER", color: "#dc2626", opacity: 1, base: 11.5, halo: 2 },
] as const;

export function MapView({ ref, bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, theme, selectedId, stale, onSelect, crosshair, initialRegion, inset }: Props) {
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const clusterMk = useRef(new Map<string, { el: HTMLElement; m: maplibregl.Marker; sig: string }>());
  const rippleMk = useRef(new Map<string, maplibregl.Marker>());
  const radarSt = useRef<{ active: "a" | "b" | null; url: string; token: number }>({ active: null, url: "", token: 0 });
  const userDot = useRef<maplibregl.Marker | null>(null);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const latest = useRef({ bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, selectedId, theme, stale });
  latest.current = { bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, selectedId, theme, stale };

  useImperativeHandle(ref, () => ({
    flyToRegion(r) {
      const m = mapRef.current; if (!m) return;
      const reg = REGIONS[r];
      m.flyTo({ center: reg.center, zoom: reg.zoom, essential: true });
    },
    flyToPoint(lng, lat, zoom = 15, bottomPad) { const m = mapRef.current; if (m) m.flyTo({ center: [lng, lat], zoom: Math.max(m.getZoom(), zoom), padding: { bottom: bottomPad ?? insetRef.current }, essential: true }); },
    crosshairPoint() {
      const m = mapRef.current!, box_ = box.current!;
      const p = m.unproject([box_.clientWidth / 2, (box_.clientHeight - insetRef.current) / 2]);
      return { lat: p.lat, lng: p.lng };
    },
    center() { const c = mapRef.current?.getCenter(); return { lng: c?.lng ?? 0, lat: c?.lat ?? 0 }; },
    zoomIn() { mapRef.current?.zoomIn({ duration: 200 }); },
    zoomOut() { mapRef.current?.zoomOut({ duration: 200 }); },
    locate() {
      return new Promise<{ lng: number; lat: number } | void>((res, rej) => {
        if (!navigator.geolocation) { rej(new Error("Location is not available on this device")); return; }
        navigator.geolocation.getCurrentPosition((p) => {
          const m = mapRef.current; if (!m) { res(); return; }
          const ll: [number, number] = [p.coords.longitude, p.coords.latitude];
          if (!userDot.current) {
            const d = document.createElement("div");
            d.style.cssText = "width:16px;height:16px;border-radius:50%;background:#0369a1;border:3px solid #fff;box-shadow:0 0 0 1px rgba(15,23,42,.25),0 2px 6px rgba(15,23,42,.35)";
            d.setAttribute("aria-hidden", "true");
            userDot.current = new maplibregl.Marker({ element: d }).setLngLat(ll).addTo(m);
          } else userDot.current.setLngLat(ll);
          m.flyTo({ center: ll, zoom: Math.max(m.getZoom(), 13), essential: true });
          res({ lng: ll[0], lat: ll[1] });
        }, () => rej(new Error("Location permission denied or unavailable")), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
      });
    },
  }));

  /** Stations source plus keyed marker diffs. Runs only when the snapshot changes, never per radar frame. */
  function syncData() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { bundle: b, selectedId: sid } = latest.current;
    (map.getSource("stations") as maplibregl.GeoJSONSource | undefined)?.setData((b?.stations ?? { type: "FeatureCollection", features: [] }) as never);

    // Report-cluster pins: only add, replace or remove the ones whose data changed.
    const want = new Map((b?.clusters.features ?? []).map((f) => [f.properties.id, f]));
    const sig = (p: ClusterProps) => `${p.updated}|${p.count}|${p.maxDepth}|${p.tier}`;
    for (const [id, x] of clusterMk.current) { const f = want.get(id); if (!f || x.sig !== sig(f.properties)) { x.m.remove(); clusterMk.current.delete(id); } }
    for (const [id, f] of want) {
      if (clusterMk.current.has(id)) continue;
      const el = clusterElement(f.properties, id === sid); el.style.zIndex = "2";
      el.addEventListener("click", (ev) => { ev.stopPropagation(); onSelectRef.current({ kind: "cluster", props: f.properties }); });
      clusterMk.current.set(id, { el, m: new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map), sig: sig(f.properties) });
    }

    // Danger gauges get a CSS ripple (compositor-only) instead of a per-frame WebGL paint update.
    const danger = new Map((b?.stations.features ?? []).filter((f) => f.properties.health === "LIVE" && f.properties.status === "DANGER").map((f) => [f.properties.id, f]));
    for (const [id, m] of rippleMk.current) if (!danger.has(id)) { m.remove(); rippleMk.current.delete(id); }
    for (const [id, f] of danger) {
      if (rippleMk.current.has(id)) continue;
      const el = document.createElement("div"); el.className = "uv-ripple"; el.setAttribute("aria-hidden", "true"); el.style.zIndex = "1";
      el.innerHTML = '<span class="uv-ripple-ring"></span><span class="uv-ripple-ring"></span>';
      rippleMk.current.set(id, new maplibregl.Marker({ element: el, pitchAlignment: "map" }).setLngLat(f.geometry.coordinates).addTo(map));
    }
  }

  function syncVisibility() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { showStaleFaulty: bad, showNormal: normal } = latest.current;
    map.setLayoutProperty("st-inactive", "visibility", bad ? "visible" : "none");
    map.setLayoutProperty("st-normal", "visibility", normal ? "visible" : "none");
  }

  /** Readings older than an hour: dim every status colour and hollow the normal dots so green cannot be read as "safe". */
  function applyStale() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const st = latest.current.stale;
    for (const l of STATUS_LAYERS) {
      if (!map.getLayer(l.id)) continue;
      const o = st ? (l.status === "NORMAL" ? 0.12 : 0.45) : l.opacity;
      map.setPaintProperty(l.id, "circle-opacity", o);
      map.setPaintProperty(l.id, "circle-stroke-opacity", st ? (l.status === "NORMAL" ? 0.7 : 0.45) : l.opacity);
      if (l.status === "NORMAL") { map.setPaintProperty(l.id, "circle-stroke-color", st ? l.color : PALETTE[latest.current.theme].halo); map.setPaintProperty(l.id, "circle-stroke-width", st ? 1.5 : l.halo); }
    }
  }

  /** Radar double buffer: the next frame loads into the hidden layer and is swapped in once it is drawn, so playback never blanks or reloads the visible frame. */
  function syncRadar() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { radar: rd, radarOn: on, radarFrame: fr } = latest.current;
    const frame = rd?.frames[fr], st = radarSt.current;
    if (!(on && rd && frame)) {
      for (const k of ["a", "b"]) if (map.getLayer(`radar-${k}`)) map.setLayoutProperty(`radar-${k}`, "visibility", "none");
      st.active = null; st.url = ""; st.token++; return;
    }
    for (const k of ["a", "b"] as const) {
      const id = `radar-${k}`;
      if (!map.getSource(id)) {
        map.addSource(id, { type: "raster", tiles: [frame.tileUrl], tileSize: 256, maxzoom: rd.maxzoom });
        map.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": 0, "raster-fade-duration": 0, "raster-opacity-transition": { duration: 0, delay: 0 } } as never }, "st-inactive");
      }
      map.setLayoutProperty(id, "visibility", "visible");
    }
    if (st.active === null) { map.setPaintProperty("radar-a", "raster-opacity", 0.65); map.setPaintProperty("radar-b", "raster-opacity", 0); st.active = "a"; st.url = frame.tileUrl; return; }
    if (st.url === frame.tileUrl) return;
    const next = st.active === "a" ? "b" : "a", id = `radar-${next}`, token = ++st.token;
    let done = false;
    const swap = () => {
      if (done || token !== st.token) return; done = true; map.off("sourcedata", onData);
      map.setPaintProperty(id, "raster-opacity", 0.65); map.setPaintProperty(`radar-${st.active}`, "raster-opacity", 0);
      st.active = next; st.url = frame.tileUrl;
    };
    const onData = (e: maplibregl.MapSourceDataEvent) => { if (e.sourceId === id && e.isSourceLoaded) swap(); };
    map.on("sourcedata", onData);
    (map.getSource(id) as maplibregl.RasterTileSource).setTiles([frame.tileUrl]);
    setTimeout(swap, 2000); // never stay on a stale frame if a tile is slow
  }

  /** Dark basemap: tone down road lines and labels so severity pins are the brightest thing on the map. */
  function calmDarkRoads(map: maplibregl.Map) {
    for (const l of map.getStyle().layers ?? []) {
      try {
        if (l.type === "line" && /road|highway|motorway|street|bridge|tunnel|path|rail/i.test(l.id)) map.setPaintProperty(l.id, "line-opacity", 0.45);
        else if (l.type === "symbol" && /road|highway|shield/i.test(l.id)) map.setPaintProperty(l.id, "text-opacity", 0.55);
      } catch { /* a style layer without that property: leave it */ }
    }
  }

  /** (Re)create the data layers. Runs on every style load, so a theme switch keeps stations, radar and selection. */
  function addDataLayers(map: maplibregl.Map, theme: Theme, onStation: () => void, bind: boolean) {
    const pal = PALETTE[theme];
    if (theme === "dark") calmDarkRoads(map);
    map.addSource("stations", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const live = ["==", ["get", "health"], "LIVE"] as never;
    map.addLayer({ id: "st-inactive", type: "circle", source: "stations", filter: ["!=", ["get", "health"], "LIVE"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 12, 6], "circle-color": "#94a3b8", "circle-opacity": 0.6, "circle-stroke-width": 1, "circle-stroke-color": pal.halo } });
    // Strict z-order, bottom to top: normal < alert < warning < danger (static halo under the dots; the animated ripple is a DOM marker) < selection ring < report clusters (DOM markers).
    const add = (l: (typeof STATUS_LAYERS)[number]) => map.addLayer({ id: l.id, type: "circle", source: "stations", filter: ["all", live, ["==", ["get", "status"], l.status]],
      paint: { "circle-radius": radius(l.base), "circle-color": l.color, "circle-opacity": l.opacity, "circle-stroke-width": l.halo, "circle-stroke-color": pal.halo, "circle-stroke-opacity": l.opacity } });
    add(STATUS_LAYERS[0]); add(STATUS_LAYERS[1]); add(STATUS_LAYERS[2]);
    map.addLayer({ id: "st-pulse", type: "circle", source: "stations", filter: ["all", live, ["==", ["get", "status"], "DANGER"]],
      paint: { "circle-radius": 17, "circle-color": "#dc2626", "circle-opacity": 0.12, "circle-stroke-width": 1.5, "circle-stroke-color": "#dc2626", "circle-stroke-opacity": 0.45 } });
    add(STATUS_LAYERS[3]);
    // Second cue besides hue (colour-blind safe): warning gets a small inner dot, danger a larger one.
    map.addLayer({ id: "st-core", type: "circle", source: "stations", filter: ["all", live, ["in", ["get", "status"], ["literal", ["WARNING", "DANGER"]]]],
      paint: { "circle-radius": ["match", ["get", "status"], "DANGER", 4.2, 2.8] as never, "circle-color": "#ffffff" } });
    map.addLayer({ id: "st-selected", type: "circle", source: "stations", filter: ["==", ["get", "id"], ""],
      paint: { "circle-radius": 17, "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 2.5, "circle-stroke-color": pal.ring } });
    if (!bind) return; // layer-scoped listeners belong to the map, not the style: bind them once
    for (const layer of ["st-normal", "st-alert", "st-warning", "st-danger", "st-inactive"]) {
      map.on("click", layer, (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        // Look the station up in the bundle: MapLibre drops null properties from clicked features.
        const f = latest.current.bundle?.stations.features.find((x) => x.properties.id === id);
        if (f) { onStation(); onSelectRef.current({ kind: "station", props: f.properties }); }
      });
      map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
    }
  }

  useEffect(() => {
    const map = new maplibregl.Map({
      container: box.current!,
      style: BASEMAP[latest.current.theme], // free OpenStreetMap-based vector tiles, no token
      center: REGIONS[initialRegion].center, zoom: REGIONS[initialRegion].zoom,
      attributionControl: false, // credits live in the Info chip
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2), // 3x phone screens would draw 2.25x the pixels for no visible gain
    });
    mapRef.current = map;
    // A click on empty map closes the drawer; layer handlers run first and set this flag.
    let stationClicked = false;
    // style.load fires for the first style and for every setStyle() (theme switch). Layer listeners die with the old style, so they are re-added with it.
    let bound = false;
    map.on("style.load", () => {
      addDataLayers(map, latest.current.theme, () => { stationClicked = true; }, !bound); bound = true; ready.current = true;
      radarSt.current = { active: null, url: "", token: radarSt.current.token + 1 };
      syncData(); syncVisibility(); applyStale(); syncRadar();
      map.setFilter("st-selected", ["==", ["get", "id"], latest.current.selectedId ?? ""]);
    });
    map.on("dataloading", () => setLoading(true));
    map.on("idle", () => setLoading(false));
    map.on("click", () => { if (!stationClicked) onSelectRef.current(null); stationClicked = false; });
    return () => {
      clusterMk.current.forEach((x) => x.m.remove()); clusterMk.current.clear();
      rippleMk.current.forEach((m) => m.remove()); rippleMk.current.clear();
      userDot.current?.remove(); userDot.current = null; map.remove(); mapRef.current = null; ready.current = false;
    };
  }, []);

  // Theme switch: replace the whole style (diff:false guarantees a fresh style.load) and rebuild layers on it.
  const firstTheme = useRef(theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || firstTheme.current === theme) return;
    firstTheme.current = theme;
    ready.current = false;
    map.setStyle(BASEMAP[theme], { diff: false });
  }, [theme]);

  // Narrow effects: a radar frame never touches stations or markers, a snapshot never touches the radar.
  useEffect(syncData, [bundle]);
  useEffect(syncVisibility, [showStaleFaulty, showNormal]);
  useEffect(applyStale, [stale]);
  useEffect(syncRadar, [radar, radarOn, radarFrame]);
  // Selection changes only move the ring and toggle cluster pins; no marker rebuild.
  useEffect(() => {
    clusterMk.current.forEach((x, id) => { x.el.dataset.selected = String(id === selectedId); });
    const map = mapRef.current;
    if (map && ready.current) map.setFilter("st-selected", ["==", ["get", "id"], selectedId ?? ""]);
  }, [selectedId]);

  return (
    <div className="absolute inset-0">
      <div ref={box} className="h-full w-full" />
      {loading && <div className="map-progress" role="progressbar" aria-label="Loading map" />}
      {crosshair && (
        <div className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2" style={{ top: `calc((100% - ${inset}px) / 2)`, color: "var(--fui-signal-active)" }} aria-hidden>
          <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M22 2v12M22 30v12M2 22h12M30 22h12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>
        </div>
      )}
    </div>
  );
}
