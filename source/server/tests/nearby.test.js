// Location-based queries: ?near=lng,lat adds distances and sorts nearest first,
// ?radius= keeps only places within that many metres.
const { pool, resetDb, createUsers, createMap, addMember, loginAs } = require('./helpers');
const { query } = require('../src/config/db');

let mapId;
let alice;
const HERE = [114.1795, 22.3045];   // PolyU

async function place(name, lng, lat, userId) {
  await query(
    'INSERT INTO places (map_id, created_by, name, category, geom) VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))',
    [mapId, userId, name, 'food', lng, lat],
  );
}

beforeEach(async () => {
  await resetDb();
  const ids = await createUsers('alice', 'bob');
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'viewer');
  await place('Far: Central', 114.1577, 22.2819, ids.alice);       // ~3.4 km
  await place('Near: Hung Hom', 114.1838, 22.3069, ids.alice);     // ~0.5 km
  await place('Here: PolyU', HERE[0], HERE[1], ids.alice);         // 0 m
  alice = await loginAs('alice');
});
afterAll(() => pool.end());

const list = (qs) => alice.get(`/api/maps/${mapId}/places${qs}`);

test('without near the list is alphabetical and has no distances', async () => {
  const { body } = await list('').expect(200);
  expect(body.features.map((f) => f.properties.name)).toEqual(['Far: Central', 'Here: PolyU', 'Near: Hung Hom']);
  expect(body.features[0].properties.distanceM).toBeUndefined();
});

test('near sorts by real distance in metres', async () => {
  const { body } = await list(`?near=${HERE.join(',')}`).expect(200);
  const props = body.features.map((f) => f.properties);
  expect(props.map((p) => p.name)).toEqual(['Here: PolyU', 'Near: Hung Hom', 'Far: Central']);
  expect(props[0].distanceM).toBe(0);
  expect(props[1].distanceM).toBeGreaterThan(400);
  expect(props[1].distanceM).toBeLessThan(600);
  expect(props[2].distanceM).toBeGreaterThan(3000);
  expect(props[2].distanceM).toBeLessThan(3800);
});

test('radius keeps only places within that distance', async () => {
  const names = async (qs) => (await list(qs).expect(200)).body.features.map((f) => f.properties.name);
  expect(await names(`?near=${HERE.join(',')}&radius=1000`)).toEqual(['Here: PolyU', 'Near: Hung Hom']);
  expect(await names(`?near=${HERE.join(',')}&radius=1`)).toEqual(['Here: PolyU']);
  expect(await names(`?near=${HERE.join(',')}&radius=100000`)).toHaveLength(3);
});

test('near combines with bbox', async () => {
  const { body } = await list(`?bbox=114.17,22.29,114.2,22.32&near=${HERE.join(',')}`).expect(200);
  expect(body.features.map((f) => f.properties.name)).toEqual(['Here: PolyU', 'Near: Hung Hom']);
});

test('the friends-only average still comes back with distances', async () => {
  const { body } = await list(`?near=${HERE.join(',')}`).expect(200);
  expect(body.features[0].properties).toMatchObject({ friendAvg: null, friendCount: 0, entryCount: 0 });
});

test('viewers can use near too, and outsiders still get 404', async () => {
  const bob = await loginAs('bob');
  await bob.get(`/api/maps/${mapId}/places?near=${HERE.join(',')}`).expect(200);
  await createUsers('eve');
  const eve = await loginAs('eve');
  await eve.get(`/api/maps/${mapId}/places?near=${HERE.join(',')}`).expect(404);
});

test.each([
  ['?near=nope', 'near'],
  ['?near=114.1', 'near'],
  ['?near=181,0', 'near'],
  ['?near=0,91', 'near'],
  ['?near=1,2,3', 'near'],
  ['?radius=500', 'radius'],
  ['?near=114,22&radius=0', 'radius'],
  ['?near=114,22&radius=100001', 'radius'],
  ['?near=114,22&radius=abc', 'radius'],
])('rejects %s', async (qs, field) => {
  const res = await list(qs).expect(400);
  expect(res.body.error.code).toBe('VALIDATION_ERROR');
  expect(res.body.error.details[0].field).toBe(field);
});
