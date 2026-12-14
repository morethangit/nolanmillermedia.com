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
        ['intro', 0, 10, '#4f7cff', 30],
        ['verse', 10, 20, '#2bb39a', 90],
        ['verse', 20, 30, '#2bb39a', 50],
      ].map(([label, start, end, color, intensity], i) => ({ id: `s${i}`, label, start, end, color, intensity, themeIds: [], accepted: true })),
      looks: [
        { id: 'l0', start: 0, paletteId: 'p1' },
        { id: 'l1', start: 10, paletteId: 'p2' },
        { id: 'l2', start: 20, paletteId: 'p1' },
      ],
    }));
    s.endGesture();
  });
}

test('palette lane, intensity graph and start/end intensity points', async ({ page }) => {
  await planSong(page);
  const now = page.getByTestId('intensity-now');
  const seek = (t: number) => page.evaluate((t) => (globalThis as unknown as { __store: S }).__store.getState().seek(t), t);
  const state = () =>
    page.evaluate(() => {
      const p = (globalThis as unknown as { __store: S }).__store.getState().project;
      return { looks: p.looks.map((r: any) => [Math.round(r.start), r.paletteId ?? null]), s2: [p.sections[2].intensity, p.sections[2].intensityEnd ?? p.sections[2].intensity] };
    });
  await seek(5);
  await expect(now).toHaveText('Intro · 30% · Deep blue');
  await seek(15);
  await expect(now).toHaveText('Verse 1 · 90% · Fire');
  await expect(page.locator('.ip-caption')).toContainText('peak Verse 1 90%');

  // Tapping the graph jumps there, and selects that section.
  const graph = page.getByTestId('intensity-graph');
  const gb = (await graph.boundingBox())!;
  await graph.click({ position: { x: gb.width * 0.05, y: gb.height / 2 } });
  await expect(now).toHaveText('Intro · 30% · Deep blue');
  await expect(page.locator('.insp-head h2')).toHaveText('Intro');

  // The palette lane is the bottom band: tap a stretch to select it, split it with P, pick a palette with a number.
  const wave = page.getByTestId('waveform');
  const wb = (await wave.boundingBox())!;
  await page.mouse.click(wb.x + wb.width * 0.85, wb.y + wb.height - 12);
  await expect(page.locator('.insp-head h2')).toHaveText('Palette 3 of 3');
  await seek(25);
  await page.keyboard.press('p');
  await expect(page.locator('.insp-head h2')).toHaveText('Palette 4 of 4');
  await page.keyboard.press('2');
  expect((await state()).looks).toEqual([[0, 'p1'], [10, 'p2'], [20, 'p1'], [25, 'p2']]);
  await seek(27);
  await expect(now).toHaveText('Verse 2 · 50% · Fire');
  // Removing the split merges it back into the stretch before.
  await page.getByRole('button', { name: 'Remove split' }).click();
  expect((await state()).looks).toEqual([[0, 'p1'], [10, 'p2'], [20, 'p1']]);

  // Intensity lane (just above the palette lane): drag the middle of a section to move the whole line...
  const lane = wb.y + wb.height - 30; // bottom of the intensity lane
  const x = wb.x + wb.width * 0.83;
  await page.mouse.move(x, lane - 6);
  await page.mouse.down();
  await page.mouse.move(x, lane - 38, { steps: 4 });
  await page.mouse.up();
  const both = (await state()).s2;
  expect(both[0]).toBeGreaterThan(50);
  expect(both[0]).toBe(both[1]);
  // ...one undo step for the whole drag.
  await page.keyboard.press('Control+z');
  expect((await state()).s2).toEqual([50, 50]);

  // Near the end, only the end point moves: a build.
  const xe = wb.x + wb.width * 0.985;
  await page.mouse.move(xe, lane - 20);
  await page.mouse.down();
  await page.mouse.move(xe, lane - 42, { steps: 4 });
  await page.mouse.up();
  const ramp = (await state()).s2;
  expect(ramp[0]).toBe(50);
  expect(ramp[1]).toBeGreaterThan(80);
  await expect(page.getByTestId('section-intensity')).toHaveText(`50 → ${ramp[1]}%`);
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
