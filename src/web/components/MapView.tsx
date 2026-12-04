import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { REGIONS } from "../../shared/constants";
import type { Bundle, ClusterProps, RadarData, Selection } from "../types";

// Self-hosted worker file: works under Vite dev and under a strict CSP (worker-src 'self').
maplibregl.setWorkerUrl(workerUrl);

export type RegionKey = keyof typeof REGIONS;
export interface MapHandle {
  flyToRegion(r: RegionKey): void;
  flyToPoint(lng: number, lat: number): void;
  /** Location under the crosshair (accounts for the bottom bar covering part of the map). */
  crosshairPoint(): { lat: number; lng: number };
}

const STATUS_COLOR = ["match", ["get", "status"], "ALERT", "#f59e0b", "WARNING", "#f97316", "DANGER", "#dc2626", "#10b981"];
const TIER_COLOR = { UNVERIFIED: "#64748b", LIKELY: "#f59e0b", CONFIRMED: "#dc2626" } as const;
const DEPTH_WAVES = { ankle: 1, knee: 2, waist: 3, impassable: 0 } as const;

function clusterElement(p: ClusterProps): HTMLElement {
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
  el.innerHTML = `<svg width="44" height="44" viewBox="0 0 28 28"><circle cx="14" cy="14" r="12.5" fill="${color}" stroke="#fff" stroke-width="1.5" ${dashed}/>${icon}</svg>`;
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
  radar: RadarData | null;
  radarOn: boolean;
  radarFrame: number;
  onSelect: (s: Selection | null) => void;
  crosshair: boolean;
  /** px of the map bottom covered by the report bar; the crosshair centres in what is left. */
  inset: number;
}

export function MapView({ ref, bundle, showStaleFaulty, radar, radarOn, radarFrame, onSelect, crosshair, inset }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const markers = useRef<maplibregl.Marker[]>([]);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const latest = useRef({ bundle, showStaleFaulty, radar, radarOn, radarFrame });
  latest.current = { bundle, showStaleFaulty, radar, radarOn, radarFrame };

  useImperativeHandle(ref, () => ({
    flyToRegion(r) {
      const m = mapRef.current; if (!m) return;
      const reg = REGIONS[r];
      m.flyTo({ center: reg.center, zoom: reg.zoom, essential: true });
    },
    flyToPoint(lng, lat) { const m = mapRef.current; if (m) m.flyTo({ center: [lng, lat], zoom: Math.max(m.getZoom(), 15), padding: { bottom: insetRef.current }, essential: true }); },
    crosshairPoint() {
      const m = mapRef.current!, box_ = box.current!;
      const p = m.unproject([box_.clientWidth / 2, (box_.clientHeight - insetRef.current) / 2]);
      return { lat: p.lat, lng: p.lng };
    },
  }));

  function sync() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { bundle: b, showStaleFaulty: show, radar: rd, radarOn: on, radarFrame: fr } = latest.current;
    (map.getSource("stations") as maplibregl.GeoJSONSource | undefined)?.setData((b?.stations ?? { type: "FeatureCollection", features: [] }) as never);
    map.setLayoutProperty("st-inactive", "visibility", show ? "visible" : "none");

    markers.current.forEach((m) => m.remove());
    markers.current = (b?.clusters.features ?? []).map((f) => {
      const el = clusterElement(f.properties);
      el.addEventListener("click", (ev) => { ev.stopPropagation(); onSelectRef.current({ kind: "cluster", props: f.properties }); });
      return new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map);
    });

    // Radar: one raster source whose tiles are swapped per frame (tiles are browser-cached for 2 days, so
    // replaying the loop costs nothing against RainViewer's 100 requests/min/IP limit).
    const frame = rd?.frames[fr];
    if (on && rd && frame) {
      const src = map.getSource("radar") as maplibregl.RasterTileSource | undefined;
      if (!src) {
        map.addSource("radar", { type: "raster", tiles: [frame.tileUrl], tileSize: 256, maxzoom: rd.maxzoom,
          attribution: `<a href="${rd.attribution.href}" target="_blank" rel="noopener">${rd.attribution.text}</a>` });
        map.addLayer({ id: "radar", type: "raster", source: "radar", paint: { "raster-opacity": 0.65, "raster-fade-duration": 0 } }, "st-inactive");
      } else src.setTiles([frame.tileUrl]);
      map.setLayoutProperty("radar", "visibility", "visible");
    } else if (map.getLayer("radar")) map.setLayoutProperty("radar", "visibility", "none");
  }

  useEffect(() => {
    const map = new maplibregl.Map({
      container: box.current!,
      style: "https://tiles.openfreemap.org/styles/positron", // free OpenStreetMap-based vector tiles, no token
      center: REGIONS.klang_valley.center, zoom: REGIONS.klang_valley.zoom,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false }), "top-right");
    // Bottom-left (not bottom-right) so it never sits under the Report Flood button.
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "© OpenStreetMap contributors · OpenFreeMap" }), "bottom-left");

    map.on("load", () => {
      // MapLibre opens the compact attribution by default; keep it collapsed (the (i) button stays) so it never runs under the FAB.
      const attr = map.getContainer().querySelector(".maplibregl-ctrl-attrib");
      attr?.classList.remove("maplibregl-compact-show"); attr?.removeAttribute("open");
      map.addSource("stations", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "st-inactive", type: "circle", source: "stations", filter: ["!=", ["get", "health"], "LIVE"],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 12, 6], "circle-color": "#94a3b8", "circle-opacity": 0.65, "circle-stroke-width": 1, "circle-stroke-color": "#fff" } });
      map.addLayer({ id: "st-pulse", type: "circle", source: "stations", filter: ["all", ["==", ["get", "health"], "LIVE"], ["==", ["get", "status"], "DANGER"]],
        paint: { "circle-radius": 10, "circle-color": "#dc2626", "circle-opacity": 0.3 } });
      map.addLayer({ id: "st-live", type: "circle", source: "stations", filter: ["==", ["get", "health"], "LIVE"],
        layout: { "circle-sort-key": ["match", ["get", "status"], "DANGER", 4, "WARNING", 3, "ALERT", 2, 1] as never },
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, ["match", ["get", "status"], "DANGER", 6, "WARNING", 5, "ALERT", 4.5, 3.5], 12, ["match", ["get", "status"], "DANGER", 11, "WARNING", 10, "ALERT", 9, 8]], "circle-color": STATUS_COLOR as never, "circle-stroke-width": 1.5, "circle-stroke-color": "#fff" } });
      for (const layer of ["st-live", "st-inactive"]) {
        map.on("click", layer, (e: maplibregl.MapLayerMouseEvent) => {
          const id = e.features?.[0]?.properties?.id;
          // Look the station up in the bundle: MapLibre drops null properties from clicked features.
          const f = latest.current.bundle?.stations.features.find((x) => x.properties.id === id);
          if (f) { stationClicked = true; onSelectRef.current({ kind: "station", props: f.properties }); }
        });
        map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
      }
      ready.current = true;
      sync();
    });

    // A click on empty map closes the drawer; layer handlers above run first and set this flag.
    let stationClicked = false;
    map.on("click", () => { if (!stationClicked) onSelectRef.current(null); stationClicked = false; });

    let raf = 0;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animate = (ts: number) => {
      if (ready.current && !reduce && map.getLayer("st-pulse")) {
        const k = (ts % 1800) / 1800;
        map.setPaintProperty("st-pulse", "circle-radius", 8 + k * 14);
        map.setPaintProperty("st-pulse", "circle-opacity", 0.45 * (1 - k));
      }
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(raf); markers.current.forEach((m) => m.remove()); map.remove(); mapRef.current = null; ready.current = false; };
  }, []);

  useEffect(sync, [bundle, showStaleFaulty, radar, radarOn, radarFrame]);

  return (
    <div className="absolute inset-0">
      <div ref={box} className="h-full w-full" />
      {crosshair && (
        <div className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2" style={{ top: `calc((100% - ${inset}px) / 2)` }} aria-hidden>
          <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="9" fill="none" stroke="#0369a1" strokeWidth="2.5" /><path d="M22 2v12M22 30v12M2 22h12M30 22h12" stroke="#0369a1" strokeWidth="2.5" strokeLinecap="round" /></svg>
        </div>
      )}
    </div>
  );
}
