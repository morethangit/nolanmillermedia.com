/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { createReadStream, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

// ONNX Runtime for in-browser stem separation, self-hosted under /ort/ and loaded only when someone separates a song.
// Not bundled: its threads re-load these exact files, so they keep their names. Not precached (too big); the service
// worker caches them the first time they're used.
const ORT_FILES = ['ort.webgpu.min.mjs', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'];
const ortDir = resolve(import.meta.dirname, 'node_modules/onnxruntime-web/dist');
const ortVersion = (JSON.parse(readFileSync(resolve(import.meta.dirname, 'node_modules/onnxruntime-web/package.json'), 'utf8')) as { version: string }).version;
function ortRuntime(): Plugin {
  return {
    name: 'cuesketch-ort',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/ort\/([\w.-]+)$/.exec(req.url?.split('?')[0] ?? '');
        if (!m || !ORT_FILES.includes(m[1]!)) return next();
        res.setHeader('Content-Type', m[1]!.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        createReadStream(resolve(ortDir, m[1]!)).pipe(res);
      });
    },
    generateBundle() {
      for (const f of ORT_FILES) this.emitFile({ type: 'asset', fileName: `ort/${f}`, source: readFileSync(resolve(ortDir, f)) });
    },
  };
}

// Cross-origin isolation, needed later for threaded WASM (Phase 7).
// The same headers are set for production in vercel.json and public/_headers.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'dev'),
    // The exact ONNX Runtime build, fetched from the free jsDelivr CDN (with the copy under /ort/ as a fallback).
    __ORT_CDN__: JSON.stringify(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortVersion}/dist/`),
  },
  test: { include: ['src/**/*.test.ts'] },
  server: { headers: isolation },
  preview: { headers: isolation },
  plugins: [
    react(),
    ortRuntime(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false, // registered from src/pwa.ts so the UI can show update/offline state
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'favicon-32.png'],
      manifest: {
        id: '/',
        name: 'CueSketch',
        short_name: 'CueSketch',
        description: 'Plan lighting looks against a song. Runs on your device; audio never leaves it.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0d0f14',
        theme_color: '#0d0f14',
        categories: ['music', 'productivity'],
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/ort/'),
            handler: 'CacheFirst',
            options: { cacheName: 'ort-runtime', expiration: { maxEntries: 8 } },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://cdn.jsdelivr.net' && url.pathname.startsWith('/npm/onnxruntime-web@'),
            handler: 'CacheFirst',
            options: { cacheName: 'ort-cdn', expiration: { maxEntries: 8 }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
});
