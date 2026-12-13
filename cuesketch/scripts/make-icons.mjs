// Renders public/icon.svg to the PNG icons the manifest and iOS need.
// Uses the Playwright Chromium already on the machine; run with `npm run icons`.
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const pub = fileURLToPath(new URL('../public/', import.meta.url));
const svg = await readFile(pub + 'icon.svg', 'utf8');
const sizes = [
  ['pwa-192.png', 192, 0],
  ['pwa-512.png', 512, 0],
  ['maskable-512.png', 512, 0.1], // inset so the art survives the maskable safe zone
  ['apple-touch-icon.png', 180, 0],
  ['favicon-32.png', 32, 0],
];
const browser = await chromium.launch();
for (const [name, size, pad] of sizes) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const inner = Math.round(size * (1 - pad * 2));
  await page.setContent(`<html><body style="margin:0;background:#0d0f14;display:grid;place-items:center;width:${size}px;height:${size}px">
    <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', `<svg width="${inner}" height="${inner}" `)}</div></body></html>`);
  await page.screenshot({ path: pub + name, omitBackground: false });
  await page.close();
  console.log('wrote', name);
}
await browser.close();
