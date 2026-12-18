const {
  pool, resetDb, createUsers, createMap, loginAs, query,
} = require('./helpers');

// limit on GET /maps/:id/places: large maps are loaded area by area
let ids;
let mapId;
beforeAll(async () => {
  await resetDb();
  ids = await createUsers('alice');
  mapId = await createMap(ids.alice);
  // 6 places on a line from (114.10, 22.30) to (114.15, 22.35), named P0..P5
  await query(
    `INSERT INTO places (map_id, created_by, name, category, geom)
     SELECT $1, $2, 'P' || i, 'food', ST_SetSRID(ST_MakePoint(114.10 + i * 0.01, 22.30 + i * 0.01), 4326)
     FROM generate_series(0, 5) AS i`,
    [mapId, ids.alice],
  );
});
afterAll(() => pool.end());

const names = (body) => body.features.map((f) => f.properties.name);

test('without a limit, or with a limit that is not reached, every place comes back as before', async () => {
  const alice = await loginAs('alice');
  for (const url of [`/api/maps/${mapId}/places`, `/api/maps/${mapId}/places?limit=6`]) {
    const { body } = await alice.get(url).expect(200);
    expect(names(body)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4', 'P5']);
    expect(body).not.toHaveProperty('truncated');
    expect(body).not.toHaveProperty('bbox');
  }
});

test('over the limit: the first places in order, the total, and the bbox of the whole map', async () => {
  const alice = await loginAs('alice');
  const { body } = await alice.get(`/api/maps/${mapId}/places?limit=4`).expect(200);
  expect(names(body)).toEqual(['P0', 'P1', 'P2', 'P3']);
  expect(body).toMatchObject({ type: 'FeatureCollection', truncated: true, total: 6 });
  expect(body.bbox.map((n) => Number(n.toFixed(6)))).toEqual([114.1, 22.3, 114.15, 22.35]);
  // Averages and counts are still filled in for the places that are sent
  expect(body.features[0].properties).toMatchObject({ entryCount: 0, friendCount: 0 });
});

test('the total counts the places that match the other filters', async () => {
  const alice = await loginAs('alice');
  // bbox around P2..P5
  const { body } = await alice.get(`/api/maps/${mapId}/places?bbox=114.115,22.315,114.2,22.4&limit=2`).expect(200);
  expect(names(body)).toEqual(['P2', 'P3']);
  expect(body.total).toBe(4);
  expect(body.bbox[0]).toBeCloseTo(114.1);   // still the whole map's extent

  // near + radius: the nearest first, total within the radius
  const near = await alice.get(`/api/maps/${mapId}/places?near=114.15,22.35&radius=3500&limit=1`).expect(200);
  expect(names(near.body)).toEqual(['P5']);
  expect(near.body.total).toBe(3);   // P3..P5: neighbours are about 1.5 km apart
});

test('limit is validated', async () => {
  const alice = await loginAs('alice');
  for (const limit of ['0', '5001', 'x', '1.5']) {
    const res = await alice.get(`/api/maps/${mapId}/places?limit=${limit}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  }
});
