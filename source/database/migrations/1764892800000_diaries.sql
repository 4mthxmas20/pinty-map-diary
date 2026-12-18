-- Play mode: diaries (text and a hand drawing) and shared drawing boards that
-- friends draw on together, live. A finished board becomes a shared diary.
-- Up Migration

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

-- Down Migration

DROP FUNCTION IF EXISTS diary_visible_to(diaries, INT);
DROP TABLE IF EXISTS diaries;
DROP TABLE IF EXISTS board_strokes;
DROP TABLE IF EXISTS board_members;
DROP TABLE IF EXISTS boards;
