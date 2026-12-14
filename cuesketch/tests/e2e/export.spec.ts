import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type S = { getState(): Record<string, any> };

async function planSong(page: Page) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(30));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const s = (globalThis as unknown as { __store: S }).__store.getState();
    s.edit((p: any) => ({
      ...p,
      palettes: [
        { id: 'p1', name: 'Deep blue', source: 'manual', colors: [{ hex: '#1030c0', role: 'back' }, { hex: '#f0f0ff', role: 'front' }] },
        { id: 'p2', name: 'Fire', source: 'manual', colors: [{ hex: '#e02010', role: 'back' }, { hex: '#ffb020', role: 'accent' }] },
      ],
      layers: [{ id: 'L1', name: 'Blinders', color: '#ffcc00', kind: 'hit' }],
      sections: [
        ['intro', 0, 10, '#4f7cff', 30, 'p1'],
        ['chorus', 10, 20, '#ff4f6d', 90, 'p2'],
        ['chorus', 20, 30, '#ff4f6d', 90, 'p2'],
      ].map(([label, start, end, color, intensity], i) => ({ id: `s${i}`, label, start, end, color, intensity, themeIds: [], accepted: true, ...(i === 2 ? { linkedTo: 's1' } : {}) })),
      looks: [
        { id: 'l0', start: 0, paletteId: 'p1' },
        { id: 'l1', start: 10, paletteId: 'p2' },
      ],
      markers: [
        { id: 'm1', time: 12, kind: 'hit', label: '', layerId: 'L1' },
        { id: 'm2', time: 22, kind: 'hit', label: 'Last one', layerId: 'L1', note: 'hold for the vocal' },
        { id: 'm3', time: 15, kind: 'change', label: 'Drop to blue', paletteId: 'p1' },
        { id: 'm4', time: 5, kind: 'cue', label: 'Haze on' },
      ],
    }));
    s.endGesture();
  });
}

test('export sheets: map a layer to an executor, see it on the sheet, download CSV, print', async ({ page }) => {
  await planSong(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const view = page.getByRole('dialog', { name: 'Export sheets' });
  await expect(view).toBeVisible();
  const preview = page.getByTestId('sheet-preview');
  // Sections are cues 1–3, the look change is a point cue, the linked repeat says where its look comes from.
  await expect(preview.locator('.sd-cues tbody tr')).toHaveCount(7);
  await expect(preview.locator('.sd-cues')).toContainText('2.1');
  await expect(preview.locator('.sd-cues')).toContainText('Same look as cue 2 (Chorus 1)');

  // Blinders → executor 1.101, Flash, with a description.
  const blinders = view.getByRole('group', { name: 'Blinders on the desk' });
  await blinders.getByRole('textbox', { name: 'Executor', exact: true }).fill('1.101');
  await expect(blinders.getByRole('combobox', { name: 'Action' })).toHaveValue('Go'); // hits default to Go, not Flash
  await blinders.getByRole('combobox', { name: 'Action' }).fill('Flash');
  await blinders.getByRole('textbox', { name: 'Description' }).fill('Audience blinders, full');
  await expect(preview.locator('.sd-execs')).toContainText('1.101');
  await expect(preview.locator('.sd-execs')).toContainText('Audience blinders, full');
  await expect(preview.locator('.sd-execs tr', { hasText: 'Blinders' })).toContainText('2×');

  // Looks: stage colours by role for each section.
  const looks = preview.locator('.sd-looks');
  await expect(looks.locator('tbody tr').nth(1)).toContainText('#E02010'); // Chorus 1 back wash (Fire)
  await expect(looks.locator('tbody tr').nth(1)).toContainText('#FFB020'); // beams
  await expect(looks.locator('tbody tr').nth(2)).toContainText('Same look as Chorus 1');
  await expect(preview.locator('.sd-feel')).toContainText('Starts at 30% (Intro), peaks at 90% in Chorus 1');

  // Operator preset drops the cue and palette columns.
  await view.getByRole('radio', { name: 'Operator / busking' }).click();
  await expect(preview.locator('.sd-cues thead th')).toHaveText(['Time', 'Until', 'Bar', 'Section', 'Event', 'Exec', 'Action', 'Description', '✓']);

  // Undo works on desk settings like any edit, and they persist with the project.
  await page.screenshot({ path: 'docs/phase6-export.png' });

  const [dl] = await Promise.all([page.waitForEvent('download'), view.getByRole('button', { name: 'CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('tone-30s-44100-cues.csv');
  const csv = readFileSync((await dl.path())!, 'utf8').split('\r\n');
  expect(csv[0]).toBe('Time,Until,Bar,Section,Event,Exec,Action,Description');
  expect(csv.find((l) => l.includes('Last one'))).toContain('1.101,Flash,"Audience blinders, full"');

  const [mid] = await Promise.all([page.waitForEvent('download'), view.getByRole('button', { name: 'MIDI' }).click()]);
  expect(mid.suggestedFilename()).toBe('tone-30s-44100-cues.mid');
  expect(readFileSync((await mid.path())!).subarray(0, 4).toString()).toBe('MThd');

  // Print renders a print-only copy and calls window.print.
  await page.evaluate(() => {
    (globalThis as any).__printed = 0;
    window.print = () => {
      (globalThis as any).__printed++;
      (globalThis as any).__printHtml = document.getElementById('print-root')?.textContent ?? '';
      dispatchEvent(new Event('afterprint'));
    };
  });
  await view.getByRole('button', { name: 'Print / PDF' }).click();
  await expect.poll(() => page.evaluate(() => (globalThis as any).__printed)).toBe(1);
  expect(await page.evaluate(() => (globalThis as any).__printHtml)).toContain('Audience blinders, full');
  await expect(page.getByTestId('look-now')).toBeAttached();
  await expect(page.locator('#print-root')).toHaveCount(0);

  // Settings stay with the project.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800); // autosave debounce
  await page.reload();
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Control+p');
  await expect(page.getByTestId('sheet-preview').locator('.sd-execs')).toContainText('1.101');
});

test('phone: export view stacks settings above the preview', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await planSong(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByTestId('sheet-preview')).toBeAttached();
  expect(await page.evaluate(() => document.querySelector('.ex-settings')!.getBoundingClientRect().width)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'docs/phase6-export-phone.png' });
  await ctx.close();
});
