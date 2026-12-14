import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type S = { getState(): Record<string, any> };
const st = (page: Page) => page.evaluate(() => { const s = (globalThis as unknown as { __store: S }).__store.getState(); return { markers: s.project.markers as { id: string; time: number; duration?: number; kind: string; layerId?: string }[], openSpan: s.openSpan as string | null }; });

async function start(page: Page) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(30));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  // An effect layer, made the active one.
  await page.getByRole('button', { name: /Marker layer/ }).click();
  await page.getByLabel('New layer name').fill('Phaser');
  await page.getByRole('button', { name: 'Add layer' }).click();
  await page.getByLabel('Phaser marker kind').selectOption('fx');
  await page.getByRole('radio', { name: 'Mark on Phaser' }).click();
  await page.keyboard.press('Escape');
}

test('effect spans: start and end while playing, one bar when paused, drag the end, export Until', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('button', { name: 'Start effect span' })).toBeVisible();

  // Playing: Mark starts it, Mark again ends it.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(400);
  await page.keyboard.press('m');
  await expect(page.getByRole('button', { name: 'End effect span' })).toBeVisible();
  await page.waitForTimeout(1000);
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  let s = await st(page);
  expect(s.openSpan).toBeNull();
  expect(s.markers).toHaveLength(1);
  expect(s.markers[0]!.kind).toBe('fx');
  expect(s.markers[0]!.duration!).toBeGreaterThan(0.8);
  expect(s.markers[0]!.duration!).toBeLessThan(1.6);

  // Pausing ends an open span too.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('m');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  s = await st(page);
  expect(s.openSpan).toBeNull();
  expect(s.markers[1]!.duration!).toBeGreaterThan(0.3);

  // Paused: one bar (120 BPM, 4/4 = 2 s), selected for editing.
  await page.evaluate(() => (globalThis as unknown as { __store: S }).__store.getState().seek(20));
  await page.keyboard.press('m');
  s = await st(page);
  const span = s.markers.find((m) => Math.abs(m.time - 20) < 0.3)!;
  expect(span.duration).toBeCloseTo(2, 1);
  await expect(page.locator('.insp-head h2')).toHaveText('Phaser');

  // Drag its end out to ~24 s (snaps to the beat grid).
  const box = (await page.getByTestId('waveform').boundingBox())!;
  const fit = await page.evaluate(() => { const v = (globalThis as unknown as { __store: S }).__store.getState().view; return { start: v.start as number, pps: v.pxPerSec as number }; });
  const xAt = (t: number) => box.x + (t - fit.start) * fit.pps;
  // Marker rows: the general row, then Phaser.
  const rowY = box.y + box.height - 30 - 44 - 24 + 12; // above the palette lane and the intensity lane
  await page.mouse.move(xAt(span.time + span.duration!) - 1, rowY);
  await page.mouse.down();
  await page.mouse.move(xAt(24), rowY, { steps: 5 });
  await page.mouse.up();
  s = await st(page);
  const after = s.markers.find((m) => m.id === span.id)!;
  expect(after.time + after.duration!).toBeCloseTo(24, 0);
  await page.screenshot({ path: 'docs/phase6-spans.png' });

  // The cue sheet shows where it ends.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const preview = page.getByTestId('sheet-preview');
  await expect(preview.locator('.sd-cues thead th', { hasText: 'Until' })).toBeVisible();
  await expect(preview.locator('.sd-cues tr', { hasText: '0:20.0' })).toContainText('0:24.0');
  await expect(preview.locator('.sd-execs tr', { hasText: 'Phaser' })).toContainText('3×');
});
