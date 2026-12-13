import { expect, test } from '@playwright/test';
import { wav } from './fixtures';

test('a render error shows the error screen, logs it, and reload recovers', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(30));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const s = (globalThis as unknown as { __store: { getState(): { project: object }; setState(x: object): void } }).__store;
    s.setState({ project: { ...s.getState().project, sections: null } });
  });
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  await page.getByRole('button', { name: 'Reload', exact: true }).click();
  await expect(page.getByTestId('waveform')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'This device' }).click();
  await expect(page.getByTestId('problems')).toContainText('1 error');
});

test('if the page died mid-analysis, the next launch pauses analysis for that song', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(30));
  await expect(page.getByTestId('bpm')).toBeVisible({ timeout: 30_000 });
  // Simulate a kill during analysis: drop the result and leave the breadcrumb behind.
  const id = await page.evaluate(async () => {
    const s = (globalThis as unknown as { __store: { getState(): { project: { songId: string }; edit(f: (p: object) => object): void; endGesture(): void } } }).__store;
    s.getState().edit((p) => ({ ...p, analysis: undefined }));
    await new Promise((r) => setTimeout(r, 900));
    return s.getState().project.songId;
  });
  await page.evaluate((id) => {
    addEventListener('pagehide', () => localStorage.setItem('cuesketch.inflight', `analysis:${id}`));
  }, id);
  await page.reload();
  await expect(page.getByText(/stopped while analysing/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Analyse', exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (globalThis as unknown as { __store: { getState(): { project: { analysis?: object } } } }).__store.getState().project.analysis)).toBeUndefined();
});
