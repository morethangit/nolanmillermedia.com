import { expect, test } from '@playwright/test';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { wav } from './fixtures';

// Runs the real separation model. Slow and needs the 181 MB model file locally, so only with
// CUESKETCH_MODEL=/path/to/htdemucs_embedded.onnx (the download from Hugging Face is served from that file).
const MODEL = process.env.CUESKETCH_MODEL;
test.skip(!MODEL, 'set CUESKETCH_MODEL to run the separation smoke test');

test('separate a short song in the browser: model download, progress, four stems', async ({ page }) => {
  test.setTimeout(600_000);
  // Like Hugging Face: a redirect to a CDN that allows CORS. (Too big to fulfil through the browser protocol.)
  const size = statSync(MODEL!).size;
  const server = createServer((_, res) => {
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) });
    createReadStream(MODEL!).pipe(res);
  }).listen(4180);
  test.info().attach('model', { body: `${size} bytes` });
  let requests = 0;
  await page.route('https://huggingface.co/**', (route) => {
    requests++;
    return route.fulfill({ status: 302, headers: { Location: 'http://localhost:4180/model.onnx', 'Access-Control-Allow-Origin': '*' } });
  });
  // Nothing but the model may leave the page.
  const outside: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== 'http://localhost:4173' && u.hostname !== 'huggingface.co' && u.port !== '4180') outside.push(r.url());
  });
  await page.goto('/');
  await page.getByTestId('file-input').setInputFiles(wav(10));
  await expect(page.getByTestId('waveform')).toBeVisible();
  await page.getByRole('button', { name: 'Stems', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Stems' });
  await sheet.getByRole('button', { name: 'Set up separation…' }).click();
  await sheet.getByRole('button', { name: /^Download/ }).click();
  await expect(sheet.getByRole('button', { name: 'Separate this song' })).toBeVisible({ timeout: 120_000 });
  expect(requests).toBe(1);
  await sheet.getByRole('button', { name: 'Separate this song' }).click();
  await expect(sheet.getByLabel('Separation progress')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (globalThis as any).__store.getState().project.audio.stems.length), { timeout: 540_000, intervals: [2000] })
    .toBe(4);
  const stems = await page.evaluate(() => (globalThis as any).__store.getState().project.audio.stems.map((s: any) => `${s.kind}:${s.source}`));
  expect(stems.sort()).toEqual(['bass:in-app', 'drums:in-app', 'other:in-app', 'vocals:in-app']);
  expect(outside).toEqual([]);
  server.close();
});
