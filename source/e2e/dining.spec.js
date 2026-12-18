// Dining session: two friends on two phones score dishes live, give overall
// scores, and the host saves the meal as a co-written entry.
// Without an Ably key the app polls every few seconds, which is what runs here.
const { test, expect, login } = require('./fixtures');

const star = (page, group, n) => page.getByRole('radiogroup', { name: group }).getByRole('radio', { name: `${n} of 5` });

test('two friends score dishes together and save the meal', async ({ page, newUserPage }) => {
  await login(page, 'alice');
  await page.goto('/#/places/1');
  await page.getByRole('button', { name: /Start a dining session/ }).click();
  await page.getByRole('checkbox', { name: /Bob Lee/ }).check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Hung Hom Cooked Food Centre/ })).toBeVisible();

  // Bob is told about the session and joins from the banner
  const bob = await newUserPage('bob', { width: 390, height: 844 });
  await login(bob, 'bob');
  await bob.locator('.dining-banner').getByRole('link', { name: 'Join' }).click();

  await page.getByLabel('Dish name').fill('Roast goose rice');
  await page.getByRole('button', { name: 'Add dish' }).click();
  await expect(bob.getByRole('heading', { name: 'Roast goose rice' })).toBeVisible({ timeout: 10_000 });

  // Both score the same dish at the same moment
  await Promise.all([
    star(page, 'Your score for Roast goose rice', 5).click(),
    star(bob, 'Your score for Roast goose rice', 4).click(),
  ]);
  await expect(page.locator('.dish').getByText('Bob Lee 4 ★')).toBeVisible({ timeout: 10_000 });
  await expect(bob.locator('.dish').getByText('avg 4.5 ★ · 2')).toBeVisible({ timeout: 10_000 });

  // Ordering ends; everyone gives the place an overall score
  await page.getByRole('button', { name: 'Finish ordering' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Finish ordering' }).click();
  await expect(bob.getByText('Your overall score for Hung Hom Cooked Food Centre')).toBeVisible({ timeout: 10_000 });
  await star(bob, 'Your overall score', 3).click();
  await star(page, 'Your overall score', 5).click();
  await expect(page.getByText('2 of 2 have scored')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Save as entry' }).click();
  const entry = page.locator('article', { hasText: 'Dinner at Hung Hom Cooked Food Centre' });
  await expect(entry.getByRole('table')).toContainText('Roast goose rice');
  await expect(entry.locator('.authors')).toContainText('Bob Lee3 ★');
  await expect(bob.locator('.badge', { hasText: 'Saved' })).toBeVisible({ timeout: 10_000 });
});

test('a friend\'s update does not interrupt someone typing a dish name', async ({ page, newUserPage }) => {
  await login(page, 'alice');
  await page.goto('/#/places/1');
  await page.getByRole('button', { name: /Start a dining session/ }).click();
  await page.getByRole('checkbox', { name: /Bob Lee/ }).check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const bob = await newUserPage('bob');
  await login(bob, 'bob');
  await bob.locator('.dining-banner').getByRole('link', { name: 'Join' }).click();

  // Alice is halfway through typing when Bob adds a dish
  const field = page.getByLabel('Dish name');
  await field.fill('Roast goo');
  await bob.getByLabel('Dish name').fill('Milk tea');
  await bob.getByRole('button', { name: 'Add dish' }).click();
  await expect(page.getByRole('heading', { name: 'Milk tea' })).toBeVisible({ timeout: 10_000 });
  await expect(field).toBeFocused();
  await page.keyboard.type('se rice');
  await expect(field).toHaveValue('Roast goose rice');
});
