const { pool, resetDb, createUsers, befriend, loginAs } = require('./helpers');

let ids;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice', 'bob', 'carol');
});
afterAll(() => pool.end());

test('request, accept and list friends', async () => {
  const alice = await loginAs('alice');
  const bob = await loginAs('bob');
  await alice.post('/api/friends/requests').send({ username: 'bob' }).expect(201);

  const pending = await bob.get('/api/friends').expect(200);
  expect(pending.body.incoming.map((u) => u.username)).toEqual(['alice']);

  await bob.post(`/api/friends/requests/${ids.alice}/accept`).set('Content-Type', 'application/json').expect(200);
  const res = await alice.get('/api/friends').expect(200);
  expect(res.body.friends.map((u) => u.username)).toEqual(['bob']);
});

test('you cannot friend yourself', async () => {
  const alice = await loginAs('alice');
  const res = await alice.post('/api/friends/requests').send({ username: 'alice' }).expect(400);
  expect(res.body.error.code).toBe('SELF_REQUEST');
});

test('unknown username returns 404', async () => {
  const alice = await loginAs('alice');
  await alice.post('/api/friends/requests').send({ username: 'ghost' }).expect(404);
});

test('a duplicate request, in either direction, returns 409', async () => {
  const alice = await loginAs('alice');
  const bob = await loginAs('bob');
  await alice.post('/api/friends/requests').send({ username: 'bob' }).expect(201);
  await alice.post('/api/friends/requests').send({ username: 'bob' }).expect(409);
  await bob.post('/api/friends/requests').send({ username: 'alice' }).expect(409);
});

test('only the addressee can accept', async () => {
  const alice = await loginAs('alice');
  await alice.post('/api/friends/requests').send({ username: 'bob' }).expect(201);
  await alice.post(`/api/friends/requests/${ids.bob}/accept`).set('Content-Type', 'application/json').expect(404);
});

test('decline, cancel and unfriend', async () => {
  const alice = await loginAs('alice');
  const bob = await loginAs('bob');
  await alice.post('/api/friends/requests').send({ username: 'bob' }).expect(201);
  await bob.delete(`/api/friends/requests/${ids.alice}`).set('Content-Type', 'application/json').expect(204);
  expect((await alice.get('/api/friends')).body.outgoing).toEqual([]);

  await befriend(ids.alice, ids.carol);
  await alice.delete(`/api/friends/${ids.carol}`).set('Content-Type', 'application/json').expect(204);
  expect((await alice.get('/api/friends')).body.friends).toEqual([]);
});
