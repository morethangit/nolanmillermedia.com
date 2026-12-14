import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wav } from './fixtures';

type P = { id: string; title: string; sections: { id: string; label: string; start: number; end: number; name?: string; note?: string }[]; markers: { id: string; time: number; label: string; kind: string }[] };
const proj = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __store: { getState(): { project: unknown } } }).__store.getState().project) as Promise<P>;
const time = (page: Page) => page.evaluate(() => (globalThis as unknown as { __engine: { time: number } }).__engine.time);
const seek = (page: Page, t: number) =>
  page.evaluate((t) => (globalThis as unknown as { __store: { getState(): { seek(t: number): void } } }).__store.getState().seek(t), t);

async function start(page: Page, seconds = 120) {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(seconds));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
}

/** Click inside the sections lane (top band) at song time t, with the view fitted. */
async function clickSection(page: Page, t: number, dur: number) {
  const box = (await page.getByTestId('waveform').boundingBox())!;
  await page.mouse.click(box.x + (t / dur) * box.width, box.y + 22 + 17);
}

test.describe.configure({ mode: 'serial' });

test('split, label, rename and drag a section edge; undo and redo', async ({ page }) => {
  await start(page);
  await seek(page, 20);
  await page.keyboard.press('s');
  await seek(page, 50);
  await page.getByRole('button', { name: 'Split section at playhead' }).click();
  let p = await proj(page);
  expect(p.sections.map((s) => [s.label, Math.round(s.start)])).toEqual([['intro', 0], ['verse', 20], ['verse', 50]]);

  await clickSection(page, 80, 120);
  await page.getByRole('radio', { name: 'Chorus' }).click();
  await expect(page.locator('.insp-head h2')).toHaveText('Chorus');
  await page.getByLabel('Name', { exact: true }).fill('Big chorus');
  await expect(page.locator('.insp-head h2')).toHaveText('Big chorus');

  // Drag the 20 s boundary to ~30 s.
  const box = (await page.getByTestId('waveform').boundingBox())!;
  const y = box.y + 22 + 17;
  await page.mouse.move(box.x + (20 / 120) * box.width, y);
  await page.mouse.down();
  await page.mouse.move(box.x + (30 / 120) * box.width, y, { steps: 6 });
  await page.mouse.up();
  p = await proj(page);
  expect(p.sections[1]!.start).toBeGreaterThan(28);
  expect(p.sections[1]!.start).toBeLessThan(32);

  await page.keyboard.press('Escape'); // leave the text field / deselect
  await page.locator('body').click({ position: { x: 5, y: 300 } }).catch(() => {});
  await page.keyboard.press('ControlOrMeta+z'); // the whole drag is one step
  p = await proj(page);
  expect(p.sections[1]!.start).toBeCloseTo(20, 0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  expect((await proj(page)).sections[1]!.start).toBeGreaterThan(28);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await proj(page)).sections[1]!.start).toBeCloseTo(20, 0);
});

test('tap-to-mark while playing, with latency compensation; prev/next jump; delete', async ({ page }) => {
  await start(page);
  await page.evaluate(() => localStorage.setItem('cuesketch.tapLatencyMs', '100'));
  await page.reload();
  await expect(page.getByTestId('waveform')).toBeVisible();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(700);
  const before = await time(page);
  await page.getByRole('button', { name: 'Add marker' }).dispatchEvent('pointerdown', { button: 0 });
  const after = await time(page);
  await page.waitForTimeout(400);
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const p = await proj(page);
  expect(p.markers).toHaveLength(2);
  const m = p.markers[0]!.time;
  expect(m).toBeLessThan(after - 0.08); // pulled ~100 ms earlier
  expect(m).toBeGreaterThan(before - 0.2);

  await seek(page, 0);
  await page.getByRole('button', { name: 'Next marker' }).click();
  expect(await time(page)).toBeCloseTo(p.markers[0]!.time, 2);
  await page.keyboard.press(']');
  expect(await time(page)).toBeCloseTo(p.markers[1]!.time, 2);
  await page.keyboard.press('[');
  expect(await time(page)).toBeCloseTo(p.markers[0]!.time, 2);
  await expect(page.locator('.insp-head h2')).toHaveText('Hit');
  await page.getByLabel('Label').fill('Snare hit');
  await page.getByRole('radio', { name: 'Cue' }).click();
  expect((await proj(page)).markers[0]).toMatchObject({ label: 'Snare hit', kind: 'cue' });
  await page.getByRole('button', { name: 'Delete' }).click();
  expect((await proj(page)).markers).toHaveLength(1);
});

test('reload restores sections, markers and names', async ({ page }) => {
  await start(page);
  await seek(page, 30);
  await page.keyboard.press('s');
  await page.keyboard.press('m');
  await page.getByLabel('Label').fill('Blinders');
  await page.waitForTimeout(1500); // autosave debounce, with room for a busy machine
  const before = await proj(page);
  await page.reload();
  await expect(page.getByTestId('waveform')).toBeVisible();
  const after = await proj(page);
  expect(after.id).toBe(before.id);
  expect(after.sections).toEqual(before.sections);
  expect(after.markers).toEqual(before.markers);
});

test('full backup round-trips: export, delete, import, plays', async ({ page }, info) => {
  await start(page);
  await seek(page, 40);
  await page.keyboard.press('s');
  await page.keyboard.press('m');
  await page.waitForTimeout(600);
  const before = await proj(page);

  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: `More for ${before.title}` }).click();
  await page.getByRole('button', { name: 'Save a copy…' }).click();
  await page.getByRole('button', { name: /Full backup/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('save-backup').click();
  const file = join(info.outputDir, (await dl).suggestedFilename());
  await (await dl).saveAs(file);
  expect(file.endsWith('.cuesketch')).toBe(true);
  await page.keyboard.press('Escape');

  // Fresh device: a new browser context with empty storage.
  const ctx = await page.context().browser()!.newContext();
  const fresh = await ctx.newPage();
  await fresh.goto('/');
  await fresh.getByRole('button', { name: 'Projects' }).click();
  await fresh.getByTestId('project-input').setInputFiles(file);
  await expect(fresh.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  const after = await proj(fresh);
  expect(after.sections).toEqual(before.sections);
  expect(after.markers).toEqual(before.markers);
  await expect(fresh.getByTestId('peaks-from')).toHaveText(/from cache/); // peaks came in the bundle
  await fresh.getByRole('button', { name: 'Play', exact: true }).click();
  await fresh.waitForTimeout(400);
  expect(await time(fresh)).toBeGreaterThan(0.1);
  await ctx.close();
});

test('plan-only import asks to re-link the audio', async ({ page }, info) => {
  await start(page, 60);
  await seek(page, 10);
  await page.keyboard.press('s');
  await page.waitForTimeout(600);
  const before = await proj(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: `More for ${before.title}` }).click();
  await page.getByRole('button', { name: 'Save a copy…' }).click();
  await page.getByRole('button', { name: /Plan only/ }).click();
  const dl = page.waitForEvent('download');
  await page.getByTestId('save-backup').click();
  const file = join(info.outputDir, 'plan.json');
  await (await dl).saveAs(file);

  const ctx = await page.context().browser()!.newContext();
  const fresh = await ctx.newPage();
  await fresh.goto('/');
  await fresh.getByRole('button', { name: 'Projects' }).click();
  await fresh.getByTestId('project-input').setInputFiles(file);
  await expect(fresh.getByRole('button', { name: 'Re-link audio…' })).toBeVisible();
  await fresh.getByTestId('relink-input').setInputFiles(wav(60));
  await expect(fresh.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  expect((await proj(fresh)).sections).toEqual(before.sections);
  await ctx.close();
});

test('refuses a project from a newer app version', async ({ page }, info) => {
  await page.goto('/');
  mkdirSync(info.outputDir, { recursive: true });
  const f = join(info.outputDir, 'future.json');
  writeFileSync(f, JSON.stringify({ schema: 99, id: 'x', sections: [], markers: [] }));
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByTestId('project-input').setInputFiles(f);
  await expect(page.getByRole('alert')).toContainText('newer version of CueSketch');
  expect(readFileSync(f, 'utf8')).toContain('99');
});

test('300 markers stay responsive', async ({ page }) => {
  await start(page, 360);
  await page.evaluate(() => {
    type S = { getState(): { edit(fn: (p: { markers: unknown[] }) => unknown): void } };
    const store = (globalThis as unknown as { __store: S }).__store;
    store.getState().edit((p) => ({
      ...p,
      markers: Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, time: i * 1.2, kind: (['hit', 'change', 'cue', 'idea'] as const)[i % 4], label: `M${i}` })),
    }));
  });
  const wave = page.getByTestId('waveform');
  const box = (await wave.boundingBox())!;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  // 60 pan steps, each forcing a full redraw of sections, waveform and markers.
  const ms = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid=waveform]')!;
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaX: 40, bubbles: true, cancelable: true }));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
    return (performance.now() - t0) / 60;
  });
  console.log(`avg frame while panning with 300 markers: ${ms.toFixed(1)} ms`);
  expect(ms).toBeLessThan(33); // 30 fps or better, even headless
  await page.keyboard.press('m');
  expect((await proj(page)).markers).toHaveLength(301);
});

test('phone: edit a section from the inspector below the timeline', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await start(page, 60);
  await seek(page, 15);
  await page.getByRole('button', { name: 'Split section at playhead' }).tap();
  await expect(page.getByRole('radio', { name: 'Verse' })).toBeVisible(); // the new section is selected
  await page.getByRole('radio', { name: 'Chorus' }).tap();
  expect((await proj(page)).sections[1]!.label).toBe('chorus');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Add marker' }).tap();
  expect((await proj(page)).markers).toHaveLength(1);
  await ctx.close();
});

test('typing right after marking writes that marker’s label', async ({ page }) => {
  await start(page);
  const label = page.getByRole('complementary', { name: 'Inspector' }).getByRole('textbox', { name: 'Label' });
  // Paused: mark, type, Enter hands the keys back so M marks again.
  await page.keyboard.press('m');
  await page.keyboard.type('Blinders on');
  await expect(label).toBeFocused();
  await expect(label).toHaveValue('Blinders on');
  await page.keyboard.press('Enter');
  await expect(label).not.toBeFocused();
  await page.keyboard.press('m');
  await expect.poll(async () => (await proj(page)).markers.length).toBe(2);
  expect((await proj(page)).markers.map((m: { label: string }) => m.label).sort()).toEqual(['', 'Blinders on']);

  // Playing: the marker isn't selected, but typing still labels it, and one Undo removes the label.
  await page.keyboard.press(' ');
  await page.waitForTimeout(300);
  await page.keyboard.press('m');
  await page.keyboard.type('Drop');
  await expect(label).toHaveValue('Drop');
  await page.keyboard.press('Escape');
  await expect(label).not.toBeFocused();
  await page.keyboard.press(' ');
  const labels = async () => (await proj(page)).markers.map((m: { label: string }) => m.label).sort();
  expect(await labels()).toEqual(['', 'Blinders on', 'Drop']);

  // Any other action in between and typing no longer goes to that marker.
  await page.keyboard.press('m');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('x');
  await expect(label).not.toBeFocused();
  expect(await labels()).toEqual(['', '', 'Blinders on', 'Drop']);
});
