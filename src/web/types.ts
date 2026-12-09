import type {
  DepthLevel,
  EonetCategory,
  EonetSource,
  LocationForecastResult,
  RainfallBaselineResult,
  SnapshotMeta,
  StationHealth,
  StationStatus,
  TrustTier,
  WarningCategory,
  WindGridResult,
  WindPoint,
} from "../shared/types";

export type { LocationForecastResult, RainfallBaselineResult, WindGridResult, WindPoint };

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

export interface RainfallStationProps {
  id: string;
  name: string;
  district: string | null;
  state: string;
  rain1h: number | null;
  rainStatus: string | null;
  updated: string | null;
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
  category?: WarningCategory;
}

export interface EonetEventItem {
  id: string;
  title: string;
  category: EonetCategory;
  categoryTitle: string | null;
  lat: number;
  lng: number;
  eventDate: string | null;
  magnitudeValue: number | null;
  magnitudeUnit: string | null;
  sources: EonetSource[];
  link: string | null;
}

export interface Bundle {
  meta: SnapshotMeta;
  warnings: WarningItem[];
  eonetEvents?: EonetEventItem[];
  stations: FC<StationProps>;
  rainfallStations?: FC<RainfallStationProps>;
  clusters: FC<ClusterProps>;
  fallbackMode?: boolean;
}

export interface RadarData {
  provider: string; attribution: { text: string; href: string }; maxzoom: number;
  frames: { time: number; tileUrl: string }[];
}

export type Selection =
  | { kind: "station"; props: StationProps; coords: [number, number] }
  | { kind: "rainfall"; props: RainfallStationProps; coords: [number, number] }
  | { kind: "cluster"; props: ClusterProps; coords?: [number, number] }
  | { kind: "eonet"; props: EonetEventItem };
