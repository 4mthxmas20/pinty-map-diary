// Play mode: write a diary with a drawing that a friend then reads at the
// same place, and draw on one shared board together.
const { test, expect, login } = require('./fixtures');

async function drawLine(page, from, to) {
  const box = await page.locator('.sketch-editable canvas').boundingBox();
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  for (let i = 1; i <= 8; i += 1) {
    await page.mouse.move(box.x + box.width * (from[0] + ((to[0] - from[0]) * i) / 8), box.y + box.height * (from[1] + ((to[1] - from[1]) * i) / 8));
  }
  await page.mouse.up();
}

test('a diary with a drawing is shown to a friend at the same place', async ({ page, newUserPage }) => {
  await login(page, 'alice');
  await page.goto('/#/places/6?mode=play');
  await expect(page.getByRole('heading', { name: 'Sunset by the harbour' })).toBeVisible();   // bob's, shared with everyone
  await page.getByRole('link', { name: /Write a diary/ }).click();
  await page.getByLabel('Title (optional)').fill('Kite flying');
  await page.getByLabel('What did you do here?').fill('Bob and I flew a kite.');
  await page.getByRole('radio', { name: 'Draw' }).click();
  await drawLine(page, [0.2, 0.3], [0.8, 0.6]);
  await page.getByRole('radio', { name: /Friends/ }).check();
  await page.getByRole('button', { name: 'Publish diary' }).click();
  await expect(page.getByRole('heading', { name: 'Kite flying' })).toBeVisible();

  const bob = await newUserPage('bob');
  await login(bob, 'bob');
  await bob.goto('/#/places/6?mode=play');
  const diary = bob.locator('article', { hasText: 'Kite flying' });
  await expect(diary).toContainText('Bob and I flew a kite.');
  await expect(diary.getByRole('img', { name: /Drawing in Kite flying/ })).toBeVisible();

  // carol is alice's friend too, but dave is not: he does not see it
  const dave = await newUserPage('dave');
  await login(dave, 'dave');
  await dave.goto('/#/places/6?mode=play');
  await expect(dave.getByRole('heading', { name: 'Sunset by the harbour' })).toBeVisible();
  await expect(dave.getByRole('heading', { name: 'Kite flying' })).toHaveCount(0);
});

test('two friends draw on one board and save it as a shared diary', async ({ page, newUserPage }) => {
  await login(page, 'alice');
  await page.goto('/#/places/6?mode=play');
  await page.getByRole('button', { name: /Draw together/ }).click();
  await page.getByRole('checkbox', { name: /Bob Lee/ }).check();
  await page.getByRole('button', { name: 'Start drawing' }).click();
  await expect(page.getByRole('heading', { name: /Drawing together/ })).toBeVisible();

  const bob = await newUserPage('bob', { width: 390, height: 844 });
  await login(bob, 'bob');
  await bob.locator('.dining-banner').getByRole('link', { name: 'Join' }).click();
  await expect(bob.getByRole('heading', { name: /Drawing together/ })).toBeVisible();

  const boardId = Number(page.url().split('/').pop());
  const strokeCount = (p) => p.evaluate(async (id) => (await (await fetch(`/api/boards/${id}`)).json()).board.strokes.length, boardId);
  await drawLine(bob, [0.2, 0.2], [0.7, 0.7]);
  await drawLine(page, [0.8, 0.2], [0.3, 0.8]);
  await expect.poll(() => strokeCount(page)).toBe(2);

  await page.getByRole('button', { name: 'Save as diary' }).click();
  await page.getByLabel('Title (optional)').fill('Our harbour');
  await page.getByRole('button', { name: 'Save diary' }).click();
  await expect(page.getByRole('heading', { name: 'Our harbour' })).toBeVisible();
  await expect(page.locator('article', { hasText: 'Our harbour' })).toContainText('Alice Chan & Bob Lee');
  // bob's board page moves on by itself once it is saved
  await expect(bob.getByRole('heading', { name: 'Our harbour' })).toBeVisible({ timeout: 10_000 });
});
