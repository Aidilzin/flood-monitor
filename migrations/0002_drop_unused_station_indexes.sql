-- Drop unused secondary indexes on `stations` to remove 4x D1 rows_written amplification.
-- The only query against `stations` is a full table scan in syncStations (~263 rows), so these
-- indexes are never read while costing 3 extra rows_written on every station upsert.

DROP INDEX IF EXISTS idx_stations_geohash6;
DROP INDEX IF EXISTS idx_stations_state;
DROP INDEX IF EXISTS idx_stations_health_status;
