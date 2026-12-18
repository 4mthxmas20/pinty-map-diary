// M7: data and sessions survive a server restart (sessions live in PostgreSQL)
const path = require('path');
const { spawn } = require('child_process');
const { test, expect, login } = require('./fixtures');

const PORT = Number(process.env.E2E_PORT || 3100) + 1;
const BASE = `http://localhost:${PORT}`;

function startServer() {
  return spawn(process.execPath, [path.join(__dirname, '..', 'server', 'src', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATABASE_URL: process.env.E2E_DATABASE_URL, NODE_ENV: 'development', SESSION_SECRET: 'e2e-secret', AUTH_RATE_LIMIT: '100000' },
    stdio: 'ignore',
  });
}

async function waitForHealth() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start');
}

function stopServer(child) {
  return new Promise((resolve) => {
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
}

test('M7: after a server restart the session and the data are still there', async ({ page }) => {
  let server = startServer();
  try {
    await waitForHealth();
    await login(page, 'bob', { baseUrl: BASE });

    await page.goto(`${BASE}/#/places/3`);
    await page.getByRole('button', { name: 'Write an entry' }).click();
    await page.getByLabel('Title').fill('Before restart');
    await page.getByLabel('What happened?').fill('Saved before the server restarted.');
    await page.getByRole('button', { name: 'Publish entry' }).click();
    await expect(page.getByRole('heading', { name: 'Before restart' })).toBeVisible();

    await stopServer(server);
    server = startServer();
    await waitForHealth();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Before restart' })).toBeVisible();
    await expect(page.getByText('@bob')).toBeVisible();   // still logged in
  } finally {
    await stopServer(server);
  }
});
