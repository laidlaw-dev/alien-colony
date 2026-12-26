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

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test.describe.configure({ mode: 'parallel' });

test('player can build, set wages and watch colonists complete the work', async ({ page }) => {
  const errors = watchErrors(page);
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

  await page.getByLabel('Meal price').fill('17');
  await expect(page.locator('#panel')).toContainText('17 cr');

  await page.getByRole('button', { name: '10×' }).click();
  await expect(page.locator('#log')).toContainText('Farm completed', { timeout: 25_000 });
  await expect(page.locator('#ledger')).toContainText(/Wages paid-\d+/);
  await page.screenshot({ path: 'test-results/game.png' });
  expect(errors).toEqual([]);
});

test('colonists wear a path and pave it without being told to', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  // A simulated clock drives the real frame loop, without waiting in real time.
  await page.clock.install();
  await page.goto('/?seed=1');
  await expect(page.locator('#roads')).toContainText('0 tiles paved');
  for (const [name, x, y] of [[/^Farm/, 11.5, 9.5], [/^Entertainment/, 19.5, 9.5]] as const) {
    await page.getByRole('button', { name }).click();
    const at = await tile(page, x, y);
    await page.mouse.click(at.x, at.y);
  }
  await page.getByLabel('Builder wage').fill('12');
  await page.getByRole('button', { name: '10×' }).click();
  await expect(async () => {
    await page.clock.runFor(5000);
    await expect(page.locator('#roads')).toContainText(/[1-9]\d* tiles paved/, { timeout: 100 });
  }).toPass({ timeout: 80_000, intervals: [0] });
  await expect(page.locator('#log')).toContainText('Roadworks begun');

  await page.getByRole('button', { name: 'Pause' }).click();
  await page.clock.runFor(1000);
  await page.screenshot({ path: 'test-results/roads.png' });
  // Meals sell at 10 credits by default, so yesterday's sales are a multiple of ten.
  await expect(page.locator('#ledger tr', { hasText: 'Meals sold' }).locator('td').last()).toHaveText(/^[1-9]\d*0$/);
  const before = await page.locator('#map').screenshot();
  await page.getByRole('button', { name: 'Show traffic' }).click();
  await page.clock.runFor(100);
  await expect(page.getByRole('button', { name: 'Show traffic' })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/traffic.png' });
  expect((await page.locator('#map').screenshot()).equals(before)).toBe(false);
  expect(errors).toEqual([]);
});
