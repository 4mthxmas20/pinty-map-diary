const { app, pool, request, resetDb, createUsers, loginAs, PASSWORD } = require('./helpers');

beforeEach(resetDb);
afterAll(() => pool.end());

const valid = { username: 'newbie', email: 'newbie@example.com', password: 'abcd1234', displayName: 'New Bie' };

describe('registration', () => {
  test('creates the account and logs in', async () => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/register').send(valid).expect(201);
    expect(res.body.user).toMatchObject({ username: 'newbie', displayName: 'New Bie' });
    expect(res.body.user.password_hash).toBeUndefined();
    await agent.get('/api/auth/me').expect(200);
  });

  test('invalid fields return 400 with per-field details', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ username: 'a!', email: 'nope', password: 'short', displayName: '' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d) => d.field).sort();
    expect(fields).toEqual(['displayName', 'email', 'password', 'username']);
  });

  test('password needs letters and digits', async () => {
    const res = await request(app).post('/api/auth/register')
      .send({ ...valid, password: 'abcdefghij' }).expect(400);
    expect(res.body.error.details[0].field).toBe('password');
  });

  test('duplicate username (any case) returns 409', async () => {
    await createUsers('alice');
    const res = await request(app).post('/api/auth/register')
      .send({ ...valid, username: 'ALICE' }).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });
});

describe('login and sessions', () => {
  beforeEach(() => createUsers('alice'));

  test('wrong password and unknown user both return the same 401', async () => {
    const a = await request(app).post('/api/auth/login').send({ username: 'alice', password: 'wrong-pass1' }).expect(401);
    const b = await request(app).post('/api/auth/login').send({ username: 'nobody', password: PASSWORD }).expect(401);
    expect(a.body).toEqual(b.body);
  });

  test('protected routes return 401 when logged out', async () => {
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/maps').expect(401);
    await request(app).get('/api/friends').expect(401);
  });

  test('the public session check returns null when logged out', async () => {
    const res = await request(app).get('/api/auth/session').expect(200);
    expect(res.body.user).toBeNull();
    const agent = await loginAs('alice');
    expect((await agent.get('/api/auth/session')).body.user.username).toBe('alice');
  });

  test('the session is invalid after logout', async () => {
    const agent = await loginAs('alice');
    await agent.get('/api/auth/me').expect(200);
    await agent.post('/api/auth/logout').set('Content-Type', 'application/json').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  test('login issues a new session id', async () => {
    const agent = request.agent(app);
    const first = await agent.post('/api/auth/login').send({ username: 'alice', password: PASSWORD });
    const second = await agent.post('/api/auth/login').send({ username: 'alice', password: PASSWORD });
    const sid = (res) => res.headers['set-cookie'][0].split(';')[0];
    expect(sid(first)).not.toEqual(sid(second));
  });
});

describe('request hygiene', () => {
  test('writes without a JSON content type are rejected', async () => {
    await createUsers('alice');
    await request(app).post('/api/auth/login')
      .type('form').send({ username: 'alice', password: PASSWORD }).expect(415);
  });

  test('unknown API paths return JSON 404', async () => {
    const res = await request(app).get('/api/nope').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
