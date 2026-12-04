-- Malaysia Flash Flood Monitor: Phase 1 schema (SQLite / D1). No PostGIS: 6-char geohashes group space.

CREATE TABLE stations (
  station_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  district TEXT,
  state TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  geohash6 TEXT NOT NULL,
  water_level REAL,
  normal_level REAL,
  alert_level REAL,
  warning_level REAL,
  danger_level REAL,
  rainfall_1h REAL,
  rainfall_status TEXT,
  trend TEXT,
  rise_rate_m_per_hr REAL,
  status TEXT NOT NULL CHECK (status IN ('NORMAL','ALERT','WARNING','DANGER','UNKNOWN')),
  health TEXT NOT NULL CHECK (health IN ('LIVE','STALE','FAULTY')),
  health_reason TEXT,
  last_updated_utc TEXT,
  ingested_at_utc TEXT NOT NULL
);
CREATE INDEX idx_stations_geohash6 ON stations (geohash6);
CREATE INDEX idx_stations_state ON stations (state);
CREATE INDEX idx_stations_health_status ON stations (health, status);

CREATE TABLE station_readings_history (
  station_id TEXT NOT NULL,
  water_level REAL NOT NULL,
  recorded_at_utc TEXT NOT NULL,
  PRIMARY KEY (station_id, recorded_at_utc)
) WITHOUT ROWID;

CREATE TABLE weather_warnings (
  id TEXT PRIMARY KEY,
  heading_en TEXT, heading_bm TEXT,
  text_en TEXT, text_bm TEXT,
  instruction_en TEXT, instruction_bm TEXT,
  valid_from_utc TEXT, valid_to_utc TEXT, issued_at_utc TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE citizen_reports (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'web_user',
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  geohash6 TEXT NOT NULL,
  location_label TEXT,
  depth_level TEXT NOT NULL CHECK (depth_level IN ('ankle','knee','waist','impassable')),
  description TEXT,
  media_r2_key TEXT,
  image_sha256 TEXT,
  corroborated_by_weather INTEGER NOT NULL DEFAULT 0,
  corroborated_by_station INTEGER NOT NULL DEFAULT 0,
  trust_tier TEXT NOT NULL CHECK (trust_tier IN ('UNVERIFIED','LIKELY','CONFIRMED')),
  created_at_utc TEXT NOT NULL,
  expires_at_utc TEXT NOT NULL
);
CREATE INDEX idx_reports_sha ON citizen_reports (image_sha256);
CREATE INDEX idx_reports_geo_time ON citizen_reports (geohash6, created_at_utc);
CREATE INDEX idx_reports_expires ON citizen_reports (expires_at_utc);

CREATE TABLE incident_clusters (
  cluster_id TEXT PRIMARY KEY,
  geohash6 TEXT NOT NULL,
  center_lat REAL NOT NULL,
  center_lng REAL NOT NULL,
  label TEXT,
  report_count INTEGER NOT NULL,
  max_depth TEXT NOT NULL,
  trust_tier TEXT NOT NULL,
  corroboration_summary TEXT,
  updated_at_utc TEXT NOT NULL
);
