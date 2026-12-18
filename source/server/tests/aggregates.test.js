// The pre-computed figures the map reads must always equal what the base tables
// say: place_ratings (kept by triggers) against the ratings themselves, and the
// written-out diary rule against diary_visible_to().
const {
  pool, query, resetDb, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
} = require('./helpers');
const { diaryVisibleSql } = require('../src/services/places');

// What place_ratings should hold, computed from scratch
const FROM_SCRATCH = `
  SELECT e.place_id, ea.user_id, SUM(ea.rating)::int AS rating_sum, COUNT(ea.rating)::int AS rating_count
  FROM entry_authors ea JOIN entries e ON e.id = ea.entry_id
  WHERE ea.rating IS NOT NULL
  GROUP BY e.place_id, ea.user_id`;

// What place_public should hold: the public average as the map query computed
// it before it was stored (twins by OpenStreetMap id or same name within 50 m;
// per person, then across people; only people who share their ratings)
const PUBLIC_FROM_SCRATCH = `
  WITH twins AS (
    SELECT t.id AS place_id, q.id AS twin_id FROM places t JOIN places q ON q.osm_id = t.osm_id
    UNION
    SELECT t.id, q.id FROM places t
    JOIN places q ON lower(q.name) = lower(t.name) AND ST_DWithin(q.geom::geography, t.geom::geography, 50)
  )
  SELECT place_id, COUNT(*)::int AS raters, ROUND(AVG(person_avg), 6)::text AS avg
  FROM (
    SELECT tw.place_id, ea.user_id, AVG(ea.rating) AS person_avg
    FROM twins tw
    JOIN entries e        ON e.place_id = tw.twin_id
    JOIN entry_authors ea ON ea.entry_id = e.id AND ea.rating IS NOT NULL
    JOIN users u          ON u.id = ea.user_id AND u.share_ratings
    GROUP BY tw.place_id, ea.user_id
  ) per_person
  GROUP BY place_id ORDER BY place_id`;

async function expectInStep() {
  const { rows: stored } = await query('SELECT place_id, user_id, rating_sum, rating_count FROM place_ratings ORDER BY 1, 2');
  const { rows: truth } = await query(`${FROM_SCRATCH} ORDER BY 1, 2`);
  expect(stored).toEqual(truth);
  const { rows: publicStored } = await query('SELECT place_id, raters, ROUND(avg, 6)::text AS avg FROM place_public ORDER BY 1');
  const { rows: publicTruth } = await query(PUBLIC_FROM_SCRATCH);
  expect(publicStored).toEqual(publicTruth);
}

let ids;
let mapId;
let places;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'carol', 'dave');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  mapId = await createMap(ids.alice);
  places = [await createPlace(mapId, ids.alice), await createPlace(mapId, ids.alice, 'Second place')];
});
afterAll(() => pool.end());

describe('place_ratings stays equal to the ratings', () => {
  test('after adding, changing, clearing and removing ratings', async () => {
    const e1 = await createEntry(places[0], ids.alice, [[ids.alice, 5], [ids.bob, 3]]);
    const e2 = await createEntry(places[0], ids.alice, [[ids.alice, 2], [ids.carol, null]]);
    await createEntry(places[1], ids.bob, [[ids.bob, 4]]);
    await expectInStep();
    await query('UPDATE entry_authors SET rating = 1 WHERE entry_id = $1 AND user_id = $2', [e1, ids.alice]);
    await query('UPDATE entry_authors SET rating = 4 WHERE entry_id = $1 AND user_id = $2', [e2, ids.carol]);
    await query('UPDATE entry_authors SET rating = NULL WHERE entry_id = $1 AND user_id = $2', [e1, ids.bob]);
    await expectInStep();
    await query('DELETE FROM entry_authors WHERE entry_id = $1 AND user_id = $2', [e2, ids.alice]);
    await expectInStep();
  });

  test('after deleting an entry, a place and a user (cascades)', async () => {
    const e1 = await createEntry(places[0], ids.alice, [[ids.alice, 5], [ids.bob, 3]]);
    await createEntry(places[0], ids.bob, [[ids.bob, 1]]);
    await createEntry(places[1], ids.carol, [[ids.carol, 2], [ids.alice, 4]]);
    await query('DELETE FROM entries WHERE id = $1', [e1]);
    await expectInStep();
    await query('DELETE FROM users WHERE id = $1', [ids.carol]);
    await expectInStep();
    await query('DELETE FROM places WHERE id = $1', [places[0]]);
    await expectInStep();
  });

  test('after moving an entry to another place', async () => {
    const e1 = await createEntry(places[0], ids.alice, [[ids.alice, 5], [ids.bob, 3]]);
    await createEntry(places[1], ids.alice, [[ids.alice, 1]]);
    await query('UPDATE entries SET place_id = $2 WHERE id = $1', [e1, places[1]]);
    await expectInStep();
  });

  test('after the same changes made through the API', async () => {
    await addMember(mapId, ids.bob, 'editor');
    const alice = await loginAs('alice');
    const bob = await loginAs('bob');
    const { body } = await alice.post(`/api/places/${places[0]}/entries`)
      .send({ visitDate: '2026-01-02', title: 'Lunch', body: 'Text', rating: 4 }).expect(201);
    const entryId = body.entry.id;
    await alice.post(`/api/entries/${entryId}/authors`).send({ userId: ids.bob }).expect(201);
    await bob.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: 2 }).expect(200);
    await expectInStep();
    await bob.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: 5 }).expect(200);
    await alice.delete(`/api/entries/${entryId}/authors/${ids.bob}`).send({}).expect(204);
    await expectInStep();
    await alice.delete(`/api/entries/${entryId}`).send({}).expect(204);
    await expectInStep();
    const { rows } = await query('SELECT count(*)::int AS n FROM place_ratings');
    expect(rows[0].n).toBe(0);
  });

  test('random changes in random order', async () => {
    // a fixed seed, so a failure can be replayed
    let seed = 42;
    const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const users = Object.values(ids);
    const entries = [];
    for (let step = 0; step < 400; step += 1) {
      const action = rand(10);
      if (action === 0 || entries.length === 0) {
        entries.push(await createEntry(places[rand(2)], users[rand(4)], [[users[rand(4)], 1 + rand(5)]]));
      } else {
        const entryId = entries[rand(entries.length)];
        const userId = users[rand(4)];
        const rating = rand(6) || null;
        if (action === 1) {
          await query(`INSERT INTO entry_authors (entry_id, user_id, rating) VALUES ($1, $2, $3)
                       ON CONFLICT (entry_id, user_id) DO UPDATE SET rating = EXCLUDED.rating`, [entryId, userId, rating]);
        } else if (action === 2) {
          await query('UPDATE entry_authors SET rating = $3 WHERE entry_id = $1 AND user_id = $2', [entryId, userId, rating]);
        } else if (action === 3) {
          await query('DELETE FROM entry_authors WHERE entry_id = $1 AND user_id = $2', [entryId, userId]);
        } else if (action === 4) {
          await query('UPDATE entries SET place_id = $2 WHERE id = $1', [entryId, places[rand(places.length)]]);
        } else if (action === 6) {
          // a twin: same name nearby, or same OpenStreetMap id, or a new spot
          const kind = rand(3);
          const { rows } = await query(
            `INSERT INTO places (map_id, created_by, name, category, geom, osm_id)
             VALUES ($1, $2, $3, 'food', ST_SetSRID(ST_MakePoint($4, 22.30), 4326), $5) RETURNING id`,
            [mapId, users[rand(4)], kind === 0 ? 'Test place' : `Spot ${step}`, 114.18 + rand(3) * 0.0002, kind === 1 ? 777 : null],
          );
          places.push(rows[0].id);
        } else if (action === 7) {
          // rename into or out of a twin group, or move it
          const placeId = places[rand(places.length)];
          if (rand(2)) await query('UPDATE places SET name = $2 WHERE id = $1', [placeId, rand(2) ? 'TEST PLACE' : `Renamed ${step}`]);
          else await query('UPDATE places SET geom = ST_SetSRID(ST_MakePoint($2, 22.30), 4326), osm_id = $3 WHERE id = $1', [placeId, 114.18 + rand(4) * 0.0004, rand(2) ? 777 : null]);
        } else if (action === 8) {
          await query('UPDATE users SET share_ratings = NOT share_ratings WHERE id = $1', [users[rand(4)]]);
        } else if (action === 9 && places.length > 2) {
          const placeId = places.splice(2 + rand(places.length - 2), 1)[0];
          await query('DELETE FROM places WHERE id = $1', [placeId]);
          const { rows } = await query('SELECT id FROM entries');
          entries.splice(0, entries.length, ...rows.map((r) => r.id));
        } else if (action === 5) {
          await query('DELETE FROM entries WHERE id = $1', [entryId]);
          entries.splice(entries.indexOf(entryId), 1);
        }
      }
      if (step % 50 === 49) await expectInStep();
    }
    await expectInStep();
  });

  test('two people rating the same spot at the same time leave the right public average', async () => {
    await createEntry(places[0], ids.dave, [[ids.dave, 1]]);
    const e1 = await createEntry(places[0], ids.alice);
    const e2 = await createEntry(places[0], ids.bob);
    const [c1, c2] = [await pool.connect(), await pool.connect()];
    try {
      await c1.query('BEGIN');
      await c2.query('BEGIN');
      await c1.query('UPDATE entry_authors SET rating = 5 WHERE entry_id = $1', [e1]);
      // c2 must wait for c1's lock on the spot, then recompute with both ratings
      const second = c2.query('UPDATE entry_authors SET rating = 3 WHERE entry_id = $1', [e2]);
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      await c1.query('COMMIT');
      await second;
      await c2.query('COMMIT');
    } finally {
      c1.release();
      c2.release();
    }
    await expectInStep();
    const { rows } = await query('SELECT raters, ROUND(avg, 2)::text AS avg FROM place_public WHERE place_id = $1', [places[0]]);
    expect(rows[0]).toEqual({ raters: 3, avg: '3.00' });
  });
});

test('the map shows the same averages as computing them from the ratings', async () => {
  // bob rates the first place twice, so his own average (4) counts once
  await createEntry(places[0], ids.bob, [[ids.bob, 5], [ids.alice, 2]]);
  await createEntry(places[0], ids.bob, [[ids.bob, 3]]);
  await createEntry(places[0], ids.dave, [[ids.dave, 1]]);   // not alice's friend
  const alice = await loginAs('alice');
  const { body } = await alice.get(`/api/maps/${mapId}/places`).expect(200);
  const first = body.features.find((f) => f.id === places[0]).properties;
  expect(first.friendAvg).toBe(3);   // (alice 2 + bob 4) / 2 people
  expect(first.friendCount).toBe(2);
  expect(first.publicCount).toBe(3);
  expect(first.publicAvg).toBe(2.3);   // (2 + 4 + 1) / 3 people
});

describe('the written-out diary rule agrees with diary_visible_to()', () => {
  test('for every diary and every viewer', async () => {
    const users = Object.values(ids);
    const [board1, board2] = (await query(
      'INSERT INTO boards (place_id, host_id) VALUES ($1, $2), ($1, $3) RETURNING id', [places[0], ids.bob, ids.dave],
    )).rows.map((r) => r.id);
    await query('INSERT INTO board_members (board_id, user_id) VALUES ($1, $2), ($1, $3), ($4, $5)',
      [board1, ids.bob, ids.dave, board2, ids.dave]);
    for (const author of users) {
      for (const visibility of ['private', 'friends', 'map']) {
        await query('INSERT INTO diaries (place_id, author_id, body, visibility) VALUES ($1, $2, $3, $4)',
          [places[0], author, 'Text', visibility]);
      }
    }
    for (const [boardId, host] of [[board1, ids.bob], [board2, ids.dave]]) {
      for (const visibility of ['private', 'friends']) {
        await query('UPDATE boards SET status = $2 WHERE id = $1', [boardId, 'closed']);
        await query('DELETE FROM diaries WHERE board_id = $1', [boardId]);
        await query('INSERT INTO diaries (place_id, author_id, board_id, visibility) VALUES ($1, $2, $3, $4)',
          [places[0], host, boardId, visibility]);
        for (const viewer of users) {
          const { rows } = await query(
            `SELECT d.id, diary_visible_to(d, $1) AS fn, ${diaryVisibleSql('d', '$1')} AS inline
             FROM diaries d ORDER BY d.id`,
            [viewer],
          );
          for (const row of rows) expect([row.id, Boolean(row.inline)]).toEqual([row.id, row.fn]);
        }
      }
    }
  });
});
