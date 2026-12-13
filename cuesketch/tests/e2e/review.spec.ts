import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type S = { getState(): Record<string, any> };

// Three sections with palettes and intensities, planned through the store so the test is about the review views.
async function planSong(page: Page) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(30));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 }); // analysis done, so it can't land mid-drag
  await page.evaluate(() => {
    const s = (globalThis as unknown as { __store: S }).__store.getState();
    s.edit((p: any) => ({
      ...p,
      palettes: [
        { id: 'p1', name: 'Deep blue', source: 'manual', colors: [{ hex: '#1030c0', role: 'back' }, { hex: '#f0f0ff', role: 'front' }, { hex: '#40a0ff', role: 'accent' }] },
        { id: 'p2', name: 'Fire', source: 'manual', colors: [{ hex: '#e02010', role: 'back' }, { hex: '#ffb020', role: 'accent' }, { hex: '#fff0d0', role: 'audience' }] },
      ],
      sections: [
        ['intro', 0, 10, '#4f7cff', 30, 'p1'],
        ['verse', 10, 20, '#2bb39a', 90, 'p2'],
        ['verse', 20, 30, '#2bb39a', 50, 'p1'],
      ].map(([label, start, end, color, intensity, paletteId], i) => ({ id: `s${i}`, label, start, end, color, intensity, paletteId, themeIds: [], accepted: true })),
    }));
    s.endGesture();
  });
}

test('look strip and intensity graph follow the playhead; intensity lane drags', async ({ page }) => {
  await planSong(page);
  const now = page.getByTestId('intensity-now');
  const seek = (t: number) => page.evaluate((t) => (globalThis as unknown as { __store: S }).__store.getState().seek(t), t);
  await seek(5);
  await expect(now).toHaveText('Intro · 30% · Deep blue');
  await seek(15);
  await expect(now).toHaveText('Verse 1 · 90% · Fire');
  await expect(page.locator('.ip-caption')).toContainText('peak Verse 1 90%');

  // Tapping the look strip jumps there.
  const strip = page.getByTestId('look-strip');
  const box = (await strip.boundingBox())!;
  await strip.click({ position: { x: box.width * 0.85, y: box.height / 2 } });
  await expect(now).toHaveText('Verse 2 · 50% · Deep blue');

  // Tapping the graph jumps there too, and selects that section.
  const graph = page.getByTestId('intensity-graph');
  const gb = (await graph.boundingBox())!;
  await graph.click({ position: { x: gb.width * 0.05, y: gb.height / 2 } });
  await expect(now).toHaveText('Intro · 30% · Deep blue');
  await expect(page.locator('.insp-head h2')).toHaveText('Intro');

  // Drag the third section's intensity to the top of the lane.
  const wave = page.getByTestId('waveform');
  const wb = (await wave.boundingBox())!;
  const x = wb.x + wb.width * 0.85;
  await page.mouse.move(x, wb.y + wb.height - 10);
  await page.mouse.down();
  await page.mouse.move(x, wb.y + wb.height - 42, { steps: 4 });
  await page.mouse.up();
  await seek(25);
  await expect(now).toHaveText('Verse 2 · 100% · Deep blue');
  // One undo step for the whole drag.
  await page.keyboard.press('Control+z');
  await expect(now).toHaveText('Verse 2 · 50% · Deep blue');
  await page.screenshot({ path: 'docs/phase4-review.png' });
});

test('the intensity graph can be folded away and stays folded', async ({ page }) => {
  await planSong(page);
  await page.getByRole('button', { name: 'Intensity', exact: true }).click();
  await expect(page.getByTestId('intensity-graph')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Intensity', exact: true })).toHaveAttribute('aria-expanded', 'false');
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('review views fit on a phone', async ({ page }) => {
    await planSong(page);
    await page.evaluate(() => (globalThis as unknown as { __store: S }).__store.getState().seek(15));
    await expect(page.getByTestId('intensity-now')).toHaveText('Verse 1 · 90% · Fire');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'docs/phase4-phone.png', fullPage: true });
  });
});
