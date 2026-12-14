import { expect, test, type Page } from '@playwright/test';
import { wav } from './fixtures';

type S = { getState(): Record<string, any> };
const state = (page: Page) =>
  page.evaluate(() => {
    const s = (globalThis as unknown as { __store: S }).__store.getState();
    return {
      open: (s.doc?.title ?? null) as string | null,
      rows: (s.library as { title: string; folderId?: string; trashedAt?: string }[]).map((r) => ({ title: r.title, folder: s.folders.find((f: any) => f.id === r.folderId)?.name ?? null, trashed: !!r.trashedAt })),
      folders: (s.folders as { name: string }[]).map((f) => f.name),
    };
  });

test('projects: folders, new project into a folder, rename, move, trash, restore, delete', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(20));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Projects' }).click();
  const pm = page.getByRole('dialog', { name: 'Projects' });
  await expect(pm.getByText('Open now: tone-20s-44100')).toBeVisible();

  // A folder, then a new project made inside it, named up front.
  await pm.getByLabel('New folder name').fill('Easter');
  await pm.getByRole('button', { name: 'Add folder' }).click();
  await expect(pm.getByRole('heading', { name: 'Easter' })).toBeVisible();
  await pm.getByRole('button', { name: 'New project' }).click();
  await pm.getByRole('textbox', { name: 'New project name' }).fill('Easter opener');
  await expect(pm.getByText('goes in “Easter”')).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), pm.getByRole('button', { name: 'A song file…' }).click()]);
  await chooser.setFiles(wav(10));
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await state(page)).open).toBe('Easter opener');
  await expect.poll(async () => (await state(page)).rows.find((r) => r.title === 'Easter opener')?.folder).toBe('Easter');

  // It remembers the folder you were in.
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(pm.getByRole('heading', { name: 'Easter' })).toBeVisible();
  await expect(pm.getByRole('list', { name: 'Easter' }).getByRole('listitem')).toHaveCount(1);

  // Rename and move the first project from All projects.
  await pm.getByRole('button', { name: /^All projects/ }).click();
  await pm.getByRole('button', { name: 'More for tone-20s-44100' }).click();
  await pm.getByRole('button', { name: 'Rename' }).click();
  await pm.getByRole('textbox', { name: 'New name for tone-20s-44100' }).fill('Good Friday');
  await page.keyboard.press('Enter');
  await expect(pm.locator('.lib-row', { hasText: 'Good Friday' })).toBeVisible();
  await pm.getByRole('button', { name: 'More for Good Friday' }).click();
  await pm.getByRole('combobox', { name: 'Move Good Friday to folder' }).selectOption({ label: 'Easter' });
  await expect.poll(async () => (await state(page)).rows.find((r) => r.title === 'Good Friday')?.folder).toBe('Easter');

  // Sort by name.
  await pm.getByRole('combobox', { name: 'Sort projects' }).selectOption('name');
  await expect(pm.locator('.lib-row strong').first()).toHaveText(/^Easter opener/);

  // Select both, move to the Trash: the open one closes.
  await pm.getByRole('checkbox', { name: 'Select Good Friday' }).check();
  await pm.getByRole('checkbox', { name: 'Select Easter opener' }).check();
  await pm.getByRole('toolbar', { name: 'Selected projects' }).getByRole('button', { name: 'Move to Trash' }).click();
  await expect.poll(async () => (await state(page)).open).toBeNull();
  await expect(pm.getByRole('button', { name: /^Trash/ })).toContainText('2');
  await pm.getByRole('button', { name: /^Trash/ }).click();
  await expect(pm.getByRole('list', { name: 'Trash' }).getByRole('listitem')).toHaveCount(2);
  await pm.getByRole('listitem').filter({ hasText: 'Good Friday' }).getByRole('button', { name: 'Restore' }).click();
  await expect(pm.getByRole('list', { name: 'Trash' }).getByRole('listitem')).toHaveCount(1);
  page.once('dialog', (d) => d.accept());
  await pm.getByRole('button', { name: 'Empty Trash' }).click();
  await expect(pm.getByText('The Trash is empty.')).toBeVisible();
  let s = await state(page);
  expect(s.rows).toEqual([{ title: 'Good Friday', folder: 'Easter', trashed: false }]);

  // Deleting a folder keeps its projects.
  await pm.getByRole('button', { name: /^Easter/ }).click();
  page.once('dialog', (d) => d.accept());
  await pm.getByRole('button', { name: 'Delete folder' }).click();
  await expect(pm.getByRole('heading', { name: 'All projects' })).toBeVisible();
  s = await state(page);
  expect(s.folders).toEqual([]);
  expect(s.rows).toEqual([{ title: 'Good Friday', folder: null, trashed: false }]);

  // Open from the list.
  await pm.locator('.lib-row', { hasText: 'Good Friday' }).click();
  await expect.poll(async () => (await state(page)).open).toBe('Good Friday');
  await expect(pm).toBeHidden();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('projects view fits a phone', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('file-input').setInputFiles(wav(10));
    await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Projects' }).click();
    const pm = page.getByRole('dialog', { name: 'Projects' });
    await expect(pm.locator('.lib-row', { hasText: 'tone-10s-44100' })).toBeVisible();
    expect(await pm.evaluate((d) => d.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: 'docs/projects-phone.png' });
  });
});
