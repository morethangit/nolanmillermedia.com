import { expect, test } from '@playwright/test';

test('manifest is installable', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'CueSketch', display: 'standalone', start_url: '/' });
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) expect((await request.get('/' + icon.src)).ok()).toBe(true);
  const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect((await request.get(touch!)).headers()['content-type']).toContain('image/png');
});

test('is cross-origin isolated', async ({ page }) => {
  const res = await page.goto('/');
  expect(res!.headers()['cross-origin-opener-policy']).toBe('same-origin');
  expect(res!.headers()['cross-origin-embedder-policy']).toBe('require-corp');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});

test('launches offline once the service worker is installed', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Wait for the precache to finish so the shell is really on disk.
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBeGreaterThan(0);
  await page.reload(); // now controlled by the SW
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /One song in/ })).toBeVisible();
  await page.getByRole('button', { name: 'This device' }).click();
  await expect(page.getByTestId('sw-state')).toHaveText(/works offline/);
});

test('install help and device sheets open and close', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Install', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Install CueSketch' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Install CueSketch' })).toBeHidden();
  await page.getByRole('button', { name: 'This device' }).click();
  await expect(page.getByTestId('isolated')).toHaveText(/^Yes/);
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('iPhone layout: transport at the bottom, 44px targets', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/');
  const bar = await page.getByRole('contentinfo', { name: 'Transport' }).boundingBox();
  expect(bar!.y + bar!.height).toBeGreaterThan(840);
  for (const b of await page.locator('button:visible').all()) {
    const box = await b.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await ctx.close();
});

// Lighthouse 12 removed its PWA category; Chrome's own installability check is what gates the install button.
test('Chrome reports no installability errors', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP only');
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);
  const { url, errors } = await cdp.send('Page.getAppManifest');
  expect(url).toContain('manifest.webmanifest');
  expect(errors).toEqual([]);
});

test('iPhone layout has no horizontal overflow and sheets fit', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(page.getByRole('button', { name: 'This device' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Install', exact: true }).click();
  const box = await page.getByRole('dialog').boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(667 + 1);
  await ctx.close();
});
