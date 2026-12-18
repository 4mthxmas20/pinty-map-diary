// Play mode: diaries with chosen visibility, hand drawings, and shared boards
// drawn on together that become a shared diary.
const {
  pool, request, app, resetDb, createUsers, befriend, createMap, addMember, createPlace, loginAs,
} = require('./helpers');
const { query } = require('../src/config/db');
const env = require('../src/config/env');

let ids;
let mapId;
let placeId;
const agents = {};

// A tiny valid drawing: one red stroke and one eraser stroke
const DRAWING = [
  { c: '#E1306C', w: 40, p: [[100, 100], [200, 250], [300, 400]] },
  { c: '#000000', w: 120, e: true, p: [[150, 150]] },
];

beforeEach(async () => {
  await resetDb();
  env.ablyApiKey = '';
  // alice owns the map; bob (editor) and carol (viewer) are her friends;
  // dave (editor) is bob's friend only; erin (viewer) is nobody's friend
  ids = await createUsers('alice', 'bob', 'carol', 'dave', 'erin', 'eve');
  await befriend(ids.alice, ids.bob);
  await befriend(ids.alice, ids.carol);
  await befriend(ids.bob, ids.dave);
  mapId = await createMap(ids.alice);
  await addMember(mapId, ids.bob, 'editor');
  await addMember(mapId, ids.carol, 'viewer');
  await addMember(mapId, ids.dave, 'editor');
  await addMember(mapId, ids.erin, 'viewer');
  placeId = await createPlace(mapId, ids.alice, 'Hung Hom Promenade');
  for (const name of ['alice', 'bob', 'carol', 'dave', 'erin']) agents[name] = await loginAs(name);
});
afterAll(() => pool.end());

const write = (who, body, status = 201) => agents[who].post(`/api/places/${placeId}/diaries`).send(body).expect(status);
const titlesFor = async (who) => (await agents[who].get(`/api/places/${placeId}/diaries`).expect(200)).body.diaries.map((d) => d.title).sort();

describe('writing a diary', () => {
  test('text and a drawing, returned as written', async () => {
    const { body } = await write('bob', { title: 'Sunset walk', body: 'Windy but lovely.', drawing: DRAWING, visibility: 'map' });
    expect(body.diary).toMatchObject({
      title: 'Sunset walk', body: 'Windy but lovely.', visibility: 'map', isMine: true, board: null,
      author: { id: ids.bob, username: 'bob', displayName: 'Bob' },
    });
    expect(body.diary.drawing).toEqual([
      { c: '#e1306c', w: 40, e: false, p: [[100, 100], [200, 250], [300, 400]] },
      { c: '#000000', w: 120, e: true, p: [[150, 150]] },
    ]);
  });

  test('drawing only, or text only, defaults to friends', async () => {
    expect((await write('bob', { drawing: DRAWING })).body.diary).toMatchObject({ title: '', body: '', visibility: 'friends' });
    expect((await write('bob', { body: 'Just words' })).body.diary.drawing).toBeNull();
  });

  test('needs text or a drawing', async () => {
    const res = await write('bob', { title: 'Empty' }, 400);
    expect(res.body.error.details[0].field).toBe('body');
    await write('bob', { body: '   ', drawing: [] }, 400);
  });

  test.each([
    ['a bad colour', [{ c: 'red', w: 4, p: [[1, 1]] }]],
    ['a coordinate out of range', [{ c: '#000000', w: 4, p: [[10001, 1]] }]],
    ['a fractional coordinate', [{ c: '#000000', w: 4, p: [[1.5, 1]] }]],
    ['no points', [{ c: '#000000', w: 4, p: [] }]],
    ['a zero width', [{ c: '#000000', w: 0, p: [[1, 1]] }]],
    ['an unknown key', [{ c: '#000000', w: 4, p: [[1, 1]], x: 1 }]],
    ['a non-boolean eraser', [{ c: '#000000', w: 4, e: 'yes', p: [[1, 1]] }]],
    ['too many points in a stroke', [{ c: '#000000', w: 4, p: Array(2001).fill([1, 1]) }]],
    ['too many strokes', Array(1501).fill({ c: '#000000', w: 4, p: [[1, 1]] })],
    ['not a list', { c: '#000000' }],
  ])('rejects a drawing with %s', async (_label, drawing) => {
    const res = await write('bob', { body: 'x', drawing }, 400);
    expect(res.body.error.details[0].field).toBe('drawing');
  });

  test('rejects bad visibility, long titles and long text', async () => {
    await write('bob', { body: 'x', visibility: 'public' }, 400);
    await write('bob', { body: 'x', title: 'x'.repeat(101) }, 400);
    await write('bob', { body: 'x'.repeat(10001) }, 400);
  });

  test('a large drawing fits (bodies up to 1 MB on diary routes)', async () => {
    const big = Array(30).fill(null).map(() => ({ c: '#962fbf', w: 30, p: Array(1900).fill(null).map((_, i) => [i, 9999 - i]) }));
    expect(JSON.stringify({ drawing: big }).length).toBeGreaterThan(400 * 1024);
    await write('bob', { drawing: big });
    // Other routes keep the 100 kB limit
    await agents.alice.post('/api/maps').send({ title: 'M', description: 'x'.repeat(110 * 1024) }).expect(413);
  });

  test('needs an editor; viewers and outsiders cannot write', async () => {
    await write('carol', { body: 'x' }, 403);
    const eve = await loginAs('eve');
    await eve.post(`/api/places/${placeId}/diaries`).send({ body: 'x' }).expect(404);
    await request(app).post(`/api/places/${placeId}/diaries`).send({ body: 'x' }).expect(401);
  });
});

describe('who can read a diary', () => {
  beforeEach(async () => {
    await write('bob', { title: 'private', body: 'x', visibility: 'private' });
    await write('bob', { title: 'friends', body: 'x', visibility: 'friends' });
    await write('bob', { title: 'map', body: 'x', visibility: 'map' });
  });

  test.each([
    ['bob (the author)', 'bob', ['friends', 'map', 'private']],
    ["alice (bob's friend)", 'alice', ['friends', 'map']],
    ["dave (bob's friend)", 'dave', ['friends', 'map']],
    ["carol (a viewer, not bob's friend)", 'carol', ['map']],
    ['erin (nobody\'s friend)', 'erin', ['map']],
  ])('%s sees the right diaries', async (_label, who, expected) => {
    expect(await titlesFor(who)).toEqual(expected);
  });

  test('the map shows how many diaries each viewer may read', async () => {
    const count = async (who) => (await agents[who].get(`/api/maps/${mapId}/places`).expect(200)).body.features[0].properties.diaryCount;
    expect(await count('bob')).toBe(3);
    expect(await count('alice')).toBe(2);
    expect(await count('erin')).toBe(1);
  });

  test("a diary you may not read is not found", async () => {
    const { rows } = await query("SELECT id FROM diaries WHERE title = 'private'");
    await agents.alice.get(`/api/diaries/${rows[0].id}`).expect(404);
    await agents.alice.patch(`/api/diaries/${rows[0].id}`).send({ title: 'x' }).expect(404);
    await agents.bob.get(`/api/diaries/${rows[0].id}`).expect(200);
    await agents.bob.get('/api/diaries/99999').expect(404);
  });

  test('a private map hides its diaries from members', async () => {
    await query("UPDATE maps SET visibility = 'private' WHERE id = $1", [mapId]);
    await agents.bob.get(`/api/places/${placeId}/diaries`).expect(404);
  });
});

describe('editing and deleting', () => {
  test('only the author edits; visibility, text and drawing can change', async () => {
    const { body: { diary } } = await write('bob', { body: 'first', visibility: 'private' });
    await agents.alice.patch(`/api/diaries/${diary.id}`).send({ body: 'hack' }).expect(404);   // cannot even see it
    await agents.bob.patch(`/api/diaries/${diary.id}`).send({ visibility: 'map' }).expect(200);
    await agents.alice.patch(`/api/diaries/${diary.id}`).send({ body: 'hack' }).expect(403);   // can see, not author
    const { body } = await agents.bob.patch(`/api/diaries/${diary.id}`).send({ body: 'second', drawing: DRAWING }).expect(200);
    expect(body.diary).toMatchObject({ body: 'second', visibility: 'map' });
    expect(body.diary.drawing).toHaveLength(2);
    await agents.bob.patch(`/api/diaries/${diary.id}`).send({ body: '', drawing: null }).expect(400);   // would be empty
    const cleared = await agents.bob.patch(`/api/diaries/${diary.id}`).send({ drawing: null }).expect(200);
    expect(cleared.body.diary.drawing).toBeNull();
  });

  test('the author or the map owner can delete', async () => {
    const a = (await write('bob', { body: 'a', visibility: 'map' })).body.diary;
    const b = (await write('bob', { body: 'b', visibility: 'private' })).body.diary;
    await agents.dave.delete(`/api/diaries/${a.id}`).send({}).expect(403);
    await agents.alice.delete(`/api/diaries/${b.id}`).send({}).expect(204);   // owner moderates, even private ones
    await agents.bob.delete(`/api/diaries/${a.id}`).send({}).expect(204);
    expect(await titlesFor('bob')).toEqual([]);
  });
});

describe('shared boards', () => {
  const stroke = { c: '#962FBF', w: 24, p: [[10, 10], [20, 30]] };
  const start = async (who = 'alice', memberIds = [ids.bob]) => (await agents[who].post(`/api/places/${placeId}/boards`)
    .send({ memberIds }).expect(201)).body.board;

  test('friends draw together; strokes come back in order, and since an id', async () => {
    const board = await start();
    expect(board).toMatchObject({ status: 'open', hostId: ids.alice, diaryId: null, place: { id: placeId, mapId }, strokes: [] });
    expect(board.members.map((m) => m.id)).toEqual([ids.alice, ids.bob]);
    const s1 = (await agents.alice.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(201)).body.id;
    const s2 = (await agents.bob.post(`/api/boards/${board.id}/strokes`).send({ stroke: { ...stroke, e: true } }).expect(201)).body.id;
    const all = (await agents.bob.get(`/api/boards/${board.id}`).expect(200)).body.board.strokes;
    expect(all).toEqual([
      { id: s1, userId: ids.alice, stroke: { c: '#962fbf', w: 24, e: false, p: [[10, 10], [20, 30]] } },
      { id: s2, userId: ids.bob, stroke: { c: '#962fbf', w: 24, e: true, p: [[10, 10], [20, 30]] } },
    ]);
    const since = (await agents.alice.get(`/api/boards/${board.id}/strokes?after=${s1}`).expect(200)).body.strokes;
    expect(since.map((s) => s.id)).toEqual([s2]);
  });

  test('invites follow the friends-and-editors rule', async () => {
    await agents.alice.post(`/api/places/${placeId}/boards`).send({ memberIds: [ids.carol] }).expect(403);   // viewer
    await agents.alice.post(`/api/places/${placeId}/boards`).send({ memberIds: [ids.dave] }).expect(403);    // not a friend
    await agents.carol.post(`/api/places/${placeId}/boards`).send({}).expect(403);                            // viewers cannot start
    const board = await start('bob', []);
    await agents.bob.post(`/api/boards/${board.id}/members`).send({ userId: ids.dave }).expect(201);
    await agents.dave.get(`/api/boards/${board.id}`).expect(200);
    await agents.dave.post(`/api/boards/${board.id}/members`).send({ userId: ids.alice }).expect(403);       // only the host
  });

  test('non-members get 404; members can leave but the host stays', async () => {
    const board = await start();
    await agents.dave.get(`/api/boards/${board.id}`).expect(404);
    await agents.dave.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(404);
    await agents.alice.delete(`/api/boards/${board.id}/members/${ids.alice}`).send({}).expect(409);
    await agents.bob.delete(`/api/boards/${board.id}/members/${ids.bob}`).send({}).expect(204);
    await agents.bob.get(`/api/boards/${board.id}`).expect(404);
  });

  test('undo: your own strokes; the host can remove any', async () => {
    const board = await start();
    const mine = (await agents.alice.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(201)).body.id;
    const bobs = (await agents.bob.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(201)).body.id;
    await agents.bob.delete(`/api/boards/${board.id}/strokes/${mine}`).send({}).expect(403);
    await agents.bob.delete(`/api/boards/${board.id}/strokes/${bobs}`).send({}).expect(204);
    await agents.alice.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(201);
    await agents.alice.delete(`/api/boards/${board.id}/strokes/${mine}`).send({}).expect(204);
    await agents.alice.delete(`/api/boards/${board.id}/strokes/${mine}`).send({}).expect(404);
  });

  test('validates strokes', async () => {
    const board = await start();
    for (const bad of [{ ...stroke, c: 'pink' }, { ...stroke, p: [] }, { ...stroke, w: 401 }, null, 'x']) {
      await agents.alice.post(`/api/boards/${board.id}/strokes`).send({ stroke: bad }).expect(400);
    }
    await agents.alice.get(`/api/boards/${board.id}/strokes?after=-1`).expect(400);
  });

  test('the host saves the board as a shared diary, then it is read-only', async () => {
    const board = await start();
    await agents.bob.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(201);
    await agents.bob.post(`/api/boards/${board.id}/close`).send({}).expect(403);
    const res = await agents.alice.post(`/api/boards/${board.id}/close`).send({ body: 'We drew the harbour', visibility: 'friends' }).expect(201);
    expect(res.body.board).toMatchObject({ status: 'closed', diaryId: res.body.diaryId });
    const { body: { diary } } = await agents.bob.get(`/api/diaries/${res.body.diaryId}`).expect(200);
    expect(diary).toMatchObject({ title: 'Drawn together at Hung Hom Promenade', body: 'We drew the harbour', drawing: null, isMine: false });
    expect(diary.board.members.map((m) => m.id)).toEqual([ids.alice, ids.bob]);
    expect(diary.board.strokes).toEqual([{ c: '#962fbf', w: 24, e: false, p: [[10, 10], [20, 30]] }]);

    await agents.bob.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(409);
    await agents.alice.post(`/api/boards/${board.id}/close`).send({}).expect(409);
    await agents.alice.post(`/api/boards/${board.id}/members`).send({ userId: ids.bob }).expect(409);
  });

  test("a board diary's readers: members, and with 'friends' the friends of any member", async () => {
    const board = await start();
    await agents.alice.post(`/api/boards/${board.id}/close`).send({ title: 'Together', visibility: 'friends' }).expect(201);
    expect(await titlesFor('dave')).toEqual(['Together']);   // bob's friend
    expect(await titlesFor('carol')).toEqual(['Together']);  // alice's friend
    expect(await titlesFor('erin')).toEqual([]);
    const other = await start();
    await agents.alice.post(`/api/boards/${other.id}/close`).send({ title: 'Just us', visibility: 'private' }).expect(201);
    expect(await titlesFor('bob')).toEqual(['Just us', 'Together']);   // members always see it
    expect(await titlesFor('carol')).toEqual(['Together']);
  });

  test('deleting a board diary deletes the board and its strokes', async () => {
    const board = await start();
    await agents.bob.post(`/api/boards/${board.id}/strokes`).send({ stroke }).expect(201);
    const { body } = await agents.alice.post(`/api/boards/${board.id}/close`).send({}).expect(201);
    await agents.alice.delete(`/api/diaries/${body.diaryId}`).send({}).expect(204);
    const { rows } = await query('SELECT COUNT(*)::int AS n FROM board_strokes');
    expect(rows[0].n).toBe(0);
    await agents.alice.get(`/api/boards/${board.id}`).expect(404);
  });

  test('my open boards are listed for the banner', async () => {
    const board = await start();
    const { body } = await agents.bob.get('/api/me/boards').expect(200);
    expect(body.boards).toEqual([expect.objectContaining({ id: board.id, hostId: ids.alice, placeId, placeName: 'Hung Hom Promenade' })]);
    await agents.alice.post(`/api/boards/${board.id}/close`).send({}).expect(201);
    expect((await agents.bob.get('/api/me/boards')).body.boards).toEqual([]);
  });

  test('board members get a token that may publish live strokes', async () => {
    env.ablyApiKey = 'appId.keyId:secret';
    const board = await start();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ token: 't', expires: 1 }) });
    const res = await agents.bob.get(`/api/me/realtime?boardId=${board.id}`).expect(200);
    expect(res.body.channels).toEqual([`pinty:user:${ids.bob}`, `pinty:board:${board.id}`]);
    const capability = JSON.parse(JSON.parse(fetchSpy.mock.calls.at(-1)[1].body).capability);
    expect(capability).toEqual({ [`pinty:user:${ids.bob}`]: ['subscribe'], [`pinty:board:${board.id}`]: ['publish', 'subscribe'] });
    await agents.dave.get(`/api/me/realtime?boardId=${board.id}`).expect(404);
    await agents.dave.get('/api/me/realtime?boardId=x').expect(404);
    fetchSpy.mockRestore();
    env.ablyApiKey = '';
  });
});
