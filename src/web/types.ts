import type { DepthLevel, SnapshotMeta, StationHealth, StationStatus, TrustTier } from "../shared/types";

export interface Feature<P> { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] }; properties: P }
export interface FC<P> { type: "FeatureCollection"; features: Feature<P>[] }

/** Null fields are omitted from the snapshot, so every nullable field may also be missing at runtime. */
export interface StationProps {
  id: string; name: string; district: string | null; state: string;
  status: StationStatus; health: StationHealth; reason: string | null;
  level: number | null; normal: number | null; alert: number | null; warning: number | null; danger: number | null;
  rain1h: number | null; rainStatus: string | null; trend: "RISING" | "FALLING" | "STEADY" | null;
  rise: number | null; etaMin: number | null; updated: string | null;
}
export interface ReportPreview { depth: DepthLevel; created: string; note: string | null; media: string | null }
export interface ClusterProps {
  id: string; label: string | null; count: number; maxDepth: DepthLevel; tier: TrustTier;
  summary: string | null; updated: string; reports: ReportPreview[];
}
export interface WarningItem {
  id: string; title: string | null; headingEn: string | null; headingBm: string | null;
  textEn: string | null; textBm: string | null; instructionEn: string | null; instructionBm: string | null;
  validFrom: string | null; validTo: string | null; issued: string | null;
}
export interface Bundle { meta: SnapshotMeta; warnings: WarningItem[]; stations: FC<StationProps>; clusters: FC<ClusterProps> }
export interface RadarData {
  provider: string; attribution: { text: string; href: string }; maxzoom: number;
  frames: { time: number; tileUrl: string }[];
}
export type Selection =
  | { kind: "station"; props: StationProps }
  | { kind: "cluster"; props: ClusterProps };
