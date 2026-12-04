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
  flyToPoint(lng: number, lat: number, zoom?: number): void;
  /** Location under the crosshair (accounts for the bottom bar covering part of the map). */
  crosshairPoint(): { lat: number; lng: number };
  center(): { lng: number; lat: number };
  zoomIn(): void;
  zoomOut(): void;
  /** Centre on the user's position; rejects when geolocation is unavailable or denied. */
  locate(): Promise<void>;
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

export function MapView({ ref, bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, theme, selectedId, onSelect, crosshair, initialRegion, inset }: Props) {
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const markers = useRef<{ id: string; el: HTMLElement; m: maplibregl.Marker }[]>([]);
  const userDot = useRef<maplibregl.Marker | null>(null);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const latest = useRef({ bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, selectedId, theme });
  latest.current = { bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame, selectedId, theme };

  useImperativeHandle(ref, () => ({
    flyToRegion(r) {
      const m = mapRef.current; if (!m) return;
      const reg = REGIONS[r];
      m.flyTo({ center: reg.center, zoom: reg.zoom, essential: true });
    },
    flyToPoint(lng, lat, zoom = 15) { const m = mapRef.current; if (m) m.flyTo({ center: [lng, lat], zoom: Math.max(m.getZoom(), zoom), padding: { bottom: insetRef.current }, essential: true }); },
    crosshairPoint() {
      const m = mapRef.current!, box_ = box.current!;
      const p = m.unproject([box_.clientWidth / 2, (box_.clientHeight - insetRef.current) / 2]);
      return { lat: p.lat, lng: p.lng };
    },
    center() { const c = mapRef.current?.getCenter(); return { lng: c?.lng ?? 0, lat: c?.lat ?? 0 }; },
    zoomIn() { mapRef.current?.zoomIn({ duration: 200 }); },
    zoomOut() { mapRef.current?.zoomOut({ duration: 200 }); },
    locate() {
      return new Promise<void>((res, rej) => {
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
          res();
        }, () => rej(new Error("Location permission denied or unavailable")), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
      });
    },
  }));

  function sync() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { bundle: b, showStaleFaulty: bad, showNormal: normal, radar: rd, radarOn: on, radarFrame: fr, selectedId: sid } = latest.current;
    (map.getSource("stations") as maplibregl.GeoJSONSource | undefined)?.setData((b?.stations ?? { type: "FeatureCollection", features: [] }) as never);
    map.setLayoutProperty("st-inactive", "visibility", bad ? "visible" : "none");
    map.setLayoutProperty("st-normal", "visibility", normal ? "visible" : "none");
    map.setFilter("st-selected", ["==", ["get", "id"], sid ?? ""]);

    markers.current.forEach((x) => x.m.remove());
    markers.current = (b?.clusters.features ?? []).map((f) => {
      const el = clusterElement(f.properties, f.properties.id === sid);
      el.addEventListener("click", (ev) => { ev.stopPropagation(); onSelectRef.current({ kind: "cluster", props: f.properties }); });
      return { id: f.properties.id, el, m: new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map) };
    });

    // Radar: one raster source whose tiles are swapped per frame (tiles are browser-cached for 2 days, so
    // replaying the loop costs nothing against RainViewer's 100 requests/min/IP limit).
    const frame = rd?.frames[fr];
    if (on && rd && frame) {
      const src = map.getSource("radar") as maplibregl.RasterTileSource | undefined;
      if (!src) {
        map.addSource("radar", { type: "raster", tiles: [frame.tileUrl], tileSize: 256, maxzoom: rd.maxzoom });
        map.addLayer({ id: "radar", type: "raster", source: "radar", paint: { "raster-opacity": 0.65, "raster-fade-duration": 0 } }, "st-inactive");
      } else src.setTiles([frame.tileUrl]);
      map.setLayoutProperty("radar", "visibility", "visible");
    } else if (map.getLayer("radar")) map.setLayoutProperty("radar", "visibility", "none");
  }

  /** (Re)create the data layers. Runs on every style load, so a theme switch keeps stations, radar and selection. */
  function addDataLayers(map: maplibregl.Map, theme: Theme, onStation: () => void, bind: boolean) {
    const pal = PALETTE[theme];
    map.addSource("stations", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const live = ["==", ["get", "health"], "LIVE"] as never;
    map.addLayer({ id: "st-inactive", type: "circle", source: "stations", filter: ["!=", ["get", "health"], "LIVE"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 12, 6], "circle-color": "#94a3b8", "circle-opacity": 0.6, "circle-stroke-width": 1, "circle-stroke-color": pal.halo } });
    // Strict z-order, bottom to top: normal < alert < warning < danger (pulse ring under the danger dots) < selection ring < report clusters (DOM markers).
    const add = (l: (typeof STATUS_LAYERS)[number]) => map.addLayer({ id: l.id, type: "circle", source: "stations", filter: ["all", live, ["==", ["get", "status"], l.status]],
      paint: { "circle-radius": radius(l.base), "circle-color": l.color, "circle-opacity": l.opacity, "circle-stroke-width": l.halo, "circle-stroke-color": pal.halo, "circle-stroke-opacity": l.opacity } });
    add(STATUS_LAYERS[0]); add(STATUS_LAYERS[1]); add(STATUS_LAYERS[2]);
    map.addLayer({ id: "st-pulse", type: "circle", source: "stations", filter: ["all", live, ["==", ["get", "status"], "DANGER"]],
      paint: { "circle-radius": 12, "circle-color": "#dc2626", "circle-opacity": 0.12, "circle-stroke-width": 1.5, "circle-stroke-color": "#dc2626", "circle-stroke-opacity": 0.6 } });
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
    });
    mapRef.current = map;
    // A click on empty map closes the drawer; layer handlers run first and set this flag.
    let stationClicked = false;
    // style.load fires for the first style and for every setStyle() (theme switch). Layer listeners die with the old style, so they are re-added with it.
    let bound = false;
    map.on("style.load", () => { addDataLayers(map, latest.current.theme, () => { stationClicked = true; }, !bound); bound = true; ready.current = true; sync(); });
    map.on("dataloading", () => setLoading(true));
    map.on("idle", () => setLoading(false));
    map.on("click", () => { if (!stationClicked) onSelectRef.current(null); stationClicked = false; });

    let raf = 0;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate = (ts: number) => {
      if (ready.current && !reduce && map.getLayer("st-pulse")) {
        const k = (ts % 1800) / 1800;
        map.setPaintProperty("st-pulse", "circle-radius", 12 + k * 14);
        map.setPaintProperty("st-pulse", "circle-stroke-opacity", 0.6 * (1 - k));
        map.setPaintProperty("st-pulse", "circle-opacity", 0.14 * (1 - k));
      }
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(raf); markers.current.forEach((x) => x.m.remove()); userDot.current?.remove(); userDot.current = null; map.remove(); mapRef.current = null; ready.current = false; };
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

  useEffect(sync, [bundle, showStaleFaulty, showNormal, radar, radarOn, radarFrame]);
  // Selection changes only move the ring and toggle cluster pins; no marker rebuild.
  useEffect(() => {
    markers.current.forEach((x) => { x.el.dataset.selected = String(x.id === selectedId); });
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
