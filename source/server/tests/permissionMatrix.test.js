// Every protected endpoint × every kind of user, checked against the permission matrix in README.md.
// Each row runs on a freshly reset database, so destructive rows cannot affect each other.
const {
  pool, resetDb, createUsers, befriend, createMap, addMember, createPlace, createEntry, loginAs,
} = require('./helpers');

// owner = alice, editor = bob, viewer = carol, stranger = dave; erin is an editor on alice's private map
const ACTORS = { owner: 'alice', editor: 'bob', viewer: 'carol', stranger: 'dave', privateMember: 'erin' };

async function fixture() {
  await resetDb();
  const ids = await createUsers('alice', 'bob', 'carol', 'dave', 'erin', 'frank');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  await befriend(ids.alice, ids.frank);
  const shared = await createMap(ids.alice, { title: 'Shared', visibility: 'shared' });
  await addMember(shared, ids.bob, 'editor');
  await addMember(shared, ids.carol, 'viewer');
  const priv = await createMap(ids.alice, { title: 'Private', visibility: 'private' });
  await addMember(priv, ids.erin, 'editor');
  const alicePlace = await createPlace(shared, ids.alice, 'Alice place');
  const bobPlace = await createPlace(shared, ids.bob, 'Bob place');
  const privPlace = await createPlace(priv, ids.alice, 'Private place');
  const aliceEntry = await createEntry(alicePlace, ids.alice);
  const bobEntry = await createEntry(alicePlace, ids.bob);
  const privEntry = await createEntry(privPlace, ids.alice);
  return { ids, shared, priv, alicePlace, bobPlace, privPlace, aliceEntry, bobEntry, privEntry };
}

const newPlace = { name: 'New', category: 'food', lng: 114.18, lat: 22.3 };
const newEntry = { visitDate: '2026-01-01', title: 'T', body: 'B' };

// [description, method, path(fx), body(fx), headers, { actor: expectedStatus }]
const MATRIX = [
  ['view map', 'get', (f) => `/api/maps/${f.shared}`, null, {}, { owner: 200, editor: 200, viewer: 200, stranger: 404 }],
  ['change map settings', 'patch', (f) => `/api/maps/${f.shared}`, { title: 'X' }, {}, { owner: 200, editor: 403, viewer: 403, stranger: 404 }],
  ['delete map', 'delete', (f) => `/api/maps/${f.shared}`, {}, {}, { owner: 204, editor: 403, viewer: 403, stranger: 404 }],
  ['list members', 'get', (f) => `/api/maps/${f.shared}/members`, null, {}, { owner: 200, editor: 200, viewer: 200, stranger: 404 }],
  ['invite a member', 'post', (f) => `/api/maps/${f.shared}/members`, (f) => ({ userId: f.ids.frank, role: 'viewer' }), {}, { owner: 201, editor: 403, viewer: 403, stranger: 404 }],
  ['change a role', 'patch', (f) => `/api/maps/${f.shared}/members/${f.ids.carol}`, { role: 'editor' }, {}, { owner: 200, editor: 403, viewer: 403, stranger: 404 }],
  ['remove the viewer', 'delete', (f) => `/api/maps/${f.shared}/members/${f.ids.carol}`, {}, {}, { owner: 204, editor: 403, viewer: 204, stranger: 404 }],
  ['list places', 'get', (f) => `/api/maps/${f.shared}/places`, null, {}, { owner: 200, editor: 200, viewer: 200, stranger: 404 }],
  ['add a place', 'post', (f) => `/api/maps/${f.shared}/places`, newPlace, {}, { owner: 201, editor: 201, viewer: 403, stranger: 404 }],
  ['view a place', 'get', (f) => `/api/places/${f.alicePlace}`, null, {}, { owner: 200, editor: 200, viewer: 200, stranger: 404 }],
  ['edit a place', 'patch', (f) => `/api/places/${f.alicePlace}`, { name: 'Renamed' }, {}, { owner: 200, editor: 200, viewer: 403, stranger: 404 }],
  ["delete the owner's place", 'delete', (f) => `/api/places/${f.alicePlace}`, {}, {}, { owner: 204, editor: 403, viewer: 403, stranger: 404 }],
  ["delete the editor's place", 'delete', (f) => `/api/places/${f.bobPlace}`, {}, {}, { owner: 204, editor: 204, viewer: 403, stranger: 404 }],
  ['list entries', 'get', (f) => `/api/places/${f.alicePlace}/entries`, null, {}, { owner: 200, editor: 200, viewer: 200, stranger: 404 }],
  ['write an entry', 'post', (f) => `/api/places/${f.alicePlace}/entries`, newEntry, {}, { owner: 201, editor: 201, viewer: 403, stranger: 404 }],
  ['read an entry', 'get', (f) => `/api/entries/${f.aliceEntry}`, null, {}, { owner: 200, editor: 200, viewer: 200, stranger: 404 }],
  ["edit alice's entry (alice is the only author)", 'patch', (f) => `/api/entries/${f.aliceEntry}`, { body: 'Edit' }, { 'If-Match': '"v1"' }, { owner: 200, editor: 403, viewer: 403, stranger: 404 }],
  ["delete the owner's entry", 'delete', (f) => `/api/entries/${f.aliceEntry}`, {}, {}, { owner: 204, editor: 403, viewer: 403, stranger: 404 }],
  ["delete the editor's entry", 'delete', (f) => `/api/entries/${f.bobEntry}`, {}, {}, { owner: 204, editor: 204, viewer: 403, stranger: 404 }],
  ["invite bob to alice's entry", 'post', (f) => `/api/entries/${f.aliceEntry}/authors`, (f) => ({ userId: f.ids.bob }), {}, { owner: 201, editor: 403, viewer: 403, stranger: 404 }],
  ["rate alice's entry", 'put', (f) => `/api/entries/${f.aliceEntry}/authors/me/rating`, { rating: 4 }, {}, { owner: 200, editor: 403, viewer: 403, stranger: 404 }],
  // While a map is private, only the owner can reach it, even members
  ['view a private map', 'get', (f) => `/api/maps/${f.priv}`, null, {}, { owner: 200, privateMember: 404 }],
  ['list places on a private map', 'get', (f) => `/api/maps/${f.priv}/places`, null, {}, { owner: 200, privateMember: 404 }],
  ['add a place to a private map', 'post', (f) => `/api/maps/${f.priv}/places`, newPlace, {}, { owner: 201, privateMember: 404 }],
  ['view a place on a private map', 'get', (f) => `/api/places/${f.privPlace}`, null, {}, { owner: 200, privateMember: 404 }],
  ['read an entry on a private map', 'get', (f) => `/api/entries/${f.privEntry}`, null, {}, { owner: 200, privateMember: 404 }],
];

const cases = MATRIX.flatMap(([what, method, path, body, headers, expected]) => Object.entries(expected)
  .map(([actor, status]) => [actor, what, status, method, path, body, headers]));

afterAll(() => pool.end());

describe.each(cases)('%s: %s → %i', (actor, what, status, method, path, body, headers) => {
  test('returns the expected status', async () => {
    const fx = await fixture();
    const agent = await loginAs(ACTORS[actor]);
    let req = agent[method](path(fx)).set(headers);
    if (body) req = req.send(typeof body === 'function' ? body(fx) : body);
    else if (method !== 'get') req = req.send({});
    const res = await req;
    expect({ status: res.status, body: res.body }).toEqual(expect.objectContaining({ status }));
    // Errors follow the documented shape: a machine-readable code and a human message
    if (status === 404) expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', message: expect.stringMatching(/\w/) });
    if (status === 403) expect(res.body.error).toMatchObject({ code: expect.stringMatching(/^[A-Z_]+$/), message: expect.stringMatching(/\w/) });
  });
});

describe('logged-out requests', () => {
  test.each([
    ['get', '/api/maps'], ['post', '/api/maps'], ['get', '/api/maps/1'], ['get', '/api/maps/1/places'],
    ['get', '/api/places/1'], ['get', '/api/entries/1'], ['get', '/api/friends'], ['post', '/api/auth/logout'],
  ])('%s %s → 401', async (method, path) => {
    const { request, app } = require('./helpers');
    const res = await request(app)[method](path).set('Content-Type', 'application/json').expect(401);
    expect(res.body.error).toEqual({ code: 'UNAUTHENTICATED', message: 'Please log in' });
  });
});
