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
  const taken = await tile(page, 16, 11);
  await page.mouse.click(taken.x, taken.y);
  await expect(page.locator('#message')).toContainText('Overlaps');
  await expect(page.locator('#pointer-note')).toContainText('Overlaps');
  const free = await tile(page, 12, 10);
  await page.mouse.click(free.x, free.y);
  await expect(page.locator('#log')).toContainText('Farm site placed');
  await expect(page.locator('#message')).toContainText('Farm site placed. It needs builders next.');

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
  for (const [name, x, y] of [[/^Farm/, 12, 10], [/^Entertainment/, 20, 10]] as const) {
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
  // Meals sell at 15 credits by default, so yesterday's sales are a multiple of five.
  await expect(page.locator('#ledger tr', { hasText: 'Meals sold' }).locator('td').last()).toHaveText(/^[1-9]\d*[05]$/);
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
  await setValue(page, 'Meal price', '10'); // The default when the audit found the stall.
  for (const [name, x, y] of [[/^Farm/, 12, 10], [/^Entertainment/, 20, 10], [/^Habitation/, 16, 17]] as const) {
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

test('the map explains itself before and after a click', async ({ page }) => {
  const errors = watchErrors(page);
  await begin(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  const note = page.locator('#pointer-note');
  const at = async (x: number, y: number) => { const p = await tile(page, x, y); await page.mouse.move(p.x, p.y); };
  const click = async (x: number, y: number) => { const p = await tile(page, x, y); await page.mouse.click(p.x, p.y); };

  // The starting deposit covers tiles 24-26 across and 5-7 down; its mine fills the top left.
  await page.getByRole('button', { name: /^Mine/ }).click();
  await at(5, 20);
  await expect(note).toHaveText('Mines must cover an ore deposit.');
  await at(27, 8);
  await expect(note).toContainText('25% on ore: up to 1.5 minerals an hour, of a possible 6.');
  await expect(note).toContainText('Minerals are ready.');
  await page.screenshot({ path: 'test-results/preview.png' });
  await click(27, 8);
  await page.getByRole('button', { name: /^Entertainment/ }).click();
  await click(20, 10);
  await page.getByRole('button', { name: /^Habitation/ }).click();
  await at(4, 19);
  await expect(note).toContainText('Will wait: 40 more minerals needed first.');
  await click(4, 19);
  await expect(page.locator('#message')).toContainText('It will wait for 40 more minerals.');
  // Time must pass for minerals to be allocated.
  await page.getByRole('button', { name: '1×', exact: true }).click();
  await expect(page.locator('.stat', { hasText: 'Minerals' })).toContainText('Minerals 0');
  await page.getByRole('button', { name: 'Pause' }).click();
  await at(4, 19);
  await expect(note).toContainText('Waiting for minerals: first in line');
  await page.screenshot({ path: 'test-results/sites.png' });

  await click(20, 10);
  await expect(page.locator('#inspector')).toContainText('Cancelling returns 50 of 50 minerals.');
  await page.getByRole('button', { name: 'Cancel construction' }).click();
  await expect(page.locator('#message')).toContainText('50 minerals returned');

  // An occupied building stays selectable at its centre and lists who is there.
  await page.getByRole('button', { name: '3×' }).click();
  await expect(page.locator('#economy .staff').first()).toHaveText(/[12] of 2 filled/);
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Pause' }).click();
  await click(20, 13);
  await expect(page.locator('#details h2')).toHaveText('Oxygen generator');
  const worker = page.locator('#occupants button').first();
  const name = await worker.locator('b').textContent();
  await page.screenshot({ path: 'test-results/occupants.png' });
  await worker.click();
  await expect(page.locator('#details h2')).toHaveText(name!);

  // Anyone can be found without catching them on the map.
  await page.getByRole('button', { name: 'Colonists' }).click();
  await expect(page.locator('#roster button')).toHaveCount(8);
  await page.locator('#roster button', { hasText: 'Hugo' }).click();
  await expect(page.locator('#details h2')).toHaveText('Hugo');
  await page.screenshot({ path: 'test-results/roster.png' });
  expect(errors).toEqual([]);
});

test('a colony can be started, built and inspected by keyboard, and is not lost by accident', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=1');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Enter'); // The introduction's main button has the focus.
  await expect(page.getByRole('dialog')).toBeHidden();
  const clock = page.locator('#clock');
  const pressed = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(pressed('1×')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect(pressed('Pause')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('2');
  await expect(pressed('3×')).toHaveAttribute('aria-pressed', 'true');

  // Space pauses even straight after clicking a button, and resumes at the same speed.
  await pressed('10×').click();
  await page.keyboard.press('Space');
  await expect(pressed('Pause')).toHaveAttribute('aria-pressed', 'true');
  const held = await clock.textContent();
  await page.keyboard.press('Space');
  await expect(pressed('10×')).toHaveAttribute('aria-pressed', 'true');
  await expect(clock).not.toHaveText(held!);
  await page.keyboard.press('Space');

  // The marker starts mid-map, over nothing; move it up and left of the houses.
  await page.keyboard.press('f');
  await expect(page.locator('#map')).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
  await expect(page.locator('#pointer-note')).toContainText('Minerals are ready.');
  await page.screenshot({ path: 'test-results/keyboard.png' });
  await page.keyboard.press('Enter');
  await expect(page.locator('#log')).toContainText('Farm site placed');
  await page.keyboard.press('Enter');
  await expect(page.locator('#details h2')).toHaveText('Farm 2');

  // Typing a number in a wage is not a shortcut.
  await page.getByLabel('Builder wage', { exact: true }).focus();
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Builder wage', { exact: true })).toHaveValue('12.0');
  await expect(pressed('Pause')).toHaveAttribute('aria-pressed', 'true');

  let warned = '';
  page.once('dialog', (d) => { warned = d.type(); void d.dismiss(); });
  await page.reload({ timeout: 2000 }).catch(() => undefined);
  expect(warned).toBe('beforeunload');
  await expect(page.locator('#details h2')).toHaveText('Farm 2');
  expect(errors).toEqual([]);
});
