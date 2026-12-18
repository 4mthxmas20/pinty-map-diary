-- Pinty initial schema (PostgreSQL 16+ with PostGIS). Applied by `npm run migrate`.
-- Up Migration

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;   -- case-insensitive usernames and emails

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      CITEXT UNIQUE NOT NULL CHECK (username ~ '^[A-Za-z0-9_]{3,20}$'),
  email         CITEXT UNIQUE NOT NULL,
  display_name  VARCHAR(40) NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per pair of users; declining a request or unfriending deletes the row
CREATE TABLE friendships (
  requester_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status       VARCHAR(10) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'accepted')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
-- Prevent A→B and B→A from both existing
CREATE UNIQUE INDEX friendships_pair_uniq
  ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));

-- Expand friendships into both directions for easy "my friends" queries
CREATE VIEW friend_pairs AS
  SELECT requester_id AS user_id, addressee_id AS friend_id FROM friendships WHERE status = 'accepted'
  UNION ALL
  SELECT addressee_id, requester_id FROM friendships WHERE status = 'accepted';

CREATE TABLE maps (
  id          SERIAL PRIMARY KEY,
  owner_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       VARCHAR(80) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  visibility  VARCHAR(10) NOT NULL DEFAULT 'private'
              CHECK (visibility IN ('private', 'shared')),
  color       CHAR(7) NOT NULL DEFAULT '#E4572E' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  icon        VARCHAR(20) NOT NULL DEFAULT 'pin',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Map members; the owner is not stored here but in maps.owner_id
CREATE TABLE map_members (
  map_id   INT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  user_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     VARCHAR(10) NOT NULL CHECK (role IN ('editor', 'viewer')),
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (map_id, user_id)
);

CREATE TABLE places (
  id         SERIAL PRIMARY KEY,
  map_id     INT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  name       VARCHAR(80) NOT NULL,
  category   VARCHAR(20) NOT NULL
             CHECK (category IN ('food', 'cafe', 'study', 'outdoor', 'shopping', 'other')),
  geom       geometry(Point, 4326) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX places_geom_gix ON places USING GIST (geom);
CREATE INDEX places_map_idx  ON places (map_id);

CREATE TABLE entries (
  id         SERIAL PRIMARY KEY,
  place_id   INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  created_by INT REFERENCES users(id) ON DELETE SET NULL,
  visit_date DATE NOT NULL,
  title      VARCHAR(100) NOT NULL,
  body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  version    INT NOT NULL DEFAULT 1,      -- optimistic-lock version
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX entries_place_idx ON entries (place_id, visit_date DESC);

-- Co-authors; each author's rating is its own row, so ratings never conflict
CREATE TABLE entry_authors (
  entry_id INT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  user_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating   SMALLINT CHECK (rating BETWEEN 1 AND 5),   -- NULL = not rated yet
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_id, user_id)
);
CREATE INDEX entry_authors_user_idx ON entry_authors (user_id);

-- Keep updated_at current automatically
CREATE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER maps_touch    BEFORE UPDATE ON maps    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER places_touch  BEFORE UPDATE ON places  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER entries_touch BEFORE UPDATE ON entries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Down Migration

DROP TRIGGER IF EXISTS entries_touch ON entries;
DROP TRIGGER IF EXISTS places_touch ON places;
DROP TRIGGER IF EXISTS maps_touch ON maps;
DROP FUNCTION IF EXISTS touch_updated_at();
DROP TABLE IF EXISTS entry_authors;
DROP TABLE IF EXISTS entries;
DROP TABLE IF EXISTS places;
DROP TABLE IF EXISTS map_members;
DROP TABLE IF EXISTS maps;
DROP VIEW IF EXISTS friend_pairs;
DROP TABLE IF EXISTS friendships;
DROP TABLE IF EXISTS users;
