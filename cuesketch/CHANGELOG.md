# Changelog

## Phase 0 — Scaffold and install (2026-12-13)

- Vite 8 + React 19 + TypeScript (strict, `noUncheckedIndexedAccess`) app in `cuesketch/`.
- Web app manifest (standalone, 192/512 + maskable icons, 180 px apple-touch-icon, theme colour) and a Workbox
  service worker via `vite-plugin-pwa` that precaches the app shell. The app launches offline after the first visit.
- In-app **Install** sheet with per-platform steps: iPhone/iPad Share → Add to Home Screen, macOS Safari
  File → Add to Dock, and the native prompt in Chrome/Edge.
- **Device** sheet: offline readiness, installed vs tab, storage used/quota, persistent-storage status
  (`navigator.storage.persist()` is requested at launch), cross-origin isolation, dark/light theme.
- COOP/COEP headers in `vercel.json` (Vercel), `public/_headers` (Cloudflare Pages), and the Vite dev/preview servers.
- Empty app shell: top bar, placeholder lanes, bottom transport with a large Mark button, 44 px touch targets,
  safe-area insets.
- Tests: Vitest for platform detection; Playwright for manifest, isolation, offline relaunch, install
  sheets, phone layout, and Chrome's installability check.

### Deviations from the plan

- **Lighthouse PWA checks**: Lighthouse 12 removed its PWA category, so it can't be the gate. In its place the
  e2e suite runs Chrome's own installability check (`Page.getInstallabilityErrors`, the check behind the install
  button) and an offline relaunch.
- **WebKit e2e**: the cloud dev container has only Chromium. The WebKit project runs where it is installed:
  `npx playwright install webkit && PW_WEBKIT=1 npm run e2e`.
- **Zustand** is not added yet. Phase 0 has no project state; the device status uses a small
  `useSyncExternalStore` store. Zustand arrives with the project store.
- **Location**: the app lives in `cuesketch/` inside the nolanmillermedia.com repo. It deploys as a separate
  Vercel project whose Root Directory is `cuesketch`. The portfolio site's `.vercelignore` excludes the folder.
