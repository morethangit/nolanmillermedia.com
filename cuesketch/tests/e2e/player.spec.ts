import { expect, test, type Page } from '@playwright/test';
import { junk, wav } from './fixtures';

const time = (page: Page) => page.evaluate(() => (globalThis as unknown as { __engine: { time: number } }).__engine.time);

async function importSong(page: Page, seconds = 360) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(seconds));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
}

test.describe.configure({ mode: 'serial' }); // the 6-minute fixture is shared

test('imports a 6-minute WAV and shows the waveform', async ({ page }) => {
  await importSong(page);
  await expect(page.locator('.readout .dur')).toHaveText('/ 6:00.0');
  await expect(page.getByTestId('peaks-from')).toHaveText(/computed/);
  await expect(page.getByTestId('time')).toHaveText('0:00.0');
});

test('plays only after a tap, and pauses', async ({ page }) => {
  await importSong(page);
  await page.waitForTimeout(500);
  expect(await time(page)).toBe(0); // no autoplay
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1000);
  const t = await time(page);
  expect(t).toBeGreaterThan(0.6);
  expect(t).toBeLessThan(2);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const p = await time(page);
  await page.waitForTimeout(300);
  expect(await time(page)).toBe(p);
});

test('click on the waveform and the minimap seeks', async ({ page }) => {
  await importSong(page);
  const wave = page.getByTestId('waveform');
  const box = (await wave.boundingBox())!;
  await wave.click({ position: { x: box.width / 2, y: box.height / 2 } }); // fitted: middle ≈ 3:00
  expect(Math.abs((await time(page)) - 180)).toBeLessThan(2);
  const mini = page.getByTestId('minimap');
  const mb = (await mini.boundingBox())!;
  await mini.click({ position: { x: mb.width / 4, y: 10 } });
  expect(Math.abs((await time(page)) - 90)).toBeLessThan(2);
});

test('zoom in, then scroll keeps time under control', async ({ page }) => {
  await importSong(page);
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const wave = page.getByTestId('waveform');
  const box = (await wave.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 50);
  await page.mouse.wheel(400, 0); // horizontal scroll pans
  await wave.click({ position: { x: 5, y: 60 } });
  expect(await time(page)).toBeGreaterThan(5); // view no longer starts at 0
  await page.getByRole('button', { name: 'Fit whole song' }).click();
  await wave.click({ position: { x: 1, y: 60 } });
  expect(await time(page)).toBeLessThan(1);
});

test('loops a shift-dragged selection', async ({ page }) => {
  await importSong(page);
  const wave = page.getByTestId('waveform');
  const box = (await wave.boundingBox())!;
  const pps = box.width / 360;
  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + 60 * pps, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 61.5 * pps, box.y + 80, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.getByRole('button', { name: 'Loop', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Loop', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(500);
    const t = await time(page);
    expect(t).toBeGreaterThanOrEqual(59.5);
    expect(t).toBeLessThanOrEqual(62);
  }
});

test('playback speed slows the clock', async ({ page }) => {
  await importSong(page);
  await page.getByLabel('Playback speed').selectOption('0.5');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1500);
  const t = await time(page);
  expect(t).toBeGreaterThan(0.5);
  expect(t).toBeLessThan(1.1);
  await expect(page.getByText('Slower speeds also lower the pitch.')).toBeVisible();
});

test('keyboard: space plays, arrows skip', async ({ page }) => {
  await importSong(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await time(page)).toBeCloseTo(10, 1);
  await page.keyboard.press(' ');
  await page.waitForTimeout(400);
  expect(await time(page)).toBeGreaterThan(10.1);
});

test('reopens the last song from storage with cached peaks', async ({ page }) => {
  await importSong(page);
  await page.reload();
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('peaks-from')).toHaveText(/from cache/);
  expect(await time(page)).toBe(0);
});

test('rejects a file that is not audio', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(junk());
  await expect(page.getByRole('alert')).toContainText("couldn't decode");
});

test('phone: song loaded, nothing overflows', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await importSong(page, 60);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(page.getByRole('button', { name: 'Add marker' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'This device' })).toBeInViewport({ ratio: 1 });
  await page.getByTestId('waveform').tap({ position: { x: 187, y: 70 } });
  expect(Math.abs((await time(page)) - 30)).toBeLessThan(2);
  await ctx.close();
});
