// A separate file so this app instance is built with a tiny login limit
process.env.AUTH_RATE_LIMIT = '3';
const { app, pool, request, resetDb } = require('./helpers');

beforeAll(resetDb);
afterAll(() => {
  delete process.env.AUTH_RATE_LIMIT;
  return pool.end();
});

test('repeated login attempts are rate limited', async () => {
  const attempt = () => request(app).post('/api/auth/login').send({ username: 'nobody', password: 'wrong-pass1' });
  for (let i = 0; i < 3; i += 1) await attempt().expect(401);
  const res = await attempt().expect(429);
  expect(res.body.error.code).toBe('RATE_LIMITED');
});

test('the limit applies only to /api/auth', async () => {
  await request(app).get('/api/health').expect(200);
});
