import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { MALAYSIA_BBOX } from "../regions";
import { BASEMAP, type Theme } from "../theme";
import type { Bundle, ClusterProps, RadarData, Selection } from "../types";

// Self-hosted worker file: works under Vite dev and under a strict CSP (worker-src 'self').
maplibregl.setWorkerUrl(workerUrl);

export interface MapHandle {
  /** Fit a [west, south, east, north] box inside the part of the map not covered by the HUD. */
  fitArea(bbox: [number, number, number, number], padding: { top: number; bottom: number; left: number; right: number }, animate?: boolean): void;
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
  el.style.cssText = "background:none;border:0;padding:0;width:44px;height:44px"; // no `position`: MapLibre positions the marker root (absolute), which also anchors the badge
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
  /** Called with the indices of radar frames whose tiles are loaded (preload progress). */
  onRadarLoaded: (loaded: number[]) => void;
  /** RainViewer refused tiles (rate limit): loading stopped. */
  onRadarError: (message: string) => void;
  /** px of the map bottom covered by the report bar; the crosshair centres in what is left. */
  inset: number;
  /** Outer edge of the chosen zone or state: line strings (lng/lat) and a colour per region; null for all of Malaysia. */
  outline: { lines: number[][][]; color: string } | null;
}

interface RadarState { n: number; shown: number; loaded: Set<number>; added: Set<number>; errors: number; stopped: boolean; timer: ReturnType<typeof setTimeout> | null; off: (() => void) | null }
const freshRadar = (): RadarState => ({ n: 0, shown: -1, loaded: new Set(), added: new Set(), errors: 0, stopped: false, timer: null, off: null });
/** Malaysia plus a margin: radar tiles outside it are never requested. */
const RADAR_BOUNDS: [number, number, number, number] = [98, -1, 121, 9.5];

/** Green gauges fade and shrink when zoomed out so the ~1,300 of them do not drown the few that need attention. */
const NORMAL_OPACITY = ["interpolate", ["linear"], ["zoom"], 5, 0.3, 9, 0.7] as never;
const NORMAL_RADIUS = ["interpolate", ["linear"], ["zoom"], 5, 2.2, 8, 3.6, 10, 5, 14, 6.5] as never;
const STATUS_LAYERS = [
  { id: "st-normal", status: "NORMAL", color: "#10b981", opacity: 0.7, base: 5, halo: 1 },
  { id: "st-alert", status: "ALERT", color: "#eab308", opacity: 1, base: 7.5, halo: 1.5 },
  { id: "st-warning", status: "WARNING", color: "#f97316", opacity: 1, base: 9.5, halo: 2 },
  { id: "st-danger", status: "DANGER", color: "#dc2626", opacity: 1, base: 11.5, halo: 2 },
] as const;

export function MapView({ ref, bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, theme, selectedId, stale, onSelect, crosshair, onRadarLoaded, onRadarError, inset, outline }: Props) {
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const clusterMk = useRef(new Map<string, { el: HTMLElement; m: maplibregl.Marker; sig: string }>());
  const rippleMk = useRef(new Map<string, maplibregl.Marker>());
  // Radar: one source + layer per frame, preloaded at opacity 0; the shown frame is crossfaded in.
  const radarSt = useRef<RadarState>(freshRadar());
  const onRadarLoadedRef = useRef(onRadarLoaded);
  onRadarLoadedRef.current = onRadarLoaded;
  const onRadarErrorRef = useRef(onRadarError);
  onRadarErrorRef.current = onRadarError;
  const userDot = useRef<maplibregl.Marker | null>(null);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const latest = useRef({ outline, bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, selectedId, theme, stale });
  latest.current = { outline, bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, selectedId, theme, stale };

  useImperativeHandle(ref, () => ({
    fitArea(bbox, padding, animate = true) {
      const m = mapRef.current; if (!m) return;
      // A single-gauge area has a zero-size box: pad it so fitBounds still has an extent.
      const [w, s, e, n] = bbox, pw = Math.max(0, 0.05 - (e - w)) / 2, ph = Math.max(0, 0.05 - (n - s)) / 2;
      m.fitBounds([[w - pw, s - ph], [e + pw, n + ph]], { padding, maxZoom: 11, duration: animate ? 900 : 0, essential: true });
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
      // The host only gets a size and a class without `position`: MapLibre owns the marker root's positioning.
      const el = document.createElement("div"); el.className = "uv-ripple-host"; el.setAttribute("aria-hidden", "true"); el.style.zIndex = "1";
      el.innerHTML = '<span class="uv-ripple"></span>';
      rippleMk.current.set(id, new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map));
    }
  }

  function syncOutline() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const o = latest.current.outline;
    (map.getSource("area-outline") as maplibregl.GeoJSONSource | undefined)?.setData(o
      ? { type: "FeatureCollection", features: [{ type: "Feature", properties: { color: o.color }, geometry: { type: "MultiLineString", coordinates: o.lines } }] }
      : { type: "FeatureCollection", features: [] });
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
      const o = st ? (l.status === "NORMAL" ? 0.12 : 0.45) : l.status === "NORMAL" ? NORMAL_OPACITY : l.opacity;
      map.setPaintProperty(l.id, "circle-opacity", o);
      map.setPaintProperty(l.id, "circle-stroke-opacity", st ? (l.status === "NORMAL" ? 0.7 : 0.45) : l.opacity);
      if (l.status === "NORMAL") { map.setPaintProperty(l.id, "circle-stroke-color", st ? l.color : PALETTE[latest.current.theme].halo); map.setPaintProperty(l.id, "circle-stroke-width", st ? 1.5 : l.halo); }
    }
  }

  function removeRadar(map: maplibregl.Map) {
    const st = radarSt.current;
    st.off?.(); if (st.timer) clearTimeout(st.timer);
    for (const k of st.added) { if (map.getLayer(`radar-${k}`)) map.removeLayer(`radar-${k}`); if (map.getSource(`radar-${k}`)) map.removeSource(`radar-${k}`); }
    radarSt.current = freshRadar();
  }

  /**
   * Radar like the mainstream apps: every frame is its own raster layer, so playback only changes which layer is visible
   * (with a short crossfade) and nothing reloads while it plays. Loading is gentle on RainViewer's 100 requests/min/IP:
   * frames are added one at a time, newest first (so the current radar shows at once), as 512 px tiles (4x fewer requests)
   * restricted to Malaysia's bounding box. If RainViewer starts refusing tiles, loading stops and the user is told.
   */
  function syncRadar() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { radar: rd, radarOn: on, radarFrame: fr } = latest.current;
    let st = radarSt.current;
    if (!(on && rd && rd.frames.length)) { if (st.n) { removeRadar(map); onRadarLoadedRef.current([]); } return; }
    if (st.n !== rd.frames.length) {
      removeRadar(map); st = radarSt.current;
      st.n = rd.frames.length;
      const queue = rd.frames.map((_, k) => rd.frames.length - 1 - k); // newest first
      const addNext = () => {
        if (st.timer) { clearTimeout(st.timer); st.timer = null; }
        if (st.stopped) return;
        const k = queue.find((q) => !st.added.has(q)); if (k == null) return;
        const f = rd.frames[k]!;
        map.addSource(`radar-${k}`, { type: "raster", tiles: [f.tileUrl.replace("/256/", "/512/")], tileSize: 512, maxzoom: Math.max(0, rd.maxzoom - 1), bounds: RADAR_BOUNDS });
        map.addLayer({ id: `radar-${k}`, type: "raster", source: `radar-${k}`,
          paint: { "raster-opacity": k === latest.current.radarFrame ? 0.7 : 0, "raster-fade-duration": 0, "raster-opacity-transition": { duration: 250, delay: 0 } } as never }, "st-inactive");
        if (k === latest.current.radarFrame) st.shown = k;
        st.added.add(k);
        st.timer = setTimeout(addNext, 4000); // a slow tile must not stall the queue
      };
      const onData = (e: maplibregl.MapSourceDataEvent) => {
        const m = /^radar-(\d+)$/.exec(e.sourceId ?? ""); if (!m) return;
        const k = Number(m[1]);
        if (!st.loaded.has(k) && map.isSourceLoaded(e.sourceId)) { st.loaded.add(k); onRadarLoadedRef.current([...st.loaded].sort((a, b) => a - b)); addNext(); }
      };
      const onErr = (e: { sourceId?: string }) => {
        if (!/^radar-/.test(e.sourceId ?? "") || st.stopped) return;
        if (++st.errors >= 6) { st.stopped = true; onRadarErrorRef.current("rate-limited"); }
      };
      map.on("sourcedata", onData); map.on("error", onErr as never);
      st.off = () => { map.off("sourcedata", onData); map.off("error", onErr as never); };
      addNext();
    }
    if (fr === st.shown || fr < 0 || fr >= st.n || !map.getLayer(`radar-${fr}`)) return;
    map.setPaintProperty(`radar-${fr}`, "raster-opacity", 0.7);
    if (st.shown >= 0 && map.getLayer(`radar-${st.shown}`)) map.setPaintProperty(`radar-${st.shown}`, "raster-opacity", 0);
    st.shown = fr;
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
    // Chosen-region edge sits under the gauges: a halo-coloured casing keeps the coloured line readable on any basemap.
    map.addSource("area-outline", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "area-outline-casing", type: "line", source: "area-outline", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": pal.halo, "line-width": 6, "line-opacity": 0.85, "line-blur": 1 } });
    map.addLayer({ id: "area-outline", type: "line", source: "area-outline", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": 3 } });
    map.addLayer({ id: "st-inactive", type: "circle", source: "stations", filter: ["!=", ["get", "health"], "LIVE"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 12, 6], "circle-color": "#94a3b8", "circle-opacity": 0.6, "circle-stroke-width": 1, "circle-stroke-color": pal.halo } });
    // Strict z-order, bottom to top: normal < alert < warning < danger (the animated ripple is a DOM marker) < selection ring < report clusters (DOM markers).
    const add = (l: (typeof STATUS_LAYERS)[number]) => map.addLayer({ id: l.id, type: "circle", source: "stations", filter: ["all", live, ["==", ["get", "status"], l.status]],
      paint: { "circle-radius": l.status === "NORMAL" ? NORMAL_RADIUS : radius(l.base), "circle-color": l.color, "circle-opacity": l.status === "NORMAL" ? NORMAL_OPACITY : l.opacity, "circle-stroke-width": l.halo, "circle-stroke-color": pal.halo, "circle-stroke-opacity": l.opacity } });
    add(STATUS_LAYERS[0]); add(STATUS_LAYERS[1]); add(STATUS_LAYERS[2]);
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
      bounds: MALAYSIA_BBOX, fitBoundsOptions: { padding: 24 },
      attributionControl: false, // credits live in the Info chip
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2), // 3x phone screens would draw 2.25x the pixels for no visible gain
    });
    mapRef.current = map;
    if (/(^|[?&])debug\b/.test(location.search)) (window as unknown as { __bnjrMap: maplibregl.Map }).__bnjrMap = map; // test hook, only with ?debug
    // A click on empty map closes the drawer; layer handlers run first and set this flag.
    let stationClicked = false;
    // style.load fires for the first style and for every setStyle() (theme switch). Layer listeners die with the old style, so they are re-added with it.
    let bound = false;
    map.on("style.load", () => {
      addDataLayers(map, latest.current.theme, () => { stationClicked = true; }, !bound); bound = true; ready.current = true;
      radarSt.current.off?.(); if (radarSt.current.timer) clearTimeout(radarSt.current.timer); radarSt.current = freshRadar(); // the old style took the radar layers with it
      syncData(); syncVisibility(); applyStale(); syncRadar(); syncOutline();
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
  useEffect(syncOutline, [outline]);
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
