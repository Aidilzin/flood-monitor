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

export type WarningCategory = "rain" | "wind";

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
  category?: WarningCategory;
}

export interface RainfallStationRecord {
  station_id: string;
  name: string;
  district: string | null;
  state: string;
  lat: number;
  lng: number;
  rainfall_1h: number | null;
  rainfall_status: string | null;
  last_updated_utc: string | null;
}

export type EonetCategory = "floods" | "severeStorms";

export interface EonetSource {
  id: string;
  url: string;
}

export interface EonetEventRecord {
  id: string;
  title: string;
  category: EonetCategory;
  category_title: string | null;
  lat: number;
  lng: number;
  event_date_utc: string | null;
  magnitude_value: number | null;
  magnitude_unit: string | null;
  sources: EonetSource[];
  link: string | null;
}

export interface RainfallBaselineDaily {
  date: string; // YYYY-MM-DD UTC
  mm: number;
}

export interface RainfallBaselineResult {
  lat: number;
  lng: number;
  gridLat: number;
  gridLng: number;
  unit: "mm";
  totalMm: number;
  daysCount: number;
  startDate: string | null;
  endDate: string | null;
  daily: RainfallBaselineDaily[];
  source: "NASA POWER";
  cachedAtUtc: string;
}

export interface WindPoint {
  id: string;
  name: string;
  state: string;
  lat: number;
  lng: number;
  windSpeedKmh: number;
  windGustsKmh: number;
  windDirDeg: number;
  tempC: number | null;
  rainMm: number | null;
  weatherCode: number | null;
}

export interface WindGridResult {
  source: "Open-Meteo";
  updatedUtc: string;
  points: WindPoint[];
}

export interface MetDailyForecast {
  date: string;
  locationName: string;
  morning: string;
  afternoon: string;
  night: string;
  summary: string | null;
  minTemp: number | null;
  maxTemp: number | null;
}

export interface HourlyWeatherPoint {
  time: string;
  rainMm: number;
  rainProb: number | null;
  windSpeedKmh: number;
  windGustsKmh: number;
  windDirDeg: number;
}

export interface FloodDischargeDay {
  date: string;
  mean: number | null;
  max: number | null;
  isPast: boolean;
}

export type FloodOutlookLevel = "NORMAL" | "ELEVATED" | "HIGH";

export interface LocationForecastResult {
  lat: number;
  lng: number;
  updatedUtc: string;
  current: {
    tempC: number | null;
    rainMm: number | null;
    windSpeedKmh: number | null;
    windGustsKmh: number | null;
    windDirDeg: number | null;
    weatherCode: number | null;
  } | null;
  hourly: HourlyWeatherPoint[];
  metForecast: {
    locationName: string;
    days: MetDailyForecast[];
  } | null;
  floodOutlook: {
    level: FloodOutlookLevel;
    baselineMean: number | null;
    peakMean: number | null;
    peakMax: number | null;
    ratio: number | null;
    days: FloodDischargeDay[];
  } | null;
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
  eonet_last_sync_utc?: string | null;
  counts: {
    live: number; stale: number; faulty: number;
    alert: number; warning: number; danger: number;
    active_clusters: number;
    rainfall_stations?: number;
    eonet_events?: number;
  };
}
