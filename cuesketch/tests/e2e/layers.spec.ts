import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type P = { sections: { id: string; start: number }[]; markers: { id: string; time: number; layerId?: string; label: string }[]; layers: { id: string; name: string; hidden?: boolean }[] };
const proj = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __store: { getState(): { project: unknown } } }).__store.getState().project) as Promise<P>;
const seek = (page: Page, t: number) =>
  page.evaluate((t) => (globalThis as unknown as { __store: { getState(): { seek(t: number): void } } }).__store.getState().seek(t), t);

test('layers: add, mark onto one, switch, hide, copy to repeats', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(120));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  const stage = page.locator('.stage');
  const h0 = (await stage.boundingBox())!.height;

  // Sections: Intro | Chorus 20–50 | Verse | Chorus 80–… (replace the suggestions).
  await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { edit(f: (p: object) => object): void } } }).__store.getState().edit((p) => ({ ...p, sections: [] })));
  for (const t of [20, 50, 80]) {
    await seek(page, t);
    await page.keyboard.press('s');
  }
  const box = (await page.getByTestId('waveform').boundingBox())!;
  for (const t of [30, 90]) {
    await page.mouse.click(box.x + (t / 120) * box.width, box.y + 22 + 17);
    await page.getByRole('radio', { name: 'Chorus' }).click();
  }
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: /^Marker layer/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Marker layers' });
  await sheet.getByLabel('New layer name').fill('Snare');
  await sheet.getByRole('button', { name: 'Add layer' }).click();
  await sheet.getByLabel('New layer name').fill('Blinders');
  await sheet.getByRole('button', { name: 'Add layer' }).click();
  await expect(sheet.getByRole('radio', { name: 'Mark on Blinders' })).toBeChecked();
  await sheet.getByRole('radio', { name: 'Mark on Snare' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Add marker' })).toContainText('Snare');
  expect((await stage.boundingBox())!.height).toBeGreaterThan(h0 + 20); // rows for Markers, Snare, Blinders

  await seek(page, 22);
  await page.keyboard.press('m');
  let p = await proj(page);
  const snare = p.layers.find((l) => l.name === 'Snare')!;
  expect(p.markers.at(-1)!.layerId).toBe(snare.id);

  // The marker inspector: copy to the other chorus, 2 s in.
  await expect(page.getByRole('button', { name: /Copy to every repeat/ })).toBeVisible();
  await page.getByRole('button', { name: /Copy to every repeat/ }).click();
  p = await proj(page);
  const snares = p.markers.filter((m) => m.layerId === snare.id).map((m) => Math.round(m.time));
  expect(snares).toEqual([22, 82]);

  // Shift+0: back to the general row. Shift+2: Blinders.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Digit0');
  await seek(page, 60);
  await page.keyboard.press('m');
  p = await proj(page);
  expect(p.markers.find((m) => Math.round(m.time) === 60)!.layerId).toBeUndefined();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Shift+Digit2');
  await expect(page.getByRole('button', { name: 'Add marker' })).toContainText('Blinders');

  // Hide Snare: next-marker skips its markers.
  await page.getByRole('button', { name: /^Marker layer/ }).click();
  await sheet.getByRole('button', { name: 'Hide' }).first().click();
  await page.keyboard.press('Escape');
  await seek(page, 0);
  await page.getByRole('button', { name: 'Next marker' }).click();
  expect(Math.round(await page.evaluate(() => (globalThis as unknown as { __engine: { time: number } }).__engine.time))).toBe(60);

  // Reload keeps layers and the active one.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Add marker' })).toContainText('Blinders', { timeout: 30_000 });
  p = await proj(page);
  expect(p.layers.map((l) => [l.name, !!l.hidden])).toEqual([['Snare', true], ['Blinders', false]]);
});
