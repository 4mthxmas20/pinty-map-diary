// A busy place shows its newest 20 entries first and loads older ones on request
const { test, expect, login } = require('./fixtures');
const { withClient } = require('./db');

test('a busy place loads older entries in pages', async ({ page }) => {
  // 30 more entries at the seed's busiest place, one per day, oldest first
  await withClient((client) => client.query(
    `INSERT INTO entries (place_id, created_by, visit_date, title, body)
     SELECT 1, 1, DATE '2020-01-01' + i, 'Old visit ' || i, 'Text'
     FROM generate_series(1, 30) AS i`,
  ));
  const total = await withClient(async (client) => Number((await client.query('SELECT count(*) FROM entries WHERE place_id = 1')).rows[0].count));
  await login(page, 'alice');
  await page.goto('/#/places/1');
  const cards = page.locator('article.entry');
  await expect(cards).toHaveCount(20);

  const more = page.getByRole('button', { name: 'Show older entries' });
  while (await more.isVisible()) {
    await more.click();
    await expect(more.or(cards.nth(total - 1))).toBeVisible();
  }
  await expect(cards).toHaveCount(total);
  // the oldest visit is last, and nothing is listed twice
  await expect(cards.last()).toContainText('Old visit 1');
  const ids = await cards.evaluateAll((els) => els.map((el) => el.getAttribute('aria-labelledby')));
  expect(new Set(ids).size).toBe(total);
  await expect(page.locator(':focus')).toHaveCount(1);
});
