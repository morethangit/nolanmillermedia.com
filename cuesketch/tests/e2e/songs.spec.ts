import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type Doc = { id: string; title: string; currentSongId: string; songs: { id: string; title: string; markers: unknown[] }[]; layers: { name: string }[] };
const doc = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { __store: { getState(): { doc: unknown } } }).__store.getState().doc) as Promise<Doc>;
const call = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([fn, args]) => (globalThis as unknown as { __store: { getState(): Record<string, (...a: unknown[]) => unknown> } }).__store.getState()[fn as string]!(...(args as unknown[])), [fn, args] as const);

test('a project holds several songs: add, switch, shared layers, reorder, remove, reload, backup', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(20));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: /^Songs in/ }).click();
  await page.getByLabel('Project name').fill('Sunday set');
  await page.getByTestId('add-songs-input').setInputFiles([wav(30), wav(45)]);
  await expect(page.getByText(/Added 2 songs to “Sunday set”/)).toBeVisible({ timeout: 30_000 });
  let d = await doc(page);
  expect(d.title).toBe('Sunday set');
  expect(d.songs.map((s) => s.title)).toEqual(['tone-20s-44100', 'tone-30s-44100', 'tone-45s-44100']);
  expect(d.currentSongId).toBe(d.songs[1]!.id);
  await expect(page.getByRole('button', { name: /^Songs in/ })).toContainText('2/3');

  // A marker and a layer in song 2; the layer is shared, the marker isn't.
  await call(page, 'seek', 5);
  await page.keyboard.press('m');
  await page.getByRole('button', { name: /^Marker layer/ }).click();
  await page.getByLabel('New layer name').fill('Snare');
  await page.getByRole('button', { name: 'Add layer' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('PageUp');
  await expect(page.getByRole('button', { name: /^Songs in/ })).toContainText('1/3');
  expect(await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { project: { markers: unknown[]; layers: unknown[] } } } }).__store.getState().project.markers.length)).toBe(0);
  await expect(page.getByRole('button', { name: /^Marker layer/ })).toContainText('Snare');
  d = await doc(page);
  expect(d.songs[1]!.markers).toHaveLength(1);
  expect(d.layers.map((l) => l.name)).toEqual(['Snare']);

  // Reorder and remove from the songs sheet.
  await page.getByRole('button', { name: /^Songs in/ }).click();
  await page.getByRole('button', { name: 'Move tone-45s-44100 up' }).click();
  page.once('dialog', (dlg) => void dlg.accept());
  await page.getByRole('button', { name: 'Remove tone-20s-44100' }).click();
  await expect(page.getByRole('button', { name: 'Remove tone-20s-44100' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  d = await doc(page);
  expect(d.songs.map((s) => s.title)).toEqual(['tone-45s-44100', 'tone-30s-44100']);

  // Open song 2, reload: same project and song.
  await call(page, 'openSong', d.songs[1]!.id);
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Songs in/ })).toContainText('2/2', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^Songs in/ })).toContainText('tone-30s-44100');

  // Backup bundle round trip keeps both songs and their audio.
  const back = await page.evaluate(async () => {
    const s = (globalThis as unknown as { __store: { getState(): { buildBackup(k: string): Promise<File>; importProject(f: File): Promise<void>; doc: { id: string; songs: unknown[] } } } }).__store;
    const f = await s.getState().buildBackup('bundle');
    const id = s.getState().doc.id;
    await s.getState().importProject(f);
    return { name: f.name, sameId: s.getState().doc.id === id, songs: s.getState().doc.songs.length };
  });
  page.on('dialog', (dlg) => void dlg.dismiss());
  expect(back.name).toBe('Sunday-set.cuesketch');
  expect(back.songs).toBe(2);
});

test('opens a project file saved by the single-song version', async ({ page }) => {
  await page.goto('/');
  const v1 = {
    schema: 1, id: 'old-1', title: 'Old song', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    timeSignature: [4, 4], downbeatOffset: 0, audio: { stems: [] },
    sections: [{ id: 's1', label: 'verse', start: 0, end: 10, color: '#4f7cff', themeIds: [], intensity: 50, accepted: true }],
    markers: [{ id: 'm1', time: 2, kind: 'hit', label: 'Hit' }], palettes: [], themes: [],
  };
  await page.getByTestId('project-input').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)) });
  await expect.poll(async () => (await doc(page))?.songs?.[0]?.title, { timeout: 15_000 }).toBe('Old song');
  const d = await doc(page);
  expect(d.songs[0]!.markers).toHaveLength(1);
});
