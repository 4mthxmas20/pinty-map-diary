// Performance test: response time per endpoint, server and database time (from the
// Server-Timing header), and throughput under concurrent load.
//
// Usage: BASE_URL=http://localhost:3000 node scripts/perf.js [--runs 50] [--load 1,10,50] [--seconds 20] [--scaling] [--out file.json]
// --scaling also times the map's places for a growing area (how time grows with the number of places).
// Logs in as alice (seed data). It writes one entry, edits it, and deletes it again.
// --load 0 skips the load test (use a light load against production).
const fs = require('fs');
const { performance } = require('perf_hooks');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const RUNS = Number(arg('runs', 50));
const LOADS = String(arg('load', '1,10,50')).split(',').map(Number).filter((n) => n > 0);
const SECONDS = Number(arg('seconds', 20));
const OUT = arg('out', null);
const USER = process.env.PERF_USER || 'alice';
const PASSWORD = process.env.PERF_PASSWORD || 'Password123!';
const NEAR = '114.1797,22.3043';   // PolyU

let cookie = '';

// fetch() adds "Cache-Control: no-cache" to any request that carries
// If-None-Match (the Fetch standard does), which tells the server to ignore the
// ETag. A browser revalidating its own cached copy sends no such header, so
// revalidation is timed with the plain http module instead.
function conditionalGet(path, headers) {
  const url = new URL(`${BASE}/api${path}`);
  const lib = url.protocol === 'https:' ? require('https') : require('http');
  return new Promise((resolve, reject) => {
    lib.get(url, { headers: { cookie, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: { get: (name) => res.headers[name.toLowerCase()] ?? null },
        text: Buffer.concat(chunks).toString(),
      }));
    }).on('error', reject);
  });
}

async function call(method, path, body, headers = {}) {
  if (headers['If-None-Match']) {
    const started = performance.now();
    const raw = await conditionalGet(path, headers);
    return parseResult(raw.status, raw.headers, raw.text, performance.now() - started, raw);
  }
  const started = performance.now();
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return parseResult(res.status, res.headers, text, performance.now() - started, res);
}

function parseResult(status, headers, text, total, res) {
  const timing = {};
  for (const part of (headers.get('server-timing') || '').split(',')) {
    const [name, ...params] = part.trim().split(';');
    const dur = params.find((p) => p.startsWith('dur='));
    const desc = params.find((p) => p.startsWith('desc='));
    if (name && dur) timing[name] = { dur: Number(dur.slice(4)), queries: desc ? parseInt(desc.slice(6), 10) : undefined };
  }
  return { status, total, app: timing.app?.dur, db: timing.db?.dur, queries: timing.db?.queries, bytes: text.length, text, res };
}

const pct = (values, p) => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

function summarise(name, samples) {
  const ok = samples.filter((s) => s.status < 400);
  const col = (k) => ok.map((s) => s[k]).filter((v) => typeof v === 'number');
  return {
    name,
    n: samples.length,
    errors: samples.length - ok.length,
    p50: r1(pct(col('total'), 50)),
    p95: r1(pct(col('total'), 95)),
    p99: r1(pct(col('total'), 99)),
    max: r1(Math.max(...col('total'))),
    app50: r1(pct(col('app'), 50)),
    app95: r1(pct(col('app'), 95)),
    db50: r1(pct(col('db'), 50)),
    db95: r1(pct(col('db'), 95)),
    queries: ok[0]?.queries ?? null,
    kb: r1(mean(col('bytes')) / 1024),
  };
}

async function main() {
  const meta = { base: BASE, user: USER, runs: RUNS, date: new Date().toISOString(), node: process.version };
  // Login (bcrypt); few samples because /api/auth is rate limited
  const logins = [];
  for (let i = 0; i < 3; i += 1) {
    const r = await call('POST', '/auth/login', { username: USER, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login failed: ${r.status} ${r.text}`);
    cookie = r.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    logins.push(r);
  }

  // Find the ids this data set uses
  const maps = JSON.parse((await call('GET', '/maps')).text);
  const mapList = Array.isArray(maps) ? maps : maps.maps;
  const shared = mapList.find((m) => m.title === 'Eating in Hung Hom') || mapList[0];
  const places = JSON.parse((await call('GET', `/maps/${shared.id}/places`)).text);
  meta.placesOnMap = places.features.length;
  const byName = (n) => places.features.find((f) => f.properties.name === n)?.id;
  const busy = byName('Hung Hom Cooked Food Centre');
  const promenade = byName('Hung Hom Promenade');
  const quiet = byName('Corner Roast Coffee');
  const [lng, lat] = NEAR.split(',').map(Number);
  const bbox = [lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01].map((x) => x.toFixed(4)).join(',');

  const reads = [
    ['GET /api/health (no database)', 'GET', '/health'],
    ['GET /api/auth/me (session only)', 'GET', '/auth/me'],
    ['GET /api/maps (home page)', 'GET', '/maps'],
    ['GET /api/friends', 'GET', '/friends'],
    [`GET map places, all ${meta.placesOnMap}, with friends' averages`, 'GET', `/maps/${shared.id}/places`],
    ['GET map places, nearest first (?near)', 'GET', `/maps/${shared.id}/places?near=${NEAR}`],
    ['GET map places in view (?bbox, ~2 km)', 'GET', `/maps/${shared.id}/places?bbox=${bbox}`],
    ['GET place detail (friends + public average)', 'GET', `/places/${busy}`],
    ['GET place entries (busiest place, first 20)', 'GET', `/places/${busy}/entries?limit=20`],
    ['GET place diaries (visibility check)', 'GET', `/places/${promenade}/diaries`],
  ];

  // Revalidation: the browser sends back the ETag it holds; unchanged data comes
  // back as 304 with no body
  const etagOf = async (path) => (await call('GET', path)).res.headers.get('etag');
  const revalidated = [
    ['GET /api/maps, revalidated (304)', '/maps'],
    [`GET map places, all ${meta.placesOnMap}, revalidated (304)`, `/maps/${shared.id}/places`],
  ];
  for (const [name, path] of revalidated) {
    const etag = await etagOf(path);
    if (etag) reads.push([name, 'GET', path, { 'If-None-Match': etag }]);
  }

  const results = [summarise('POST /api/auth/login (bcrypt)', logins)];
  for (const [name, method, path, headers] of reads) {
    await call(method, path, undefined, headers);   // warm-up
    const samples = [];
    for (let i = 0; i < RUNS; i += 1) {
      const r = await call(method, path, undefined, headers);
      // a 304 is the success case here
      samples.push(r.status === 304 ? { ...r, status: 200 } : r);
    }
    results.push(summarise(name, samples));
    process.stdout.write(`  ${name}: p50 ${results.at(-1).p50} ms\n`);
  }

  // Writes: create an entry, edit it with the version check, delete it
  const created = [];
  const edits = [];
  const today = new Date().toISOString().slice(0, 10);
  const first = await call('POST', `/places/${quiet}/entries`, { title: 'Perf test', body: 'Created by scripts/perf.js', visitDate: today, rating: 4 });
  created.push(first);
  const entry = JSON.parse(first.text);
  const entryId = entry.id ?? entry.entry?.id;
  let version = entry.version ?? entry.entry?.version ?? 1;
  for (let i = 0; i < RUNS; i += 1) {
    const r = await call('PATCH', `/entries/${entryId}`, { body: `Edit ${i}` }, { 'If-Match': `"v${version}"` });
    if (r.status === 200) version += 1;
    edits.push(r);
  }
  const conflict = [];
  for (let i = 0; i < Math.min(RUNS, 20); i += 1) {
    conflict.push(await call('PATCH', `/entries/${entryId}`, { body: 'stale' }, { 'If-Match': '"v1"' }));
  }
  const removed = await call('DELETE', `/entries/${entryId}`, {});
  results.push(summarise('POST entry (insert + author rating)', created));
  results.push(summarise('PATCH entry with If-Match (versioned update)', edits));
  const stale = summarise('PATCH entry with a stale version (412)', conflict.map((c) => ({ ...c, status: c.status === 412 ? 200 : 500 })));
  results.push(stale);
  if (removed.status !== 204) console.warn('could not delete the perf entry', entryId, removed.status);

  // Scaling: places within a square of growing size around PolyU
  const scaling = [];
  if (process.argv.includes('--scaling')) {
    for (const km of [0.25, 0.5, 1, 2, 3, 4, 6, 9]) {
      const dLat = km / 111; const dLng = km / 102.7;
      const box = [lng - dLng, lat - dLat, lng + dLng, lat + dLat].map((x) => x.toFixed(5)).join(',');
      const path = `/maps/${shared.id}/places?bbox=${box}`;
      const first = await call('GET', path);
      const count = JSON.parse(first.text).features.length;
      const samples = [];
      for (let i = 0; i < Math.min(RUNS, 20); i += 1) samples.push(await call('GET', path));
      const sm = summarise(`±${km} km`, samples);
      scaling.push({ halfWidthKm: km, places: count, p50: sm.p50, p95: sm.p95, db50: sm.db50, kb: sm.kb });
      process.stdout.write(`  scaling ±${km} km: ${count} places, p50 ${sm.p50} ms\n`);
    }
  }

  // Load: N workers loop over the read mix for SECONDS each
  const load = [];
  const mix = reads.slice(2).filter(([, , , headers]) => !headers);
  for (const workers of LOADS) {
    const samples = [];
    const until = performance.now() + SECONDS * 1000;
    await Promise.all(Array.from({ length: workers }, async (_, w) => {
      let k = w;
      while (performance.now() < until) {
        const [, method, path] = mix[k % mix.length];
        k += 1;
        try { samples.push(await call(method, path)); } catch { samples.push({ status: 599, total: 0 }); }
      }
    }));
    const s = summarise(`${workers} concurrent`, samples);
    load.push({ workers, requests: samples.length, rps: r1(samples.length / SECONDS), ...s });
    process.stdout.write(`  load ${workers}: ${load.at(-1).rps} req/s, p95 ${s.p95} ms, errors ${s.errors}\n`);
  }

  const report = { meta, endpoints: results, scaling, load };
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 1));

  const md = ['| Endpoint | p50 | p95 | p99 | server p50 | DB p50 | queries | KB |', '| --- | --: | --: | --: | --: | --: | --: | --: |',
    ...results.map((r) => `| ${r.name} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.app50 ?? '–'} | ${r.db50 ?? '–'} | ${r.queries ?? '–'} | ${r.kb} |`)];
  if (load.length) {
    md.push('', '| Concurrent clients | Requests | Req/s | p50 | p95 | p99 | Errors |', '| --: | --: | --: | --: | --: | --: | --: |',
      ...load.map((l) => `| ${l.workers} | ${l.requests} | ${l.rps} | ${l.p50} | ${l.p95} | ${l.p99} | ${l.errors} |`));
  }
  if (scaling.length) {
    md.push('', '| Area (± km) | Places | p50 | p95 | DB p50 | KB |', '| --: | --: | --: | --: | --: | --: |',
      ...scaling.map((x) => `| ${x.halfWidthKm} | ${x.places} | ${x.p50} | ${x.p95} | ${x.db50} | ${x.kb} |`));
  }
  console.log(`\n${BASE} · ${meta.placesOnMap} places on the map · times in ms\n\n${md.join('\n')}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
