import { expect, test, type Page } from '@playwright/test';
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
