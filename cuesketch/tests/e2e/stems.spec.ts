import { expect, test, type Page } from '@playwright/test';
import { stem, wav } from './fixtures';

type S = { getState(): Record<string, any> };
const RULER = 22;
const state = (page: Page) =>
  page.evaluate(() => {
    const g = globalThis as unknown as { __store: S; __engine: { kind: string; gains(): Record<string, number>; drift(): number } };
    const s = g.__store.getState();
    return {
      title: s.project?.title as string,
      stems: (s.project?.audio.stems ?? []) as { id: string; kind: string; label: string; muted: boolean; solo: boolean; analysis?: unknown }[],
      mixFromStems: !!s.project?.audio.mixFromStems,
      lanes: Object.keys(s.song?.stemPeaks ?? {}).length,
      busy: s.stemsBusy as string | null,
      kind: g.__engine.kind,
      gains: g.__engine.gains(),
      markers: (s.project?.markers ?? []) as { time: number; layerId?: string }[],
      layers: (s.project?.layers ?? []) as { id: string; name: string }[],
    };
  });

const files = () => [
  stem('Test Song - Drums.wav', 'drums', 20),
  stem('Test Song - Bass.wav', 'bass', 20),
  stem('Test Song - Vocals.wav', 'vocals', 20),
];

test('start from stems: one song, mixer mute/solo drive the engine, suggest hits from drums', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('import-stems-input').setInputFiles(files());
  await expect.poll(async () => (await state(page)).lanes, { timeout: 30_000 }).toBe(3);
  let s = await state(page);
  expect(s.title).toBe('Test Song');
  expect(s.mixFromStems).toBe(true);
  expect(s.stems.map((x) => x.kind).sort()).toEqual(['bass', 'drums', 'vocals']);
  expect(s.kind).toBe('buffer');
  const id = (k: string) => s.stems.find((x) => x.kind === k)!.id;
  // The mix of stems is muted; every stem plays.
  expect(s.gains.mix).toBe(0);
  expect(s.gains[id('drums')]).toBe(1);

  await page.getByRole('button', { name: 'Stems (3)' }).click();
  const sheet = page.getByRole('dialog', { name: 'Stems' });
  await sheet.getByRole('button', { name: 'Mute Bass' }).click();
  s = await state(page);
  expect(s.gains[id('bass')]).toBe(0);
  expect(s.gains[id('vocals')]).toBe(1);

  // "Listen for: Hits" solos the drums.
  await sheet.getByRole('button', { name: 'Hits', exact: true }).click();
  s = await state(page);
  expect(s.gains[id('drums')]).toBe(1);
  expect(s.gains[id('vocals')]).toBe(0);
  await sheet.getByRole('button', { name: 'Everything' }).click();
  s = await state(page);
  expect(s.gains[id('vocals')]).toBe(1);
  expect(s.gains[id('bass')]).toBe(1); // every stem back on
  await sheet.getByRole('button', { name: 'Mute Bass' }).click();

  // Plays in step.
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => (globalThis as any).__engine.time)).toBeGreaterThan(0.3);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  // Suggest hits from the drums: a click every 0.5 s.
  await page.getByRole('button', { name: 'Stems (3)' }).click();
  await sheet.getByRole('button', { name: 'Suggest hits from Drums' }).click();
  const add = sheet.getByRole('button', { name: /^Add \d+ markers?$/ });
  const n = Number((await add.textContent())!.match(/\d+/)![0]);
  expect(n).toBeGreaterThan(25);
  expect(n).toBeLessThanOrEqual(41);
  await add.click();
  s = await state(page);
  const layer = s.layers.find((l) => l.name === 'Drums hits')!;
  const hits = s.markers.filter((m) => m.layerId === layer.id);
  expect(hits.length).toBe(n);
  // Each lands on a click (multiples of 0.5 s), within 40 ms.
  for (const h of hits) expect(Math.abs(h.time - Math.round(h.time * 2) / 2)).toBeLessThan(0.04);

  // Undo takes them away in one step.
  await sheet.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('Control+z');
  s = await state(page);
  expect(s.markers.filter((m) => m.layerId === layer.id)).toHaveLength(0);

  // Mixer settings survive a reload.
  await page.waitForTimeout(1500);
  await page.reload();
  await expect.poll(async () => (await state(page)).lanes, { timeout: 30_000 }).toBe(3);
  s = await state(page);
  expect(s.stems.find((x) => x.kind === 'bass')!.muted).toBe(true);
  expect(s.gains[id('bass')]).toBe(0);

  // The full mix and the stems are either/or: turning the mix on mutes every stem...
  const box = (await page.getByTestId('waveform').boundingBox())!;
  // The "Full mix" tag sits at the top-left of the waveform, under the ruler and the section lane.
  await page.mouse.click(box.x + 30, box.y + RULER + 34 + 10);
  s = await state(page);
  expect(s.gains.mix).toBe(1);
  expect(s.stems.map((x) => s.gains[x.id])).toEqual([0, 0, 0]);
  // ...and tapping anywhere on a stem's lane turns it on and the mix off.
  const order = s.stems.map((x) => x.kind);
  const lane = (k: string) => box.y + box.height - 30 - 44 - 34 - 90 + order.indexOf(k) * 30 + 15;
  await page.mouse.click(box.x + box.width * 0.6, lane('vocals'));
  s = await state(page);
  expect(s.gains.mix).toBe(0);
  expect(s.gains[id('vocals')]).toBe(1);
  expect(s.gains[id('drums')]).toBe(0);
  // Tap again: off.
  await page.mouse.click(box.x + box.width * 0.3, lane('vocals'));
  s = await state(page);
  expect(s.gains[id('vocals')]).toBe(0);
});

test('add stems to a song, streamed playback stays in sync', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(20));
  await expect(page.getByTestId('waveform')).toBeVisible();
  await page.evaluate(() => (globalThis as any).__store.getState().setEngineChoice('media'));
  await page.getByRole('button', { name: 'Stems', exact: true }).click();
  await page.getByTestId('stems-input').setInputFiles(files());
  await expect.poll(async () => (await state(page)).lanes, { timeout: 30_000 }).toBe(3);
  const s = await state(page);
  expect(s.mixFromStems).toBe(false);
  expect(s.kind).toBe('media');
  expect(Object.keys(s.gains)).toHaveLength(4);
  await page.getByRole('dialog', { name: 'Stems' }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1500);
  const drift = await page.evaluate(() => (globalThis as any).__engine.drift());
  expect(drift).toBeLessThan(0.05);
  const t = await page.evaluate(() => (globalThis as any).__engine.time);
  expect(t).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.evaluate(() => (globalThis as any).__store.getState().setEngineChoice('auto'));
});
