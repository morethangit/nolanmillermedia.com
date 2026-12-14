import { expect, test } from '@playwright/test';
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { wav } from './fixtures';

// Runs the real separation model. Slow and needs the 181 MB model file locally, so only with
// CUESKETCH_MODEL=/path/to/htdemucs_embedded.onnx (the download from Hugging Face is served from that file).
const MODEL = process.env.CUESKETCH_MODEL;
test.skip(!MODEL, 'set CUESKETCH_MODEL to run the separation smoke test');
test.describe.configure({ mode: 'serial' }); // both serve the model on the same port

for (const cdnDown of [false, true])
test(`separate a short song in the browser: model download, progress, four stems${cdnDown ? ' (CDN unreachable: runtime from this site)' : ''}`, async ({ page, context }) => {
  test.setTimeout(600_000);
  const local: string[] = [];
  if (cdnDown) await context.route('https://cdn.jsdelivr.net/**', (r) => r.abort());
  page.on('request', (r) => {
    if (r.url().startsWith('http://localhost:4173/ort/')) local.push(new URL(r.url()).pathname);
  });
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
  // Nothing but downloads of the model and the pinned ONNX Runtime files may leave the page, and only as plain GETs.
  const outside: string[] = [];
  const cdn: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname === 'cdn.jsdelivr.net' && /^\/npm\/onnxruntime-web@[\d.]+\/dist\/[\w.-]+$/.test(u.pathname) && r.method() === 'GET' && !r.postData()) cdn.push(u.pathname);
    else if (u.origin !== 'http://localhost:4173' && u.hostname !== 'huggingface.co' && u.port !== '4180') outside.push(r.url());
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
  if (cdnDown) expect(local.some((p) => p.endsWith('.wasm'))).toBe(true);
  else {
    expect(cdn.some((p) => p.endsWith('.wasm'))).toBe(true); // the runtime came from the CDN, not this site
    expect(local).toEqual([]);
  }
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
