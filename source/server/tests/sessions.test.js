// Dining sessions: start, invite, dishes, live scores, overall scores, saving
// as a co-written entry, privacy of the saved scores, and realtime hooks.
const {
  pool, request, app, resetDb, createUsers, befriend, createMap, addMember, createPlace, loginAs,
} = require('./helpers');
const { query } = require('../src/config/db');
const env = require('../src/config/env');

let ids;
let mapId;
let placeId;
let alice;
let bob;

beforeEach(async () => {
  await resetDb();
  env.ablyApiKey = '';
  ids = await createUsers('alice', 'bob', 'carol', 'dave', 'erin', 'eve');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  await befriend(ids.alice, ids.erin);
  await befriend(ids.bob, ids.dave);          // dave is bob's friend, not alice's
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'editor');
  await addMember(mapId, ids.carol, 'viewer');
  await addMember(mapId, ids.dave, 'editor');
  await addMember(mapId, ids.erin, 'editor');
  placeId = await createPlace(mapId, ids.alice, 'Hung Hom Cooked Food Centre');
  alice = await loginAs('alice');
  bob = await loginAs('bob');
});
afterAll(() => pool.end());

const start = async (agent = alice, memberIds = [ids.bob]) => (await agent.post(`/api/places/${placeId}/sessions`)
  .send({ memberIds }).expect(201)).body.session;
const addDish = async (agent, sessionId, name) => (await agent.post(`/api/sessions/${sessionId}/dishes`)
  .send({ name }).expect(201)).body.session.dishes.find((d) => d.name === name);
const rate = (agent, sessionId, dishId, rating, note) => agent.put(`/api/sessions/${sessionId}/dishes/${dishId}/rating`)
  .send(note === undefined ? { rating } : { rating, note });

describe('starting a session', () => {
  test('the host and invited friends become members', async () => {
    const s = await start();
    expect(s).toMatchObject({ status: 'open', hostId: ids.alice, entryId: null, place: { id: placeId, mapId, name: 'Hung Hom Cooked Food Centre' } });
    expect(s.members.map((m) => m.id)).toEqual([ids.alice, ids.bob]);
    expect(s.dishes).toEqual([]);
    expect((await bob.get(`/api/sessions/${s.id}`).expect(200)).body.session.id).toBe(s.id);
  });

  test('can start alone, and duplicate invitees are ignored', async () => {
    expect((await start(alice, [])).members).toHaveLength(1);
    expect((await start(alice, [ids.bob, ids.bob])).members).toHaveLength(2);
  });

  test.each([
    ['a viewer of the map', 'carol', 'NOT_AN_EDITOR', 403],
    ['a non-friend', 'dave', 'NOT_A_FRIEND', 403],
    ['a stranger', 'eve', 'NOT_A_FRIEND', 403],
  ])('cannot invite %s', async (_label, name, code, status) => {
    const res = await alice.post(`/api/places/${placeId}/sessions`).send({ memberIds: [ids[name]] }).expect(status);
    expect(res.body.error.code).toBe(code);
    const { rows } = await query('SELECT COUNT(*)::int AS n FROM dining_sessions');
    expect(rows[0].n).toBe(0);   // nothing half-created
  });

  test('inviting yourself is a validation error', async () => {
    const res = await alice.post(`/api/places/${placeId}/sessions`).send({ memberIds: [ids.alice] }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  test('needs an editor; outsiders get 404', async () => {
    const carol = await loginAs('carol');
    await carol.post(`/api/places/${placeId}/sessions`).send({}).expect(403);
    const eve = await loginAs('eve');
    await eve.post(`/api/places/${placeId}/sessions`).send({}).expect(404);
    await request(app).post(`/api/places/${placeId}/sessions`).send({}).expect(401);
  });

  test.each([
    [{ memberIds: 'bob' }], [{ memberIds: [0] }], [{ memberIds: ['x'] }], [{ memberIds: Array(21).fill(1) }],
  ])('rejects %p', async (body) => {
    await alice.post(`/api/places/${placeId}/sessions`).send(body).expect(400);
  });

  test('lists the friends who can be invited', async () => {
    const res = await alice.get(`/api/places/${placeId}/dining-friends`).expect(200);
    expect(res.body.friends.map((f) => f.username)).toEqual(['bob', 'erin']);   // carol is a viewer, dave not a friend
    const forBob = await bob.get(`/api/places/${placeId}/dining-friends`).expect(200);
    expect(forBob.body.friends.map((f) => f.username).sort()).toEqual(['alice', 'dave']);   // the owner counts
    const carol = await loginAs('carol');
    await carol.get(`/api/places/${placeId}/dining-friends`).expect(403);
  });
});

describe('access', () => {
  test('non-members get 404, as do members once the map is private', async () => {
    const s = await start();
    const dave = await loginAs('dave');
    await dave.get(`/api/sessions/${s.id}`).expect(404);
    await dave.post(`/api/sessions/${s.id}/dishes`).send({ name: 'x' }).expect(404);
    await alice.get('/api/sessions/999999').expect(404);
    await alice.get('/api/sessions/abc').expect(400);
    await query("UPDATE maps SET visibility = 'private' WHERE id = $1", [mapId]);
    await bob.get(`/api/sessions/${s.id}`).expect(404);
    await alice.get(`/api/sessions/${s.id}`).expect(200);   // the owner still sees it
  });

  test('deleting the place deletes its sessions', async () => {
    const s = await start();
    await alice.delete(`/api/places/${placeId}`).send({}).expect(204);
    await alice.get(`/api/sessions/${s.id}`).expect(404);
  });
});

describe('dishes and scores', () => {
  test('two people rate the same dish at the same moment without conflict', async () => {
    const s = await start();
    const goose = await addDish(bob, s.id, 'Roast goose rice');
    const [a, b] = await Promise.all([rate(alice, s.id, goose.id, 5, 'Crispy skin'), rate(bob, s.id, goose.id, 4)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const { body } = await alice.get(`/api/sessions/${s.id}`).expect(200);
    expect(body.session.dishes[0]).toMatchObject({ name: 'Roast goose rice', addedBy: ids.bob });
    expect(body.session.dishes[0].ratings).toEqual([
      { userId: ids.alice, rating: 5, note: 'Crispy skin' },
      { userId: ids.bob, rating: 4, note: '' },
    ]);
  });

  test('a score can be changed and cleared', async () => {
    const s = await start();
    const dish = await addDish(alice, s.id, 'Choi sum');
    await rate(alice, s.id, dish.id, 2).expect(200);
    const changed = await rate(alice, s.id, dish.id, 3).expect(200);
    expect(changed.body.session.dishes[0].ratings).toEqual([{ userId: ids.alice, rating: 3, note: '' }]);
    const cleared = await rate(alice, s.id, dish.id, null).expect(200);
    expect(cleared.body.session.dishes[0].ratings).toEqual([]);
  });

  test.each([[0], [6], [2.5], ['5'], [undefined]])('rejects the score %p', async (rating) => {
    const s = await start();
    const dish = await addDish(alice, s.id, 'Tea');
    const res = await alice.put(`/api/sessions/${s.id}/dishes/${dish.id}/rating`).send({ rating }).expect(400);
    expect(res.body.error.details[0].field).toBe('rating');
  });

  test('validates dish names and notes', async () => {
    const s = await start();
    await alice.post(`/api/sessions/${s.id}/dishes`).send({ name: '  ' }).expect(400);
    await alice.post(`/api/sessions/${s.id}/dishes`).send({ name: 'x'.repeat(81) }).expect(400);
    const dish = await addDish(alice, s.id, 'Tea');
    await rate(alice, s.id, dish.id, 4, 'x'.repeat(201)).expect(400);
  });

  test("a dish from another session is not found", async () => {
    const s1 = await start();
    const s2 = await start();
    const dish = await addDish(alice, s1.id, 'Tea');
    await rate(alice, s2.id, dish.id, 4).expect(404);
    await alice.delete(`/api/sessions/${s2.id}/dishes/${dish.id}`).send({}).expect(404);
  });

  test('only whoever added a dish, or the host, can remove it', async () => {
    const s = await start(alice, [ids.bob, ids.erin]);
    const erin = await loginAs('erin');
    const bobs = await addDish(bob, s.id, "Bob's dish");
    await erin.delete(`/api/sessions/${s.id}/dishes/${bobs.id}`).send({}).expect(403);
    await bob.delete(`/api/sessions/${s.id}/dishes/${bobs.id}`).send({}).expect(200);
    const erins = await addDish(erin, s.id, "Erin's dish");
    const res = await alice.delete(`/api/sessions/${s.id}/dishes/${erins.id}`).send({}).expect(200);
    expect(res.body.session.dishes).toEqual([]);
  });
});

describe('members', () => {
  test('the host can invite more friends later; others cannot', async () => {
    const s = await start();
    await bob.post(`/api/sessions/${s.id}/members`).send({ userId: ids.erin }).expect(403);
    const res = await alice.post(`/api/sessions/${s.id}/members`).send({ userId: ids.erin }).expect(201);
    expect(res.body.session.members.map((m) => m.id)).toEqual([ids.alice, ids.bob, ids.erin]);
    const dup = await alice.post(`/api/sessions/${s.id}/members`).send({ userId: ids.erin }).expect(409);
    expect(dup.body.error.code).toBe('CONFLICT');
    await alice.post(`/api/sessions/${s.id}/members`).send({ userId: ids.dave }).expect(403);
    await alice.post(`/api/sessions/${s.id}/members`).send({ userId: 'x' }).expect(400);
  });

  test('members can leave, the host can remove them, but the host stays', async () => {
    const s = await start(alice, [ids.bob, ids.erin]);
    await bob.delete(`/api/sessions/${s.id}/members/${ids.erin}`).send({}).expect(403);
    await bob.delete(`/api/sessions/${s.id}/members/${ids.bob}`).send({}).expect(204);
    await bob.get(`/api/sessions/${s.id}`).expect(404);
    await alice.delete(`/api/sessions/${s.id}/members/${ids.erin}`).send({}).expect(204);
    await alice.delete(`/api/sessions/${s.id}/members/${ids.erin}`).send({}).expect(404);
    const res = await alice.delete(`/api/sessions/${s.id}/members/${ids.alice}`).send({}).expect(409);
    expect(res.body.error.code).toBe('HOST_STAYS');
  });
});

describe('ending the meal', () => {
  test('ordering closes, everyone gives an overall score, the host saves an entry', async () => {
    const s = await start();
    const goose = await addDish(alice, s.id, 'Roast goose rice');
    const greens = await addDish(bob, s.id, 'Choi sum');
    await rate(alice, s.id, goose.id, 5, 'Crispy').expect(200);
    await rate(bob, s.id, goose.id, 4).expect(200);
    await rate(bob, s.id, greens.id, 2).expect(200);

    await bob.post(`/api/sessions/${s.id}/finish`).send({}).expect(403);
    const finished = await alice.post(`/api/sessions/${s.id}/finish`).send({}).expect(200);
    expect(finished.body.session.status).toBe('rating');
    // No more dishes or dish scores once ordering has ended
    expect((await alice.post(`/api/sessions/${s.id}/dishes`).send({ name: 'Late' }).expect(409)).body.error.code).toBe('SESSION_STATE');
    await rate(alice, s.id, goose.id, 1).expect(409);
    await alice.post(`/api/sessions/${s.id}/finish`).send({}).expect(409);
    await alice.post(`/api/sessions/${s.id}/members`).send({ userId: ids.erin }).expect(409);

    await alice.put(`/api/sessions/${s.id}/overall`).send({ rating: 5 }).expect(200);
    const rated = await bob.put(`/api/sessions/${s.id}/overall`).send({ rating: 3 }).expect(200);
    expect(rated.body.session.members.map((m) => m.overallRating)).toEqual([5, 3]);
    await bob.put(`/api/sessions/${s.id}/overall`).send({ rating: 9 }).expect(400);

    await bob.post(`/api/sessions/${s.id}/close`).send({}).expect(403);
    const closed = await alice.post(`/api/sessions/${s.id}/close`).send({}).expect(201);
    expect(closed.body.session).toMatchObject({ status: 'closed', entryId: closed.body.entryId });

    const { body: { entry } } = await alice.get(`/api/entries/${closed.body.entryId}`).expect(200);
    expect(entry.title).toBe('Dinner at Hung Hom Cooked Food Centre');
    expect(entry.authors.map((a) => [a.username, a.rating])).toEqual([['alice', 5], ['bob', 3]]);
    // The text names the dishes but never anyone's scores
    expect(entry.body).toBe('Dining session with Alice, Bob.\n\nDishes: Roast goose rice · Choi sum');
    expect(entry.dishes.map((d) => d.name)).toEqual(['Roast goose rice', 'Choi sum']);
    expect(entry.dishes[0].ratings).toEqual([
      { userId: ids.alice, displayName: 'Alice', ratingVisible: true, rating: 5, note: 'Crispy' },
      { userId: ids.bob, displayName: 'Bob', ratingVisible: true, rating: 4, note: '' },
    ]);

    // Saved sessions are read-only
    await alice.post(`/api/sessions/${s.id}/close`).send({}).expect(409);
    await alice.put(`/api/sessions/${s.id}/overall`).send({ rating: 1 }).expect(409);
    await bob.delete(`/api/sessions/${s.id}/members/${ids.bob}`).send({}).expect(409);
  });

  test("the saved entry shows dish scores only from the viewer's friends", async () => {
    const s = await start();
    const dish = await addDish(alice, s.id, 'Roast goose rice');
    await rate(alice, s.id, dish.id, 5, 'Secret note').expect(200);
    await rate(bob, s.id, dish.id, 4).expect(200);
    await alice.put(`/api/sessions/${s.id}/overall`).send({ rating: 5 }).expect(200);
    await alice.post(`/api/sessions/${s.id}/close`).send({ title: 'Team lunch' }).expect(201);

    const dave = await loginAs('dave');   // bob's friend, not alice's
    const { body } = await dave.get(`/api/places/${placeId}/entries`).expect(200);
    const entry = body.entries.find((e) => e.title === 'Team lunch');
    expect(entry.dishes[0].ratings).toEqual([
      { userId: ids.alice, displayName: 'Alice', ratingVisible: false, rating: null, note: null },
      { userId: ids.bob, displayName: 'Bob', ratingVisible: true, rating: 4, note: '' },
    ]);
    expect(JSON.stringify(body)).not.toContain('Secret note');
    // Members who gave no overall score are authors without a rating
    expect(entry.authors.find((a) => a.username === 'bob').rating).toBeNull();
  });

  test('can be saved straight from ordering, and validates the title', async () => {
    const s = await start();
    await alice.post(`/api/sessions/${s.id}/close`).send({ title: '' }).expect(400);
    const res = await alice.post(`/api/sessions/${s.id}/close`).send({ title: 'Quick bite' }).expect(201);
    const { body } = await alice.get(`/api/entries/${res.body.entryId}`).expect(200);
    expect(body.entry).toMatchObject({ title: 'Quick bite', body: 'Dining session with Alice, Bob.', dishes: [] });
  });

  test('regular entries have no dishes', async () => {
    const res = await alice.post(`/api/places/${placeId}/entries`)
      .send({ title: 'Plain', visitDate: '2026-01-01', body: 'Just text' }).expect(201);
    expect(res.body.entry.dishes).toEqual([]);
  });
});

describe('my sessions', () => {
  test('lists the sessions I am in until they are saved', async () => {
    const s = await start();
    const { body } = await bob.get('/api/me/sessions').expect(200);
    expect(body.sessions).toEqual([expect.objectContaining({
      id: s.id, status: 'open', hostId: ids.alice, hostName: 'Alice', placeId, placeName: 'Hung Hom Cooked Food Centre', mapId,
    })]);
    const erin = await loginAs('erin');
    expect((await erin.get('/api/me/sessions').expect(200)).body.sessions).toEqual([]);
    await query("UPDATE maps SET visibility = 'private' WHERE id = $1", [mapId]);
    expect((await bob.get('/api/me/sessions')).body.sessions).toEqual([]);
    expect((await alice.get('/api/me/sessions')).body.sessions).toHaveLength(1);
    await alice.post(`/api/sessions/${s.id}/close`).send({}).expect(201);
    expect((await alice.get('/api/me/sessions')).body.sessions).toEqual([]);
    await request(app).get('/api/me/sessions').expect(401);
  });
});

describe('realtime', () => {
  afterEach(() => { env.ablyApiKey = ''; jest.restoreAllMocks(); require('../src/services/realtime').forgetServerToken(); });

  test('is reported as off without an Ably key, and nothing is published', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    expect((await alice.get('/api/me/realtime').expect(200)).body).toEqual({ enabled: false });
    const s = await start();
    await addDish(alice, s.id, 'Tea');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('gives a subscribe-only token for my channel and a session I am in', async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const s = await start();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ token: 'tok', expires: 123 }) });
    const res = await bob.get(`/api/me/realtime?sessionId=${s.id}`).expect(200);
    expect(res.body).toEqual({
      enabled: true, token: 'tok', expires: 123, channels: [`pinty:user:${ids.bob}`, `pinty:session:${s.id}`],
    });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://rest.ably.io/keys/appId.keyId/requestToken');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('appId.keyId:secret').toString('base64')}`);
    const sent = JSON.parse(init.body);
    expect(JSON.parse(sent.capability)).toEqual({
      [`pinty:user:${ids.bob}`]: ['subscribe'], [`pinty:session:${s.id}`]: ['subscribe'],
    });
    expect(sent.clientId).toBe(String(ids.bob));

    const dave = await loginAs('dave');
    await dave.get(`/api/me/realtime?sessionId=${s.id}`).expect(404);
    await bob.get('/api/me/realtime?sessionId=abc').expect(404);
    expect((await bob.get('/api/me/realtime').expect(200)).body.channels).toEqual([`pinty:user:${ids.bob}`]);
  });

  test('a failed token request falls back to polling and logs why', async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: { message: 'No application found' } }) });
    expect((await bob.get('/api/me/realtime').expect(200)).body).toEqual({ enabled: false });
    expect(warn.mock.calls[0][1]).toMatch(/404.*app id in ABLY_API_KEY was not found.*\[key appId\.keyId\] Ably says: No application found/);
    global.fetch.mockResolvedValue({ ok: false, status: 401, json: async () => { throw new Error('not json'); } });
    await bob.get('/api/me/realtime').expect(200);
    expect(warn.mock.calls[1][1]).toMatch(/401.*secret after the colon/);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret:');
  });

  test.each(['appId.keyId', 'secretonly', 'appId:secret', 'a.b:c d'])('a malformed key %p counts as no key', async (key) => {
    env.ablyApiKey = key;
    const fetchSpy = jest.spyOn(global, 'fetch');
    expect((await bob.get('/api/me/realtime').expect(200)).body).toEqual({ enabled: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // Ably mock: token requests succeed; channel publishes answer with `publish`
  const ablyMock = (publish = { ok: true, json: async () => ({}) }) => jest.spyOn(global, 'fetch').mockImplementation(async (url) => (
    url.includes('/requestToken') ? { ok: true, json: async () => ({ token: 'server-token', expires: Date.now() + 3_600_000 }) } : publish));
  const publishCalls = (spy) => spy.mock.calls.filter(([url]) => url.includes('/channels/'));
  const tokenCalls = (spy) => spy.mock.calls.filter(([url]) => url.includes('/requestToken'));

  test('every change is announced to the session, and invites to the invitee', async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const fetchSpy = ablyMock();
    const channelsCalled = () => publishCalls(fetchSpy).map(([url]) => decodeURIComponent(url.split('/channels/')[1].split('/')[0]));
    const s = await start();
    expect(channelsCalled()).toEqual(expect.arrayContaining([`pinty:session:${s.id}`, `pinty:user:${ids.bob}`]));
    fetchSpy.mockClear();
    await addDish(bob, s.id, 'Tea');
    expect(channelsCalled()).toEqual([`pinty:session:${s.id}`]);
    const [, init] = publishCalls(fetchSpy)[0];
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ name: 'update', data: JSON.stringify({ sessionId: s.id }) });
    // Published with the server's own token, not the bare key
    expect(init.headers.Authorization).toBe(`Bearer ${Buffer.from('server-token').toString('base64')}`);
  });

  test('the server publishes as an identified client, reusing its token', async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const fetchSpy = ablyMock();
    const s = await start();
    await addDish(alice, s.id, 'Tea');
    await addDish(alice, s.id, 'Rice');
    expect(tokenCalls(fetchSpy)).toHaveLength(1);   // one token for all publishes
    const sent = JSON.parse(tokenCalls(fetchSpy)[0][1].body);
    expect(sent.clientId).toBe('pinty-server');
    expect(JSON.parse(sent.capability)).toEqual({ 'pinty:*': ['publish'] });
    expect(tokenCalls(fetchSpy)[0][1].headers.Authorization).toBe(`Basic ${Buffer.from('appId.keyId:secret').toString('base64')}`);
  });

  test("a failed publish never fails the user's change", async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('network down'));
    const s = await start();
    await addDish(alice, s.id, 'Tea');
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Realtime publish to pinty:session:\d+ failed:$/), 'network down');
    // A network failure is retried once per channel (token request included)
    expect(warn.mock.calls.filter(([m]) => m.startsWith(`Realtime publish to pinty:session:${s.id}`))).toHaveLength(4);
  });

  test("an error answer from Ably is logged with Ably's message; 401 gets a fresh token, 5xx a retry, 4xx nothing", async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let fetchSpy = ablyMock({ ok: false, status: 401, json: async () => ({ error: { message: 'Token expired' } }) });
    const s = await start(alice, []);
    expect(warn).toHaveBeenCalledWith(`Realtime publish to pinty:session:${s.id} failed (401): Token expired`);
    expect(publishCalls(fetchSpy)).toHaveLength(2);   // retried once…
    expect(tokenCalls(fetchSpy)).toHaveLength(2);     // …with a fresh token
    fetchSpy.mockRestore();
    fetchSpy = ablyMock({ ok: false, status: 503, json: async () => ({}) });
    await addDish(alice, s.id, 'Tea');
    expect(publishCalls(fetchSpy)).toHaveLength(2);   // retried once
    fetchSpy.mockRestore();
    fetchSpy = ablyMock({ ok: false, status: 400, json: async () => ({ error: { message: 'Bad channel' } }) });
    await addDish(alice, s.id, 'Rice');
    expect(publishCalls(fetchSpy)).toHaveLength(1);   // not retried
  });
});

// The key as read from the environment: only the appId.keyId:secret part counts
describe('ABLY_API_KEY parsing', () => {
  const load = (value) => {
    jest.resetModules();
    const saved = process.env.ABLY_API_KEY;
    process.env.ABLY_API_KEY = value;
    const fresh = require('../src/config/env');    
    process.env.ABLY_API_KEY = saved;
    return { key: fresh.ablyApiKey, extra: fresh.ablyApiKeyHadExtra };
  };
  test.each([
    ['FtS8vw.c9qD2w:AbC-def_123+/=', 'FtS8vw.c9qD2w:AbC-def_123+/=', false],
    ['  FtS8vw.c9qD2w:secret\n', 'FtS8vw.c9qD2w:secret', true],
    ['​FtS8vw.c9qD2w:secret​', 'FtS8vw.c9qD2w:secret', true],
    ['"FtS8vw.c9qD2w:secret"', 'FtS8vw.c9qD2w:secret', true],
    ['ABLY_API_KEY=FtS8vw.c9qD2w:secret', 'FtS8vw.c9qD2w:secret', true],
    ['FtS8vw.c9qD2w', '', true],
    ['', '', false],
  ])('%j → %j', (value, key, extra) => {
    expect(load(value)).toEqual({ key, extra });
  });
});
