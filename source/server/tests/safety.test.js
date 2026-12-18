const { pool, resetDb, createUsers, createMap, loginAs } = require('./helpers');

beforeEach(resetDb);
afterAll(() => pool.end());

test('a place name containing <script> is stored and returned as-is', async () => {
  const ids = await createUsers('alice');
  const mapId = await createMap(ids.alice);
  const alice = await loginAs('alice');
  const name = '<script>alert(1)</script>';
  const created = await alice.post(`/api/maps/${mapId}/places`)
    .send({ name, category: 'other', lng: 114.18, lat: 22.3 }).expect(201);
  expect(created.body.properties.name).toBe(name);
  const res = await alice.get(`/api/maps/${mapId}/places`).expect(200);
  expect(res.body.features[0].properties.name).toBe(name);
  expect(res.headers['content-type']).toMatch(/application\/json/);
});

test('security headers are set', async () => {
  const alice = await (async () => { await createUsers('alice'); return loginAs('alice'); })();
  const res = await alice.get('/api/auth/me').expect(200);
  expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  expect(res.headers['x-content-type-options']).toBe('nosniff');
});

test('SQL-looking input is treated as data', async () => {
  const ids = await createUsers('alice');
  await createMap(ids.alice);
  const alice = await loginAs('alice');
  const res = await alice.post('/api/maps').send({ title: "x'); DROP TABLE maps; --" }).expect(201);
  expect(res.body.map.title).toBe("x'); DROP TABLE maps; --");
  expect((await alice.get('/api/maps')).body.maps).toHaveLength(2);
});
