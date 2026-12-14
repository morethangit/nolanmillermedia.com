import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wav } from './fixtures';

type A = { bpm: number; beats: number[]; engine: string; suggestedSections?: unknown[] };
type P = { analysis?: A; downbeatOffset: number; timeSignature: [number, number]; sections: { accepted: boolean; label: string }[] };
const proj = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __store: { getState(): { project: unknown } } }).__store.getState().project) as Promise<P>;
const store = <T,>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ([fn, args]) => (globalThis as unknown as { __store: { getState(): Record<string, (...a: unknown[]) => T> } }).__store.getState()[fn as string]!(...(args as unknown[])),
    [fn, args] as const,
  );

async function start(page: Page, seconds = 90) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(seconds));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
}

test.describe.configure({ mode: 'serial' });

test('analysis runs on import: tempo, grid, readout, suggestions', async ({ page }) => {
  await start(page);
  const p = await proj(page);
  expect(p.analysis!.engine).toBe('cuesketch-1');
  expect(Math.abs(p.analysis!.bpm - 120)).toBeLessThanOrEqual(1);
  // Beats land on the clicks (every 0.5 s) within 30 ms.
  for (const b of p.analysis!.beats.slice(4, 40)) expect(Math.abs(b - Math.round(b * 2) / 2)).toBeLessThan(0.03);
  await expect(page.getByTestId('bpm-readout')).toContainText('120');
  await store(page, 'seek', 10.01);
  await expect(page.getByTestId('barbeat')).toHaveText(/^\d+\.\d$/);
  expect(p.sections.length).toBeGreaterThan(1);
  expect(p.sections.every((s) => !s.accepted)).toBe(true);
  await page.getByRole('button', { name: 'Accept all' }).click();
  expect((await proj(page)).sections.every((s) => s.accepted)).toBe(true);
  // With nothing left to accept, the box folds to one line (tempo, key, time) and opens on a tap; that's remembered.
  const head = page.getByRole('button', { name: /^Tempo and key/ });
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Beat 1 is here' })).toHaveCount(0);
  await expect(head).toContainText('120.0 BPM');
  await head.click();
  await expect(page.getByRole('button', { name: 'Beat 1 is here' })).toBeVisible();
  await head.click();
  await expect(page.getByRole('button', { name: 'Beat 1 is here' })).toHaveCount(0);
});

test('half / double, time signature, beat 1, nudge, undo', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: /^½/ }).click();
  await expect(page.getByTestId('bpm')).toHaveText('60.0');
  await page.getByRole('button', { name: /^×2/ }).click();
  await expect(page.getByTestId('bpm')).toHaveText('120.0');

  await page.getByLabel('Time signature').selectOption('6/8');
  expect((await proj(page)).timeSignature).toEqual([6, 8]);
  await expect(page.getByRole('button', { name: /^÷3/ })).toBeVisible();
  await page.getByLabel('Time signature').selectOption('4/4');

  await store(page, 'seek', 12.02);
  await page.getByRole('button', { name: 'Beat 1 is here' }).click();
  let p = await proj(page);
  expect(Math.abs(p.downbeatOffset - 12)).toBeLessThan(0.03 + 2.0 * 4); // a downbeat lands on 12 s (modulo a bar)
  expect(Math.abs(((p.downbeatOffset - 12) / 2) % 1)).toBeLessThan(0.02);
  await store(page, 'seek', 12.02);
  await expect(page.getByTestId('barbeat')).toHaveText(/\.1$/);

  const before = (await proj(page)).analysis!.beats[10]!;
  await page.getByRole('button', { name: 'Move grid 10 ms later' }).click();
  p = await proj(page);
  expect(p.analysis!.beats[10]! - before).toBeCloseTo(0.01, 4);
  await page.keyboard.press('Control+z');
  expect((await proj(page)).analysis!.beats[10]!).toBeCloseTo(before, 4);
});

test('snap: split lands on the nearest beat; off leaves it exact', async ({ page }) => {
  await start(page);
  await store(page, 'seek', 20.13);
  await page.keyboard.press('s');
  let starts = (await proj(page)).sections as unknown as { start: number }[];
  expect(starts.some((s) => Math.abs(s.start - 20.0) < 0.03)).toBe(true);
  await page.getByLabel('Snap').selectOption('off');
  await store(page, 'seek', 40.13);
  await page.keyboard.press('s');
  starts = (await proj(page)).sections as unknown as { start: number }[];
  expect(starts.some((s) => Math.abs(s.start - 40.13) < 0.005)).toBe(true);
  await page.getByLabel('Snap').selectOption('beat');
});

test('import allin1 JSON replaces the grid and suggests its sections', async ({ page }) => {
  await start(page);
  const dir = join(import.meta.dirname, '../../test-results/fixtures');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'allin1.json');
  const beats = Array.from({ length: 180 }, (_, i) => +(0.25 + i * 0.5).toFixed(3));
  writeFileSync(
    file,
    JSON.stringify({
      bpm: 120,
      beats,
      downbeats: beats.filter((_, i) => i % 4 === 0),
      segments: [
        { start: 0, end: 0.2, label: 'start' },
        { start: 0.2, end: 30, label: 'intro' },
        { start: 30, end: 60, label: 'chorus' },
        { start: 60, end: 90, label: 'outro' },
      ],
    }),
  );
  await page.getByTestId('allin1-input').setInputFiles(file);
  await expect(page.getByText(/Imported allin1/)).toBeVisible();
  const p = await proj(page);
  expect(p.analysis!.engine).toBe('allin1');
  expect(p.analysis!.beats[0]).toBeCloseTo(0.25, 3);
});

test('tap tempo builds a grid', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Tap tempo…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tap tempo' });
  await sheet.getByRole('button', { name: 'Play', exact: true }).click();
  const tapper = sheet.getByRole('button', { name: 'Tap on the beat' });
  for (let i = 0; i < 10; i++) {
    await tapper.dispatchEvent('pointerdown');
    await page.waitForTimeout(500);
  }
  await expect(sheet.getByTestId('tap-bpm')).toHaveText(/^1(1[5-9]|2[0-5])\.\d$/);
  await sheet.getByRole('button', { name: 'Use this grid' }).click();
  const p = await proj(page);
  expect(p.analysis!.engine).toBe('manual');
  expect(Math.abs(p.analysis!.bpm - 120)).toBeLessThan(5);
});

test('re-analyse can be cancelled', async ({ page }) => {
  await start(page, 300);
  await page.getByRole('button', { name: 'Re-analyse' }).click();
  await page.getByRole('status').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Re-analyse' })).toBeVisible();
  expect((await proj(page)).analysis!.bpm).toBeGreaterThan(0);
});
