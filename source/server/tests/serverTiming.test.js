// Every API response reports server time and database time in Server-Timing,
// which scripts/perf.js uses to separate server work from network delay.
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUsers, createMap, createPlace, createEntry, befriend, loginAs } = require('./helpers');

const parse = (header) => Object.fromEntries(header.split(',').map((part) => {
  const [name, ...params] = part.trim().split(';');
  const fields = Object.fromEntries(params.map((p) => p.split('=')));
  return [name, { dur: Number(fields.dur), desc: fields.desc && fields.desc.replace(/"/g, '') }];
}));

let ids;
let mapId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob');
  mapId = await createMap(ids.alice);
});

afterAll(() => pool.end());

test('a database-backed request reports its queries and time', async () => {
  const alice = await loginAs('alice');
  const res = await alice.get('/api/maps').expect(200);
  const timing = parse(res.headers['server-timing']);
  expect(timing.app.dur).toBeGreaterThan(0);
  expect(timing.db.dur).toBeGreaterThan(0);
  expect(timing.db.dur).toBeLessThanOrEqual(timing.app.dur);
  // the session lookup plus the maps query, at least
  expect(Number(timing.db.desc.split(' ')[0])).toBeGreaterThanOrEqual(2);
});

test('errors carry the header too, with no queries when none ran', async () => {
  const res = await request(app).get('/api/no-such-thing').expect(404);
  const timing = parse(res.headers['server-timing']);
  expect(timing.db).toEqual({ dur: 0, desc: '0 queries' });
  expect(timing.app.dur).toBeGreaterThanOrEqual(0);
});

test('static files are not timed', async () => {
  const res = await request(app).get('/').expect(200);
  expect(res.headers['server-timing']).toBeUndefined();
});

test('requests in parallel keep their own counts', async () => {
  const alice = await loginAs('alice');
  const [a, b] = await Promise.all([alice.get('/api/maps'), request(app).get('/api/nope')]);
  expect(parse(a.headers['server-timing']).db.dur).toBeGreaterThan(0);
  expect(parse(b.headers['server-timing']).db.desc).toBe('0 queries');
});

// Performance regression guard: the number of queries a request runs must not
// grow with the data (no "N+1" query per place, entry or diary).
describe('query count does not grow with the data', () => {
  const queriesFor = async (agent, path) => {
    const res = await agent.get(path).expect(200);
    return Number(parse(res.headers['server-timing']).db.desc.split(' ')[0]);
  };
  beforeEach(() => befriend(ids.alice, ids.bob));
  async function fill(places, entriesEach) {
    let first;
    for (let i = 0; i < places; i += 1) {
      const placeId = await createPlace(mapId, ids.alice, `Place ${i}`);
      first = first || placeId;
      for (let k = 0; k < entriesEach; k += 1) await createEntry(placeId, ids.alice, [[ids.alice, 4], [ids.bob, 5]]);
    }
    return first;
  }

  test('map places, place detail and entries: same count for 1 and 25 places', async () => {
    const alice = await loginAs('alice');
    const small = await fill(1, 1);
    const before = {
      places: await queriesFor(alice, `/api/maps/${mapId}/places`),
      near: await queriesFor(alice, `/api/maps/${mapId}/places?near=114.18,22.30`),
      detail: await queriesFor(alice, `/api/places/${small}`),
      entries: await queriesFor(alice, `/api/places/${small}/entries`),
    };
    const big = await fill(24, 3);
    const after = {
      places: await queriesFor(alice, `/api/maps/${mapId}/places`),
      near: await queriesFor(alice, `/api/maps/${mapId}/places?near=114.18,22.30`),
      detail: await queriesFor(alice, `/api/places/${big}`),
      entries: await queriesFor(alice, `/api/places/${big}/entries`),
    };
    expect(after).toEqual(before);
    expect(after.places).toBeLessThanOrEqual(4);   // session, map role, the places query
  });
});
