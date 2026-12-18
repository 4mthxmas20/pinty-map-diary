// Removes what tools/video/record.js created (the new place, the demo entries
// and the shared diary), so the deployed app is back to its seed data.
// Usage: BASE_URL=https://… node tools/video/cleanup.js BUILD_DIR
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const BUILD = path.resolve(process.argv[2] || 'video-build');
const read = (f) => (fs.existsSync(path.join(BUILD, f)) ? JSON.parse(fs.readFileSync(path.join(BUILD, f), 'utf8')) : {});
const created = read('created.json');
const shared = read('shared.json');

(async () => {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'Password123!' }),
  });
  if (!login.ok) throw new Error(`login ${login.status}`);
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const api = (p, method = 'GET') => fetch(`${BASE}/api${p}`, { method, headers: { cookie, 'Content-Type': 'application/json' } });
  const list = async (p, key) => { const r = await (await api(p)).json(); return Array.isArray(r) ? r : r[key] || []; };

  // Sessions or boards left open by a run that stopped half-way: save them, then delete the result
  const send = (p, method, body) => fetch(`${BASE}/api${p}`, { method, headers: { cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  for (const sn of await list('/me/sessions', 'sessions')) {
    await send(`/sessions/${sn.id}/finish`, 'POST');
    await send(`/sessions/${sn.id}/overall`, 'PUT', { rating: 5 });
    const r = await send(`/sessions/${sn.id}/close`, 'POST');
    const { entryId } = await r.json().catch(() => ({}));
    console.log('session', sn.id, r.status, entryId ? `entry ${entryId} ${(await api(`/entries/${entryId}`, 'DELETE')).status}` : '');
  }
  for (const bd of await list('/me/boards', 'boards')) {
    const r = await send(`/boards/${bd.id}/close`, 'POST', { visibility: 'friends' });
    const { diaryId } = await r.json().catch(() => ({}));
    console.log('board', bd.id, r.status, diaryId ? `diary ${diaryId} ${(await api(`/diaries/${diaryId}`, 'DELETE')).status}` : '');
  }

  // Also catch leftovers from runs that stopped before writing created.json
  const entries = new Set(created.entries || []);
  for (const e of await list('/places/1/entries', 'entries')) if (e.title === 'Dinner at Hung Hom Cooked Food Centre') entries.add(e.id);
  const diaries = new Set(created.diaries || []);
  for (const d of await list('/places/6/diaries', 'diaries')) if (d.title === 'Harbour walk') diaries.add(d.id);
  const places = new Set(created.place ? [created.place] : []);
  const seen = await (await api('/maps/2/places')).json();
  for (const f of seen.features || []) if (shared.poi && f.properties.name === shared.poi) places.add(f.id);

  for (const id of entries) console.log('entry', id, (await api(`/entries/${id}`, 'DELETE')).status);
  for (const id of diaries) console.log('diary', id, (await api(`/diaries/${id}`, 'DELETE')).status);
  for (const id of places) console.log('place', id, (await api(`/places/${id}`, 'DELETE')).status);
  fs.rmSync(path.join(BUILD, 'created.json'), { force: true });
})().catch((e) => { console.error(e); process.exit(1); });
