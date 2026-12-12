import type * as maplibregl from "maplibre-gl";
import { DEPTH_ORDER } from "../../shared/constants";
import type { ClusterProps, Feature } from "../types";
import type { Theme } from "../theme";

export type GaugePinKind = "normal" | "alert" | "warning" | "danger" | "inactive";
export type DepthKind = ClusterProps["maxDepth"];

const PIN_FILL: Record<GaugePinKind, { fill: string; glyph: string; accent: string }> = {
  normal: { fill: "#10B981", glyph: "#047857", accent: "#059669" },
  alert: { fill: "#F59E0B", glyph: "#B45309", accent: "#D97706" },
  warning: { fill: "#EA580C", glyph: "#C2410C", accent: "#EA580C" },
  danger: { fill: "#DC2626", glyph: "#B91C1C", accent: "#DC2626" },
  inactive: { fill: "#64748B", glyph: "#475569", accent: "#64748B" },
};

const TIER_PALETTE: Record<ClusterProps["tier"], { fill: string; text: string; dashed: boolean }> = {
  UNVERIFIED: { fill: "#475569", text: "#ffffff", dashed: true },
  LIKELY: { fill: "#B45309", text: "#ffffff", dashed: false },
  CONFIRMED: { fill: "#B91C1C", text: "#ffffff", dashed: false },
};

/** Exact cluster counts up to 99, then "99+". */
export function formatClusterCount(n: number): string {
  const safe = Math.max(0, Math.floor(n));
  return safe > 99 ? "99+" : String(safe);
}

/** Inner vector iconography rendered inside the white circular inset of each GIS teardrop gauge pin. */
function gaugeGlyphSvg(kind: GaugePinKind): string {
  const { glyph, accent } = PIN_FILL[kind];
  switch (kind) {
    case "normal":
      // 1 calm wave + subtle checkmark
      return `<path d="M12.5 19.8c1.4-1.1 2.6 1.1 4 0s2.6 1.1 4 0 1.8.6 3 0" stroke="${glyph}" stroke-width="1.6" stroke-linecap="round" fill="none"/>` +
        `<path d="M14.2 14.2l2.3 2.3 4.8-4.8" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
    case "alert":
      // 2 steady wave lines
      return `<path d="M11.5 14.5c1.6-1.2 3 1.2 4.6 0s3 1.2 4.6 0 2 .6 3.8 0" stroke="${glyph}" stroke-width="1.7" stroke-linecap="round" fill="none"/>` +
        `<path d="M11.5 19c1.6-1.2 3 1.2 4.6 0s3 1.2 4.6 0 2 .6 3.8 0" stroke="${accent}" stroke-width="1.7" stroke-linecap="round" fill="none"/>`;
    case "warning":
      // 3 graduated wave lines + warning tick
      return `<path d="M18 10.6v2.2" stroke="${accent}" stroke-width="1.8" stroke-linecap="round"/>` +
        `<path d="M12.8 14.8c1.4-1 2.6 1 4 0s2.6 1 4 0 1.4.5 2.4 0" stroke="${glyph}" stroke-width="1.5" stroke-linecap="round" fill="none"/>` +
        `<path d="M11.5 18c1.6-1.1 3 1.1 4.6 0s3 1.1 4.6 0 1.8.5 3.8 0" stroke="${glyph}" stroke-width="1.6" stroke-linecap="round" fill="none"/>` +
        `<path d="M12.8 21.1c1.4-1 2.6 1 4 0s2.6 1 4 0 1.4.5 2.4 0" stroke="${accent}" stroke-width="1.5" stroke-linecap="round" fill="none"/>`;
    case "danger":
      // 3 layered cresting waves + alert beacon
      return `<circle cx="18" cy="11" r="1.5" fill="${accent}"/>` +
        `<path d="M11.5 15c1.5-1.4 2.8 1.4 4.3 0s2.8 1.4 4.3 0 2 .8 4.4 0" stroke="${glyph}" stroke-width="1.7" stroke-linecap="round" fill="none"/>` +
        `<path d="M11 18.4c1.7-1.4 3.1 1.4 4.8 0s3.1 1.4 4.8 0 2 .8 4.4 0" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" fill="none"/>` +
        `<path d="M12.2 21.6c1.5-1.1 2.8 1.1 4.3 0s2.8 1.1 4.3 0 1.6.5 3 0" stroke="${glyph}" stroke-width="1.5" stroke-linecap="round" fill="none"/>`;
    case "inactive":
      // Dashed offline clock
      return `<circle cx="18" cy="16.5" r="5.2" stroke="${glyph}" stroke-width="1.5" stroke-dasharray="2.4 1.8" fill="none"/>` +
        `<path d="M18 13.8v2.8l2 1.2" stroke="${glyph}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
  }
}

/** Sleek 36x46 GIS teardrop map pin SVG with white circular inset, rasterized at 2x for MapLibre WebGL symbol layers. */
export function gaugePinSvg(kind: GaugePinKind, theme: Theme): string {
  const { fill } = PIN_FILL[kind];
  const halo = theme === "dark" ? "#0b0f17" : "#ffffff";
  const dashed = kind === "inactive" ? ' stroke-dasharray="3.5 2.2"' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="92" viewBox="0 0 36 46">` +
    `<defs><filter id="ds" x="-20%" y="-10%" width="140%" height="135%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.4" flood-color="#0f172a" flood-opacity="0.28"/></filter></defs>` +
    `<g filter="url(#ds)">` +
    `<path d="M18 2.2C10.1 2.2 3.8 8.5 3.8 16.4c0 9.6 11.4 22.1 13.5 25.1.35.5 1.05.5 1.4 0 2.1-3 13.5-15.5 13.5-25.1C32.2 8.5 25.9 2.2 18 2.2Z" fill="${fill}" stroke="${halo}" stroke-width="2"${dashed}/>` +
    `<circle cx="18" cy="16.4" r="9.6" fill="#ffffff"/>` +
    gaugeGlyphSvg(kind) +
    `</g></svg>`;
}

/** Clean anatomical water-level depth indicator (ankle / knee / waist / chest-high impassable). */
export function depthGlyphSvg(depth: DepthKind, waterColor: string, inkColor = "#0f172a"): string {
  const waterY = depth === "ankle" ? 19.6 : depth === "knee" ? 16.6 : depth === "waist" ? 13.4 : 10.6;
  const fillH = Math.max(2, 22 - waterY);
  const dangerBar = depth === "impassable"
    ? `<path d="M17.2 6.8l2.6 2.6M19.8 6.8l-2.6 2.6" stroke="${waterColor}" stroke-width="1.5" stroke-linecap="round"/>`
    : "";
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">` +
    `<rect x="3" y="${waterY}" width="18" height="${fillH}" rx="1.5" fill="${waterColor}" opacity="0.22"/>` +
    `<circle cx="12" cy="6.2" r="2.1" stroke="${inkColor}" stroke-width="1.5"/>` +
    `<path d="M12 8.6v5.2M9.2 10.6h5.6M12 13.8l-2.1 6.4M12 13.8l2.1 6.4" stroke="${inkColor}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M3.5 ${waterY}c1.4-.9 2.8.9 4.2 0s2.8.9 4.2 0 2.8.9 4.2 0 2.8.9 4.4 0" stroke="${waterColor}" stroke-width="1.7" stroke-linecap="round"/>` +
    dangerBar +
    `</svg>`;
}

/** Decode an SVG string into an HTMLImageElement for MapLibre `addImage`. */
function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export const GAUGE_PIN_KINDS: readonly GaugePinKind[] = ["normal", "alert", "warning", "danger", "inactive"];

/** Register all 2x HiDPI GIS teardrop gauge pin sprites on a MapLibre map instance. */
export async function registerPinImages(map: maplibregl.Map, theme: Theme): Promise<void> {
  const entries = await Promise.all(
    GAUGE_PIN_KINDS.map(async (kind) => ({
      id: `pin-${kind}`,
      img: await loadSvgImage(gaugePinSvg(kind, theme)),
    })),
  );
  for (const { id, img } of entries) {
    if (map.hasImage(id)) map.removeImage(id);
    map.addImage(id, img, { pixelRatio: 2 });
  }
}

/**
 * Community report DOM marker:
 * - Single report (count === 1): sleek teardrop pin anchored at bottom tip with anatomical water-level inset.
 * - Multi-report cluster (count >= 2): concentric-ripple pill badge with integrated depth glyph + exact count (up to 99 / 99+).
 */
export function clusterElement(p: ClusterProps, selected: boolean): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.dataset.selected = String(selected);
  el.setAttribute("aria-label", `${p.tier} flood report cluster, ${p.count} report(s), ${p.maxDepth}`);
  const tier = TIER_PALETTE[p.tier];

  if (p.count <= 1) {
    el.className = "cluster-pin";
    el.dataset.pinShape = "teardrop";
    el.dataset.anchor = "bottom";
    const dashed = tier.dashed ? 'stroke-dasharray="3.2 2"' : "";
    const depth = depthGlyphSvg(p.maxDepth, tier.fill);
    el.innerHTML =
      `<span class="cluster-anim" style="display:inline-flex;align-items:flex-end;justify-content:center;width:100%;height:100%">` +
      `<svg width="44" height="44" viewBox="0 0 36 46" aria-hidden="true">` +
      `<path class="sel-ring" d="M18 0.8C9.3 0.8 2.4 7.7 2.4 16.4c0 10.2 12 23.3 14.3 26.6.6.85 2 .85 2.6 0 2.3-3.3 14.3-16.4 14.3-26.6C33.6 7.7 26.7 0.8 18 0.8Z" fill="none" style="stroke:var(--cta-bg)" stroke-width="2"/>` +
      `<path d="M18 2.6C10.3 2.6 4.2 8.7 4.2 16.4c0 9.4 11.2 21.7 13.2 24.6.3.45.9.45 1.2 0 2-2.9 13.2-15.2 13.2-24.6C31.8 8.7 25.7 2.6 18 2.6Z" fill="${tier.fill}" stroke="#ffffff" stroke-width="1.8" ${dashed}/>` +
      `<circle cx="18" cy="16.4" r="9.8" fill="#ffffff"/>` +
      `<g transform="translate(9 7.4)">${depth}</g>` +
      `</svg></span>`;
    el.style.cssText = "background:none;border:0;padding:0;width:44px;height:44px;display:inline-flex;align-items:flex-end;justify-content:center";
    return el;
  }

  // Multi-report cluster: concentric ripple + integrated pill badge with anatomical depth glyph and exact count.
  el.className = "cluster-pill";
  el.dataset.anchor = "center";
  el.style.setProperty("--cluster-bg", tier.fill);
  el.style.setProperty("--cluster-ink", tier.text);
  const countLabel = formatClusterCount(p.count);
  const depth = depthGlyphSvg(p.maxDepth, tier.fill, "#0f172a");
  el.innerHTML =
    `<span class="cluster-anim" style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%">` +
    `<span class="cluster-ripple" aria-hidden="true"></span>` +
    `<span class="cluster-pill-body">` +
    `<span class="cluster-pill-icon" aria-hidden="true">${depth}</span>` +
    `<span class="cluster-pill-count">${countLabel}</span>` +
    `</span></span>`;
  return el;
}

export interface ScreenClusterInput {
  id: string;
  x: number;
  y: number;
  lng: number;
  lat: number;
  feature: Feature<ClusterProps>;
}

export interface ScreenClusterGroup {
  /** Deterministic sorted member ID key. */
  key: string;
  memberIds: string[];
  features: Feature<ClusterProps>[];
  count: number;
  tier: ClusterProps["tier"];
  maxDepth: DepthKind;
  lng: number;
  lat: number;
  bbox: [number, number, number, number];
}

const TIER_RANK: Record<ClusterProps["tier"], number> = { UNVERIFIED: 0, LIKELY: 1, CONFIRMED: 2 };

/**
 * Deterministic screen-space clustering for community report DOM markers.
 * Sorts by report count desc then id asc, and iteratively merges markers within `radiusPx`
 * so wide cluster pills stay cleanly separated at low zoom. Bypassed when `radiusPx <= 0`.
 */
export function groupScreenClusters(items: ScreenClusterInput[], radiusPx = 68): ScreenClusterGroup[] {
  const sorted = [...items].sort((a, b) => b.feature.properties.count - a.feature.properties.count || a.id.localeCompare(b.id));
  const groups = sorted.map((it) => ({
    members: [it],
    x: it.x,
    y: it.y,
  }));

  if (radiusPx > 0 && groups.length > 1) {
    const r2 = radiusPx * radiusPx;
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < groups.length; i++) {
        for (let j = i + 1; j < groups.length; j++) {
          const dx = groups[i]!.x - groups[j]!.x;
          const dy = groups[i]!.y - groups[j]!.y;
          if (dx * dx + dy * dy <= r2) {
            groups[i]!.members.push(...groups[j]!.members);
            const n = groups[i]!.members.length;
            groups[i]!.x = groups[i]!.members.reduce((s, m) => s + m.x, 0) / n;
            groups[i]!.y = groups[i]!.members.reduce((s, m) => s + m.y, 0) / n;
            groups.splice(j, 1);
            merged = true;
            break;
          }
        }
        if (merged) break;
      }
    }
  }

  return groups.map((g) => {
    const memberIds = g.members.map((m) => m.id).sort();
    const features = g.members.map((m) => m.feature);
    let count = 0;
    let tier: ClusterProps["tier"] = "UNVERIFIED";
    let maxDepth: DepthKind = "ankle";
    let wLng = 0, wLat = 0;
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
    for (const m of g.members) {
      const p = m.feature.properties;
      const w = Math.max(1, p.count);
      count += p.count;
      if (TIER_RANK[p.tier] > TIER_RANK[tier]) tier = p.tier;
      if (DEPTH_ORDER.indexOf(p.maxDepth) > DEPTH_ORDER.indexOf(maxDepth)) maxDepth = p.maxDepth;
      wLng += m.lng * w;
      wLat += m.lat * w;
      if (m.lng < minLng) minLng = m.lng;
      if (m.lat < minLat) minLat = m.lat;
      if (m.lng > maxLng) maxLng = m.lng;
      if (m.lat > maxLat) maxLat = m.lat;
    }
    const denom = Math.max(1, count);
    return {
      key: memberIds.join("+"),
      memberIds,
      features,
      count,
      tier,
      maxDepth,
      lng: wLng / denom,
      lat: wLat / denom,
      bbox: [minLng, minLat, maxLng, maxLat],
    };
  });
}

/** DOM element for a merged multi-cluster pill (clicking zooms in to expand its children). */
export function mergedClusterElement(g: ScreenClusterGroup): HTMLElement {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "cluster-pill";
  el.dataset.anchor = "center";
  el.dataset.merged = "true";
  const tier = TIER_PALETTE[g.tier];
  el.style.setProperty("--cluster-bg", tier.fill);
  el.style.setProperty("--cluster-ink", tier.text);
  el.setAttribute("aria-label", `${g.count} flood reports in ${g.memberIds.length} nearby areas, click to zoom in`);
  const countLabel = formatClusterCount(g.count);
  const depth = depthGlyphSvg(g.maxDepth, tier.fill, "#0f172a");
  el.innerHTML =
    `<span class="cluster-anim" style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%">` +
    `<span class="cluster-ripple" aria-hidden="true"></span>` +
    `<span class="cluster-pill-body">` +
    `<span class="cluster-pill-icon" aria-hidden="true">${depth}</span>` +
    `<span class="cluster-pill-count">${countLabel}</span>` +
    `</span></span>`;
  return el;
}

export interface PrevClusterPos {
  key: string;
  memberIds: string[];
  lng: number;
  lat: number;
  count: number;
  tier: ClusterProps["tier"];
  maxDepth: DepthKind;
}

export interface ClusterTransitions {
  /** key -> starting (dx, dy) offset for a newly unmerged marker springing outward from its parent. */
  unmergeFrom: Map<string, { dx: number; dy: number }>;
  /** Keys of newly merged pills that should play the elastic pop animation. */
  mergedKeys: Set<string>;
  /** Transient ghosts that glide inward from their previous geo position into the new merged pill. */
  mergeGhosts: { fromLng: number; fromLat: number; dx: number; dy: number; tier: ClusterProps["tier"]; maxDepth: DepthKind; count: number }[];
}

const clampDelta = (v: number, max = 140) => Math.max(-max, Math.min(max, v));

/**
 * Compute geographic-projected rubberband deltas between previous and next screen-space clusters.
 * Both previous and next `[lng, lat]` are projected through the *current* map transform so deltas
 * remain accurate after `fitBounds` pans and zooms simultaneously.
 */
export function diffClusterTransitions(
  prev: PrevClusterPos[],
  next: ScreenClusterGroup[],
  project: (lngLat: [number, number]) => { x: number; y: number },
  maxDeltaPx = 140,
): ClusterTransitions {
  const unmergeFrom = new Map<string, { dx: number; dy: number }>();
  const mergedKeys = new Set<string>();
  const mergeGhosts: ClusterTransitions["mergeGhosts"] = [];
  if (!prev.length || !next.length) return { unmergeFrom, mergedKeys, mergeGhosts };

  const prevByMember = new Map<string, PrevClusterPos>();
  for (const p of prev) for (const id of p.memberIds) prevByMember.set(id, p);

  const nextByMember = new Map<string, ScreenClusterGroup>();
  for (const n of next) for (const id of n.memberIds) nextByMember.set(id, n);

  // Unmerge: a next group's members previously belonged to a strictly larger parent group.
  for (const n of next) {
    const parent = prevByMember.get(n.memberIds[0]!);
    if (!parent || parent.key === n.key || parent.memberIds.length <= n.memberIds.length) continue;
    const pPt = project([parent.lng, parent.lat]);
    const nPt = project([n.lng, n.lat]);
    const dx = clampDelta(pPt.x - nPt.x, maxDeltaPx);
    const dy = clampDelta(pPt.y - nPt.y, maxDeltaPx);
    if (Math.hypot(dx, dy) >= 2) unmergeFrom.set(n.key, { dx, dy });
  }

  // Merge: a previous group's members now belong to a strictly larger next group.
  for (const p of prev) {
    const target = nextByMember.get(p.memberIds[0]!);
    if (!target || target.key === p.key || target.memberIds.length <= p.memberIds.length) continue;
    mergedKeys.add(target.key);
    const pPt = project([p.lng, p.lat]);
    const tPt = project([target.lng, target.lat]);
    const dx = clampDelta(tPt.x - pPt.x, maxDeltaPx);
    const dy = clampDelta(tPt.y - pPt.y, maxDeltaPx);
    if (Math.hypot(dx, dy) >= 2) {
      mergeGhosts.push({ fromLng: p.lng, fromLat: p.lat, dx, dy, tier: p.tier, maxDepth: p.maxDepth, count: p.count });
    }
  }

  return { unmergeFrom, mergedKeys, mergeGhosts };
}
