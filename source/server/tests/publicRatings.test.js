// Public ratings: anonymous averages across every Pinty user who rated the
// same real-world spot, shown only from 3 raters, with a per-user opt-out.
const {
  pool, request, app, resetDb, createUsers, befriend, createMap, addMember, loginAs,
} = require('./helpers');
const { query } = require('../src/config/db');

const SPOT = [114.1838, 22.3069];
let ids;

async function place(mapId, userId, { name = 'Cooked Food Centre', at = SPOT, osmId = null } = {}) {
  const { rows } = await query(
    `INSERT INTO places (map_id, created_by, name, category, geom, osm_id)
     VALUES ($1, $2, $3, 'food', ST_SetSRID(ST_MakePoint($4, $5), 4326), $6) RETURNING id`,
    [mapId, userId, name, at[0], at[1], osmId],
  );
  return rows[0].id;
}

async function rate(placeId, userId, rating) {
  const { rows } = await query(
    "INSERT INTO entries (place_id, created_by, visit_date, title, body) VALUES ($1, $2, CURRENT_DATE, 'Visit', 'Text') RETURNING id",
    [placeId, userId],
  );
  await query('INSERT INTO entry_authors (entry_id, user_id, rating) VALUES ($1, $2, $3)', [rows[0].id, userId, rating]);
}

// Each stranger keeps their own private map with their own copy of the spot
async function strangerRates(name, rating, opts) {
  const mapId = await createMap(ids[name], { visibility: 'private' });
  await rate(await place(mapId, ids[name], opts), ids[name], rating);
}

let aliceMap;
let alicePlace;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'stranger1', 'stranger2', 'stranger3');
  await befriend(ids.alice, ids.bob);
  aliceMap = await createMap(ids.alice);
  await addMember(aliceMap, ids.bob, 'editor');
  alicePlace = await place(aliceMap, ids.alice, { osmId: 24118564051 });
});
afterAll(() => pool.end());

const propsFor = async (username = 'alice') => {
  const agent = await loginAs(username);
  const { body } = await agent.get(`/api/maps/${aliceMap}/places`).expect(200);
  return body.features.find((f) => f.id === alicePlace).properties;
};

describe('public average', () => {
  test('is hidden below 3 raters but the count is shown', async () => {
    await rate(alicePlace, ids.alice, 5);
    await strangerRates('stranger1', 1, { osmId: 24118564051 });
    const props = await propsFor();
    expect(props).toMatchObject({ publicAvg: null, publicCount: 2, friendAvg: 5, friendCount: 1 });
  });

  test('counts strangers on other maps once 3 people rated (matched by OpenStreetMap id)', async () => {
    await rate(alicePlace, ids.alice, 5);
    await strangerRates('stranger1', 1, { osmId: 24118564051, name: 'Different name', at: [114.19, 22.31] });
    await strangerRates('stranger2', 3, { osmId: 24118564051 });
    const props = await propsFor();
    expect(props.publicCount).toBe(3);
    expect(props.publicAvg).toBe(3);         // (5 + 1 + 3) / 3
    expect(props.friendAvg).toBe(5);         // strangers never enter the friends' average
    expect(props.osmId).toBe(24118564051);
  });

  test('matches manual places by name (any case) within 50 m, not further or by another name', async () => {
    await rate(alicePlace, ids.alice, 4);
    await strangerRates('stranger1', 2, { name: 'cooked food CENTRE', at: [114.1839, 22.3070] });  // ~15 m
    await strangerRates('stranger2', 2, { at: [114.1900, 22.3069] });                              // ~640 m
    await strangerRates('stranger3', 2, { name: 'Another stall' });                                // same spot, other name
    expect((await propsFor()).publicCount).toBe(2);
    await strangerRates('stranger2', 4, { name: 'Cooked Food Centre', at: [114.18385, 22.30693] });
    expect(await propsFor()).toMatchObject({ publicCount: 3, publicAvg: 3.3 });
  });

  test('averages per person first, so one prolific rater counts once', async () => {
    await rate(alicePlace, ids.alice, 5);
    await rate(alicePlace, ids.alice, 5);
    await rate(alicePlace, ids.alice, 5);
    await strangerRates('stranger1', 1);
    await strangerRates('stranger2', 1);
    expect(await propsFor()).toMatchObject({ publicCount: 3, publicAvg: 2.3 });
  });

  test('users who opt out are left out of every public average, including their own view', async () => {
    await rate(alicePlace, ids.alice, 5);
    await strangerRates('stranger1', 1);
    await strangerRates('stranger2', 1);
    await strangerRates('stranger3', 1);
    expect(await propsFor()).toMatchObject({ publicCount: 4 });
    const s1 = await loginAs('stranger1');
    await s1.patch('/api/me/preferences').send({ shareRatings: false }).expect(200);
    expect(await propsFor()).toMatchObject({ publicCount: 3, publicAvg: 2.3 });
    // Opting out never touches the friends-only average
    expect((await propsFor('bob')).friendAvg).toBe(5);
  });

  test('a single place also returns the public average', async () => {
    await rate(alicePlace, ids.alice, 5);
    await strangerRates('stranger1', 4);
    await strangerRates('stranger2', 3);
    const alice = await loginAs('alice');
    const { body } = await alice.get(`/api/places/${alicePlace}`).expect(200);
    expect(body.properties).toMatchObject({ publicAvg: 4, publicCount: 3 });
  });

  test("individual strangers' ratings stay hidden in the entry list", async () => {
    const s1 = await createMap(ids.stranger1, { visibility: 'private' });
    await rate(await place(s1, ids.stranger1), ids.stranger1, 1);
    const bob = await loginAs('bob');
    const { body } = await bob.get(`/api/places/${alicePlace}/entries`).expect(200);
    expect(JSON.stringify(body)).not.toContain('"rating":1');
  });
});

describe('creating a place from a basemap POI', () => {
  test('stores the OpenStreetMap id', async () => {
    const alice = await loginAs('alice');
    const { body } = await alice.post(`/api/maps/${aliceMap}/places`)
      .send({ name: 'Shop', category: 'shopping', lng: 114.18, lat: 22.3, osmId: 9007199254740991 }).expect(201);
    expect(body.properties.osmId).toBe(9007199254740991);
    const plain = await alice.post(`/api/maps/${aliceMap}/places`)
      .send({ name: 'Manual', category: 'other', lng: 114.18, lat: 22.3, osmId: null }).expect(201);
    expect(plain.body.properties.osmId).toBeNull();
  });

  test.each([0, -1, 1.5, 'abc', 9007199254740992])('rejects osmId %p', async (osmId) => {
    const alice = await loginAs('alice');
    const res = await alice.post(`/api/maps/${aliceMap}/places`)
      .send({ name: 'Shop', category: 'shopping', lng: 114.18, lat: 22.3, osmId }).expect(400);
    expect(res.body.error.details[0].field).toBe('osmId');
  });
});

describe('preferences', () => {
  test('default to sharing ratings and the friends-only scope', async () => {
    const alice = await loginAs('alice');
    const { body } = await alice.get('/api/auth/me').expect(200);
    expect(body.user).toMatchObject({ shareRatings: true, ratingScope: 'friends' });
  });

  test('can be changed one at a time and are remembered', async () => {
    const alice = await loginAs('alice');
    const a = await alice.patch('/api/me/preferences').send({ ratingScope: 'everyone' }).expect(200);
    expect(a.body.user).toMatchObject({ shareRatings: true, ratingScope: 'everyone' });
    const b = await alice.patch('/api/me/preferences').send({ shareRatings: false }).expect(200);
    expect(b.body.user).toMatchObject({ shareRatings: false, ratingScope: 'everyone' });
    const again = await loginAs('alice');   // a new session, e.g. another device
    expect((await again.get('/api/auth/session')).body.user).toMatchObject({ shareRatings: false, ratingScope: 'everyone' });
  });

  test.each([
    [{}, ''],
    [{ ratingScope: 'public' }, 'ratingScope'],
    [{ shareRatings: 'yes' }, 'shareRatings'],
    [{ shareRatings: 1 }, 'shareRatings'],
  ])('rejects %p', async (body, field) => {
    const alice = await loginAs('alice');
    const res = await alice.patch('/api/me/preferences').send(body).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    if (field) expect(res.body.error.details[0].field).toBe(field);
  });

  test('need a login and a JSON body', async () => {
    await request(app).patch('/api/me/preferences').send({ ratingScope: 'everyone' }).expect(401);
    const alice = await loginAs('alice');
    await alice.patch('/api/me/preferences').set('Content-Type', 'text/plain').send('x').expect(415);
  });
});
