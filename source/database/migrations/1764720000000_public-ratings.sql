-- Public ratings: link places on different maps to the same real-world spot,
-- and let each user decide whether their ratings count in public averages.
-- Up Migration

-- OpenStreetMap feature id from the basemap, when a place was added by tapping a POI
ALTER TABLE places ADD COLUMN osm_id BIGINT;
CREATE INDEX places_osm_idx ON places (osm_id) WHERE osm_id IS NOT NULL;
-- Matching manual places by name works case-insensitively
CREATE INDEX places_lower_name_idx ON places (lower(name));

-- On by default; users can opt out in Settings. Only anonymous aggregates are shown.
ALTER TABLE users ADD COLUMN share_ratings BOOLEAN NOT NULL DEFAULT true;
-- Which average the map shows; remembered per user across devices
ALTER TABLE users ADD COLUMN rating_scope VARCHAR(10) NOT NULL DEFAULT 'friends'
  CHECK (rating_scope IN ('friends', 'everyone'));

-- Down Migration

ALTER TABLE users DROP COLUMN rating_scope;
ALTER TABLE users DROP COLUMN share_ratings;
DROP INDEX IF EXISTS places_lower_name_idx;
DROP INDEX IF EXISTS places_osm_idx;
ALTER TABLE places DROP COLUMN osm_id;
