const {
  app, pool, query, request, resetDb, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
} = require('./helpers');
const db = require('../src/config/db');

let ids;
let mapId;
let placeId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob');
  await befriend(ids.alice, ids.bob);
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'editor');
  placeId = await createPlace(mapId, ids.alice);
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => pool.end());

describe('concurrency', () => {
  test('two saves with the same version: exactly one wins, the other gets 412', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, null], [ids.bob, null]]);
    const alice = await loginAs('alice');
    const bob = await loginAs('bob');
    const results = await Promise.all([
      alice.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"').send({ body: 'Alice' }),
      bob.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"').send({ body: 'Bob' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 412]);
    const { rows: [entry] } = await query('SELECT version FROM entries WHERE id = $1', [entryId]);
    expect(entry.version).toBe(2);
  });

  test('two authors leaving at once cannot leave the entry without an author', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, null], [ids.bob, null]]);
    const alice = await loginAs('alice');
    const bob = await loginAs('bob');
    const results = await Promise.all([
      alice.delete(`/api/entries/${entryId}/authors/${ids.alice}`).send({}),
      bob.delete(`/api/entries/${entryId}/authors/${ids.bob}`).send({}),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    const { rowCount } = await query('SELECT 1 FROM entry_authors WHERE entry_id = $1', [entryId]);
    expect(rowCount).toBe(1);
  });
});

describe('input boundaries', () => {
  const place = (name) => ({ name, category: 'food', lng: 114.18, lat: 22.3 });

  test('place names: 80 characters pass, 81 and blank fail', async () => {
    const alice = await loginAs('alice');
    await alice.post(`/api/maps/${mapId}/places`).send(place('x'.repeat(80))).expect(201);
    await alice.post(`/api/maps/${mapId}/places`).send(place('x'.repeat(81))).expect(400);
    await alice.post(`/api/maps/${mapId}/places`).send(place('   ')).expect(400);
  });

  test('coordinates and categories are range-checked', async () => {
    const alice = await loginAs('alice');
    await alice.post(`/api/maps/${mapId}/places`).send({ ...place('A'), lng: 180.1 }).expect(400);
    await alice.post(`/api/maps/${mapId}/places`).send({ ...place('A'), lat: -90.1 }).expect(400);
    await alice.post(`/api/maps/${mapId}/places`).send({ ...place('A'), category: 'bar' }).expect(400);
  });

  test('ratings must be 1-5', async () => {
    const alice = await loginAs('alice');
    const entry = { visitDate: '2026-01-01', title: 'T', body: 'B' };
    for (const rating of [0, 6, 2.5, 'five']) {
      await alice.post(`/api/places/${placeId}/entries`).send({ ...entry, rating }).expect(400);
    }
    for (const rating of [1, 5, null]) {
      await alice.post(`/api/places/${placeId}/entries`).send({ ...entry, rating }).expect(201);
    }
  });

  test('entry fields: title length, body length and date format', async () => {
    const alice = await loginAs('alice');
    const ok = { visitDate: '2026-01-01', title: 'x'.repeat(100), body: 'x'.repeat(5000) };
    await alice.post(`/api/places/${placeId}/entries`).send(ok).expect(201);
    await alice.post(`/api/places/${placeId}/entries`).send({ ...ok, title: 'x'.repeat(101) }).expect(400);
    await alice.post(`/api/places/${placeId}/entries`).send({ ...ok, body: 'x'.repeat(5001) }).expect(400);
    await alice.post(`/api/places/${placeId}/entries`).send({ ...ok, visitDate: '01/02/2026' }).expect(400);
    await alice.post(`/api/places/${placeId}/entries`).send({ ...ok, visitDate: '2026-02-30' }).expect(400);
  });

  test('an edit must change at least one field', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    await alice.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"').send({}).expect(400);
  });

  test('an unrecognised If-Match value is a failed precondition', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    await alice.patch(`/api/entries/${entryId}`).set('If-Match', 'W/"v1"').send({ body: 'x' }).expect(412);
  });

  test('map colours must be hex and visibility a known value', async () => {
    const alice = await loginAs('alice');
    await alice.post('/api/maps').send({ title: 'M', color: 'red' }).expect(400);
    await alice.post('/api/maps').send({ title: 'M', visibility: 'public' }).expect(400);
    await alice.post('/api/maps').send({ title: 'M', color: '#00ff00', visibility: 'shared' }).expect(201);
  });
});

describe('error handling', () => {
  test('malformed JSON returns 400 BAD_JSON', async () => {
    const res = await request(app).post('/api/auth/login')
      .set('Content-Type', 'application/json').send('{"username": ').expect(400);
    expect(res.body.error.code).toBe('BAD_JSON');
  });

  test('bodies over 100kb return 413', async () => {
    const alice = await loginAs('alice');
    const res = await alice.post('/api/maps').send({ title: 'M', description: 'x'.repeat(110 * 1024) }).expect(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('a duplicate email names the email field', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ username: 'alice2', email: 'ALICE@example.com', password: 'abcd1234', displayName: 'A' }).expect(409);
    expect(res.body.error.details[0].field).toBe('email');
  });

  test('unexpected errors return 500 without internals', async () => {
    const alice = await loginAs('alice');
    jest.spyOn(db.pool, 'query').mockRejectedValueOnce(new Error('boom'));
    const res = await alice.get('/api/maps').expect(500);
    expect(res.body.error.code).toBe('INTERNAL');
  });

  test('a session for a deleted account is rejected', async () => {
    const alice = await loginAs('alice');
    await query('DELETE FROM users WHERE id = $1', [ids.alice]);
    await alice.get('/api/auth/me').expect(401);
    expect((await alice.get('/api/auth/session')).body.user).toBeNull();
  });
});

describe('data lifecycle', () => {
  test('deleting a map removes its places, entries and authors', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, 5], [ids.bob, 3]]);
    const alice = await loginAs('alice');
    await alice.delete(`/api/maps/${mapId}`).send({}).expect(204);
    const count = async (sql, p) => (await query(sql, p)).rowCount;
    expect(await count('SELECT 1 FROM places WHERE map_id = $1', [mapId])).toBe(0);
    expect(await count('SELECT 1 FROM entries WHERE id = $1', [entryId])).toBe(0);
    expect(await count('SELECT 1 FROM entry_authors WHERE entry_id = $1', [entryId])).toBe(0);
    expect(await count('SELECT 1 FROM map_members WHERE map_id = $1', [mapId])).toBe(0);
  });

  test("deleting a user keeps the places and entries they created", async () => {
    const bobPlace = await createPlace(mapId, ids.bob, 'Bob place');
    const entryId = await createEntry(bobPlace, ids.bob);
    await query('DELETE FROM users WHERE id = $1', [ids.bob]);
    const { rows: [place] } = await query('SELECT created_by FROM places WHERE id = $1', [bobPlace]);
    const { rows: [entry] } = await query('SELECT created_by FROM entries WHERE id = $1', [entryId]);
    expect(place.created_by).toBeNull();
    expect(entry.created_by).toBeNull();
  });

  test('unfriending keeps the person on shared maps', async () => {
    const alice = await loginAs('alice');
    await alice.delete(`/api/friends/${ids.bob}`).send({}).expect(204);
    const bob = await loginAs('bob');
    await bob.get(`/api/maps/${mapId}`).expect(200);
  });

  test('a map made private and shared again restores member access', async () => {
    const alice = await loginAs('alice');
    const bob = await loginAs('bob');
    await alice.patch(`/api/maps/${mapId}`).send({ visibility: 'private' }).expect(200);
    await bob.get(`/api/maps/${mapId}`).expect(404);
    await alice.patch(`/api/maps/${mapId}`).send({ visibility: 'shared' }).expect(200);
    await bob.get(`/api/maps/${mapId}`).expect(200);
  });
});

describe('health check', () => {
  test('reports ok when the database answers', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'ok' });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('reports 503 when the database is unreachable', async () => {
    jest.spyOn(db.pool, 'query').mockRejectedValueOnce(new Error('down'));
    await request(app).get('/api/health').expect(503);
  });
});
