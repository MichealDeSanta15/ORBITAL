# ORBITAL

**A field guide to the universe.** An interactive atlas of the Solar System and
beyond — real planetary imagery, real orbital mechanics, and a black hole you can
look through. Built as a static site: no backend, no tracking, no framework.

<p>
  <a href="https://michealdesanta15.github.io/ORBITAL/">Live site</a> ·
  <a href="credits.html">Image credits</a> ·
  <a href="explore.html">Free-flight mode</a>
</p>

<!-- Screenshot: drop a hero capture at docs/hero.jpg and uncomment.
![ORBITAL hero](docs/hero.jpg)
-->

---

## What it is

Two pages share one engine.

**`index.html` — the story.** A ten-chapter scroll narrative that moves a single
WebGL camera from the Sun outward to the edge of the observable universe:

| # | Chapter | What it does |
|---|---------|--------------|
| 01 | Origin | The Sun rendered with a custom convection shader, bloom, and a chromatic corona |
| 02 | Departure | Earth with independent cloud, night-lights and bump layers |
| 03 | Atlas | All 25 bodies on a turntable — click any world to inspect it |
| 04 | Orrery | A live Keplerian orrery; set any date and the planets go where they belong |
| 05 | Nebula | Volumetric raymarched nebula with dust, ionisation and star nurseries |
| 06 | Horizon | Gravitational lensing around Sgr A*, post-processed as a screen-space deflection |
| 07 | Galaxies | A layered spiral-galaxy shader and the distance ladder |
| 08 | Scale | Ten orders of magnitude, from a human to the observable universe |
| 09 | Missions | Curated missions plus optional live NASA data |
| 10 | Beyond | Field notes, a ten-question quiz, and the free-flight hand-off |

**`explore.html` — free flight.** A standalone 3D orrery you can fly through:
drag to orbit, scroll to zoom, click any world to fly to it. A targeting computer
lists all 25 bodies with filter and keyboard stepping, plus an inspector showing
the same data as the story page.

## Features

- **Real orbital mechanics.** Positions come from J2000 mean longitudes and
  perihelion arguments, not decorative animation — pick a date and Earth lands
  within 0.02 rad of its true position a year out.
- **Gravitational lensing.** A screen-space deflection pass around a black hole,
  including the photon ring and an Einstein ring from the accretion disc.
- **32 real textures** with per-file provenance and licence, from NASA, USGS,
  JPL and Solar System Scope. `npm run textures` re-fetches them all.
- **Hipparcos star catalogue** — 5,044 real stars with parallax-derived
  distances, baked into a 60 KB module at build time.
- **Offline-first.** A service worker precaches the shell; every fact, article
  and quiz lives in the bundle. Live NASA APOD / NEO / ISS feeds are optional
  enhancements that fall back to bundled snapshots — the cards show real
  astronomy with no network, never an error state.
- **Ask ORBITAL** — an offline question-answering engine (`G`). Not a language
  model: a deterministic intent matcher over the bundled numbers, so every
  answer is traceable and testable. Ask "how much would I weigh on Mars",
  "how far is Jupiter", "compare Earth and Neptune", or "which planet is
  hottest". It says so when it does not understand rather than inventing a
  figure.
- **Sky view / AR** — what is actually overhead right now. Real Hipparcos stars
  converted to altitude/azimuth for your location and the current sidereal
  time, plus planets from the orrery model and tonight's moon phase. Look
  around by dragging, by compass (`DeviceOrientation`), or over your camera
  feed — the AR mode needs no WebXR and runs in a plain phone browser.
- **Command palette** (`⌘K` / `Ctrl-K`) over every chapter, world and field note.
- **Keyboard navigation** — `J`/`K` or `PageUp`/`PageDown` walk chapters, `1`–`0`
  jump straight to one, `Home`/`End` to the ends.
- **Scroll motion** — parallax, pinned hero, per-word headline reveals driven by
  CSS `animation-timeline: view()`, a magnetic cursor that leans toward controls,
  counters that count up as they enter, a scene veil on chapter change, and a
  drifting aurora backdrop. All of it collapses to static under
  `prefers-reduced-motion`.
- **Editorial layout** — display type to 11rem, an infinite marquee of worlds, a
  bento mission grid, and oversized ghost chapter numerals.
- **Hotspots** — Olympus Mons, Valles Marineris, Tycho, Maxwell Montes and
  Caloris are plotted from real coordinates on the spinning globe, back-face
  culled and fading as they turn away.
- **Atlas instruments** — a day-length dial, a log-scale year ring, a
  temperature gauge and atmosphere composition bars, all derived from each
  body's own numbers. Drag the globe to spin it; a flick carries inertia.
- **Glossary** — 22 terms from AU to tidal locking, filterable.
- **Free flight** — WASD panning, a live minimap, time warp from 1 day/s to
  100 years/s, a guided tour of all 25 worlds, and frame export.
- **Weight calculator** using real surface gravities, and a **ten-rung scale
  ladder** from a city (10⁴ m) to the observable universe (8.8 × 10²⁶ m). Each
  rung is labelled with the order of magnitude it actually is, and drawn at a
  proportional size — a disc for a body, a ring for an orbit, a star scatter for
  a galaxy — so the relationship between stops is visible, not just asserted.
- **Accessibility as a constraint, not an afterthought:** a skip link, live
  regions on the boot sequence, focus management in every dialog, `aria-pressed`
  on all toggles, and a full reduced-motion path. The site reads fine with
  JavaScript disabled — nothing is hidden behind the canvas.
- **No WebGL? No problem.** A graceful fallback keeps every chapter, the atlas,
  the orrery readout and the quiz working as plain DOM.

## Tech

Vanilla ES modules, bundled with **esbuild**. **Three.js 0.170** for rendering.
No framework, no runtime dependencies beyond Three.

```
src/
  data.mjs              bodies, chapters, ladder, articles, quiz, orbital maths
  data/hipparcos.mjs    generated star catalogue (5,044 stars)
  engine/
    stage.mjs           renderer, texture library, shaders, post chain
    scenes.mjs          the ten narrative scenes + SceneDirector
    flight.mjs          free-flight layout, picking, camera rig
  services/live.mjs     APOD / NEO / ISS with cache and graceful failure
  data/space.mjs        glossary, launch schedule, offline snapshots
  services/guide.mjs    offline question answering over the dataset
  services/instruments.mjs  day dial, year ring, temperature gauge, atmo bars
  services/motion.mjs   scroll hooks, magnetic cursor, word-split reveals
  services/ladder-art.mjs   proportional geometry for each ladder rung
  services/sky.mjs      equatorial → horizontal astronomy for sky/AR view
  services/moon.mjs     moon phase and the SVG phase disc
  services/pwa.mjs      service-worker registration
  main.mjs              story page orchestration
  explore.mjs           free-flight controller
  credits.mjs           texture provenance table
styles/
  main.css              design system
  explore.css           free-flight layer
scripts/
  build.mjs             esbuild + hashed names + manifests + service worker
  check.mjs             jsdom + WebGL-shim runtime harness (main, explore, credits)
  fetch-textures.mjs    texture pipeline (idempotent, validates magic bytes)
  make-icons.mjs        SVG → PNG/JPG icons and the OG card
  serve.mjs             static server for `npm run dev`
```

The build is ~2 s and emits **11.6 MB total across 57 files**, of which the
JavaScript is **918 KB raw → 264 KB gzip → 222 KB brotli**. The story page ships
its above-the-fold CSS inline and loads the rest asynchronously; production also
mirrors the output to `dist/` for hosts that expect it. Almost all of the
remaining weight is public-domain planetary imagery.

The service worker precaches the whole shell — three pages, every JS chunk, the
stylesheet and all four self-hosted fonts, 930 KB in total — so a second visit
boots with no network at all.

## Getting started

### Requirements

| | |
|---|---|
| **Node.js** | 26, or 24.15+, or 22.22+ (`node --version`) — this is what jsdom 31 requires |
| **npm** | 10 or newer (ships with Node) |
| **A browser** | any current Chrome, Edge, Firefox or Safari, with WebGL 2 |
| **Disk** | ~250 MB (mostly `node_modules`) + 12 MB of build output |

Nothing else is needed. There is no database, no API key and no build service —
the whole site is static files.

### Install and run

```bash
git clone https://github.com/MichealDeSanta15/ORBITAL.git
cd ORBITAL
npm install
npm run dev
```

Then open **http://127.0.0.1:4173**.

`npm run dev` builds the site and starts a local server. The server watches
nothing — after changing source files, stop it (Ctrl-C) and run `npm run dev`
again, or run `npm run build` in a second terminal.

### All commands

| Command | What it does |
|---|---|
| `npm run dev` | Build, then serve on <http://127.0.0.1:4173> |
| `npm run build` | Production build into `public/` (and mirror to `dist/`) |
| `npm run build:dev` | Unminified build with inline sourcemaps, for debugging |
| `npm run serve` | Serve an existing `public/` build |
| `npm start` | Alias for `npm run serve` |
| `npm test` | 64 unit tests: data, orbital maths, astronomy, guide engine, build output |
| `npm run check` | Boots all three pages in a jsdom + WebGL shim and drives the UI |
| `npm run verify` | `build` → `test` → `check`, the same order CI runs |
| `npm run test:browser` | Playwright suite against real Chromium (needs `npx playwright install`) |
| `npm run textures` | Re-download the planetary imagery (macOS only) |
| `npm run icons` | Regenerate the PWA icons and OG card (macOS only) |

### Changing the port

The server binds `127.0.0.1:4173` by default.

```bash
npm run serve -- --port 4174
npm run serve -- --host 0.0.0.0     # expose on your network (phones, tablets)
```

`--host 0.0.0.0` is how you test the WebXR/AR sky view from a phone: the camera
and motion sensors need a real device on the same network.

### Windows

Everything works on Windows from PowerShell or cmd. The npm scripts avoid `&&`
chaining, so nothing depends on a POSIX shell. If `npm install` fails on
`esbuild`, delete `node_modules` and reinstall — a `node_modules` copied from
another OS carries the wrong native binary.

`npm run textures` and `npm run icons` require macOS (`sips`/`qlmanage`); they
print a clear message and exit cleanly elsewhere. The assets they produce are
already committed, so you never need them.

### What to look at

- `/` — the story. Scroll it top to bottom, or press `J`/`K` to step chapters.
- `/explore.html` — free flight. `WASD` to pan, drag to orbit, scroll to zoom.
- `/credits.html` — every image with its source and licence.
- Press `G` anywhere for the offline question engine.
- `⌘K` / `Ctrl-K` for the command palette.
- Chapters **05** (nebula) and **06** (black hole) are long scroll-driven
  descents — keep scrolling to travel into them.

### Deploying

The build output is plain static files, so any host works.

```bash
npm run build          # writes public/ and dist/
```

- **GitHub Pages** — publish the `public/` directory (or use the included
  workflow). Relative paths mean it works from a project subpath with no config.
- **GitLab Pages** — `.gitlab-ci.yml` is included and publishes `public/` on the
  default branch.
- **Netlify / Cloudflare Pages / S3** — publish directory `dist/`, build
  command `npm run build`, no rewrite rules.

The service worker precaches the shell, so a second visit works offline.

### Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `Port 4173 is already in use` | `npm run serve -- --port 4174`, or stop the other process |
| Blank page, no 3D | WebGL is blocked. The site falls back to plain text; check `chrome://gpu` |
| Everything renders but is slow | Use the **DETAIL** selector in the bottom HUD. The quality governor also steps resolution down automatically after a few slow seconds |
| `Cannot find module 'esbuild'` | `rm -rf node_modules && npm install` |
| Fonts look wrong | The four woff2 files are committed; if they are missing, `git checkout assets/fonts` |
| Old version after a rebuild | The service worker is serving cache. Hard-reload, or unregister it in DevTools → Application |
| Tests fail right after cloning | `npm run verify` builds first; `npm test` alone skips build-output tests when `public/` is absent |

## Roadmap

[`ROADMAP.md`](ROADMAP.md) tracks what is done, what is known to be missing,
and what comes next. Current gaps: the Playwright runner stalls on the machine
this was built on (the app itself is fine under a real Chromium), and the
nebula is layered noise rather than a ray-marched volume — that was attempted
and reverted, with the reasoning recorded.

## Data & provenance

Nothing here is scraped at runtime.

- **Textures** — NASA / JPL / USGS imagery (public domain) plus Solar System
  Scope maps (CC-BY 4.0). Each file's origin, credit and licence is recorded in
  [`assets/textures/manifest.json`](assets/textures/manifest.json) and rendered
  on the [credits page](credits.html).
- **Stars** — the Hipparcos catalogue, reduced to RA/Dec/magnitude/parallax for
  the 5,044 brightest entries.
- **Physical and orbital data** — NASA Planetary Fact Sheets and the JPL
  Horizons J2000 elements. Values are rounded for display but the maths uses
  the full-precision constants.
- **Live data** — NASA APOD, the JPL CNEOS close-approach feed, and the ISS
  position API, all fetched client-side with a cache and a silent fallback.

## Deployment

CI (`.gitlab-ci.yml`) runs `check` → `test` → `build` → browser tests, then
publishes `public/` to GitLab Pages on the default branch. The build writes to
`public/` specifically so the Pages job can pick it up unchanged.

Because everything is relative-path static output, `public/` also drops straight
onto GitHub Pages, Netlify, Cloudflare Pages or any bucket — no rewrite rules
required.

## Licence

Application code is MIT. Bundled imagery and catalogue data retain their
upstream licences — see [credits.html](credits.html) and
`assets/textures/manifest.json`. Three.js is MIT.
