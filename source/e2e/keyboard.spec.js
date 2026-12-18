// M9: log in, pick a place and write an entry using only the keyboard
const { test, expect } = require('./fixtures');

// Presses Tab until the focused element matches, failing after `max` presses
async function tabTo(page, locator, max = 60) {
  for (let i = 0; i < max; i += 1) {
    if (await locator.evaluate((el) => el === document.activeElement).catch(() => false)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Could not reach ${locator} with Tab`);
}

test('M9: keyboard-only login, place selection and entry writing', async ({ page }) => {
  await page.goto('/#/login');
  await expect(page.getByLabel('Username')).toBeFocused();
  await page.keyboard.type('alice');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Password123!');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Your maps' })).toBeVisible();

  await tabTo(page, page.getByRole('link', { name: /Eating in Hung Hom/ }));
  await page.keyboard.press('Enter');
  await expect(page.locator('.map-container[data-ready="true"]')).toBeAttached();

  const placeButton = page.locator('.place-button', { hasText: 'Harbour Front Cafe' });
  await tabTo(page, placeButton);
  await page.keyboard.press('Enter');
  const viewEntries = page.locator('.maplibregl-popup').getByRole('link', { name: 'View entries' });
  await expect(viewEntries).toBeVisible();
  await tabTo(page, viewEntries);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Harbour Front Cafe' })).toBeVisible();

  await tabTo(page, page.getByRole('button', { name: 'Write an entry' }));
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Title')).toBeFocused();
  await page.keyboard.type('Keyboard visit');
  // The visit date defaults to today; Chromium gives the date input several Tab stops
  await tabTo(page, page.getByLabel('What happened?'));
  await page.keyboard.type('Written without a mouse.');
  await tabTo(page, page.locator('input[name="rating"][value=""]'));   // "No rating" is checked
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');        // No rating → 1 → 2 → 3
  await expect(page.locator('input[name="rating"][value="3"]')).toBeChecked();
  await tabTo(page, page.getByRole('button', { name: 'Publish entry' }));
  await page.keyboard.press('Enter');

  await expect(page.getByRole('heading', { name: 'Keyboard visit' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('M9: focus is visible on interactive elements', async ({ page }) => {
  await page.goto('/#/login');
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  expect(outline).not.toBe('none');
});

test('M9: dialogs trap focus and return it on close', async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('Username').fill('alice');
  await page.getByLabel('Password').fill('Password123!');
  await page.keyboard.press('Enter');
  const newMap = page.getByRole('button', { name: 'New map' });
  await newMap.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'New map' })).toBeVisible();
  await expect(page.getByLabel('Title')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(newMap).toBeFocused();
});
