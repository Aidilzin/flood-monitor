export type StationStatus = "NORMAL" | "ALERT" | "WARNING" | "DANGER" | "UNKNOWN";
export type StationHealth = "LIVE" | "STALE" | "FAULTY";
export type TrustTier = "UNVERIFIED" | "LIKELY" | "CONFIRMED";
export type DepthLevel = "ankle" | "knee" | "waist" | "impassable";
export type Trend = "RISING" | "FALLING" | "STEADY";

export interface StationRecord {
  station_id: string;
  name: string;
  district: string | null;
  state: string; // canonical, see normalizeState()
  lat: number;
  lng: number;
  geohash6: string;
  water_level: number | null;
  normal_level: number | null;
  alert_level: number | null;
  warning_level: number | null;
  danger_level: number | null;
  rainfall_1h: number | null;
  rainfall_status: string | null;
  trend: Trend | null;
  rise_rate_m_per_hr: number | null;
  status: StationStatus;
  health: StationHealth;
  health_reason: string | null;
  last_updated_utc: string | null;
  ingested_at_utc: string;
}

export interface WarningRecord {
  id: string;
  title_en: string | null;
  heading_en: string | null;
  heading_bm: string | null;
  text_en: string | null;
  text_bm: string | null;
  instruction_en: string | null;
  instruction_bm: string | null;
  valid_from_utc: string | null;
  valid_to_utc: string | null;
  issued_at_utc: string | null;
}

export interface ReportRow {
  id: string;
  source: string;
  lat: number;
  lng: number;
  geohash6: string;
  location_label: string | null;
  depth_level: DepthLevel;
  description: string | null;
  media_r2_key: string | null;
  image_sha256: string | null;
  corroborated_by_weather: number;
  corroborated_by_station: number;
  trust_tier: TrustTier;
  created_at_utc: string;
  expires_at_utc: string;
}

export interface ClusterRecord {
  cluster_id: string;
  geohash6: string;
  center_lat: number;
  center_lng: number;
  label: string | null;
  report_count: number;
  max_depth: DepthLevel;
  trust_tier: TrustTier;
  corroboration_summary: string | null;
  updated_at_utc: string;
}

/** Compact record of an elevated LIVE gauge, used to corroborate citizen reports. */
export interface ElevatedStation {
  id: string;
  name: string;
  lat: number;
  lng: number;
  status: Exclude<StationStatus, "NORMAL" | "UNKNOWN">;
}

export interface SnapshotMeta {
  generated_at_utc: string;
  jps_last_sync_utc: string | null;
  warnings_last_sync_utc: string | null;
  counts: {
    live: number; stale: number; faulty: number;
    alert: number; warning: number; danger: number;
    active_clusters: number;
  };
}
