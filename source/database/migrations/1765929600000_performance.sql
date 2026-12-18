-- Performance fixes found by the load test (docs/performance.md).
-- Up Migration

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

-- Down Migration

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I RESET jit', current_database());
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION diary_visible_to(d diaries, viewer INT) RETURNS boolean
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

DROP INDEX IF EXISTS friendships_addressee_idx;
