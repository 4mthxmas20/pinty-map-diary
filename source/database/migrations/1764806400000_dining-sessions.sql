-- Dining sessions: friends at the same table rate dishes together in real time,
-- then each gives the place an overall score and the session becomes an entry.
-- Up Migration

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

-- Down Migration

DROP TABLE IF EXISTS dish_ratings;
DROP TABLE IF EXISTS dishes;
DROP TABLE IF EXISTS dining_members;
DROP TABLE IF EXISTS dining_sessions;
