-- NASA EONET v3 regional flood and severe storm events (complementary satellite context).

CREATE TABLE IF NOT EXISTS eonet_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  category_title TEXT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  event_date_utc TEXT,
  magnitude_value REAL,
  magnitude_unit TEXT,
  sources_json TEXT NOT NULL DEFAULT '[]',
  link TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_eonet_active ON eonet_events (is_active, event_date_utc);
