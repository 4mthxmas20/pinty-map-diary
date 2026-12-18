const {
  pool, resetDb, createUsers, befriend, createMap, addMember, createPlace, loginAs,
} = require('./helpers');

let ids;
let mapId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'carol', 'dave');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  mapId = await createMap(ids.alice, { title: 'Shared', visibility: 'shared' });
  await addMember(mapId, ids.bob, 'editor');
  await addMember(mapId, ids.carol, 'viewer');
});
afterAll(() => pool.end());

const place = { name: 'Noodles', category: 'food', lng: 114.18, lat: 22.3 };

test('a non-member reading a shared map gets 404', async () => {
  const dave = await loginAs('dave');
  await dave.get(`/api/maps/${mapId}`).expect(404);
  await dave.get(`/api/maps/${mapId}/places`).expect(404);
});

test('a non-member gets 404 for places and entries on the map', async () => {
  const placeId = await createPlace(mapId, ids.alice);
  const dave = await loginAs('dave');
  await dave.get(`/api/places/${placeId}`).expect(404);
  await dave.get(`/api/places/${placeId}/entries`).expect(404);
  const carol = await loginAs('carol');
  const res = await carol.get(`/api/places/${placeId}`).expect(200);
  expect(res.body.properties).toMatchObject({ id: placeId, mapId });
});

test('members see the map with their role', async () => {
  const carol = await loginAs('carol');
  const res = await carol.get(`/api/maps/${mapId}`).expect(200);
  expect(res.body.map.myRole).toBe('viewer');
  const list = await carol.get('/api/maps').expect(200);
  expect(list.body.maps.map((m) => m.id)).toEqual([mapId]);
});

test('a viewer adding a place gets 403', async () => {
  const carol = await loginAs('carol');
  await carol.post(`/api/maps/${mapId}/places`).send(place).expect(403);
});

test('an editor can add and move a place', async () => {
  const bob = await loginAs('bob');
  const created = await bob.post(`/api/maps/${mapId}/places`).send(place).expect(201);
  expect(created.body.geometry.coordinates).toEqual([114.18, 22.3]);
  const moved = await bob.patch(`/api/places/${created.body.id}`).send({ lng: 114.19, lat: 22.31 }).expect(200);
  expect(moved.body.geometry.coordinates).toEqual([114.19, 22.31]);
});

test('lng and lat must be sent together', async () => {
  const bob = await loginAs('bob');
  const placeId = await createPlace(mapId, ids.bob);
  await bob.patch(`/api/places/${placeId}`).send({ lng: 114.19 }).expect(400);
});

test('an editor changing map settings gets 403', async () => {
  const bob = await loginAs('bob');
  await bob.patch(`/api/maps/${mapId}`).send({ title: 'Mine now' }).expect(403);
  await bob.delete(`/api/maps/${mapId}`).send({}).expect(403);
  await bob.post(`/api/maps/${mapId}/members`).send({ userId: ids.dave, role: 'viewer' }).expect(403);
});

test('members get 404 after the map is made private', async () => {
  const alice = await loginAs('alice');
  const bob = await loginAs('bob');
  await alice.patch(`/api/maps/${mapId}`).send({ visibility: 'private' }).expect(200);
  await bob.get(`/api/maps/${mapId}`).expect(404);
  expect((await bob.get('/api/maps')).body.maps).toEqual([]);
  await alice.get(`/api/maps/${mapId}`).expect(200);
});

test('editors delete only their own places; the owner deletes any', async () => {
  const alicePlace = await createPlace(mapId, ids.alice, 'Alice place');
  const bobPlace = await createPlace(mapId, ids.bob, 'Bob place');
  const bob = await loginAs('bob');
  await bob.delete(`/api/places/${alicePlace}`).send({}).expect(403);
  await bob.delete(`/api/places/${bobPlace}`).send({}).expect(204);
  const alice = await loginAs('alice');
  await alice.delete(`/api/places/${alicePlace}`).send({}).expect(204);
});

describe('members', () => {
  test('members can list the owner and members', async () => {
    const carol = await loginAs('carol');
    const res = await carol.get(`/api/maps/${mapId}/members`).expect(200);
    expect(res.body.members.map((m) => [m.username, m.role])).toEqual([
      ['alice', 'owner'], ['bob', 'editor'], ['carol', 'viewer'],
    ]);
  });

  test('inviting a non-friend returns 403', async () => {
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/maps/${mapId}/members`).send({ userId: ids.dave, role: 'viewer' }).expect(403);
    expect(res.body.error.code).toBe('NOT_A_FRIEND');
  });

  test('inviting to a private map returns 403', async () => {
    const privateMap = await createMap(ids.alice, { visibility: 'private' });
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/maps/${privateMap}/members`).send({ userId: ids.bob, role: 'viewer' }).expect(403);
    expect(res.body.error.code).toBe('PRIVATE_MAP');
  });

  test('the owner cannot invite themselves', async () => {
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/maps/${mapId}/members`).send({ userId: ids.alice, role: 'viewer' }).expect(400);
    expect(res.body.error.code).toBe('ALREADY_OWNER');
  });

  test('changing the role of a non-member returns 404', async () => {
    const alice = await loginAs('alice');
    await alice.patch(`/api/maps/${mapId}/members/${ids.dave}`).send({ role: 'editor' }).expect(404);
    await alice.delete(`/api/maps/${mapId}/members/${ids.dave}`).send({}).expect(404);
  });

  test('inviting an existing member returns 409', async () => {
    const alice = await loginAs('alice');
    await alice.post(`/api/maps/${mapId}/members`).send({ userId: ids.bob, role: 'viewer' }).expect(409);
  });

  test('the owner changes roles; members can leave but not remove others', async () => {
    const alice = await loginAs('alice');
    const res = await alice.patch(`/api/maps/${mapId}/members/${ids.carol}`).send({ role: 'editor' }).expect(200);
    expect(res.body.member.role).toBe('editor');

    const bob = await loginAs('bob');
    await bob.delete(`/api/maps/${mapId}/members/${ids.carol}`).send({}).expect(403);
    await bob.delete(`/api/maps/${mapId}/members/${ids.bob}`).send({}).expect(204);
    await bob.get(`/api/maps/${mapId}`).expect(404);
  });
});

test('ids that are not integers return 400', async () => {
  const alice = await loginAs('alice');
  const res = await alice.get('/api/maps/abc').expect(400);
  expect(res.body.error.code).toBe('VALIDATION_ERROR');
});
