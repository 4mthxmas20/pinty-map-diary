const crypto = require('crypto');
const { app, pool, request, resetDb, createUsers, PASSWORD } = require('./helpers');
const { query } = require('../src/config/db');
const env = require('../src/config/env');
const google = require('../src/services/google');
const { suggestUsername } = require('../src/controllers/google');

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const realFetch = global.fetch;

beforeEach(async () => {
  await resetDb();
  env.googleClientId = CLIENT_ID;
  env.googleClientSecret = 'test-secret';
  env.publicUrl = '';
  global.fetch = jest.fn();
});
afterEach(() => { global.fetch = realFetch; });
afterAll(() => pool.end());

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const idToken = (claims) => `${b64({ alg: 'RS256' })}.${b64(claims)}.signature`;
const claimsFor = (nonce, extra = {}) => ({
  iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 300,
  nonce, sub: 'google-123', email: 'Mary.Lee@gmail.com', email_verified: true, name: 'Mary Lee', ...extra,
});

// Starts the flow on an agent; returns the agent and the parsed consent URL
async function start() {
  const agent = request.agent(app);
  const res = await agent.get('/api/auth/google').expect(303);
  return { agent, url: new URL(res.headers.location) };
}


// Runs start → callback, answering the token request with the given extra claims
async function signIn(extraClaims = {}) {
  const { agent, url } = await start();
  const nonce = url.searchParams.get('nonce');
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ id_token: idToken(claimsFor(nonce, extraClaims)) }) });
  const res = await agent.get(`/api/auth/google/callback?code=abc&state=${url.searchParams.get('state')}`).expect(303);
  return { agent, url, location: res.headers.location };
}

describe('provider discovery', () => {
  test('reports whether Google sign-in is configured', async () => {
    expect((await request(app).get('/api/auth/providers').expect(200)).body).toEqual({ google: true });
    env.googleClientSecret = '';
    expect((await request(app).get('/api/auth/providers').expect(200)).body).toEqual({ google: false });
  });

  test('starting the flow returns 404 when not configured', async () => {
    env.googleClientId = '';
    const res = await request(app).get('/api/auth/google').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('starting the flow', () => {
  test('redirects to Google with PKCE, state, nonce and our callback', async () => {
    const { url } = await start();
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const p = url.searchParams;
    expect(p.get('client_id')).toBe(CLIENT_ID);
    expect(p.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/auth\/google\/callback$/);
    expect(p.get('response_type')).toBe('code');
    expect(p.get('scope')).toBe('openid email profile');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(p.get('state')).toMatch(/^[\w-]{43}$/);
    expect(p.get('nonce')).toMatch(/^[\w-]{43}$/);
  });

  test('PUBLIC_URL overrides the redirect origin', async () => {
    env.publicUrl = 'https://pinty.example';
    const { url } = await start();
    expect(url.searchParams.get('redirect_uri')).toBe('https://pinty.example/api/auth/google/callback');
  });
});

describe('callback', () => {
  test('a new Google user picks a username, then is logged in', async () => {
    const { agent, url, location } = await signIn();
    expect(location).toBe('/#/register/google');

    // The token request carried the code, secret, redirect URI and the PKCE verifier
    const [tokenUrl, init] = global.fetch.mock.calls[0];
    expect(tokenUrl).toBe('https://oauth2.googleapis.com/token');
    const body = new URLSearchParams(init.body.toString());
    expect(body.get('code')).toBe('abc');
    expect(body.get('client_secret')).toBe('test-secret');
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('redirect_uri')).toBe(url.searchParams.get('redirect_uri'));
    const challenge = crypto.createHash('sha256').update(body.get('code_verifier')).digest('base64url');
    expect(challenge).toBe(url.searchParams.get('code_challenge'));

    await agent.get('/api/auth/me').expect(401);
    const pending = await agent.get('/api/auth/google/pending').expect(200);
    expect(pending.body.pending).toEqual({ email: 'mary.lee@gmail.com', displayName: 'Mary Lee', suggestedUsername: 'mary_lee' });

    const res = await agent.post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(201);
    expect(res.body.user).toMatchObject({ username: 'mary', displayName: 'Mary', email: 'mary.lee@gmail.com' });
    await agent.get('/api/auth/me').expect(200);
    expect((await agent.get('/api/auth/google/pending').expect(200)).body).toEqual({ pending: null });

    const { rows } = await query('SELECT google_sub, password_hash FROM users WHERE username = $1', ['mary']);
    expect(rows[0]).toEqual({ google_sub: 'google-123', password_hash: null });
  });

  test('a returning Google user is logged straight in', async () => {
    const first = await signIn();
    await first.agent.post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(201);

    const { agent, location } = await signIn();
    expect(location).toBe('/#/');
    expect((await agent.get('/api/auth/me').expect(200)).body.user.username).toBe('mary');
  });

  test('an email already used by a password account is refused, not linked', async () => {
    await createUsers('alice');
    const { agent, location } = await signIn({ email: 'alice@example.com' });
    expect(location).toBe('/#/login?error=google_email_taken');
    await agent.get('/api/auth/me').expect(401);
    expect((await agent.get('/api/auth/google/pending').expect(200)).body).toEqual({ pending: null });
    const { rows } = await query('SELECT google_sub FROM users WHERE username = $1', ['alice']);
    expect(rows[0].google_sub).toBeNull();
  });

  test('a wrong state is rejected without calling Google', async () => {
    const { agent } = await start();
    const res = await agent.get('/api/auth/google/callback?code=abc&state=forged').expect(303);
    expect(res.headers.location).toBe('/#/login?error=google_failed');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('the state is single-use', async () => {
    const { agent, url } = await start();
    const nonce = url.searchParams.get('nonce');
    global.fetch.mockResolvedValue({ ok: true, json: async () => ({ id_token: idToken(claimsFor(nonce)) }) });
    const cb = `/api/auth/google/callback?code=abc&state=${url.searchParams.get('state')}`;
    expect((await agent.get(cb)).headers.location).toBe('/#/register/google');
    expect((await agent.get(cb)).headers.location).toBe('/#/login?error=google_failed');
  });

  test('a callback without a started flow or without a code fails', async () => {
    let res = await request(app).get('/api/auth/google/callback?code=abc&state=x').expect(303);
    expect(res.headers.location).toBe('/#/login?error=google_failed');
    const { agent, url } = await start();
    res = await agent.get(`/api/auth/google/callback?state=${url.searchParams.get('state')}`).expect(303);
    expect(res.headers.location).toBe('/#/login?error=google_failed');
  });

  test('cancelling at Google shows a cancelled message', async () => {
    const { agent } = await start();
    const res = await agent.get('/api/auth/google/callback?error=access_denied&state=x').expect(303);
    expect(res.headers.location).toBe('/#/login?error=google_cancelled');
  });

  test('a failed token exchange or a bad ID token fails safely', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { agent, url } = await start();
    global.fetch.mockResolvedValue({ ok: false, status: 400, json: async () => ({}) });
    const res = await agent.get(`/api/auth/google/callback?code=abc&state=${url.searchParams.get('state')}`).expect(303);
    expect(res.headers.location).toBe('/#/login?error=google_failed');

    const bad = await signIn({ nonce: 'someone-elses' });
    expect(bad.location).toBe('/#/login?error=google_failed');
    expect((await bad.agent.get('/api/auth/google/pending').expect(200)).body).toEqual({ pending: null });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('completing registration', () => {
  test('requires a pending Google sign-in', async () => {
    const res = await request(app).post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect((await request(app).get('/api/auth/google/pending').expect(200)).body).toEqual({ pending: null });
  });

  test('validates fields and reports a taken username', async () => {
    await createUsers('alice');
    const { agent } = await signIn();
    const invalid = await agent.post('/api/auth/google/complete').send({ username: 'a!', displayName: '' }).expect(400);
    expect(invalid.body.error.details.map((d) => d.field).sort()).toEqual(['displayName', 'username']);
    const taken = await agent.post('/api/auth/google/complete').send({ username: 'ALICE', displayName: 'Mary' }).expect(409);
    expect(taken.body.error.details).toEqual([{ field: 'username', message: 'That username is already taken' }]);
    await agent.post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(201);
  });

  test('the pending sign-in expires', async () => {
    const { agent } = await signIn();
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + 16 * 60 * 1000);
    expect((await agent.get('/api/auth/google/pending').expect(200)).body).toEqual({ pending: null });
    await agent.post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(404);
    spy.mockRestore();
  });

  test('the same Google account cannot register twice', async () => {
    const a = await signIn();
    const b = await signIn();
    await a.agent.post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(201);
    const res = await b.agent.post('/api/auth/google/complete').send({ username: 'mary2', displayName: 'Mary' }).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  test('a Google-only account cannot log in with a password', async () => {
    const { agent } = await signIn();
    await agent.post('/api/auth/google/complete').send({ username: 'mary', displayName: 'Mary' }).expect(201);
    const res = await request(app).post('/api/auth/login').send({ username: 'mary', password: PASSWORD }).expect(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  test('the database requires a password or a Google account', async () => {
    await expect(query("INSERT INTO users (username, email, display_name) VALUES ('x_x', 'x@x.com', 'X')"))
      .rejects.toMatchObject({ constraint: 'users_has_login_method' });
  });
});

describe('ID token checks', () => {
  const ok = claimsFor('n');
  test.each([
    ['issuer', { iss: 'https://evil.example' }, 'Wrong issuer'],
    ['audience', { aud: 'other-client' }, 'Wrong audience'],
    ['expiry', { exp: Math.floor(Date.now() / 1000) - 1 }, 'ID token expired'],
    ['nonce', { nonce: 'other' }, 'Nonce mismatch'],
    ['subject', { sub: '' }, 'No subject'],
    ['verified email', { email_verified: false }, 'Email not verified'],
  ])('rejects a bad %s', (_name, change, message) => {
    expect(() => google.checkClaims({ ...ok, ...change }, 'n')).toThrow(message);
  });

  test('accepts the short issuer, an audience list and a string email_verified', () => {
    const profile = google.checkClaims({ ...ok, iss: 'accounts.google.com', aud: ['x', CLIENT_ID], email_verified: 'true', name: undefined, given_name: 'Mary' }, 'n');
    expect(profile).toEqual({ sub: 'google-123', email: 'mary.lee@gmail.com', name: 'Mary' });
  });

  test('rejects a malformed token', () => {
    expect(() => google.decodeJwtPayload('not-a-jwt')).toThrow('Malformed ID token');
  });
});

test.each([
  ['Mary.Lee@gmail.com', 'Mary_Lee'],
  ['a@x.com', 'a_user'],
  ['..@x.com', '_user'],
  ['a+b-c@x.com', 'a_b_c'],
  ['averyveryverylongemailname@x.com', 'averyveryverylongema'],
])('suggests a valid username for %s', (email, expected) => {
  expect(suggestUsername(email)).toBe(expected);
  expect(suggestUsername(email)).toMatch(/^[A-Za-z0-9_]{3,20}$/);
});
