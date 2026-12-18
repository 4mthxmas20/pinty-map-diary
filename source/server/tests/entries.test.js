const {
  pool, query, resetDb, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
} = require('./helpers');

let ids;
let mapId;
let placeId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'carol', 'dave');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  await befriend(ids.alice, ids.dave);
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'editor');
  await addMember(mapId, ids.carol, 'viewer');
  placeId = await createPlace(mapId, ids.alice);
});
afterAll(() => pool.end());

const today = () => new Date().toISOString().slice(0, 10);

describe('creating entries', () => {
  test('the creator automatically becomes the first author', async () => {
    const bob = await loginAs('bob');
    const res = await bob.post(`/api/places/${placeId}/entries`)
      .send({ visitDate: today(), title: 'Lunch', body: 'Good noodles', rating: 4 }).expect(201);
    expect(res.headers.etag).toBe('"v1"');
    expect(res.body.entry.authors).toEqual([
      expect.objectContaining({ id: ids.bob, rating: 4, ratingVisible: true }),
    ]);
    expect(res.body.entry.isAuthor).toBe(true);
  });

  test('a viewer cannot write entries', async () => {
    const carol = await loginAs('carol');
    await carol.post(`/api/places/${placeId}/entries`)
      .send({ visitDate: today(), title: 'Lunch', body: 'Text' }).expect(403);
  });

  test('a future visit date is rejected', async () => {
    const bob = await loginAs('bob');
    const res = await bob.post(`/api/places/${placeId}/entries`)
      .send({ visitDate: '2999-01-01', title: 'Later', body: 'Text' }).expect(400);
    expect(res.body.error.details[0].field).toBe('visitDate');
  });
});

describe('editing with optimistic locking', () => {
  let entryId;
  beforeEach(async () => {
    entryId = await createEntry(placeId, ids.alice, [[ids.alice, 5], [ids.bob, 4]]);
  });

  test('stale If-Match returns 412 with the latest entry', async () => {
    const alice = await loginAs('alice');
    const bob = await loginAs('bob');
    const { headers } = await alice.get(`/api/entries/${entryId}`).expect(200);
    const v1 = headers.etag;
    expect(v1).toBe('"v1"');

    await alice.patch(`/api/entries/${entryId}`).set('If-Match', v1)
      .send({ body: 'Alice edit' }).expect(200);

    const res = await bob.patch(`/api/entries/${entryId}`).set('If-Match', v1)
      .send({ body: 'Bob edit' }).expect(412);
    expect(res.body.error.code).toBe('VERSION_CONFLICT');
    expect(res.body.current.body).toBe('Alice edit');
    expect(res.body.current.version).toBe(2);

    const retry = await bob.patch(`/api/entries/${entryId}`).set('If-Match', '"v2"')
      .send({ body: 'Alice edit + Bob edit' }).expect(200);
    expect(retry.headers.etag).toBe('"v3"');
    expect(retry.body.entry.body).toBe('Alice edit + Bob edit');
  });

  test('a missing If-Match returns 428', async () => {
    const alice = await loginAs('alice');
    const res = await alice.patch(`/api/entries/${entryId}`).send({ body: 'No version' }).expect(428);
    expect(res.body.error.code).toBe('PRECONDITION_REQUIRED');
  });

  test('a non-author edit returns 403', async () => {
    const carol = await loginAs('carol');
    await carol.patch(`/api/entries/${entryId}`).set('If-Match', '"v1"').send({ body: 'Hi' }).expect(403);
  });

  test('rating does not bump the version', async () => {
    const bob = await loginAs('bob');
    const res = await bob.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: 2 }).expect(200);
    expect(res.body.entry.myRating).toBe(2);
    expect(res.body.entry.version).toBe(1);
    await bob.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: null }).expect(200);
    await bob.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: 6 }).expect(400);
  });

  test('a non-author cannot rate', async () => {
    const alice = await loginAs('alice');
    await query('DELETE FROM entry_authors WHERE user_id = $1', [ids.alice]);
    await alice.put(`/api/entries/${entryId}/authors/me/rating`).send({ rating: 3 }).expect(403);
  });
});

describe('co-authors', () => {
  test('inviting a friend who is an editor works', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/entries/${entryId}/authors`).send({ userId: ids.bob }).expect(201);
    expect(res.body.entry.authors.map((a) => a.id)).toEqual([ids.alice, ids.bob]);
  });

  test('inviting a non-friend returns 403', async () => {
    const entryId = await createEntry(placeId, ids.bob);
    await addMember(mapId, ids.dave, 'editor');
    const bob = await loginAs('bob');   // bob and dave are not friends
    const res = await bob.post(`/api/entries/${entryId}/authors`).send({ userId: ids.dave }).expect(403);
    expect(res.body.error.code).toBe('NOT_A_FRIEND');
  });

  test('inviting a friend who is only a viewer returns 403', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/entries/${entryId}/authors`).send({ userId: ids.carol }).expect(403);
    expect(res.body.error.code).toBe('NOT_AN_EDITOR');
  });

  test('only authors can invite', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const bob = await loginAs('bob');
    await bob.post(`/api/entries/${entryId}/authors`).send({ userId: ids.alice }).expect(403);
  });

  test('removing the last author returns 409', async () => {
    const entryId = await createEntry(placeId, ids.alice);
    const alice = await loginAs('alice');
    const res = await alice.delete(`/api/entries/${entryId}/authors/${ids.alice}`).send({}).expect(409);
    expect(res.body.error.code).toBe('LAST_AUTHOR');
  });

  test('an author may leave; only the creator removes others', async () => {
    const entryId = await createEntry(placeId, ids.alice, [[ids.alice, null], [ids.bob, null]]);
    const bob = await loginAs('bob');
    await bob.delete(`/api/entries/${entryId}/authors/${ids.alice}`).send({}).expect(403);
    await bob.delete(`/api/entries/${entryId}/authors/${ids.bob}`).send({}).expect(204);
  });
});

describe('deleting entries', () => {
  test('editors delete only their own entries; the owner deletes any', async () => {
    const aliceEntry = await createEntry(placeId, ids.alice);
    const bobEntry = await createEntry(placeId, ids.bob);
    const bob = await loginAs('bob');
    await bob.delete(`/api/entries/${aliceEntry}`).send({}).expect(403);
    await bob.delete(`/api/entries/${bobEntry}`).send({}).expect(204);
    const alice = await loginAs('alice');
    await alice.delete(`/api/entries/${aliceEntry}`).send({}).expect(204);
  });
});
