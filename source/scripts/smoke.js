// Post-deploy smoke test: checks the core flow against a running deployment.
//   BASE_URL=https://pinty.onrender.com SMOKE_USERNAME=... SMOKE_PASSWORD=... npm run smoke
// It works in a private map it creates itself and deletes that map at the end.
require('dotenv').config({ quiet: true });

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const USERNAME = process.env.SMOKE_USERNAME || 'alice';
const PASSWORD = process.env.SMOKE_PASSWORD || 'Password123!';
// A free Render instance can take about a minute to wake up
const WAKE_TIMEOUT_MS = Number(process.env.SMOKE_WAKE_TIMEOUT_MS) || 120_000;

// In CI the container is reached over plain HTTP; this mimics Render's HTTPS proxy so the
// production app (secure cookies, trust proxy) behaves as it does behind Render
const PROXY_HEADERS = process.env.SMOKE_FORWARDED_PROTO ? { 'X-Forwarded-Proto': process.env.SMOKE_FORWARDED_PROTO } : {};

let cookie = '';

async function call(method, path, { body, headers = {}, expect } = {}) {
  const res = await fetch(`${BASE_URL}/api${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...PROXY_HEADERS, ...(cookie && { Cookie: cookie }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (expect !== undefined && res.status !== expect) {
    throw new Error(`${method} ${path}: expected ${expect}, got ${res.status} ${JSON.stringify(data)}`);
  }
  return { status: res.status, data, etag: res.headers.get('etag') };
}

async function step(name, fn) {
  const started = Date.now();
  try {
    const result = await fn();
    console.log(`✓ ${name} (${Date.now() - started} ms)`);
    return result;
  } catch (err) {
    console.error(`✗ ${name}: ${err.message}`);
    throw err;
  }
}

async function waitForHealth() {
  const deadline = Date.now() + WAKE_TIMEOUT_MS;
  let last;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
      last = `status ${res.status}`;
    } catch (err) {
      last = err.message;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`health check did not pass within ${WAKE_TIMEOUT_MS} ms (${last})`);
}

async function main() {
  console.log(`Smoke test against ${BASE_URL}`);
  let mapId;
  try {
    await step('health check (app and database)', waitForHealth);
    await step('front end is served', async () => {
      const res = await fetch(`${BASE_URL}/`);
      const html = await res.text();
      if (!res.ok || !html.includes('<main id="app"')) throw new Error(`unexpected index page (${res.status})`);
      if (!res.headers.get('content-security-policy')) throw new Error('missing Content-Security-Policy header');
    });
    await step('logged-out API returns 401', () => call('GET', '/maps', { expect: 401 }));
    await step('log in', () => call('POST', '/auth/login', { body: { username: USERNAME, password: PASSWORD }, expect: 200 }));
    await step('session cookie works', () => call('GET', '/auth/me', { expect: 200 }));

    mapId = await step('create a private map', async () => (await call('POST', '/maps', {
      body: { title: `Smoke test ${new Date().toISOString()}`, visibility: 'private' }, expect: 201,
    })).data.map.id);

    const placeId = await step('add a place (PostGIS write)', async () => (await call('POST', `/maps/${mapId}/places`, {
      body: { name: 'Smoke place', category: 'other', lng: 114.18, lat: 22.3 }, expect: 201,
    })).data.id);

    await step('read places back as GeoJSON', async () => {
      const { data } = await call('GET', `/maps/${mapId}/places`, { expect: 200 });
      const [lng, lat] = data.features[0].geometry.coordinates;
      if (data.type !== 'FeatureCollection' || lng !== 114.18 || lat !== 22.3) throw new Error('place did not round-trip');
    });

    const entry = await step('write an entry with a rating', async () => (await call('POST', `/places/${placeId}/entries`, {
      body: { visitDate: new Date().toISOString().slice(0, 10), title: 'Smoke', body: 'Smoke test entry', rating: 4 }, expect: 201,
    })).data.entry);

    await step('save with the current version (200)', () => call('PATCH', `/entries/${entry.id}`, {
      headers: { 'If-Match': `"v${entry.version}"` }, body: { body: 'Edited' }, expect: 200,
    }));
    await step('save with a stale version (412)', () => call('PATCH', `/entries/${entry.id}`, {
      headers: { 'If-Match': `"v${entry.version}"` }, body: { body: 'Stale' }, expect: 412,
    }));
    await step('friends-only average is computed', async () => {
      const { data } = await call('GET', `/places/${placeId}`, { expect: 200 });
      if (data.properties.friendAvg !== 4) throw new Error(`expected 4, got ${data.properties.friendAvg}`);
    });
  } finally {
    if (mapId) await step('clean up the test map', () => call('DELETE', `/maps/${mapId}`, { expect: 204 })).catch(() => {});
    if (cookie) await call('POST', '/auth/logout').catch(() => {});
  }
  console.log('Smoke test passed');
}

main().catch(() => {
  console.error('Smoke test failed');
  process.exit(1);
});
