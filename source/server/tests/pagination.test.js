// Keyset pagination of a place's entries: pages follow each other with no gaps or
// repeats, in the same order as the full list, and an entry added meanwhile does
// not shift the pages that follow.
const { pool, query, resetDb, createUsers, createMap, createPlace, loginAs } = require('./helpers');

let ids;
let placeId;
beforeEach(async () => {
  await resetDb();
  ids = await createUsers('alice');
  const mapId = await createMap(ids.alice);
  placeId = await createPlace(mapId, ids.alice);
  // 45 entries over 15 days, three per day, so the id breaks ties within a date
  await query(
    `INSERT INTO entries (place_id, created_by, visit_date, title, body)
     SELECT $1, $2, DATE '2026-01-01' + (i / 3), 'Visit ' || i, 'Text'
     FROM generate_series(0, 44) AS i`,
    [placeId, ids.alice],
  );
});
afterAll(() => pool.end());

async function allPages(agent, limit) {
  const pages = [];
  let cursor = null;
  do {
    const url = `/api/places/${placeId}/entries?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`;
    const { body } = await agent.get(url).expect(200);
    pages.push(body.entries);
    cursor = body.nextCursor;
  } while (cursor && pages.length < 50);
  return pages;
}

test('the first page holds 20 entries by default, newest visit first', async () => {
  const alice = await loginAs('alice');
  const { body } = await alice.get(`/api/places/${placeId}/entries`).expect(200);
  expect(body.entries).toHaveLength(20);
  expect(body.nextCursor).toEqual(expect.any(String));
  const keys = body.entries.map((e) => `${e.visitDate}#${String(e.id).padStart(6, '0')}`);
  expect(keys).toEqual([...keys].sort().reverse());
});

test.each([1, 7, 20, 45, 100])('pages of %i cover every entry exactly once, in order', async (limit) => {
  const alice = await loginAs('alice');
  const pages = await allPages(alice, limit);
  const ids_ = pages.flat().map((e) => e.id);
  const { rows } = await query('SELECT id FROM entries WHERE place_id = $1 ORDER BY visit_date DESC, id DESC', [placeId]);
  expect(ids_).toEqual(rows.map((r) => r.id));
  expect(pages).toHaveLength(Math.ceil(45 / limit));
  expect(pages.slice(0, -1).every((p) => p.length === limit)).toBe(true);
});

test('the last page has no cursor', async () => {
  const alice = await loginAs('alice');
  const { body } = await alice.get(`/api/places/${placeId}/entries?limit=45`).expect(200);
  expect(body.entries).toHaveLength(45);
  expect(body.nextCursor).toBeNull();
});

test('a new entry does not shift the next page', async () => {
  const alice = await loginAs('alice');
  const first = (await alice.get(`/api/places/${placeId}/entries?limit=10`).expect(200)).body;
  await alice.post(`/api/places/${placeId}/entries`)
    .send({ visitDate: '2026-02-01', title: 'Newest', body: 'Text' }).expect(201);
  const second = (await alice.get(`/api/places/${placeId}/entries?limit=10&cursor=${first.nextCursor}`).expect(200)).body;
  // no repeat of the last entry of page one, which OFFSET would produce
  expect(second.entries[0].id).not.toBe(first.entries.at(-1).id);
  expect(new Set([...first.entries, ...second.entries].map((e) => e.id)).size).toBe(20);
});

test.each([
  ['limit=0', 'limit'],
  ['limit=101', 'limit'],
  ['limit=abc', 'limit'],
  ['cursor=bm90LWEtY3Vyc29y', 'cursor'],
  ['cursor=%27%3B%20DROP%20TABLE%20entries', 'cursor'],
])('%s is rejected with 400', async (qs, field) => {
  const alice = await loginAs('alice');
  const res = await alice.get(`/api/places/${placeId}/entries?${qs}`).expect(400);
  expect(res.body.error.details[0].field).toBe(field);
});

test('the page query can be answered from the (place, visit date, id) index with no sort', async () => {
  // 45 rows is small enough for a table scan, so rule that out to see the plan
  // the index gives on a busy place
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL enable_seqscan = off');
    const { rows } = await client.query(
      `EXPLAIN (FORMAT JSON) SELECT id FROM entries
       WHERE place_id = $1 AND (visit_date, id) < ('2026-01-10'::date, 999999)
       ORDER BY visit_date DESC, id DESC LIMIT 21`,
      [placeId],
    );
    const plan = JSON.stringify(rows[0]['QUERY PLAN']);
    expect(plan).toContain('entries_place_page_idx');
    expect(plan).not.toContain('"Sort"');
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
