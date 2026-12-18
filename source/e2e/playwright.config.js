// End-to-end tests for the manual checklist M1–M10. They share one database,
// so they run one at a time against a server started on E2E_PORT.
const { defineConfig, devices } = require('@playwright/test');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });

const PORT = Number(process.env.E2E_PORT) || 3100;
const DATABASE_URL = process.env.E2E_DATABASE_URL || 'postgres://pinty:pinty_dev@localhost:5432/pinty_e2e';
process.env.E2E_DATABASE_URL = DATABASE_URL;
process.env.E2E_BASE_URL = `http://localhost:${PORT}`;

module.exports = defineConfig({
  testDir: '.',
  testMatch: '*.spec.js',
  globalSetup: require.resolve('./globalSetup.js'),
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    // Optional: use an already-installed Chromium instead of Playwright's download
    ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
  },
  webServer: {
    command: 'node server/src/index.js',
    cwd: require('path').join(__dirname, '..'),
    url: `${process.env.E2E_BASE_URL}/api/health`,
    reuseExistingServer: false,
    // The suite logs in far more than the real login limit allows (the limit has its own API test)
    env: { PORT: String(PORT), DATABASE_URL, NODE_ENV: 'development', SESSION_SECRET: 'e2e-secret', AUTH_RATE_LIMIT: '100000',
      // STATIC_DIR=dist tests the minified bundle that production serves
      ...(process.env.STATIC_DIR ? { STATIC_DIR: process.env.STATIC_DIR } : {}) },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
