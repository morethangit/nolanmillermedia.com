import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type S = { getState(): Record<string, any> };
const store = (page: Page) => page.evaluate(() => {
  const s = (globalThis as unknown as { __store: S }).__store.getState();
  return { active: s.activeLayer as string | null, markers: s.project.markers as { id: string; layerId?: string; desk?: Record<string, unknown> }[], playing: s.playing as boolean };
});

test('tap a marker row to mark on it; Space never marks; one hit can have its own desk action', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(30));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const s = (globalThis as unknown as { __store: S }).__store.getState();
    s.edit((p: any) => ({ ...p, layers: [{ id: 'A', name: 'Snare', color: '#ff3355', kind: 'hit' }, { id: 'B', name: 'Haze', color: '#33ff99', kind: 'fx' }] }));
    s.endGesture();
  });

  // Rows: Markers, Snare, Haze, 24 px each, above the intensity lane (44) and the palette lane (30).
  const box = (await page.getByTestId('waveform').boundingBox())!;
  const rowY = (i: number) => box.y + box.height - 30 - 44 - 3 * 24 + i * 24 + 12;
  await page.mouse.click(box.x + box.width * 0.5, rowY(2));
  expect((await store(page)).active).toBe('B');
  await expect(page.getByRole('button', { name: 'Start effect span' })).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.4, rowY(1));
  expect((await store(page)).active).toBe('A');
  await expect(page.getByRole('button', { name: 'Add marker' })).toContainText('Snare');
  expect((await store(page)).markers).toHaveLength(0); // tapping a row doesn't add anything

  // Space with the Mark button focused plays and pauses; it never adds a hit.
  await page.getByRole('button', { name: 'Add marker' }).focus();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await store(page)).playing).toBe(true);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await store(page)).playing).toBe(false);
  expect((await store(page)).markers).toHaveLength(0);
  // Enter on it still marks.
  await page.keyboard.press('Enter');
  const [m] = (await store(page)).markers;
  expect(m!.layerId).toBe('A');

  // Its own desk settings: Flash on executor 1.110, just for this hit.
  await page.evaluate((id) => (globalThis as unknown as { __store: S }).__store.getState().select({ kind: 'marker', id }), m!.id);
  await expect(page.locator('.desk-fields summary')).toContainText('Executor, Go'); // hits default to Go
  await page.locator('.desk-fields summary').click();
  await expect(page.getByLabel('Desk action')).toHaveValue('');
  await page.getByLabel('Desk role').selectOption('exec');
  await page.getByLabel('Desk action').selectOption('Flash');
  await page.getByLabel('Desk executor').fill('1.110');
  expect((await store(page)).markers[0]!.desk).toEqual({ role: 'exec', action: 'Flash', exec: '1.110' });
  await page.getByRole('button', { name: 'Use layer defaults' }).click();
  expect((await store(page)).markers[0]!.desk).toBeUndefined();
});
