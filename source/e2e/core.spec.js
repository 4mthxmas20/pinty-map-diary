// Manual checklist M1–M6 and M8, automated
const { test, expect, login, openSharedMap } = require('./fixtures');

const noHorizontalScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('M1: register, log in and stay logged in after a refresh', async ({ page }) => {
  await page.goto('/#/register');
  await page.getByLabel('Username').fill('newbie');
  await page.getByLabel('Display name').fill('New Bie');
  await page.getByLabel('Email').fill('newbie@example.com');
  await page.getByLabel('Password').fill('abcd1234');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Hi, New Bie' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hi, New Bie' })).toBeVisible();

  // Log out now lives on the Profile page, reached from the bottom tab bar
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Profile' }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('heading', { name: 'Log in to Pinty' })).toBeVisible();
  await login(page, 'newbie', { password: 'abcd1234' });
});

test('M1: server validation messages appear under the field', async ({ page }, testInfo) => {
  testInfo.annotations.push({ type: 'allow-console', description: 'status of 409' });
  await page.goto('/#/register');
  await page.getByLabel('Username').fill('alice');
  await page.getByLabel('Display name').fill('Another Alice');
  await page.getByLabel('Email').fill('other@example.com');
  await page.getByLabel('Password').fill('abcd1234');
  await page.getByRole('button', { name: 'Create account' }).click();
  const username = page.getByLabel('Username');
  await expect(username).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#register-username-error')).toHaveText('That username is already taken');
});

test('M2: a friend invited as editor sees the map', async ({ page, newUserPage }) => {
  await login(page, 'alice');
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByLabel('Title').fill('Weekend brunch');
  await page.getByLabel('Shared').check();
  await page.getByRole('button', { name: 'Create map' }).click();
  await expect(page.getByRole('heading', { name: 'Weekend brunch' })).toBeVisible();

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Invite a friend').selectOption({ label: 'Bob Lee (@bob)' });
  await page.locator('#invite-role').selectOption('editor');
  await page.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText('Member added')).toBeVisible();

  const bob = await newUserPage('bob');
  await login(bob, 'bob');
  await bob.getByRole('link', { name: /Weekend brunch/ }).click();
  await expect(bob.getByText('you are an editor')).toBeVisible();
  await expect(bob.getByRole('button', { name: 'Add place' })).toBeVisible();
});

test('M3: an editor adds a place, drags it, and it stays there after a refresh', async ({ page }) => {
  await login(page, 'bob');
  await openSharedMap(page);
  await page.getByRole('button', { name: 'Add at map centre' }).click();
  await page.getByLabel('Name').fill('Drag test');
  await page.getByLabel('Category').selectOption('cafe');
  await page.getByRole('button', { name: 'Add place' }).last().click();
  await expect(page.getByText('Added “Drag test”')).toBeVisible();
  await page.locator('.maplibregl-popup-close-button').click();   // so the popup cannot cover the point

  const placesBefore = await page.evaluate(() => fetch('/api/maps/2/places').then((r) => r.json()));
  const before = placesBefore.features.find((f) => f.properties.name === 'Drag test').geometry.coordinates;

  const box = await page.locator('.map-canvas canvas').boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 50, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByText('Moved “Drag test”')).toBeVisible();

  await page.reload();
  await openSharedMap(page);
  const placesAfter = await page.evaluate(() => fetch('/api/maps/2/places').then((r) => r.json()));
  const after = placesAfter.features.find((f) => f.properties.name === 'Drag test').geometry.coordinates;
  expect(after[0]).toBeGreaterThan(before[0]);   // moved east
  expect(after[1]).toBeLessThan(before[1]);      // moved south
});

test('M4: a viewer cannot add, edit or drag places', async ({ page }) => {
  await login(page, 'carol');
  await openSharedMap(page);
  await expect(page.getByText('you are a viewer')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add place' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add at map centre' })).toHaveCount(0);

  await page.locator('.place-button', { hasText: 'Harbour Front Cafe' }).click();
  const popup = page.locator('.maplibregl-popup');
  await expect(popup.getByRole('link', { name: 'View entries' })).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(popup.getByRole('button', { name: 'Delete' })).toHaveCount(0);

  await popup.getByRole('link', { name: 'View entries' }).click();
  await expect(page.getByRole('heading', { name: 'Harbour Front Cafe' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Write an entry' })).toHaveCount(0);
});

test('M5: the later saver sees the conflict dialog and keeps their draft', async ({ page, newUserPage }, testInfo) => {
  testInfo.annotations.push({ type: 'allow-console', description: 'status of 412' });
  const alice = page;
  const bob = await newUserPage('bob');
  await login(alice, 'alice');
  await login(bob, 'bob');

  for (const p of [alice, bob]) {
    await p.goto('/#/places/1');
    await p.locator('article', { hasText: 'Lunch after the lab' }).getByRole('button', { name: 'Edit' }).click();
    await expect(p.getByLabel('Text')).toBeVisible();
  }

  await alice.getByLabel('Text').fill('Alice rewrote this.');
  await alice.getByRole('button', { name: 'Save' }).click();
  await expect(alice.getByText('Alice rewrote this.')).toBeVisible();

  await bob.getByLabel('Text').fill('Bob draft text.');
  await bob.getByRole('button', { name: 'Save' }).click();
  const dialog = bob.getByRole('dialog', { name: 'Someone saved this entry first' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Alice rewrote this.')).toBeVisible();
  await expect(dialog.getByText('Bob draft text.')).toBeVisible();

  await dialog.getByRole('button', { name: 'Edit my draft on top of the latest' }).click();
  await expect(bob.getByLabel('Text')).toHaveValue('Bob draft text.');
  await expect(bob.getByRole('button', { name: 'Save' })).toBeFocused();
  await expect(bob.getByText('Editing from version 2.')).toBeVisible();

  await bob.getByLabel('Text').fill('Alice rewrote this. Bob added more.');
  await bob.getByRole('button', { name: 'Save' }).click();
  const saved = bob.locator('article', { hasText: 'Bob added more.' });
  await expect(saved.getByText(/version 3/)).toBeVisible();
});

test('M5: a draft survives a page reload', async ({ page }) => {
  await login(page, 'alice');
  await page.goto('/#/places/1');
  await page.locator('article', { hasText: 'Lunch after the lab' }).getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Text').fill('Unsaved words');
  await page.reload();
  await page.locator('article', { hasText: 'Lunch after the lab' }).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Text')).toHaveValue('Unsaved words');
  await expect(page.getByText('Restored your unsaved draft')).toBeVisible();
});

test("M6: dave's rating is excluded from alice's average but counted for bob", async ({ page, newUserPage }) => {
  await login(page, 'alice');
  await page.goto('/#/places/1');
  const friendsScore = (p) => p.locator('section', { hasText: 'Friends’ average' }).locator('.score');
  await expect(friendsScore(page)).toHaveText('4.5');
  // The anonymous public average counts everyone, dave included, without naming anyone
  await expect(page.locator('section', { hasText: 'people on Pinty rated this' }).locator('.score')).toHaveText('3.3');
  await expect(page.locator('article', { hasText: 'Not for me' }).getByText('Rating visible to friends only')).toBeVisible();

  const bob = await newUserPage('bob');
  await login(bob, 'bob');
  await bob.goto('/#/places/1');
  await expect(friendsScore(bob)).toHaveText('3.3');   // (alice 5 + bob 4 + dave 1) / 3
  await expect(bob.locator('article', { hasText: 'Not for me' }).getByText('1 ★')).toBeVisible();
});

test('M8: at 360px, add a place and write an entry without horizontal scrolling', async ({ newUserPage }) => {
  const page = await newUserPage('bob', { width: 360, height: 740 });
  await login(page, 'bob');
  expect(await noHorizontalScroll(page)).toBe(true);
  await openSharedMap(page);
  expect(await noHorizontalScroll(page)).toBe(true);

  await page.getByRole('button', { name: 'Add at map centre' }).click();
  await page.getByLabel('Name').fill('Phone place');
  await page.getByRole('button', { name: 'Add place' }).last().click();
  await expect(page.getByText('Added “Phone place”')).toBeVisible();
  await page.locator('.maplibregl-popup').getByRole('link', { name: 'View entries' }).click();

  await expect(page.getByRole('heading', { name: 'Phone place' })).toBeVisible();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole('button', { name: 'Write an entry' }).click();
  await page.getByLabel('Title').fill('Small screen');
  await page.getByLabel('What happened?').fill('Written on a phone.');
  await page.getByText('4 ★').click();
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.getByRole('button', { name: 'Publish entry' }).click();
  await expect(page.getByRole('heading', { name: 'Small screen' })).toBeVisible();
  await expect(page.locator('.score')).toHaveText('4.0');
  expect(await noHorizontalScroll(page)).toBe(true);

  for (const route of ['/#/', '/#/friends', '/#/my-maps', '/#/maps/2/settings']) {
    await page.goto(route);
    await expect(page.locator('main h1')).toBeVisible();
    expect(await noHorizontalScroll(page), route).toBe(true);
  }
});

test('no page shows stray "false", "undefined", "null" or "NaN" text', async ({ page }) => {
  await login(page, 'alice');
  const pages = [
    ['/#/', 'Your maps'], ['/#/my-maps', 'Eating in Hung Hom'], ['/#/maps/2', 'Eating in Hung Hom'],
    ['/#/maps/2/settings', 'Members'], ['/#/places/1', 'Not for me'], ['/#/places/6?mode=play', 'Sunset by the harbour'],
    ['/#/friends', 'Friends'], ['/#/settings', 'Profile'],
  ];
  for (const [route, ready] of pages) {
    await page.goto(route);
    await expect(page.locator('#app').getByText(ready, { exact: true }).first()).toBeVisible();
    await expect(page.locator('#app [aria-busy="true"]')).toHaveCount(0);
    const text = await page.locator('#app').innerText();
    expect(text, route).not.toMatch(/\b(false|undefined|null|NaN)\b/);
  }
});
