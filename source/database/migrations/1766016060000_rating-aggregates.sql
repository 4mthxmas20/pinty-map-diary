-- Pre-computed rating aggregates (docs/performance.md). The map's averages are
-- "per person first, then across people", so the per-person step is stored:
-- one row per (place, person) with the sum and count of that person's ratings
-- there. Triggers keep it exact on every insert, edit and delete, in the same
-- transaction as the change, so a reader never sees it out of step. The map
-- query then reads one small row per rater instead of joining every entry to
-- every author rating.
-- Up Migration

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

-- Down Migration

DROP TRIGGER entries_move_ratings ON entries;
DROP TRIGGER entries_unrate ON entries;
DROP TRIGGER entry_authors_rate ON entry_authors;
DROP FUNCTION entries_move_ratings();
DROP FUNCTION entries_unrate();
DROP FUNCTION entry_authors_rate();
DROP FUNCTION place_ratings_apply(INT, INT, INT, INT);
DROP TABLE place_ratings;
