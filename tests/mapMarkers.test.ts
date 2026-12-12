import { describe, expect, it } from "vitest";
import {
  depthGlyphSvg,
  diffClusterTransitions,
  formatClusterCount,
  GAUGE_PIN_KINDS,
  gaugePinSvg,
  groupScreenClusters,
  type ScreenClusterInput,
} from "../src/web/components/MapMarkers";
import type { ClusterProps, Feature } from "../src/web/types";

const mkItem = (id: string, x: number, y: number, lng: number, lat: number, count: number, tier: ClusterProps["tier"], maxDepth: ClusterProps["maxDepth"]): ScreenClusterInput => ({
  id, x, y, lng, lat,
  feature: {
    type: "Feature",
    geometry: { type: "Point", coordinates: [lng, lat] },
    properties: { id, label: id, count, maxDepth, tier, summary: null, updated: "2026-12-12T10:00:00Z", reports: [] },
  } as Feature<ClusterProps>,
});

describe("MapMarkers GIS teardrop pins & cluster badges", () => {
  it("generates crisp teardrop SVG pins for all 5 gauge states in light and dark themes", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const kind of GAUGE_PIN_KINDS) {
        const svg = gaugePinSvg(kind, theme);
        expect(svg).toContain('viewBox="0 0 36 46"');
        expect(svg).toContain('<circle cx="18" cy="16.4" r="9.6" fill="#ffffff"/>');
        if (kind === "inactive") expect(svg).toContain("stroke-dasharray");
      }
    }
  });

  it("renders distinct anatomical water-level depths for ankle, knee, waist, and impassable", () => {
    const ankle = depthGlyphSvg("ankle", "#0284c7");
    const knee = depthGlyphSvg("knee", "#0284c7");
    const waist = depthGlyphSvg("waist", "#0284c7");
    const impassable = depthGlyphSvg("impassable", "#dc2626");
    expect(ankle).toContain('y="19.6"');
    expect(knee).toContain('y="16.6"');
    expect(waist).toContain('y="13.4"');
    expect(impassable).toContain('y="10.6"');
    expect(impassable).toContain("M17.2 6.8");
  });

  it("formats cluster counts accurately up to 99 and 99+ above", () => {
    expect(formatClusterCount(2)).toBe("2");
    expect(formatClusterCount(12)).toBe("12");
    expect(formatClusterCount(99)).toBe("99");
    expect(formatClusterCount(100)).toBe("99+");
    expect(formatClusterCount(245)).toBe("99+");
  });

  it("merges nearby markers within radiusPx deterministically and keeps highest tier/depth", () => {
    const a = mkItem("c1", 100, 100, 101.5, 3.0, 1, "LIKELY", "ankle");
    const b = mkItem("c2", 130, 115, 101.6, 3.1, 2, "CONFIRMED", "waist");
    const far = mkItem("c3", 300, 300, 100.3, 5.4, 1, "UNVERIFIED", "knee");

    const merged = groupScreenClusters([a, b, far], 68);
    expect(merged).toHaveLength(2);
    const superC = merged.find((g) => g.memberIds.length === 2)!;
    expect(superC.count).toBe(3);
    expect(superC.tier).toBe("CONFIRMED");
    expect(superC.maxDepth).toBe("waist");
    expect(superC.key).toBe("c1+c2");

    // Bypass clustering at radiusPx = 0 (zoom >= 14)
    expect(groupScreenClusters([a, b, far], 0)).toHaveLength(3);
  });

  it("computes clamped geographic-projected unmerge & merge rubberband deltas", () => {
    const a = mkItem("c1", 100, 100, 101.5, 3.0, 1, "LIKELY", "ankle");
    const b = mkItem("c2", 120, 100, 101.6, 3.0, 2, "CONFIRMED", "waist");
    const merged = groupScreenClusters([a, b], 68);
    const split = groupScreenClusters([a, b], 0);
    const project = ([lng, lat]: [number, number]) => ({ x: lng * 1000, y: lat * 1000 });

    // Unmerge: split children spring outward from merged parent
    const unmerge = diffClusterTransitions(merged, split, project, 140);
    expect(unmerge.unmergeFrom.size).toBe(2);
    expect(Math.abs(unmerge.unmergeFrom.get("c1")!.dx)).toBeLessThanOrEqual(140);

    // Merge: split children glide inward into merged parent
    const merge = diffClusterTransitions(split, merged, project, 140);
    expect(merge.mergedKeys.has("c1+c2")).toBe(true);
    expect(merge.mergeGhosts).toHaveLength(2);
  });
});
