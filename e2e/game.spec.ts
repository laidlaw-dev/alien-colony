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

/** Open the game and dismiss the introduction. */
async function begin(page: Page) {
  await page.goto('/?seed=1');
  await page.getByRole('button', { name: 'Start the colony' }).click();
}

async function setValue(page: Page, label: string, value: string) {
  const input = page.getByLabel(label, { exact: true });
  await input.fill(value);
  await input.press('Enter');
}

test.describe.configure({ mode: 'parallel' });

test('player can build, set wages and watch colonists complete the work', async ({ page }) => {
  const errors = watchErrors(page);
  await begin(page);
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
  await expect(page.locator('#log')).toContainText('Farm site placed');

  await page.mouse.click(free.x, free.y);
  await expect(page.locator('#details')).toContainText('Farm');
  await expect(page.getByRole('button', { name: 'Cancel construction' })).toBeVisible();

  await setValue(page, 'Builder wage', '12');
  await expect(page.getByLabel('Builder wage', { exact: true })).toHaveValue('12.0');
  await setValue(page, 'Meal price', '17');
  await expect(page.getByLabel('Meal price', { exact: true })).toHaveValue('17');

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
  await begin(page);
  await expect(page.locator('#roads')).toContainText('0 tiles paved');
  for (const [name, x, y] of [[/^Farm/, 11.5, 9.5], [/^Entertainment/, 19.5, 9.5]] as const) {
    await page.getByRole('button', { name }).click();
    const at = await tile(page, x, y);
    await page.mouse.click(at.x, at.y);
  }
  await setValue(page, 'Builder wage', '12');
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

test('wages can be typed, stepped and abandoned exactly', async ({ page }) => {
  await begin(page);
  const wage = page.getByLabel('Farmer wage', { exact: true });
  await page.getByRole('button', { name: 'Raise Farmer wage' }).click();
  await expect(wage).toHaveValue('5.5');
  await page.getByRole('button', { name: 'Lower Farmer wage' }).focus();
  await page.keyboard.press('Enter');
  await expect(wage).toHaveValue('5.0');

  await setValue(page, 'Farmer wage', '7.3');
  await expect(wage).toHaveValue('7.5');
  await setValue(page, 'Farmer wage', '99');
  await expect(wage).toHaveValue('30.0');
  await setValue(page, 'Farmer wage', '');
  await expect(wage).toHaveValue('30.0');
  await wage.fill('3');
  await page.keyboard.press('Escape');
  await expect(wage).toHaveValue('30.0');
  await page.mouse.wheel(0, 300);
  await expect(wage).toHaveValue('30.0');

  // Holding a button repeats until it is released.
  const lower = (await page.getByRole('button', { name: 'Lower Meal price' }).boundingBox())!;
  await page.mouse.move(lower.x + 10, lower.y + 10);
  await page.mouse.down();
  await expect.poll(async () => Number(await page.getByLabel('Meal price', { exact: true }).inputValue())).toBeLessThan(8);
  await page.mouse.up();
  const held = await page.getByLabel('Meal price', { exact: true }).inputValue();
  await page.waitForTimeout(400);
  await expect(page.getByLabel('Meal price', { exact: true })).toHaveValue(held);
});

test('a stalled colony names its problems, their causes and where to act', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = watchErrors(page);
  await page.clock.install();
  await begin(page);
  await expect(page.locator('#alerts')).toContainText('No current problems');
  for (const [name, x, y] of [[/^Farm/, 11.5, 9.5], [/^Entertainment/, 19.5, 9.5], [/^Habitation/, 15.5, 16.5]] as const) {
    await page.getByRole('button', { name }).click();
    const at = await tile(page, x, y);
    await page.mouse.click(at.x, at.y);
  }
  await page.getByRole('button', { name: '10×' }).click();
  await expect(async () => {
    await page.clock.runFor(2000);
    await expect(page.locator('#problems')).toContainText('no builders', { timeout: 100 });
    await expect(page.locator('#problems')).toContainText('No miners are working', { timeout: 100 });
    await expect(page.locator('#problems')).toContainText('Oxygen', { timeout: 100 });
  }).toPass({ timeout: 50_000, intervals: [0] });
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.clock.runFor(300);

  // At every supported size all controls stay on screen, even with a report open.
  await page.getByRole('button', { name: 'History' }).click();
  for (const [width, height] of [[1024, 640], [1280, 800], [1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.clock.runFor(300);
    // Each control must be fully inside the window and be what a click at its centre would reach.
    const unreachable = await page.evaluate(() => {
      const controls = 'header button, #alerts button, #build button, #economy button, #economy input, footer button';
      return [...document.querySelectorAll<HTMLElement>(controls)].filter((e) => {
        const b = e.getBoundingClientRect();
        const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return b.x < 0 || b.y < 0 || b.right > innerWidth || b.bottom > innerHeight || !hit || !e.contains(hit);
      }).map((e) => e.ariaLabel ?? e.textContent);
    });
    expect(unreachable).toEqual([]);
    const clipped = await page.evaluate(() => [...document.querySelectorAll('header, .stats, .staff, #details .bar, #build button, #build small, #economy .setting')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
    expect(clipped).toEqual([]);
    await page.screenshot({ path: `test-results/stall-${width}.png` });
  }

  await page.getByRole('button', { name: /^All problems/ }).click();
  await page.locator('#problems button', { hasText: 'no builders' }).click();
  await expect(page.getByLabel('Builder wage', { exact: true })).toBeFocused();
  await page.screenshot({ path: 'test-results/problems.png' });
  await page.getByRole('button', { name: /^All problems/ }).click();
  const site = await tile(page, 19.2, 10.8);
  await page.mouse.click(site.x, site.y);
  await expect(page.locator('#inspector')).toContainText('no builders');
  await page.screenshot({ path: 'test-results/site.png' });

  // History combines repeats and can be filtered.
  await page.getByRole('button', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Problems', exact: true }).click();
  await expect(page.locator('#log')).toContainText('Construction halted: no builders');
  await expect(page.locator('#log')).not.toContainText('Farm');
  await page.getByRole('button', { name: 'Resources' }).click();
  await expect(page.locator('#reports')).toContainText('none left');
  await page.screenshot({ path: 'test-results/resources.png' });
  await page.keyboard.press('Escape');
  await expect(page.locator('#reports')).toBeHidden();

  // A colonist is explained in words, with the scores available on request.
  const home = await tile(page, 16.6, 11);
  await page.mouse.click(home.x, home.y);
  await expect(page.locator('#inspector')).toContainText('each out of 100');
  await page.getByText('Show calculation').click();
  await expect(page.locator('#options')).toContainText(/farm [12]/);
  await expect(page.locator('#options')).not.toContainText('-0.0');
  const plain = await page.locator('#map').screenshot();
  await page.locator('#options button', { hasText: 'farm' }).first().hover();
  await page.clock.runFor(100);
  expect((await page.locator('#map').screenshot()).equals(plain)).toBe(false);
  await page.screenshot({ path: 'test-results/colonist.png' });
  expect(errors).toEqual([]);
});

test('time waits for the introduction, and help pauses and resumes', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto('/?seed=1');
  const clock = page.locator('#clock');
  await expect(page.getByRole('dialog', { name: 'Alien Colony' })).toBeVisible();
  await page.screenshot({ path: 'test-results/intro.png' });
  await page.waitForTimeout(500);
  await expect(clock).toHaveText('Day 1, 00:00');

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.locator('#message')).toContainText('Paused');
  await page.waitForTimeout(300);
  await expect(clock).toHaveText('Day 1, 00:00');

  await page.getByRole('button', { name: '3×' }).click();
  await expect(clock).not.toHaveText('Day 1, 00:00');
  await page.getByRole('button', { name: 'Help' }).click();
  const held = await clock.textContent();
  await page.waitForTimeout(300);
  await expect(clock).toHaveText(held!);
  await page.getByRole('dialog').getByRole('button', { name: /Start the colony|Back to the game/ }).click();
  await expect(clock).not.toHaveText(held!);
  await expect(page.getByRole('button', { name: '3×' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
