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
-- Up Migration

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

-- Down Migration

DROP TRIGGER users_share_public ON users;
DROP TRIGGER places_public ON places;
DROP TRIGGER place_ratings_public ON place_ratings;
DROP FUNCTION users_share_public();
DROP FUNCTION places_public();
DROP FUNCTION place_ratings_public();
DROP FUNCTION place_public_refresh_twins(BIGINT, TEXT, geometry);
DROP FUNCTION place_public_refresh(INT);
DROP FUNCTION place_twins(BIGINT, TEXT, geometry);
DROP TABLE place_public;
