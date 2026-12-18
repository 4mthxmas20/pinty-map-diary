// HTTP caching of API responses: personal data must never sit in a shared cache,
// and an unchanged response is revalidated with a 304 instead of sent again.
const request = require('supertest');
const app = require('../src/app');
const { pool, resetDb, createUsers, createMap, loginAs } = require('./helpers');

let ids;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob');
  await createMap(ids.alice);
});

afterAll(() => pool.end());

test('API responses are private and must be revalidated', async () => {
  const alice = await loginAs('alice');
  const res = await alice.get('/api/maps').expect(200);
  expect(res.headers['cache-control']).toBe('private, no-cache');
  const error = await request(app).get('/api/no-such-thing').expect(404);
  expect(error.headers['cache-control']).toBe('private, no-cache');
});

test('an unchanged response comes back as 304 with no body', async () => {
  const alice = await loginAs('alice');
  const first = await alice.get('/api/maps').expect(200);
  expect(first.headers.etag).toBeTruthy();
  const again = await alice.get('/api/maps').set('If-None-Match', first.headers.etag).expect(304);
  expect(again.text).toBe('');
});

test('a change produces a new ETag, so the stale copy is replaced', async () => {
  const alice = await loginAs('alice');
  const first = await alice.get('/api/maps').expect(200);
  await createMap(ids.alice, { title: 'Second map' });
  const after = await alice.get('/api/maps').set('If-None-Match', first.headers.etag).expect(200);
  expect(after.headers.etag).not.toBe(first.headers.etag);
});

test('the same URL gives each person their own ETag', async () => {
  await createMap(ids.bob, { title: 'Bob only' });
  const alice = await loginAs('alice');
  const bob = await loginAs('bob');
  const a = await alice.get('/api/maps').expect(200);
  // Bob's copy differs, so Alice's tag must not validate it
  await bob.get('/api/maps').set('If-None-Match', a.headers.etag).expect(200);
});

test('static files keep their own caching rules', async () => {
  const res = await request(app).get('/index.html').expect(200);
  expect(res.headers['cache-control']).not.toBe('private, no-cache');
});
