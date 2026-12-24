import { expect, test, type Page } from '@playwright/test';

/** Screen position of a tile, mirroring the map's fit-and-centre layout. */
async function tile(page: Page, x: number, y: number) {
  const box = (await page.locator('#map canvas').boundingBox())!;
  const size = Math.min(box.width / 36, box.height / 24);
  return {
    x: box.x + (box.width - 36 * size) / 2 + x * size,
    y: box.y + (box.height - 24 * size) / 2 + y * size,
  };
}

test('player can build, set wages and watch colonists complete the work', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/?seed=1');
  await expect(page.locator('#clock')).toContainText('Day 1');

  await page.getByRole('button', { name: 'Pause' }).click();
  const paused = await page.locator('#clock').textContent();
  await page.waitForTimeout(500);
  await expect(page.locator('#clock')).toHaveText(paused!);

  // An occupied tile is refused with a reason; a free one is accepted.
  await page.getByRole('button', { name: /^Farm/ }).click();
  const taken = await tile(page, 15.5, 10.5);
  await page.mouse.click(taken.x, taken.y);
  await expect(page.locator('#message')).toContainText('Overlaps');
  const free = await tile(page, 11.5, 9.5);
  await page.mouse.click(free.x, free.y);
  await expect(page.locator('#log')).toContainText('Farm designated');

  await page.mouse.click(free.x, free.y);
  await expect(page.locator('#inspector')).toContainText('Farm');
  await expect(page.getByRole('button', { name: 'Cancel construction' })).toBeVisible();

  await page.getByLabel('Builder wage').fill('12');
  await expect(page.locator('#panel')).toContainText('12.0 cr/h');

  await page.getByRole('button', { name: '10×' }).click();
  await expect(page.locator('#log')).toContainText('Farm completed', { timeout: 25_000 });
  await page.screenshot({ path: 'test-results/game.png' });
  expect(errors).toEqual([]);
});
