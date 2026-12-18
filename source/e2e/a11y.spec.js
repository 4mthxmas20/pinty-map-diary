// Automated accessibility checks (axe-core) on every main page
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, login, openSharedMap } = require('./fixtures');

// axe fetches stylesheets to inspect them; the app's CSP rightly blocks the cross-origin MapLibre CSS
test.beforeEach(({}, testInfo) => { // eslint-disable-line no-empty-pattern
  // Older Chromium says "Refused to connect to '…'", newer "Connecting to '…' violates …"
  testInfo.annotations.push({ type: 'allow-console', description: "(Refused to connect to|Connecting to) 'https://unpkg\\.com/" });
});

async function expectNoSeriousViolations(page) {
  // Scan the settled page: mid-animation (e.g. a dialog fading in) colours are not final
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('.maplibregl-canvas-container')   // the WebGL canvas itself; the side list is its text alternative
    .analyze();
  const serious = results.violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
  expect(serious).toEqual([]);
}

test('login and register pages', async ({ page }) => {
  await page.goto('/#/login');
  await expect(page.getByLabel('Username')).toBeVisible();
  await expectNoSeriousViolations(page);
  await page.goto('/#/register');
  await expect(page.getByLabel('Display name')).toBeVisible();
  await expectNoSeriousViolations(page);
});

test('signed-in pages', async ({ page }) => {
  await login(page, 'alice');
  await expectNoSeriousViolations(page);

  await openSharedMap(page);
  await expectNoSeriousViolations(page);

  for (const [route, heading] of [
    ['/#/places/1', 'Hung Hom Cooked Food Centre'],
    ['/#/friends', 'Friends'],
    ['/#/my-maps', 'My maps'],
    ['/#/maps/2/settings', 'Map settings'],
  ]) {
    await page.goto(route);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expectNoSeriousViolations(page);
  }
});

test('dialogs', async ({ page }) => {
  await login(page, 'alice');
  await page.getByRole('button', { name: 'New map' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectNoSeriousViolations(page);
});
