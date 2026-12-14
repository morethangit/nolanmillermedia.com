import { expect, test, type Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { wav } from './fixtures';

// The real pickers need a person; stand them in with files in the page's private storage (OPFS).
async function fakePickers(page: Page) {
  await page.addInitScript(() => {
    const root = () => navigator.storage.getDirectory();
    const g = globalThis as unknown as Record<string, unknown>;
    g.__picks = 0;
    g.showSaveFilePicker = async (o: { suggestedName: string }) => {
      (g.__picks as number)++;
      const d = await (await root()).getDirectoryHandle('picked', { create: true });
      return d.getFileHandle(o.suggestedName, { create: true });
    };
    g.showOpenFilePicker = async () => [await (await (await root()).getDirectoryHandle('picked', { create: true })).getFileHandle(String(g.__openName))];
    g.showDirectoryPicker = async () => (await root()).getDirectoryHandle('My shows', { create: true });
  });
}
const listDir = (page: Page, dir: string) =>
  page.evaluate(async (dir) => {
    const d = await (await navigator.storage.getDirectory()).getDirectoryHandle(dir, { create: true });
    const out: string[] = [];
    for await (const k of (d as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(k);
    return out.sort();
  }, dir);
const state = (page: Page) =>
  page.evaluate(() => {
    const s = (globalThis as unknown as { __store: { getState(): { doc: { id: string; title: string; songs: unknown[] }; fileLink: { name: string } | null; lastBackupAt: string | null } } }).__store.getState();
    return { id: s.doc?.id, title: s.doc?.title, songs: s.doc?.songs.length, link: s.fileLink?.name ?? null };
  });

test('Save writes one file and keeps updating it; Save to folder; Open recent', async ({ page }) => {
  await fakePickers(page);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(20));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 }); // analysis done: it would count as a change after Save
  await expect(page.locator('.save-btn').and(page.getByRole('button', { name: 'Save (unsaved changes)' }))).toBeVisible();

  await page.keyboard.press('Control+s');
  await expect(page.getByText(/Saved to tone-20s-44100\.cuesketch/)).toBeVisible();
  await expect(page.locator('.save-btn').and(page.getByRole('button', { name: 'Save', exact: true }))).toBeVisible();
  expect((await state(page)).link).toBe('tone-20s-44100.cuesketch');

  // Edit and save again: same file, no new pick, no copy.
  await page.keyboard.press('m');
  await expect(page.locator('.save-btn').and(page.getByRole('button', { name: 'Save (unsaved changes)' }))).toBeVisible();
  await page.locator('.save-btn').and(page.getByRole('button', { name: 'Save (unsaved changes)' })).click();
  await expect(page.locator('.save-btn').and(page.getByRole('button', { name: 'Save', exact: true }))).toBeVisible();
  expect(await page.evaluate(() => (globalThis as unknown as { __picks: number }).__picks)).toBe(1);
  expect(await listDir(page, 'picked')).toEqual(['tone-20s-44100.cuesketch']);

  // Save to folder: "<project>.cuesketch" in the chosen folder, and it becomes the file Save updates.
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'Save to folder' }).click();
  await expect(page.getByText(/Saved to My shows\/tone-20s-44100\.cuesketch/)).toBeVisible();
  await page.keyboard.press('m');
  await page.keyboard.press('Control+s');
  await expect(page.locator('.save-btn').and(page.getByRole('button', { name: 'Save', exact: true }))).toBeVisible();
  expect(await listDir(page, 'My shows')).toEqual(['tone-20s-44100.cuesketch']);

  // A different project with the same name doesn't overwrite it.
  await page.getByTestId('file-input').setInputFiles(wav(20));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'Save to folder' }).click();
  // (Checked through the state: the new song's analysis message can replace the “Saved” one.)
  await expect.poll(async () => (await state(page)).link).toBe('tone-20s-44100 2.cuesketch');
  expect(await listDir(page, 'My shows')).toEqual(['tone-20s-44100 2.cuesketch', 'tone-20s-44100.cuesketch']);

  // Open recent: back to the first project, from its file, without a second copy on the device.
  const before = await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { library: unknown[] } } }).__store.getState().library.length);
  await page.getByRole('button', { name: 'Projects' }).click();
  const recent = page.locator('.recent-row');
  await expect(recent).toHaveCount(2);
  await recent.nth(1).click();
  await expect.poll(async () => (await state(page)).link).toBe('tone-20s-44100.cuesketch');
  const after = await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { library: unknown[] } } }).__store.getState().library.length);
  expect(after).toBe(before);
});

test('once saved, the file keeps itself up to date in the background', async ({ page }) => {
  test.setTimeout(90_000);
  await fakePickers(page);
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(20));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Control+s');
  await expect.poll(async () => (await state(page)).link).toBe('tone-20s-44100.cuesketch');
  const modified = () =>
    page.evaluate(async () => {
      const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('picked');
      return (await (await d.getFileHandle('tone-20s-44100.cuesketch')).getFile()).lastModified;
    });
  const projectJson = () =>
    page
      .evaluate(async () => {
        const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('picked');
        const f = await (await d.getFileHandle('tone-20s-44100.cuesketch')).getFile();
        let b = '';
        for (const x of new Uint8Array(await f.arrayBuffer())) b += String.fromCharCode(x);
        return btoa(b);
      })
      .then((b64) => strFromU8(unzipSync(new Uint8Array(Buffer.from(b64, 'base64')), { filter: (x) => x.name === 'project.json' })['project.json']!));
  const before = await modified();
  // The file follows a few seconds after the last edit, at most every 10 s.
  await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { edit(fn: (p: any) => any): void; endGesture(): void } } }).__store.getState().edit((p: any) => ({ ...p, title: 'Autosaved title' })));
  await expect(page.getByText('Keep this file up to date')).toBeVisible();
  await expect.poll(modified, { timeout: 30_000 }).toBeGreaterThan(before);
  expect(await projectJson()).toContain('Autosaved title');
  expect(await page.evaluate(() => (globalThis as any).__store.getState().autoFileState.error ?? null)).toBeNull();
  await expect(page.locator('.save-btn').and(page.getByRole('button', { name: 'Save', exact: true }))).toBeVisible();

  // Turned off, edits stay on the device only.
  await page.getByRole('checkbox', { name: 'Keep this file up to date' }).uncheck();
  await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { edit(fn: (p: any) => any): void } } }).__store.getState().edit((p: any) => ({ ...p, title: 'Not in the file' })));
  await page.waitForTimeout(6000);
  expect(await projectJson()).not.toContain('Not in the file');
});
