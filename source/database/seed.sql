-- Pinty demo data. All four accounts use the password: Password123!
-- (bcrypt hash generated once with: node -e "require('bcrypt').hash('Password123!',12).then(console.log)")

INSERT INTO users (id, username, email, display_name, password_hash) VALUES
  (1, 'alice', 'alice@example.com', 'Alice Chan', '$2b$12$9TpxG30d4VT96orTcsK70eMYr3c4pjK6eQ5PI.esRS9gsj1eBI0kC'),
  (2, 'bob',   'bob@example.com',   'Bob Lee',    '$2b$12$9TpxG30d4VT96orTcsK70eMYr3c4pjK6eQ5PI.esRS9gsj1eBI0kC'),
  (3, 'carol', 'carol@example.com', 'Carol Wong', '$2b$12$9TpxG30d4VT96orTcsK70eMYr3c4pjK6eQ5PI.esRS9gsj1eBI0kC'),
  (4, 'dave',  'dave@example.com',  'Dave Ho',    '$2b$12$9TpxG30d4VT96orTcsK70eMYr3c4pjK6eQ5PI.esRS9gsj1eBI0kC');

-- alice–bob, alice–carol, bob–dave accepted; carol→dave pending
INSERT INTO friendships (requester_id, addressee_id, status, responded_at) VALUES
  (1, 2, 'accepted', now()),
  (1, 3, 'accepted', now()),
  (2, 4, 'accepted', now()),
  (3, 4, 'pending',  NULL);

INSERT INTO maps (id, owner_id, title, description, visibility, color, icon) VALUES
  (1, 1, 'My blacklist', 'Places I will never go back to.', 'private', '#3D348B', 'pin'),
  (2, 1, 'Eating in Hung Hom', 'Food, coffee and study spots around PolyU and Hung Hom.', 'shared', '#E4572E', 'pin');

-- bob is an editor, carol a viewer. dave is also an editor so he can write the
-- low-rated entry below (he is bob's friend, not alice's; the seed adds him
-- directly, the API would only let alice invite her own friends).
INSERT INTO map_members (map_id, user_id, role) VALUES
  (2, 2, 'editor'),
  (2, 3, 'viewer'),
  (2, 4, 'editor');

INSERT INTO places (id, map_id, created_by, name, category, geom) VALUES
  (1,  2, 1, 'Hung Hom Cooked Food Centre', 'food',     ST_SetSRID(ST_MakePoint(114.1838, 22.3069), 4326)),
  (2,  2, 2, 'Whampoa Noodle House',        'food',     ST_SetSRID(ST_MakePoint(114.1895, 22.3045), 4326)),
  (3,  2, 1, 'Harbour Front Cafe',          'cafe',     ST_SetSRID(ST_MakePoint(114.1862, 22.3008), 4326)),
  (4,  2, 2, 'Corner Roast Coffee',         'cafe',     ST_SetSRID(ST_MakePoint(114.1820, 22.3045), 4326)),
  (5,  2, 1, 'PolyU Pao Yue-kong Library',  'study',    ST_SetSRID(ST_MakePoint(114.1797, 22.3040), 4326)),
  (6,  2, 1, 'Hung Hom Promenade',          'outdoor',  ST_SetSRID(ST_MakePoint(114.1887, 22.2999), 4326)),
  (7,  2, 2, 'Whampoa Garden Shops',        'shopping', ST_SetSRID(ST_MakePoint(114.1900, 22.3038), 4326)),
  (8,  2, 1, 'Hung Hom Station Bookstall',  'other',    ST_SetSRID(ST_MakePoint(114.1817, 22.3027), 4326)),
  (9,  2, 2, 'Late Night Dai Pai Dong',     'food',     ST_SetSRID(ST_MakePoint(114.1855, 22.3082), 4326)),
  (10, 1, 1, 'Overpriced Tourist Diner',    'food',     ST_SetSRID(ST_MakePoint(114.1720, 22.2970), 4326));

INSERT INTO entries (id, place_id, created_by, visit_date, title, body) VALUES
  (1, 1, 1, CURRENT_DATE - 20, 'Lunch after the lab',
      'Shared a roast goose rice and a plate of choi sum. Busy at 1pm but the queue moves fast.'),
  (2, 1, 4, CURRENT_DATE - 12, 'Not for me',
      'Too crowded and too oily for my taste.'),
  (3, 3, 2, CURRENT_DATE - 7, 'Rainy afternoon flat white',
      'Good flat white, quiet enough to read. Window seats face the harbour.'),
  (4, 5, 1, CURRENT_DATE - 3, 'Exam week',
      'Third floor silent zone. Get there before 10am for a desk with a socket.'),
  (5, 2, 2, CURRENT_DATE - 30, 'Beef brisket noodles',
      'Rich broth, generous brisket. Cash only.'),
  (6, 10, 1, CURRENT_DATE - 60, 'Never again',
      'Forty minutes for a cold plate of fried rice.');

-- Entry 1 is co-written by alice and bob, each with their own rating.
-- Entry 2 is dave's low rating: alice's average for place 1 excludes it because
-- they are not friends, while bob (dave's friend) sees it counted.
INSERT INTO entry_authors (entry_id, user_id, rating) VALUES
  (1, 1, 5),
  (1, 2, 4),
  (2, 4, 1),
  (3, 2, 4),
  (3, 1, NULL),
  (4, 1, 5),
  (5, 2, 5),
  (6, 1, 1);

-- Play mode demo: bob's diary with a drawing (everyone on the map can read it)
-- and alice's text diary (friends only)
INSERT INTO diaries (id, place_id, author_id, title, body, drawing, visibility, created_at) VALUES
  (1, 6, 2, 'Sunset by the harbour', 'Walked the promenade after class. The sky went orange, then pink.',
      '[{"c":"#fa7e1e","w":70,"e":false,"p":[[6400,3200],[6331,3524],[6132,3817],[5822,4049],[5432,4198],[5000,4250],[4568,4198],[4178,4049],[3868,3817],[3669,3524],[3600,3200],[3669,2876],[3868,2583],[4178,2351],[4568,2202],[5000,2150],[5432,2202],[5822,2351],[6132,2583],[6331,2876],[6400,3200]]},{"c":"#feda75","w":45,"e":false,"p":[[6800,3200],[7500,3200]]},{"c":"#feda75","w":45,"e":false,"p":[[6272,4154],[6767,4525]]},{"c":"#feda75","w":45,"e":false,"p":[[5000,4550],[5000,5075]]},{"c":"#feda75","w":45,"e":false,"p":[[3728,4154],[3233,4525]]},{"c":"#feda75","w":45,"e":false,"p":[[3200,3200],[2500,3200]]},{"c":"#feda75","w":45,"e":false,"p":[[3728,2246],[3233,1875]]},{"c":"#feda75","w":45,"e":false,"p":[[5000,1850],[5000,1325]]},{"c":"#feda75","w":45,"e":false,"p":[[6272,2246],[6767,1875]]},{"c":"#4f5bd5","w":60,"e":false,"p":[[500,6363],[950,6444],[1400,6427],[1850,6319],[2300,6165],[2750,6023],[3200,5953],[3650,5981],[4100,6097],[4550,6253],[5000,6389],[5450,6449],[5900,6409],[6350,6286],[6800,6129],[7250,6000],[7700,5951],[8150,6001],[8600,6131],[9050,6288],[9500,6411]]}]'::jsonb, 'map', now() - interval '2 days'),
  (2, 6, 1, 'Evening run', 'Five laps along the water. Windy, but worth it.', NULL, 'friends', now() - interval '1 day');

-- Explicit ids were inserted above, so move each sequence past them
SELECT setval(pg_get_serial_sequence('users',   'id'), MAX(id)) FROM users;
SELECT setval(pg_get_serial_sequence('maps',    'id'), MAX(id)) FROM maps;
SELECT setval(pg_get_serial_sequence('places',  'id'), MAX(id)) FROM places;
SELECT setval(pg_get_serial_sequence('entries', 'id'), MAX(id)) FROM entries;
SELECT setval(pg_get_serial_sequence('diaries', 'id'), MAX(id)) FROM diaries;
