-- Recompute both stored tables from the raw ratings and count differences
WITH fresh_pr AS (
  SELECT e.place_id, ea.user_id, SUM(ea.rating) AS s, COUNT(*) AS c
  FROM entry_authors ea JOIN entries e ON e.id = ea.entry_id
  WHERE ea.rating IS NOT NULL GROUP BY 1, 2),
fresh_pub AS (
  SELECT p.id AS place_id, COUNT(*) AS n, AVG(x.pa) AS a
  FROM places p CROSS JOIN LATERAL (
    SELECT SUM(f.s)::numeric / SUM(f.c) AS pa
    FROM place_twins(p.osm_id, p.name, p.geom) tw(id)
    JOIN fresh_pr f ON f.place_id = tw.id
    JOIN users u ON u.id = f.user_id AND u.share_ratings
    GROUP BY f.user_id) x
  GROUP BY p.id)
SELECT
  (SELECT COUNT(*) FROM place_ratings)  AS place_ratings_rows,
  (SELECT COUNT(*) FROM fresh_pr f FULL JOIN place_ratings p USING (place_id, user_id)
     WHERE p.rating_sum IS DISTINCT FROM f.s OR p.rating_count IS DISTINCT FROM f.c) AS mismatches,
  (SELECT COUNT(*) FROM place_public)   AS place_public_rows,
  (SELECT COUNT(*) FROM fresh_pub f FULL JOIN place_public p USING (place_id)
     WHERE p.raters IS DISTINCT FROM f.n OR round(p.avg, 9) IS DISTINCT FROM round(f.a, 9)) AS mismatches;
