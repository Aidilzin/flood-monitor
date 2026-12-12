import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { GIBS_LAYERS } from "../../shared/constants";
import { initialAllBbox } from "../regions";
import { setReturnFocus } from "../useDialog";
import { BASEMAP, type Theme } from "../theme";
import type { Bundle, EonetEventItem, RadarData, Selection, WindGridResult, WindPoint } from "../types";
import {
  clusterElement,
  diffClusterTransitions,
  groupScreenClusters,
  mergedClusterElement,
  registerPinImages,
  type PrevClusterPos,
} from "./MapMarkers";

// Self-hosted worker file: works under Vite dev and under a strict CSP (worker-src 'self').
maplibregl.setWorkerUrl(workerUrl);

export interface MapHandle {
  /** Fit a [west, south, east, north] box inside the part of the map not covered by the HUD. */
  fitArea(bbox: [number, number, number, number], padding: { top: number; bottom: number; left: number; right: number }, animate?: boolean): void;
  /** Halt any camera animation in flight (rapid region switching holds the map still until the user settles). */
  stop(): void;
  /** True while a camera animation (fly/ease/fit) or user gesture is in progress. */
  isMoving(): boolean;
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
/** HTML/SVG markers resolve CSS variables through `style`, unlike SVG presentation attributes or MapLibre paint. */
const ON = "stroke:var(--on-status)";

/** Distinct rotated-diamond satellite marker for NASA EONET v3 regional events. */
function eonetElement(ev: EonetEventItem, selected: boolean): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "eonet-pin";
  el.title = `NASA EONET: ${ev.title}`;
  el.setAttribute("aria-label", `NASA EONET ${ev.category === "severeStorms" ? "severe storm" : "flood"}: ${ev.title}`);
  const fill = ev.category === "severeStorms" ? "var(--eonet-storm)" : "var(--eonet-flood)";
  const glyph = ev.category === "severeStorms"
    ? `<path d="M17.5 11.5a4.5 4.5 0 1 0-7 3.7M14 10v8M11 14h6" style="${ON}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
    : `<path d="M8.5 16c1.6-1.6 2.8 1.6 4.4 0s2.8 1.6 4.4 0 1.4.8 2.2 0M10.5 12c1.2-1.2 2.2 1.2 3.5 0s2.2 1.2 3.5 0" style="${ON}" stroke-width="1.7" fill="none" stroke-linecap="round"/>`;
  el.dataset.selected = String(selected);
  el.innerHTML = `<svg width="44" height="44" viewBox="0 0 28 28"><rect class="sel-ring" x="2.2" y="2.2" width="23.6" height="23.6" rx="4" transform="rotate(45 14 14)" fill="none" style="stroke:var(--cta-bg)" stroke-width="1.8"/><rect x="4.5" y="4.5" width="19" height="19" rx="3" transform="rotate(45 14 14)" style="fill:${fill};${ON}" stroke-width="1.6"/>${glyph}</svg>`;
  el.style.cssText = "background:none;border:0;padding:0;width:44px;height:44px";
  return el;
}

/** Directional wind vector badge for Open-Meteo 10m live wind overlay. */
function windElement(pt: WindPoint): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "wind-pin";
  const strong = pt.windGustsKmh >= 35 || pt.windSpeedKmh >= 25;
  el.title = `${pt.name}: ${Math.round(pt.windSpeedKmh)} km/h (gusts ${Math.round(pt.windGustsKmh)} km/h)`;
  el.setAttribute("aria-label", `${pt.name} wind ${Math.round(pt.windSpeedKmh)} km/h`);
  // Meteorological wind direction is "from"; rotate arrow +180deg so it points in the flow direction.
  const flowDeg = (pt.windDirDeg + 180) % 360;
  el.dataset.strong = String(strong);
  el.innerHTML = `<span class="wind-chip"><svg width="14" height="14" viewBox="0 0 16 16" style="transform:rotate(${flowDeg}deg)"><path d="M8 2l4 10-4-2.5L4 12 8 2z" fill="currentColor"/></svg><span>${Math.round(pt.windSpeedKmh)}</span></span>`;
  return el;
}

interface HoverTip {
  x: number;
  y: number;
  title: string;
  subtitle: string;
  meta: string;
  color: string;
}

interface Props {
  ref?: Ref<MapHandle>;
  bundle: Bundle | null;
  showStaleFaulty: boolean;
  showNormal: boolean;
  showRainfall: boolean;
  showWind: boolean;
  wind: WindGridResult | null;
  onSelectWind?: (pt: WindPoint) => void;
  gibsPrecip: boolean;
  gibsFlood: boolean;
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
/** Malaysia plus a margin: radar & satellite tiles outside it are never requested. */
const RADAR_BOUNDS: [number, number, number, number] = [98, -1, 121, 9.5];

/** First basemap symbol layer that renders text labels, or undefined if the style has none. */
function findFirstLabelLayerId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle()?.layers;
  if (!layers) return undefined;
  const hit = layers.find(
    (l) => l.type === "symbol" && Boolean((l.layout as Record<string, unknown> | undefined)?.["text-field"]),
  );
  return hit && map.getLayer(hit.id) ? hit.id : undefined;
}

/** Green gauges fade and shrink when zoomed out so the ~1,300 of them do not drown the few that need attention. */
const NORMAL_OPACITY = ["interpolate", ["linear"], ["zoom"], 5, 0.35, 9, 0.75] as never;
const NORMAL_RADIUS = ["interpolate", ["linear"], ["zoom"], 5, 2.4, 8, 3.8, 10.5, 5.2] as never;
/** Simplified state/zone outlines stay crisp at regional zoom and fade out before clashing with town coastlines. */
const OUTLINE_CASING_OPACITY = ["interpolate", ["linear"], ["zoom"], 8, 0.8, 10, 0.25, 11.5, 0] as never;
const OUTLINE_LINE_OPACITY = ["interpolate", ["linear"], ["zoom"], 8, 0.9, 10, 0.35, 11.5, 0] as never;
const ELEVATED_PIN_LAYERS = [
  { id: "st-alert", status: "ALERT", image: "pin-alert", size: ["interpolate", ["linear"], ["zoom"], 6, 0.72, 11, 0.94] as never },
  { id: "st-warning", status: "WARNING", image: "pin-warning", size: ["interpolate", ["linear"], ["zoom"], 6, 0.78, 11, 1.0] as never },
  { id: "st-danger", status: "DANGER", image: "pin-danger", size: ["interpolate", ["linear"], ["zoom"], 6, 0.84, 11, 1.06] as never },
] as const;

const TIP_COLOR: Record<string, string> = {
  DANGER: "var(--st-danger)",
  WARNING: "var(--st-warning)",
  ALERT: "var(--st-alert)",
  NORMAL: "var(--st-normal)",
  UNKNOWN: "var(--fui-ink-muted)",
};

export function MapView({
  ref, bundle, showStaleFaulty, showNormal, showRainfall, showWind, wind, onSelectWind,
  gibsPrecip, gibsFlood, radar, radarOn, radarFrame, theme, selectedId, stale,
  onSelect, crosshair, onRadarLoaded, onRadarError, inset, outline,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [hoverTip, setHoverTip] = useState<HoverTip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const styleGen = useRef(0);
  const clusterMk = useRef(new Map<string, { el: HTMLElement; m: maplibregl.Marker; sig: string; memberIds: string[] }>());
  const prevClusterGroups = useRef<PrevClusterPos[]>([]);
  const ghostMk = useRef(new Set<{ m: maplibregl.Marker; timer: ReturnType<typeof setTimeout> }>());
  const pendingExpandFocus = useRef<string[] | null>(null);
  const eonetMk = useRef(new Map<string, { el: HTMLElement; m: maplibregl.Marker; sig: string }>());
  const windMk = useRef(new Map<string, { el: HTMLElement; m: maplibregl.Marker; sig: string }>());
  const rippleMk = useRef(new Map<string, maplibregl.Marker>());
  const radarSt = useRef<RadarState>(freshRadar());
  const onRadarLoadedRef = useRef(onRadarLoaded);
  onRadarLoadedRef.current = onRadarLoaded;
  const onRadarErrorRef = useRef(onRadarError);
  onRadarErrorRef.current = onRadarError;
  const onSelectWindRef = useRef(onSelectWind);
  onSelectWindRef.current = onSelectWind;
  const userDot = useRef<maplibregl.Marker | null>(null);
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const latest = useRef({
    outline, bundle, showStaleFaulty, showNormal, showRainfall, showWind, wind,
    gibsPrecip, gibsFlood, radar, radarOn, radarFrame, selectedId, theme, stale,
  });
  latest.current = {
    outline, bundle, showStaleFaulty, showNormal, showRainfall, showWind, wind,
    gibsPrecip, gibsFlood, radar, radarOn, radarFrame, selectedId, theme, stale,
  };

  useImperativeHandle(ref, () => ({
    fitArea(bbox, padding, animate = true) {
      const m = mapRef.current; if (!m) return;
      const [w, s, e, n] = bbox, pw = Math.max(0, 0.05 - (e - w)) / 2, ph = Math.max(0, 0.05 - (n - s)) / 2;
      m.fitBounds([[w - pw, s - ph], [e + pw, n + ph]], { padding, maxZoom: 11, duration: animate ? 900 : 0, essential: true });
    },
    stop() { mapRef.current?.stop(); },
    isMoving() { return mapRef.current?.isMoving() ?? false; },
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
            d.style.cssText = "width:16px;height:16px;border-radius:50%;background:var(--user-dot);border:3px solid var(--on-status);box-shadow:var(--shadow-user-dot)";
            d.setAttribute("aria-hidden", "true");
            userDot.current = new maplibregl.Marker({ element: d }).setLngLat(ll).addTo(m);
          } else userDot.current.setLngLat(ll);
          m.flyTo({ center: ll, zoom: Math.max(m.getZoom(), 13), essential: true });
          res({ lng: ll[0], lat: ll[1] });
        }, () => rej(new Error("Location permission denied or unavailable")), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 });
      });
    },
  }));

  function clearGhosts() {
    for (const g of ghostMk.current) {
      clearTimeout(g.timer);
      g.m.remove();
    }
    ghostMk.current.clear();
  }

  /** Dynamic screen-space clustering + geographic-projected rubberband merge/unmerge for community report markers. */
  function syncClusters() {
    const map = mapRef.current; if (!map || !ready.current) return;
    clearGhosts();
    const { bundle: b, selectedId: sid } = latest.current;
    const feats = b?.clusters.features ?? [];
    const inputs = feats.map((f) => {
      const pt = map.project(f.geometry.coordinates);
      return {
        id: f.properties.id,
        x: pt.x,
        y: pt.y,
        lng: f.geometry.coordinates[0],
        lat: f.geometry.coordinates[1],
        feature: f,
      };
    });
    const radiusPx = map.getZoom() >= 14 ? 0 : 68;
    const nextGroups = groupScreenClusters(inputs, radiusPx);
    const transitions = diffClusterTransitions(prevClusterGroups.current, nextGroups, (ll) => map.project(ll), 140);
    prevClusterGroups.current = nextGroups.map((g) => ({
      key: g.key, memberIds: g.memberIds, lng: g.lng, lat: g.lat, count: g.count, tier: g.tier, maxDepth: g.maxDepth,
    }));

    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const want = new Map(nextGroups.map((g) => [g.key, g]));
    const sigOf = (g: (typeof nextGroups)[number]) =>
      g.memberIds.length > 1
        ? `M|${g.key}|${g.count}|${g.tier}|${g.maxDepth}`
        : `S|${g.features[0]!.properties.updated}|${g.count}|${g.maxDepth}|${g.tier}`;

    for (const [key, x] of clusterMk.current) {
      const g = want.get(key);
      if (!g || x.sig !== sigOf(g)) { x.m.remove(); clusterMk.current.delete(key); }
    }

    for (const g of nextGroups) {
      if (clusterMk.current.has(g.key)) {
        // Keep existing marker synced to weighted centroid if coordinates shifted slightly
        clusterMk.current.get(g.key)!.m.setLngLat([g.lng, g.lat]);
        continue;
      }
      const isMerged = g.memberIds.length > 1;
      const single = g.features[0]!;
      const el = isMerged ? mergedClusterElement(g) : clusterElement(single.properties, single.properties.id === sid);
      el.style.zIndex = "3";
      if (isMerged) {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          pendingExpandFocus.current = g.memberIds;
          const [w, s, e, n] = g.bbox;
          const padLng = Math.max(0.015, (e - w) * 0.25);
          const padLat = Math.max(0.015, (n - s) * 0.25);
          map.fitBounds([[w - padLng, s - padLat], [e + padLng, n + padLat]], {
            padding: 96, maxZoom: 15, duration: reduced ? 0 : 450, essential: true,
          });
        });
      } else {
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          setReturnFocus(el);
          onSelectRef.current({ kind: "cluster", props: single.properties, coords: single.geometry.coordinates });
        });
      }
      const anchor = !isMerged && single.properties.count <= 1 ? "bottom" : "center";
      const marker = new maplibregl.Marker({ element: el, anchor }).setLngLat([g.lng, g.lat]).addTo(map);
      clusterMk.current.set(g.key, { el, m: marker, sig: sigOf(g), memberIds: g.memberIds });

      if (!reduced) {
        const anim = el.querySelector<HTMLElement>(".cluster-anim");
        const from = transitions.unmergeFrom.get(g.key);
        if (anim && from) {
          anim.style.transition = "none";
          anim.style.transform = `translate(${from.dx.toFixed(1)}px, ${from.dy.toFixed(1)}px) scale(0.72)`;
          anim.style.opacity = "0.4";
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              anim.classList.add("cluster-anim-spring");
              anim.style.transition = "";
              anim.style.transform = "translate(0px, 0px) scale(1)";
              anim.style.opacity = "1";
            });
          });
        } else if (anim && transitions.mergedKeys.has(g.key)) {
          anim.classList.add("cluster-pop");
        }
      }
    }

    // Transient merge ghosts gliding inward into the new merged pill
    if (!reduced && transitions.mergeGhosts.length) {
      for (const gh of transitions.mergeGhosts) {
        const ghostEl = document.createElement("div");
        ghostEl.setAttribute("aria-hidden", "true");
        ghostEl.style.cssText = "pointer-events:none;width:28px;height:28px;display:flex;align-items:center;justify-content:center";
        const dot = document.createElement("span");
        dot.className = "cluster-ghost";
        dot.style.background = gh.tier === "CONFIRMED" ? "#B91C1C" : gh.tier === "LIKELY" ? "#B45309" : "#475569";
        ghostEl.appendChild(dot);
        const m = new maplibregl.Marker({ element: ghostEl, anchor: "center" }).setLngLat([gh.fromLng, gh.fromLat]).addTo(map);
        requestAnimationFrame(() => {
          dot.style.transform = `translate(${gh.dx.toFixed(1)}px, ${gh.dy.toFixed(1)}px) scale(0.55)`;
          dot.style.opacity = "0";
        });
        const rec = {
          m,
          timer: setTimeout(() => { m.remove(); ghostMk.current.delete(rec); }, 250),
        };
        ghostMk.current.add(rec);
      }
    }

    // Keyboard focus handoff: when an expanded super-cluster unmounts, focus the first expanded child marker.
    if (pendingExpandFocus.current) {
      const targetIds = new Set(pendingExpandFocus.current);
      const child = [...clusterMk.current.values()].find((c) => c.memberIds.length === 1 && c.memberIds.some((id) => targetIds.has(id)));
      if (child) {
        pendingExpandFocus.current = null;
        requestAnimationFrame(() => child.el.focus({ preventScroll: true }));
      }
    }
  }

  /** Stations, rainfall stations, cluster pins, and NASA EONET markers. */
  function syncData() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { bundle: b, selectedId: sid } = latest.current;
    (map.getSource("stations") as maplibregl.GeoJSONSource | undefined)?.setData((b?.stations ?? { type: "FeatureCollection", features: [] }) as never);
    (map.getSource("rainfall-stations") as maplibregl.GeoJSONSource | undefined)?.setData((b?.rainfallStations ?? { type: "FeatureCollection", features: [] }) as never);
    syncClusters();

    // NASA EONET v3 satellite events
    const wantEonet = new Map((b?.eonetEvents ?? []).map((ev) => [ev.id, ev]));
    const eonetSig = (e: EonetEventItem) => `${e.eventDate ?? ""}|${e.lat}|${e.lng}|${e.title}`;
    for (const [id, x] of eonetMk.current) { const ev = wantEonet.get(id); if (!ev || x.sig !== eonetSig(ev)) { x.m.remove(); eonetMk.current.delete(id); } }
    for (const [id, ev] of wantEonet) {
      if (eonetMk.current.has(id)) continue;
      const el = eonetElement(ev, id === sid); el.style.zIndex = "4";
      el.addEventListener("click", (e) => { e.stopPropagation(); setReturnFocus(el); onSelectRef.current({ kind: "eonet", props: ev }); });
      eonetMk.current.set(id, { el, m: new maplibregl.Marker({ element: el }).setLngLat([ev.lng, ev.lat]).addTo(map), sig: eonetSig(ev) });
    }

    // Danger gauge CSS ripple markers
    const danger = new Map((b?.stations.features ?? []).filter((f) => f.properties.health === "LIVE" && f.properties.status === "DANGER").map((f) => [f.properties.id, f]));
    for (const [id, m] of rippleMk.current) if (!danger.has(id)) { m.remove(); rippleMk.current.delete(id); }
    for (const [id, f] of danger) {
      if (rippleMk.current.has(id)) continue;
      const el = document.createElement("div"); el.className = "uv-ripple-host"; el.setAttribute("aria-hidden", "true"); el.style.zIndex = "1";
      el.innerHTML = '<span class="uv-ripple"></span>';
      rippleMk.current.set(id, new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map));
    }
  }

  function syncWind() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { showWind: on, wind: w } = latest.current;
    if (!on || !w?.points.length) {
      windMk.current.forEach((x) => x.m.remove());
      windMk.current.clear();
      return;
    }
    const want = new Map(w.points.map((p) => [p.id, p]));
    const wSig = (p: WindPoint) => `${p.windSpeedKmh}|${p.windGustsKmh}|${p.windDirDeg}`;
    for (const [id, x] of windMk.current) { const p = want.get(id); if (!p || x.sig !== wSig(p)) { x.m.remove(); windMk.current.delete(id); } }
    for (const [id, pt] of want) {
      if (windMk.current.has(id)) continue;
      const el = windElement(pt); el.style.zIndex = "2";
      el.addEventListener("click", (e) => { e.stopPropagation(); onSelectWindRef.current?.(pt); });
      windMk.current.set(id, { el, m: new maplibregl.Marker({ element: el }).setLngLat([pt.lng, pt.lat]).addTo(map), sig: wSig(pt) });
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
    const { showStaleFaulty: bad, showNormal: normal, showRainfall: rf } = latest.current;
    for (const id of ["st-inactive", "st-inactive-pin"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", bad ? "visible" : "none");
    for (const id of ["st-normal", "st-normal-pin"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", normal ? "visible" : "none");
    if (map.getLayer("rf-stations")) map.setLayoutProperty("rf-stations", "visibility", rf ? "visible" : "none");
  }

  /** Toggle keyless NASA GIBS WMTS raster overlays cleanly beneath outlines and basemap labels. */
  function syncGibsLayers() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { gibsPrecip: precipOn, gibsFlood: floodOn } = latest.current;
    const beforeLabel = findFirstLabelLayerId(map) ?? (map.getLayer("st-inactive") ? "st-inactive" : undefined);
    const beforeRaster = map.getLayer("area-outline-casing") ? "area-outline-casing" : beforeLabel;

    const toggleLayer = (id: string, on: boolean, tileUrl: string, maxzoom: number, opacity: number) => {
      if (on) {
        if (!map.getSource(id)) {
          map.addSource(id, { type: "raster", tiles: [tileUrl], tileSize: 256, maxzoom, bounds: RADAR_BOUNDS });
        }
        if (!map.getLayer(id)) {
          map.addLayer(
            { id, type: "raster", source: id, paint: { "raster-opacity": opacity, "raster-fade-duration": 180 } },
            beforeRaster,
          );
        }
      } else {
        if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(id)) map.removeSource(id);
      }
    };

    toggleLayer("gibs-imerg", precipOn, GIBS_LAYERS.imergPrecip.tileUrl, GIBS_LAYERS.imergPrecip.maxzoom, GIBS_LAYERS.imergPrecip.opacity);
    toggleLayer("gibs-flood", floodOn, GIBS_LAYERS.nrtFlood3Day.tileUrl, GIBS_LAYERS.nrtFlood3Day.maxzoom, GIBS_LAYERS.nrtFlood3Day.opacity);
  }

  /** Readings older than an hour: dim every status marker and hollow compact normal dots so green cannot be read as "safe". */
  function applyStale() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const st = latest.current.stale;
    if (map.getLayer("st-normal")) {
      map.setPaintProperty("st-normal", "circle-opacity", st ? 0.14 : NORMAL_OPACITY);
      map.setPaintProperty("st-normal", "circle-stroke-opacity", st ? 0.7 : 0.9);
      map.setPaintProperty("st-normal", "circle-stroke-color", st ? "#10b981" : PALETTE[latest.current.theme].halo);
      map.setPaintProperty("st-normal", "circle-stroke-width", st ? 1.5 : 1);
    }
    if (map.getLayer("st-normal-pin")) map.setPaintProperty("st-normal-pin", "icon-opacity", st ? 0.4 : 0.92);
    for (const l of ELEVATED_PIN_LAYERS) {
      if (map.getLayer(l.id)) map.setPaintProperty(l.id, "icon-opacity", st ? 0.5 : 1);
    }
  }

  function removeRadar(map: maplibregl.Map) {
    const st = radarSt.current;
    st.off?.(); if (st.timer) clearTimeout(st.timer);
    for (const k of st.added) { if (map.getLayer(`radar-${k}`)) map.removeLayer(`radar-${k}`); if (map.getSource(`radar-${k}`)) map.removeSource(`radar-${k}`); }
    radarSt.current = freshRadar();
  }

  function syncRadar() {
    const map = mapRef.current; if (!map || !ready.current) return;
    const { radar: rd, radarOn: on, radarFrame: fr } = latest.current;
    let st = radarSt.current;
    if (!(on && rd && rd.frames.length)) { if (st.n) { removeRadar(map); onRadarLoadedRef.current([]); } return; }
    if (st.n !== rd.frames.length) {
      removeRadar(map); st = radarSt.current;
      st.n = rd.frames.length;
      const queue = rd.frames.map((_, k) => rd.frames.length - 1 - k);
      const addNext = () => {
        if (st.timer) { clearTimeout(st.timer); st.timer = null; }
        if (st.stopped) return;
        const k = queue.find((q) => !st.added.has(q)); if (k == null) return;
        const f = rd.frames[k]!;
        const beforeLabel = findFirstLabelLayerId(map) ?? (map.getLayer("st-inactive") ? "st-inactive" : undefined);
        const beforeRaster = map.getLayer("area-outline-casing") ? "area-outline-casing" : beforeLabel;
        map.addSource(`radar-${k}`, { type: "raster", tiles: [f.tileUrl.replace("/256/", "/512/")], tileSize: 512, maxzoom: Math.max(0, rd.maxzoom - 1), bounds: RADAR_BOUNDS });
        map.addLayer({ id: `radar-${k}`, type: "raster", source: `radar-${k}`,
          paint: { "raster-opacity": k === latest.current.radarFrame ? 0.7 : 0, "raster-fade-duration": 0, "raster-opacity-transition": { duration: 250, delay: 0 } } as never }, beforeRaster);
        if (k === latest.current.radarFrame) st.shown = k;
        st.added.add(k);
        st.timer = setTimeout(addNext, 4000);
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

  function calmDarkRoads(map: maplibregl.Map) {
    for (const l of map.getStyle().layers ?? []) {
      try {
        if (l.type === "line" && /road|highway|motorway|street|bridge|tunnel|path|rail/i.test(l.id)) map.setPaintProperty(l.id, "line-opacity", 0.45);
        else if (l.type === "symbol" && /road|highway|shield/i.test(l.id)) map.setPaintProperty(l.id, "text-opacity", 0.55);
      } catch { /* ignore layers without that property */ }
    }
  }

  function addDataLayers(map: maplibregl.Map, theme: Theme, onStation: () => void, bind: boolean) {
    const pal = PALETTE[theme];
    if (theme === "dark") calmDarkRoads(map);
    map.addSource("stations", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("rainfall-stations", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const live = ["==", ["get", "health"], "LIVE"] as never;
    map.addSource("area-outline", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    const beforeLabel = findFirstLabelLayerId(map);
    map.addLayer(
      { id: "area-outline-casing", type: "line", source: "area-outline", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": pal.halo, "line-width": 6, "line-opacity": OUTLINE_CASING_OPACITY, "line-blur": 1 } },
      beforeLabel,
    );
    map.addLayer(
      { id: "area-outline", type: "line", source: "area-outline", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": 3, "line-opacity": OUTLINE_LINE_OPACITY } },
      beforeLabel,
    );

    // Compact dots for Late/Offline and Normal gauges at country/regional zoom (z < 11), transitioning to teardrop pins at town zoom (z >= 11).
    map.addLayer({ id: "st-inactive", type: "circle", source: "stations", maxzoom: 11, filter: ["!=", ["get", "health"], "LIVE"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 2.5, 10.5, 5], "circle-color": "#64748b", "circle-opacity": 0.65, "circle-stroke-width": 1, "circle-stroke-color": pal.halo } });
    map.addLayer({ id: "st-inactive-pin", type: "symbol", source: "stations", minzoom: 11, filter: ["!=", ["get", "health"], "LIVE"],
      layout: { "icon-image": "pin-inactive", "icon-anchor": "bottom", "icon-size": 0.78, "icon-allow-overlap": false },
      paint: { "icon-opacity": 0.85 } });

    // JPS rainfall-only stations (sky-to-indigo intensity ramp)
    map.addLayer({
      id: "rf-stations",
      type: "circle",
      source: "rainfall-stations",
      layout: { visibility: latest.current.showRainfall ? "visible" : "none" },
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["coalesce", ["get", "rain1h"], 0], 0, 3.2, 5, 5.2, 20, 7.5, 45, 10] as never,
        "circle-color": ["interpolate", ["linear"], ["coalesce", ["get", "rain1h"], 0], 0, "#94a3b8", 0.5, "#38bdf8", 10, "#0284c7", 30, "#4338ca"] as never,
        "circle-opacity": 0.85,
        "circle-stroke-width": 1.2,
        "circle-stroke-color": pal.halo,
      },
    });

    map.addLayer({ id: "st-normal", type: "circle", source: "stations", maxzoom: 11, filter: ["all", live, ["==", ["get", "status"], "NORMAL"]],
      paint: { "circle-radius": NORMAL_RADIUS, "circle-color": "#10b981", "circle-opacity": NORMAL_OPACITY, "circle-stroke-width": 1, "circle-stroke-color": pal.halo, "circle-stroke-opacity": 0.9 } });
    map.addLayer({ id: "st-normal-pin", type: "symbol", source: "stations", minzoom: 11, filter: ["all", live, ["==", ["get", "status"], "NORMAL"]],
      layout: { "icon-image": "pin-normal", "icon-anchor": "bottom", "icon-size": 0.84, "icon-allow-overlap": false },
      paint: { "icon-opacity": 0.92 } });

    // Ground-contact selection ring anchored at the pin tip coordinate
    map.addLayer({ id: "st-selected", type: "circle", source: "stations", filter: ["==", ["get", "id"], ""],
      paint: { "circle-radius": 13, "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 2.5, "circle-stroke-color": pal.ring } });

    // Elevated stations (ALERT, WARNING, DANGER): GIS teardrop sprites at all zoom levels
    for (const l of ELEVATED_PIN_LAYERS) {
      map.addLayer({
        id: l.id,
        type: "symbol",
        source: "stations",
        filter: ["all", live, ["==", ["get", "status"], l.status]],
        layout: { "icon-image": l.image, "icon-anchor": "bottom", "icon-size": l.size, "icon-allow-overlap": true, "icon-ignore-placement": true },
        paint: { "icon-opacity": 1 },
      });
    }

    if (!bind) return;
    for (const layer of ["st-normal", "st-normal-pin", "st-alert", "st-warning", "st-danger", "st-inactive", "st-inactive-pin"]) {
      map.on("click", layer, (e: maplibregl.MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        const f = latest.current.bundle?.stations.features.find((x) => x.properties.id === id);
        if (f) { onStation(); setReturnFocus(map.getCanvas()); onSelectRef.current({ kind: "station", props: f.properties, coords: f.geometry.coordinates }); }
      });
      map.on("mousemove", layer, (e: maplibregl.MapLayerMouseEvent) => {
        if ((e.originalEvent as PointerEvent)?.pointerType === "touch") return;
        const id = e.features?.[0]?.properties?.id;
        const f = latest.current.bundle?.stations.features.find((x) => x.properties.id === id);
        if (!f) return;
        map.getCanvas().style.cursor = "pointer";
        setHoverTip({
          x: e.point.x,
          y: e.point.y,
          title: f.properties.name,
          subtitle: [f.properties.district, f.properties.state].filter(Boolean).join(", "),
          meta: `${f.properties.status}${f.properties.level != null ? ` · ${f.properties.level.toFixed(2)} m` : ""}`,
          color: TIP_COLOR[f.properties.status] ?? "var(--fui-ink-muted)",
        });
      });
      map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; setHoverTip(null); });
    }

    map.on("click", "rf-stations", (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      const f = latest.current.bundle?.rainfallStations?.features.find((x) => x.properties.id === id);
      if (f) { onStation(); setReturnFocus(map.getCanvas()); onSelectRef.current({ kind: "rainfall", props: f.properties, coords: f.geometry.coordinates }); }
    });
    map.on("mousemove", "rf-stations", (e: maplibregl.MapLayerMouseEvent) => {
      if ((e.originalEvent as PointerEvent)?.pointerType === "touch") return;
      const id = e.features?.[0]?.properties?.id;
      const f = latest.current.bundle?.rainfallStations?.features.find((x) => x.properties.id === id);
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      setHoverTip({
        x: e.point.x,
        y: e.point.y,
        title: f.properties.name,
        subtitle: [f.properties.district, f.properties.state].filter(Boolean).join(", "),
        meta: `${f.properties.rain1h != null ? `${f.properties.rain1h.toFixed(1)} mm/h` : "—"}${f.properties.rainStatus ? ` · ${f.properties.rainStatus}` : ""}`,
        color: "var(--fui-signal-active)",
      });
    });
    map.on("mouseleave", "rf-stations", () => { map.getCanvas().style.cursor = ""; setHoverTip(null); });
  }

  useEffect(() => {
    const map = new maplibregl.Map({
      container: box.current!,
      style: BASEMAP[latest.current.theme],
      bounds: initialAllBbox(), fitBoundsOptions: { padding: 24 },
      attributionControl: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      // The 300 ms label cross-fade re-renders and re-runs symbol placement every frame after each camera
      // change or tile arrival; on rapid region switching that was ~60% of the map's frames. Labels pop instead.
      fadeDuration: 0,
    });
    mapRef.current = map;
    if (/(^|[?&])debug\b/.test(location.search)) (window as unknown as { __bnjrMap: maplibregl.Map }).__bnjrMap = map;
    let stationClicked = false;
    let bound = false;
    map.on("style.load", () => {
      const gen = ++styleGen.current;
      void registerPinImages(map, latest.current.theme).then(() => {
        if (gen !== styleGen.current || mapRef.current !== map) return;
        addDataLayers(map, latest.current.theme, () => { stationClicked = true; }, !bound); bound = true; ready.current = true;
        radarSt.current.off?.(); if (radarSt.current.timer) clearTimeout(radarSt.current.timer); radarSt.current = freshRadar();
        syncData(); syncVisibility(); applyStale(); syncGibsLayers(); syncRadar(); syncOutline(); syncWind();
        map.setFilter("st-selected", ["==", ["get", "id"], latest.current.selectedId ?? ""]);
      }).catch(console.error);
    });
    map.on("dataloading", () => setLoading(true));
    map.on("idle", () => setLoading(false));
    map.on("movestart", () => setHoverTip(null));
    map.on("zoomend", () => syncClusters());
    map.on("click", () => { if (!stationClicked) onSelectRef.current(null); stationClicked = false; });
    return () => {
      clearGhosts();
      prevClusterGroups.current = [];
      clusterMk.current.forEach((x) => x.m.remove()); clusterMk.current.clear();
      eonetMk.current.forEach((x) => x.m.remove()); eonetMk.current.clear();
      windMk.current.forEach((x) => x.m.remove()); windMk.current.clear();
      rippleMk.current.forEach((m) => m.remove()); rippleMk.current.clear();
      userDot.current?.remove(); userDot.current = null; map.remove(); mapRef.current = null; ready.current = false;
    };
  }, []);

  const firstTheme = useRef(theme);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || firstTheme.current === theme) return;
    firstTheme.current = theme;
    ready.current = false;
    map.setStyle(BASEMAP[theme], { diff: false });
  }, [theme]);

  useEffect(syncData, [bundle]);
  useEffect(syncVisibility, [showStaleFaulty, showNormal, showRainfall]);
  useEffect(syncGibsLayers, [gibsPrecip, gibsFlood]);
  useEffect(syncWind, [showWind, wind]);
  useEffect(applyStale, [stale]);
  useEffect(syncOutline, [outline]);
  useEffect(syncRadar, [radar, radarOn, radarFrame]);

  useEffect(() => {
    clusterMk.current.forEach((x) => { x.el.dataset.selected = String(x.memberIds.length === 1 && x.memberIds[0] === selectedId); });
    eonetMk.current.forEach((x, id) => { x.el.dataset.selected = String(id === selectedId); });
    const map = mapRef.current;
    if (map && ready.current) map.setFilter("st-selected", ["==", ["get", "id"], selectedId ?? ""]);
  }, [selectedId]);

  return (
    <div className="absolute inset-0">
      <div ref={box} className="h-full w-full" />
      {loading && <div className="map-progress" role="progressbar" aria-label="Loading map" />}
      {hoverTip && !crosshair && (
        <div
          className="pointer-events-none absolute z-20 hidden max-w-[16rem] rounded-lg px-2.5 py-1.5 text-xs shadow-lg md:block"
          style={{
            left: Math.min(Math.max(12, hoverTip.x + 14), (box.current?.clientWidth ?? 1200) - 260),
            top: Math.max(12, hoverTip.y - 48),
            background: "var(--glass-bg-solid)",
            border: "1px solid var(--fui-border-strong)",
            color: "var(--fui-ink)",
          }}
        >
          <p className="truncate font-semibold">{hoverTip.title}</p>
          {hoverTip.subtitle && <p className="truncate text-[11px] text-[var(--fui-ink-muted)]">{hoverTip.subtitle}</p>}
          <p className="mono mt-0.5 text-[11px] font-semibold" style={{ color: hoverTip.color }}>{hoverTip.meta}</p>
        </div>
      )}
      {crosshair && (
        <div className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 -translate-y-1/2" style={{ top: `calc((100% - ${inset}px) / 2)`, color: "var(--fui-signal-active)" }} aria-hidden>
          <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M22 2v12M22 30v12M2 22h12M30 22h12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" /></svg>
        </div>
      )}
    </div>
  );
}
