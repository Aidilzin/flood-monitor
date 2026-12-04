import { REGIONS } from "../shared/constants";
import type { StationProps, Feature } from "./types";

export type RegionKey = keyof typeof REGIONS;
export const REGION_KEYS = Object.keys(REGIONS) as RegionKey[];

/** Bounding boxes [west, south, east, north] used to scope the dock counts and quick-jumps to what the user is looking at. */
const BOUNDS: Record<RegionKey, [number, number, number, number] | null> = {
  klang_valley: [100.8, 2.5, 102.0, 3.9],
  peninsular: [99.5, 1.1, 104.8, 6.9],
  borneo: [109.4, 0.8, 119.4, 7.6],
  all: null,
};

export function inRegion(lng: number, lat: number, r: RegionKey): boolean {
  const b = BOUNDS[r];
  return !b || (lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3]);
}

/** Squared planar distance (good enough for ordering within Malaysia). */
export const dist2 = (aLng: number, aLat: number, bLng: number, bLat: number) => (aLng - bLng) ** 2 + (aLat - bLat) ** 2;

/** Great-circle distance in km (haversine). */
export function distKm(aLng: number, aLat: number, bLng: number, bLat: number): number {
  const r = (d: number) => (d * Math.PI) / 180, dLat = r(bLat - aLat), dLng = r(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
/** The most specific region that contains a point (Klang Valley before Peninsular before Borneo), else "all". */
export function regionOf(lng: number, lat: number): RegionKey {
  return (["klang_valley", "peninsular", "borneo"] as RegionKey[]).find((r) => inRegion(lng, lat, r)) ?? "all";
}
export const REGION_I18N = { klang_valley: "regionKlangValley", peninsular: "regionPeninsular", borneo: "regionBorneo", all: "regionAll" } as const;

export type StationFeature = Feature<StationProps>;
export const isRegional = (f: StationFeature, r: RegionKey) => inRegion(f.geometry.coordinates[0], f.geometry.coordinates[1], r);
