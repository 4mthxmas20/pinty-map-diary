-- Scales the seed data up for performance tests (scripts/perfSeed.js).
-- Load it after seed.sql, into a separate database. Deterministic: setseed().
-- Result: 2,004 users, ~16,000 friendships, 202 maps, 12,010 places (2,009 on
-- map 2), ~70,000 entries with ~115,000 author ratings, and 20,002 diaries.
SELECT setseed(0.42);

-- Users perf0001…perf2000 share alice's password hash (Password123!)
INSERT INTO users (username, email, display_name, password_hash)
SELECT format('perf%s', lpad(i::text, 4, '0')), format('perf%s@example.com', i), format('Perf user %s', i),
       (SELECT password_hash FROM users WHERE username = 'alice')
FROM generate_series(1, 2000) AS i;

-- alice (id 1) gets 150 accepted friends; everyone else about 15 random friendships
INSERT INTO friendships (requester_id, addressee_id, status, responded_at)
SELECT 1, u.id, 'accepted', now() FROM users u WHERE u.username LIKE 'perf%' ORDER BY u.id LIMIT 150;
INSERT INTO friendships (requester_id, addressee_id, status, responded_at)
SELECT DISTINCT ON (a, b) a, b, CASE WHEN random() < 0.9 THEN 'accepted' ELSE 'pending' END, now()
FROM (SELECT 4 + 1 + floor(random() * 2000)::int AS a, 4 + 1 + floor(random() * 2000)::int AS b
      FROM generate_series(1, 32000)) pairs
WHERE a < b
ON CONFLICT DO NOTHING;

-- Those 150 friends become editors of alice's shared map (id 2)
INSERT INTO map_members (map_id, user_id, role)
SELECT 2, addressee_id, 'editor' FROM friendships WHERE requester_id = 1 AND addressee_id > 4
ON CONFLICT DO NOTHING;

-- 2,000 more places on map 2 within ~8 km of PolyU
INSERT INTO places (map_id, created_by, name, category, geom)
SELECT 2, 1, format('Perf place %s', i),
       (ARRAY['food','cafe','study','outdoor','shopping','other'])[1 + floor(random() * 6)::int],
       ST_SetSRID(ST_MakePoint(114.1797 + (random() - 0.5) * 0.16, 22.3043 + (random() - 0.5) * 0.14), 4326)
FROM generate_series(1, 2000) AS i;

-- 200 other maps of 50 places each, spread over Hong Kong
INSERT INTO maps (owner_id, title, visibility)
SELECT 4 + i, format('Perf map %s', i), CASE WHEN i % 2 = 0 THEN 'shared' ELSE 'private' END
FROM generate_series(1, 200) AS i;
INSERT INTO places (map_id, created_by, name, category, geom)
SELECT m.id, m.owner_id, format('Perf map place %s-%s', m.id, j), 'food',
       ST_SetSRID(ST_MakePoint(114.05 + random() * 0.3, 22.25 + random() * 0.2), 4326)
FROM maps m CROSS JOIN generate_series(1, 50) AS j
WHERE m.title LIKE 'Perf map %';

-- Entries: 25 on average per place on map 2 (plus 300 on the Cooked Food Centre, id 1)
-- and 2 per place elsewhere; written by alice's friends or the map owner
CREATE TEMP TABLE friend_pool AS
  SELECT addressee_id AS id, row_number() OVER (ORDER BY addressee_id) AS n
  FROM friendships WHERE requester_id = 1 AND addressee_id > 4;
INSERT INTO entries (place_id, created_by, visit_date, title, body)
SELECT p.id,
       CASE WHEN p.map_id = 2 THEN (SELECT id FROM friend_pool WHERE n = 1 + (abs(hashint4(p.id * 1000 + k)) % 150)) ELSE m.owner_id END,
       current_date - (abs(hashint4(p.id + k)) % 700),
       format('Visit %s', k), 'Generated for the performance test.'
FROM places p JOIN maps m ON m.id = p.map_id
CROSS JOIN LATERAL generate_series(1, CASE WHEN p.id = 1 THEN 300 WHEN p.map_id = 2 THEN 1 + floor(random() * 48)::int ELSE 2 END) AS k
WHERE p.name LIKE 'Perf%' OR p.id = 1;

-- Each entry: its writer rates it, and on map 2 often a second and third author too
INSERT INTO entry_authors (entry_id, user_id, rating)
SELECT e.id, e.created_by, 1 + floor(random() * 5)::int FROM entries e WHERE e.title LIKE 'Visit %';
INSERT INTO entry_authors (entry_id, user_id, rating)
SELECT e.id, f.id, 1 + floor(random() * 5)::int
FROM entries e JOIN places p ON p.id = e.place_id
JOIN friend_pool f ON f.n = 1 + (abs(hashint4(e.id)) % 150)
WHERE e.title LIKE 'Visit %' AND p.map_id = 2 AND random() < 0.6
ON CONFLICT DO NOTHING;
INSERT INTO entry_authors (entry_id, user_id, rating)
SELECT e.id, f.id, 1 + floor(random() * 5)::int
FROM entries e JOIN places p ON p.id = e.place_id
JOIN friend_pool f ON f.n = 1 + (abs(hashint4(e.id * 7)) % 150)
WHERE e.title LIKE 'Visit %' AND p.map_id = 2 AND random() < 0.3
ON CONFLICT DO NOTHING;

-- 20,000 diaries on map 2 (150 on the Promenade, id 6) with mixed visibility
INSERT INTO diaries (place_id, author_id, title, body, visibility)
SELECT CASE WHEN i <= 150 THEN 6 ELSE (SELECT id FROM places WHERE map_id = 2 AND name LIKE 'Perf place %' ORDER BY id OFFSET (i % 2000) LIMIT 1) END,
       (SELECT id FROM friend_pool WHERE n = 1 + (i % 150)),
       format('Perf diary %s', i), 'Generated for the performance test.',
       (ARRAY['private','friends','map'])[1 + (i % 3)]
FROM generate_series(1, 20000) AS i;

ANALYZE;
