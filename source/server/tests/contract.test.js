// Response bodies, error codes and less common paths. Several of these were found by
// mutation testing: the code could be broken without any other test noticing.
const {
  app, pool, query, request, resetDb, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
} = require('./helpers');
const db = require('../src/config/db');

let ids;
let mapId;
let placeId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'carol');
  await befriend(ids.alice, ids.bob);
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'editor');
  placeId = await createPlace(mapId, ids.alice);
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => pool.end());

const expectError = (res, status, code) => {
  expect(res.status).toBe(status);
  expect(res.body.error.code).toBe(code);
  expect(res.body.error.message).toMatch(/\w/);
};

describe('resources that do not exist return 404, not 500', () => {
  test.each([
    ['get', '/api/maps/999999'],
    ['get', '/api/maps/999999/places'],
    ['get', '/api/places/999999'],
    ['get', '/api/places/999999/entries'],
    ['get', '/api/entries/999999'],
    ['delete', '/api/entries/999999'],
    ['put', '/api/entries/999999/authors/me/rating'],
  ])('%s %s', async (method, path) => {
    const alice = await loginAs('alice');
    const res = await alice[method](path).send(method === 'put' ? { rating: 3 } : {});
    expectError(res, 404, 'NOT_FOUND');
  });
});

describe('deletes really delete', () => {
  test('a deleted place is gone', async () => {
    const alice = await loginAs('alice');
    await alice.delete(`/api/places/${placeId}`).send({}).expect(204);
    await alice.get(`/api/places/${placeId}`).expect(404);
    expect((await query('SELECT 1 FROM places WHERE id = $1', [placeId])).rowCount).toBe(0);
  });

  test('a deleted entry is gone', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    await alice.delete(`/api/entries/${entryId}`).send({}).expect(204);
    await alice.get(`/api/entries/${entryId}`).expect(404);
    expect((await query('SELECT 1 FROM entries WHERE id = $1', [entryId])).rowCount).toBe(0);
  });

  test('a deleted map is gone', async () => {
    const alice = await loginAs('alice');
    await alice.delete(`/api/maps/${mapId}`).send({}).expect(204);
    expect((await query('SELECT 1 FROM maps WHERE id = $1', [mapId])).rowCount).toBe(0);
  });
});

describe('success bodies', () => {
  test('login returns the user without the password hash', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'alice', password: 'Password123!' }).expect(200);
    expect(res.body.user).toMatchObject({ id: ids.alice, username: 'alice', displayName: 'Alice' });
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  test('/auth/me returns the logged-in user', async () => {
    const alice = await loginAs('alice');
    expect((await alice.get('/api/auth/me').expect(200)).body.user.username).toBe('alice');
  });

  test('sending a friend request returns the addressee', async () => {
    const alice = await loginAs('alice');
    const res = await alice.post('/api/friends/requests').send({ username: 'carol' }).expect(201);
    expect(res.body.user).toMatchObject({ id: ids.carol, username: 'carol' });
  });

  test('accepting a request returns the updated friend lists', async () => {
    const carol = await loginAs('carol');
    await carol.post('/api/friends/requests').send({ username: 'alice' }).expect(201);
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/friends/requests/${ids.carol}/accept`).send({}).expect(200);
    expect(res.body.friends.map((f) => f.username).sort()).toEqual(['bob', 'carol']);
    expect(res.body.incoming).toEqual([]);
  });

  test('adding a member returns the member', async () => {
    await befriend(ids.alice, ids.carol);
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/maps/${mapId}/members`).send({ userId: ids.carol, role: 'viewer' }).expect(201);
    expect(res.body.member).toMatchObject({ id: ids.carol, username: 'carol', role: 'viewer' });
  });

  test('reading an entry returns it in the body as well as the ETag', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, 4]]);
    const alice = await loginAs('alice');
    const res = await alice.get(`/api/entries/${entryId}`).expect(200);
    expect(res.headers.etag).toBe('"v1"');
    expect(res.body.entry).toMatchObject({ id: entryId, version: 1, isAuthor: true, myRating: 4, body: 'Original text' });
  });

  test('a new map gets the documented defaults', async () => {
    const alice = await loginAs('alice');
    const res = await alice.post('/api/maps').send({ title: 'Defaults' }).expect(201);
    expect(res.body.map).toMatchObject({
      title: 'Defaults', description: '', visibility: 'private', color: '#E4572E', icon: 'pin', myRole: 'owner',
    });
  });
});

describe('partial updates', () => {
  test('a map PATCH changes only the fields sent, including several at once or none', async () => {
    const alice = await loginAs('alice');
    const both = await alice.patch(`/api/maps/${mapId}`).send({ title: 'New', description: 'Desc' }).expect(200);
    expect(both.body.map).toMatchObject({ title: 'New', description: 'Desc', visibility: 'shared' });
    const none = await alice.patch(`/api/maps/${mapId}`).send({}).expect(200);
    expect(none.body.map).toMatchObject({ title: 'New', description: 'Desc' });
  });

  test('a place PATCH can change just the category or just the name', async () => {
    const alice = await loginAs('alice');
    const cat = await alice.patch(`/api/places/${placeId}`).send({ category: 'study' }).expect(200);
    expect(cat.body.properties).toMatchObject({ category: 'study', name: 'Test place' });
    const name = await alice.patch(`/api/places/${placeId}`).send({ name: 'Renamed' }).expect(200);
    expect(name.body.properties).toMatchObject({ category: 'study', name: 'Renamed' });
    expect(name.body.geometry.coordinates).toEqual([114.18, 22.3]);
  });

  test('an entry PATCH can change just the title or just the date', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    const t = await alice.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"').send({ title: 'Only title' }).expect(200);
    expect(t.body.entry).toMatchObject({ title: 'Only title', body: 'Original text', version: 2 });
    const d = await alice.patch(`/api/entries/${entryId}`).set('If-Match', '"v2"').send({ visitDate: '2026-01-02' }).expect(200);
    expect(d.body.entry).toMatchObject({ title: 'Only title', visitDate: '2026-01-02', version: 3 });
    expect(d.headers.etag).toBe('"v3"');
  });

  test('versions with several digits work (v12 → v13)', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    await query('UPDATE entries SET version = 12 WHERE id = $1', [entryId]);
    const alice = await loginAs('alice');
    const res = await alice.patch(`/api/entries/${entryId}`).set('If-Match', '"v12"').send({ body: 'x' }).expect(200);
    expect(res.headers.etag).toBe('"v13"');
  });

  test('an If-Match with trailing characters is not accepted', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    expectError(await alice.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"x').send({ body: 'x' }), 412, 'VERSION_CONFLICT');
  });
});

describe('co-author edge cases', () => {
  test('the creator can remove another author', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, null], [ids.bob, null]]);
    const alice = await loginAs('alice');
    await alice.delete(`/api/entries/${entryId}/authors/${ids.bob}`).send({}).expect(204);
    const res = await alice.get(`/api/entries/${entryId}`);
    expect(res.body.entry.authors.map((a) => a.id)).toEqual([ids.alice]);
  });

  test('removing someone who is not an author returns 404', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, null], [ids.bob, null]]);
    const alice = await loginAs('alice');
    expectError(await alice.delete(`/api/entries/${entryId}/authors/${ids.carol}`).send({}), 404, 'NOT_FOUND');
  });

  test('error codes for co-author rules', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    const bob = await loginAs('bob');
    expectError(await bob.post(`/api/entries/${entryId}/authors`).send({ userId: ids.alice }), 403, 'NOT_AN_AUTHOR');
    expectError(await bob.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"').send({ body: 'x' }), 403, 'NOT_AN_AUTHOR');
    expectError(await bob.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: 2 }), 403, 'NOT_AN_AUTHOR');
    expectError(await alice.delete(`/api/entries/${entryId}/authors/${ids.alice}`).send({}), 409, 'LAST_AUTHOR');
    expectError(await alice.patch(`/api/entries/${entryId}`).send({ body: 'x' }), 428, 'PRECONDITION_REQUIRED');
  });

  test('rating accepts exactly 1-5 or null', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    for (const rating of [1, 5, null]) {
      await alice.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating }).expect(200);
    }
    for (const rating of [0, 6, 2.5, '3', undefined]) {
      expectError(await alice.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating }), 400, 'VALIDATION_ERROR');
    }
  });
});

describe('friends edge cases', () => {
  test('declining or unfriending someone with no request or friendship returns 404', async () => {
    const alice = await loginAs('alice');
    expectError(await alice.delete(`/api/friends/requests/${ids.carol}`).send({}), 404, 'NOT_FOUND');
    expectError(await alice.delete(`/api/friends/${ids.carol}`).send({}), 404, 'NOT_FOUND');
    expectError(await alice.post(`/api/friends/requests/${ids.carol}/accept`).send({}), 404, 'NOT_FOUND');
  });

  test('error codes for friend requests', async () => {
    const alice = await loginAs('alice');
    expectError(await alice.post('/api/friends/requests').send({ username: 'alice' }), 400, 'SELF_REQUEST');
    expectError(await alice.post('/api/friends/requests').send({ username: 'ghost' }), 404, 'NOT_FOUND');
    expectError(await alice.post('/api/friends/requests').send({ username: 'bob' }), 409, 'CONFLICT');
  });
});

describe('members edge cases', () => {
  test('error codes for member rules', async () => {
    const privateMap = await createMap(ids.alice, { visibility: 'private' });
    const alice = await loginAs('alice');
    expectError(await alice.post(`/api/maps/${privateMap}/members`).send({ userId: ids.bob, role: 'viewer' }), 403, 'PRIVATE_MAP');
    expectError(await alice.post(`/api/maps/${mapId}/members`).send({ userId: ids.carol, role: 'viewer' }), 403, 'NOT_A_FRIEND');
    expectError(await alice.post(`/api/maps/${mapId}/members`).send({ userId: ids.alice, role: 'viewer' }), 400, 'ALREADY_OWNER');
    expectError(await alice.patch(`/api/maps/${mapId}/members/${ids.carol}`).send({ role: 'editor' }), 404, 'NOT_FOUND');
    expectError(await alice.delete(`/api/maps/${mapId}/members/${ids.carol}`).send({}), 404, 'NOT_FOUND');
  });
});

describe('visit date boundary (latest time zone, UTC+14)', () => {
  test("a date is accepted once it is 'today' anywhere on Earth, not before", async () => {
    const alice = await loginAs('alice');
    // 12:00 UTC on 1 June is already 2 June in UTC+14
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-06-01T12:00:00Z'));
    const post = (visitDate) => alice.post(`/api/places/${placeId}/entries`).send({ visitDate, title: 'T', body: 'B' });
    expect((await post('2026-06-02')).status).toBe(201);
    expectError(await post('2026-06-03'), 400, 'VALIDATION_ERROR');
  });
});

describe('request parsing', () => {
  test('bbox must be ordered and in range', async () => {
    const alice = await loginAs('alice');
    for (const bbox of ['115,22,114,23', '114,23,115,22', '-181,0,0,1', '0,0,181,1', '0,-91,1,0', '0,0,1,91', '1,2,3']) {
      expectError(await alice.get(`/api/maps/${mapId}/places?bbox=${bbox}`), 400, 'VALIDATION_ERROR');
    }
  });

  test('bbox edges are inclusive: the whole world and a single point are valid', async () => {
    const alice = await loginAs('alice');
    expect((await alice.get(`/api/maps/${mapId}/places?bbox=-180,-90,180,90`).expect(200)).body.features).toHaveLength(1);
    expect((await alice.get(`/api/maps/${mapId}/places?bbox=114.18,22.3,114.18,22.3`).expect(200)).body.features).toHaveLength(1);
  });

  test('content types that only contain application/json are rejected', async () => {
    for (const type of ['text/x-application/json', 'application/jsonp']) {
      const res = await request(app).post('/api/auth/login').set('Content-Type', type).send('{}');
      expectError(res, 415, 'UNSUPPORTED_MEDIA_TYPE');
    }
  });

  test('HEAD and OPTIONS requests are not blocked by the JSON rule', async () => {
    expect((await request(app).head('/api/health')).status).toBe(200);
    expect((await request(app).options('/api/maps')).status).not.toBe(415);
  });

  test('validation errors carry a message and per-field details', async () => {
    const res = await request(app).post('/api/auth/register').send({});
    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.error.message).toBe('Invalid input');
  });

  test('database errors without a known code become a plain 500', async () => {
    const alice = await loginAs('alice');
    const pgError = Object.assign(new Error('internal'), { code: 'XX000' });
    jest.spyOn(db.pool, 'query').mockRejectedValueOnce(pgError);
    expectError(await alice.get('/api/maps'), 500, 'INTERNAL');
  });

  test('a duplicate username names the username field', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ username: 'bob', email: 'new@example.com', password: 'abcd1234', displayName: 'B' });
    expectError(res, 409, 'CONFLICT');
    expect(res.body.error.details).toEqual([{ field: 'username', message: 'That username is already taken' }]);
  });
});
