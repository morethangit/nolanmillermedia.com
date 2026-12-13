# CueSketch

Plan lighting looks against a song. A local-first PWA: no backend, and audio never leaves the device.
See [PLAN.md](PLAN.md) for the build plan and [CHANGELOG.md](CHANGELOG.md) for progress.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run e2e        # build + Playwright (Chromium; PW_WEBKIT=1 adds WebKit)
npm run icons      # re-render PNG icons from public/icon.svg
```

## Deploy (Vercel, free tier)

New Project → import this repo → **Root Directory: `cuesketch`**. `vercel.json` sets the build and the
COOP/COEP headers. It must be served over HTTPS to install on an iPhone.
