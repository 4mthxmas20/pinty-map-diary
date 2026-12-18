// Shared test setup: seed data before each test, an offline basemap, and console-error tracking
const base = require('@playwright/test');
const { resetToSeed } = require('./db');

const PASSWORD = 'Password123!';

// A one-layer basemap so tests never depend on the tile service
const STUB_STYLE = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e8e4dc' } }],
};

async function stubBasemap(context) {
  await context.route('https://tiles.openfreemap.org/**', (route) => {
    const url = route.request().url();
    if (url.includes('/styles/')) return route.fulfill({ json: STUB_STYLE });
    return route.fulfill({ status: 200, contentType: 'application/x-protobuf', body: Buffer.alloc(0) });
  });
}

function trackConsole(page, errors, label = '') {
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`${label}${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`${label}${err.message}`));
}

const test = base.test.extend({
  consoleErrors: async ({}, use) => { // eslint-disable-line no-empty-pattern
    await use([]);
  },
  context: async ({ context }, use) => {
    await stubBasemap(context);
    await use(context);
  },
  page: async ({ page, consoleErrors }, use) => {
    trackConsole(page, consoleErrors);
    await use(page);
  },
  // M10: every test fails on console errors, except messages a test explicitly allows
  noConsoleErrors: [async ({ consoleErrors }, use, testInfo) => {
    await use();
    const allowed = testInfo.annotations.filter((a) => a.type === 'allow-console').map((a) => new RegExp(a.description));
    const unexpected = consoleErrors.filter((msg) => !allowed.some((re) => re.test(msg)));
    base.expect(unexpected, 'console errors').toEqual([]);
  }, { auto: true }],
  // Opens a second, independent browser session (another user)
  newUserPage: async ({ browser, consoleErrors }, use) => {
    const contexts = [];
    await use(async (label, viewport) => {
      const context = await browser.newContext(viewport ? { viewport } : {});
      contexts.push(context);
      await stubBasemap(context);
      const page = await context.newPage();
      trackConsole(page, consoleErrors, `${label}: `);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },
});

test.beforeEach(async () => {
  await resetToSeed();
});

async function login(page, username, { password = PASSWORD, baseUrl = '' } = {}) {
  await page.goto(`${baseUrl}/#/login`);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await base.expect(page.getByRole('heading', { name: 'Your maps' })).toBeVisible();
}

// Opens the shared seed map and waits until the map and its places are ready
async function openSharedMap(page) {
  await page.goto('/#/maps/2');
  await base.expect(page.getByRole('heading', { name: 'Eating in Hung Hom' })).toBeVisible();
  await base.expect(page.locator('.place-button').first()).toBeVisible();
  await base.expect(page.locator('.map-container[data-ready="true"]')).toBeAttached();
}

module.exports = { test, expect: base.expect, login, openSharedMap, PASSWORD };
