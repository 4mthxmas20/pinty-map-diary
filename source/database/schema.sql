-- Pinty database schema (PostgreSQL 16+ with PostGIS)
-- Generated from database/migrations by `npm run db:schema`; do not edit by hand.
-- The app applies the migrations itself (`npm run migrate`); this file is the same
-- schema in one place, e.g. psql "$DATABASE_URL" -f schema.sql -f seed.sql

-- ===== 1761436800000_initial-schema.sql =====
-- Pinty initial schema (PostgreSQL 16+ with PostGIS). Applied by `npm run migrate`.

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

-- ===== 1764633600000_google-sign-in.sql =====
-- Sign in with Google: accounts may have no password, and are linked to a
-- Google account by its stable subject id ("sub" claim), never by email.

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN google_sub TEXT UNIQUE;
-- Every account needs at least one way to log in
ALTER TABLE users ADD CONSTRAINT users_has_login_method
  CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);

-- ===== 1764720000000_public-ratings.sql =====
-- Public ratings: link places on different maps to the same real-world spot,
-- and let each user decide whether their ratings count in public averages.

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

-- ===== 1764806400000_dining-sessions.sql =====
-- Dining sessions: friends at the same table rate dishes together in real time,
-- then each gives the place an overall score and the session becomes an entry.

CREATE TABLE dining_sessions (
  id         SERIAL PRIMARY KEY,
  place_id   INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  host_id    INT REFERENCES users(id) ON DELETE SET NULL,
  -- open: adding and rating dishes; rating: everyone gives an overall score; closed: saved as an entry
  status     VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'rating', 'closed')),
  entry_id   INT REFERENCES entries(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ
);
CREATE INDEX dining_sessions_place_idx ON dining_sessions (place_id);
CREATE INDEX dining_sessions_entry_idx ON dining_sessions (entry_id) WHERE entry_id IS NOT NULL;

CREATE TABLE dining_members (
  session_id     INT NOT NULL REFERENCES dining_sessions(id) ON DELETE CASCADE,
  user_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  overall_rating SMALLINT CHECK (overall_rating BETWEEN 1 AND 5),   -- given when the meal ends
  joined_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, user_id)
);
CREATE INDEX dining_members_user_idx ON dining_members (user_id);

CREATE TABLE dishes (
  id         SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES dining_sessions(id) ON DELETE CASCADE,
  name       VARCHAR(80) NOT NULL,
  added_by   INT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX dishes_session_idx ON dishes (session_id);

-- One score per person per dish, so friends rating at the same moment never conflict
CREATE TABLE dish_ratings (
  dish_id    INT NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating     SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  note       VARCHAR(200) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (dish_id, user_id)
);

-- ===== 1764892800000_diaries.sql =====
-- Play mode: diaries (text and a hand drawing) and shared drawing boards that
-- friends draw on together, live. A finished board becomes a shared diary.

CREATE TABLE boards (
  id         SERIAL PRIMARY KEY,
  place_id   INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  host_id    INT REFERENCES users(id) ON DELETE SET NULL,
  status     VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ
);
CREATE INDEX boards_place_idx ON boards (place_id);

CREATE TABLE board_members (
  board_id  INT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (board_id, user_id)
);
CREATE INDEX board_members_user_idx ON board_members (user_id);

-- One row per finished stroke: { c: colour, w: width, e: eraser?, p: [[x, y], …] }
-- with x and y in 0–10000 of the board's width and height
CREATE TABLE board_strokes (
  id         BIGSERIAL PRIMARY KEY,
  board_id   INT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  stroke     JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX board_strokes_board_idx ON board_strokes (board_id, id);

CREATE TABLE diaries (
  id         SERIAL PRIMARY KEY,
  place_id   INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  author_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- for a board: its host
  board_id   INT UNIQUE REFERENCES boards(id) ON DELETE CASCADE,    -- set when drawn together
  title      VARCHAR(100) NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 10000),
  drawing    JSONB,                                                 -- strokes, for a diary drawn alone
  -- private: only the author (or the board's members); friends: also their friends; map: anyone who can see the map
  visibility VARCHAR(10) NOT NULL DEFAULT 'friends' CHECK (visibility IN ('private', 'friends', 'map')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (body <> '' OR drawing IS NOT NULL OR board_id IS NOT NULL)
);
CREATE INDEX diaries_place_idx ON diaries (place_id, created_at DESC);
CREATE TRIGGER diaries_touch BEFORE UPDATE ON diaries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- The single visibility rule, used by every query that lists or counts diaries.
-- The caller has already checked that the viewer can see the map.
CREATE FUNCTION diary_visible_to(d diaries, viewer INT) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT d.author_id = viewer
      OR d.visibility = 'map'
      OR (d.board_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM board_members bm WHERE bm.board_id = d.board_id AND bm.user_id = viewer))
      OR (d.visibility = 'friends' AND EXISTS (
            SELECT 1 FROM friend_pairs fp
            WHERE fp.user_id = viewer
              AND (fp.friend_id = d.author_id
                   OR fp.friend_id IN (SELECT bm.user_id FROM board_members bm WHERE bm.board_id = d.board_id))))
$$;

-- ===== 1765929600000_performance.sql =====
-- Performance fixes found by the load test (docs/performance.md).

-- friend_pairs looks friendships up by addressee as well as by requester; the
-- primary key only covers lookups by requester
CREATE INDEX friendships_addressee_idx ON friendships (addressee_id, requester_id) WHERE status = 'accepted';

-- Same rule as before, written so each check can use an index: "a friend of the
-- viewer wrote it" and "a friend of the viewer drew on its board" are separate
-- EXISTS tests instead of one OR … IN inside a single EXISTS.
CREATE OR REPLACE FUNCTION diary_visible_to(d diaries, viewer INT) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT d.author_id = viewer
      OR d.visibility = 'map'
      OR (d.board_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM board_members bm WHERE bm.board_id = d.board_id AND bm.user_id = viewer))
      OR (d.visibility = 'friends' AND (
            EXISTS (SELECT 1 FROM friend_pairs fp WHERE fp.user_id = viewer AND fp.friend_id = d.author_id)
         OR (d.board_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM board_members bm
            JOIN friend_pairs fp ON fp.friend_id = bm.user_id AND fp.user_id = viewer
            WHERE bm.board_id = d.board_id))))
$$;

-- Requests are short; compiling a query plan to machine code (JIT) can cost more
-- than running it. Skipped where the role may not change database settings.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET jit = off', current_database());
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'jit left unchanged: %', SQLERRM;
END $$;

-- ===== 1766016000000_entry-pages.sql =====
-- Keyset pagination of a place's entries (docs/performance.md): pages are read in
-- (visit_date DESC, id DESC) order and start after the last (visit_date, id) of
-- the previous page. With id in the index the database walks straight to the
-- page, instead of sorting all of the place's entries for every page.

CREATE INDEX entries_place_page_idx ON entries (place_id, visit_date DESC, id DESC);
-- The new index covers every lookup the old one served
DROP INDEX entries_place_idx;

-- ===== 1766016060000_rating-aggregates.sql =====
-- Pre-computed rating aggregates (docs/performance.md). The map's averages are
-- "per person first, then across people", so the per-person step is stored:
-- one row per (place, person) with the sum and count of that person's ratings
-- there. Triggers keep it exact on every insert, edit and delete, in the same
-- transaction as the change, so a reader never sees it out of step. The map
-- query then reads one small row per rater instead of joining every entry to
-- every author rating.

CREATE TABLE place_ratings (
  place_id     INT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  user_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating_sum   INT NOT NULL CHECK (rating_sum >= 0),
  rating_count INT NOT NULL CHECK (rating_count > 0),
  PRIMARY KEY (place_id, user_id)
);
-- Friends' averages start from the viewer's circle of people
CREATE INDEX place_ratings_user_idx ON place_ratings (user_id, place_id);

-- Adds (sign 1) or removes (sign -1) one rating; a person with no ratings left
-- at a place loses the row
CREATE FUNCTION place_ratings_apply(p_place INT, p_user INT, p_rating INT, p_sign INT) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_place IS NULL OR p_rating IS NULL THEN
    RETURN;
  END IF;
  IF p_sign > 0 THEN
    INSERT INTO place_ratings (place_id, user_id, rating_sum, rating_count)
    VALUES (p_place, p_user, p_rating, 1)
    ON CONFLICT (place_id, user_id) DO UPDATE
      SET rating_sum = place_ratings.rating_sum + EXCLUDED.rating_sum,
          rating_count = place_ratings.rating_count + 1;
  ELSE
    -- the last rating goes with its row, so no row ever has a count of 0
    DELETE FROM place_ratings WHERE place_id = p_place AND user_id = p_user AND rating_count = 1;
    IF NOT FOUND THEN
      UPDATE place_ratings
         SET rating_sum = rating_sum - p_rating, rating_count = rating_count - 1
       WHERE place_id = p_place AND user_id = p_user;
    END IF;
  END IF;
END $$;

-- An author's rating was added, changed or removed. When the whole entry is
-- deleted, entries_unrate (below) has already taken its ratings out, and the
-- entry can no longer be found here, so nothing is counted twice.
CREATE FUNCTION entry_authors_rate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM place_ratings_apply((SELECT place_id FROM entries WHERE id = OLD.entry_id), OLD.user_id, OLD.rating, -1);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM place_ratings_apply((SELECT place_id FROM entries WHERE id = NEW.entry_id), NEW.user_id, NEW.rating, 1);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER entry_authors_rate
  AFTER INSERT OR DELETE OR UPDATE OF rating, entry_id, user_id ON entry_authors
  FOR EACH ROW EXECUTE FUNCTION entry_authors_rate();

-- Deleting an entry: take out its authors' ratings while they can still be read
CREATE FUNCTION entries_unrate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM place_ratings_apply(OLD.place_id, ea.user_id, ea.rating, -1)
     FROM entry_authors ea WHERE ea.entry_id = OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER entries_unrate BEFORE DELETE ON entries
  FOR EACH ROW EXECUTE FUNCTION entries_unrate();

-- Moving an entry to another place moves its ratings with it
CREATE FUNCTION entries_move_ratings() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM place_ratings_apply(OLD.place_id, ea.user_id, ea.rating, -1),
          place_ratings_apply(NEW.place_id, ea.user_id, ea.rating, 1)
     FROM entry_authors ea WHERE ea.entry_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER entries_move_ratings AFTER UPDATE OF place_id ON entries
  FOR EACH ROW WHEN (OLD.place_id IS DISTINCT FROM NEW.place_id)
  EXECUTE FUNCTION entries_move_ratings();

-- The ratings that already exist
INSERT INTO place_ratings (place_id, user_id, rating_sum, rating_count)
SELECT e.place_id, ea.user_id, SUM(ea.rating), COUNT(ea.rating)
FROM entry_authors ea JOIN entries e ON e.id = ea.entry_id
WHERE ea.rating IS NOT NULL
GROUP BY e.place_id, ea.user_id;

-- ===== 1766016120000_public-averages.sql =====
-- Pre-computed public averages (docs/performance.md). The public average does
-- not depend on who is looking, so it is stored per place and kept up to date
-- by triggers instead of being computed for every place on every map request.
--
-- A place's public average covers its "twins": every place on any map with the
-- same OpenStreetMap id, or the same name within 50 m. So a change at one place
-- refreshes the stored average of each of its twins. A refresh recomputes from
-- place_ratings (exact, not incremental) after taking a per-place lock, so two
-- writers at the same spot cannot leave a stale figure behind: the second waits
-- until the first commits, then its own recompute sees both changes.

CREATE TABLE place_public (
  place_id INT PRIMARY KEY REFERENCES places(id) ON DELETE CASCADE,
  raters   INT NOT NULL CHECK (raters > 0),
  avg      NUMERIC NOT NULL
);

-- The twins of a spot described by its OpenStreetMap id, name and position
-- (the spot itself included when it is a stored place)
CREATE FUNCTION place_twins(p_osm BIGINT, p_name TEXT, p_geom geometry) RETURNS SETOF INT
LANGUAGE sql STABLE AS $$
  SELECT q.id FROM places q WHERE p_osm IS NOT NULL AND q.osm_id = p_osm
  UNION
  SELECT q.id FROM places q
  WHERE lower(q.name) = lower(p_name) AND ST_DWithin(q.geom::geography, p_geom::geography, 50)
$$;

-- Recomputes one place's stored public average: per person over all twins
-- first, then across people. Only people who share their ratings count.
CREATE FUNCTION place_public_refresh(p_place INT) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  spot places%ROWTYPE;
  n INT;
  a NUMERIC;
BEGIN
  SELECT * INTO spot FROM places WHERE id = p_place;
  IF NOT FOUND THEN
    RETURN;   -- deleted; its row goes with it
  END IF;
  SELECT COUNT(*), AVG(person_avg) INTO n, a
  FROM (
    SELECT SUM(pr.rating_sum)::numeric / SUM(pr.rating_count) AS person_avg
    FROM place_twins(spot.osm_id, spot.name, spot.geom) AS tw(id)
    JOIN place_ratings pr ON pr.place_id = tw.id
    JOIN users u          ON u.id = pr.user_id AND u.share_ratings
    GROUP BY pr.user_id
  ) per_person;
  IF n = 0 THEN
    DELETE FROM place_public WHERE place_id = p_place;
  ELSE
    INSERT INTO place_public (place_id, raters, avg) VALUES (p_place, n, a)
    ON CONFLICT (place_id) DO UPDATE SET raters = EXCLUDED.raters, avg = EXCLUDED.avg;
  END IF;
END $$;

-- Refreshes every twin of a spot. The locks are taken in id order (so two
-- writers cannot deadlock) and before reading, so each recompute starts from a
-- snapshot that already holds every earlier writer's committed change.
CREATE FUNCTION place_public_refresh_twins(p_osm BIGINT, p_name TEXT, p_geom geometry) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  twin INT;
  twins INT[];
BEGIN
  SELECT array_agg(id ORDER BY id) INTO twins FROM place_twins(p_osm, p_name, p_geom) AS t(id);
  IF twins IS NULL THEN
    RETURN;
  END IF;
  FOREACH twin IN ARRAY twins LOOP
    PERFORM pg_advisory_xact_lock(7464, twin);   -- 7464: "PI" on a phone keypad, this lock's namespace
  END LOOP;
  FOREACH twin IN ARRAY twins LOOP
    PERFORM place_public_refresh(twin);
  END LOOP;
END $$;

-- A person's ratings at a place changed
CREATE FUNCTION place_ratings_public() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  spot places%ROWTYPE;
BEGIN
  SELECT * INTO spot FROM places WHERE id = COALESCE(NEW.place_id, OLD.place_id);
  IF FOUND THEN
    PERFORM place_public_refresh_twins(spot.osm_id, spot.name, spot.geom);
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.place_id <> OLD.place_id THEN
    SELECT * INTO spot FROM places WHERE id = OLD.place_id;
    IF FOUND THEN
      PERFORM place_public_refresh_twins(spot.osm_id, spot.name, spot.geom);
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER place_ratings_public AFTER INSERT OR UPDATE OR DELETE ON place_ratings
  FOR EACH ROW EXECUTE FUNCTION place_ratings_public();

-- A place was added, removed, renamed or moved: its old and new twins change
CREATE FUNCTION places_public() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    PERFORM place_public_refresh_twins(OLD.osm_id, OLD.name, OLD.geom);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    PERFORM place_public_refresh_twins(NEW.osm_id, NEW.name, NEW.geom);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER places_public AFTER INSERT OR DELETE OR UPDATE OF name, geom, osm_id ON places
  FOR EACH ROW EXECUTE FUNCTION places_public();

-- Someone started or stopped sharing their ratings: every spot they rated
CREATE FUNCTION users_share_public() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM place_public_refresh_twins(p.osm_id, p.name, p.geom)
     FROM place_ratings pr JOIN places p ON p.id = pr.place_id
    WHERE pr.user_id = NEW.id
    ORDER BY p.id;
  RETURN NULL;
END $$;
CREATE TRIGGER users_share_public AFTER UPDATE OF share_ratings ON users
  FOR EACH ROW WHEN (OLD.share_ratings IS DISTINCT FROM NEW.share_ratings)
  EXECUTE FUNCTION users_share_public();

-- The averages that already exist
SELECT place_public_refresh(id) FROM places;
