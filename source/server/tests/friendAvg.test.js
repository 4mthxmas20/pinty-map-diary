const {
  pool, resetDb, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
} = require('./helpers');

let ids;
let mapId;
let placeId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'carol', 'dave');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  await befriend(ids.bob, ids.dave);           // dave is a stranger to alice
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'editor');
  await addMember(mapId, ids.carol, 'editor');
  await addMember(mapId, ids.dave, 'editor');
  placeId = await createPlace(mapId, ids.alice);
});
afterAll(() => pool.end());

const propsFor = async (agent) => {
  const res = await agent.get(`/api/maps/${mapId}/places`).expect(200);
  expect(res.body.type).toBe('FeatureCollection');
  return res.body.features.find((f) => f.id === placeId).properties;
};

test('no ratings yet gives a null average and a zero count', async () => {
  const props = await propsFor(await loginAs('alice'));
  expect(props.friendAvg).toBeNull();
  expect(props.friendCount).toBe(0);
});

test("a stranger's rating does not change the viewer's average", async () => {
  await createEntry(placeId, ids.bob, [[ids.bob, 4]]);
  const alice = await loginAs('alice');
  expect(await propsFor(alice)).toMatchObject({ friendAvg: 4, friendCount: 1 });

  await createEntry(placeId, ids.dave, [[ids.dave, 1]]);
  expect(await propsFor(alice)).toMatchObject({ friendAvg: 4, friendCount: 1 });

  // bob is dave's friend, so bob's view does include dave
  expect(await propsFor(await loginAs('bob'))).toMatchObject({ friendAvg: 2.5, friendCount: 2 });
});

test('ratings are averaged per person first', async () => {
  // bob: 5 and 3 → 4; carol: 1 → overall (4 + 1) / 2 = 2.5, not (5 + 3 + 1) / 3 = 3
  await createEntry(placeId, ids.bob, [[ids.bob, 5]]);
  await createEntry(placeId, ids.bob, [[ids.bob, 3]]);
  await createEntry(placeId, ids.carol, [[ids.carol, 1]]);
  expect(await propsFor(await loginAs('alice'))).toMatchObject({ friendAvg: 2.5, friendCount: 2 });
});

test("non-friends' individual ratings are hidden on the timeline", async () => {
  await createEntry(placeId, ids.dave, [[ids.dave, 1]]);
  const alice = await loginAs('alice');
  const res = await alice.get(`/api/places/${placeId}/entries`).expect(200);
  const [author] = res.body.entries[0].authors;
  expect(author).toMatchObject({ id: ids.dave, ratingVisible: false, rating: null });
});

test('bbox filters places to the viewport', async () => {
  const alice = await loginAs('alice');
  const inside = await alice.get(`/api/maps/${mapId}/places?bbox=114,22,115,23`).expect(200);
  expect(inside.body.features).toHaveLength(1);
  const outside = await alice.get(`/api/maps/${mapId}/places?bbox=0,0,1,1`).expect(200);
  expect(outside.body.features).toHaveLength(0);
  await alice.get(`/api/maps/${mapId}/places?bbox=nope`).expect(400);
});
