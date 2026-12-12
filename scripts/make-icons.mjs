/**
 * Generates the raster images the build needs but cannot compute at runtime.
 *
 *   assets/icon-192.png          PWA icon
 *   assets/icon-512.png          PWA icon
 *   assets/apple-touch-icon.png  iOS home screen
 *   assets/og.jpg                social card, 1200×630
 *
 * Everything is authored as SVG using the site's own palette, then rasterised
 * with macOS QuickLook (no browser, no native image deps, fully offline).
 *
 *   node scripts/make-icons.mjs
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/* These tools shell out to macOS-only image utilities (qlmanage, sips). The
   raster assets they produce are committed to the repo, so a Windows or Linux
   contributor never needs to run this — say so plainly instead of dying on a
   confusing ENOENT from spawn. */
if (process.platform !== 'darwin') {
  console.error(`This script needs macOS (qlmanage + sips). The assets it generates are`);
  console.error(`already committed under assets/ — nothing to do on ${process.platform}.`);
  process.exit(0);
}

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const work = join(tmpdir(), 'orbital-icons');

await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });

const INK = '#05070c';
const SOLAR = '#ffb84d';
const SOLAR_SOFT = '#ffd79a';
const PLASMA = '#7fd6ff';
const PAPER = '#f2f4f7';
const MUTED = '#96a0b0';
const DIM = '#626c7d';

/* ── The mark: a ringed world on a dark field ─────────────────────────────── */

const mark = (size, { rounded = true } = {}) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="planet" cx="38%" cy="30%" r="72%">
      <stop offset="0" stop-color="${SOLAR_SOFT}"/>
      <stop offset="0.55" stop-color="${SOLAR}"/>
      <stop offset="1" stop-color="#b8620f"/>
    </radialGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${SOLAR}" stop-opacity="0.05"/>
      <stop offset="0.3" stop-color="${SOLAR}" stop-opacity="0.95"/>
      <stop offset="0.7" stop-color="${SOLAR}" stop-opacity="0.8"/>
      <stop offset="1" stop-color="${SOLAR}" stop-opacity="0.05"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0.45" stop-color="${SOLAR}" stop-opacity="0.20"/>
      <stop offset="1" stop-color="${SOLAR}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" ${rounded ? 'rx="112"' : ''} fill="${INK}"/>
  <circle cx="256" cy="256" r="210" fill="url(#glow)"/>
  <circle cx="256" cy="256" r="176" fill="none" stroke="${SOLAR}" stroke-width="1.6" opacity="0.22"/>
  <circle cx="256" cy="256" r="112" fill="url(#planet)"/>
  <ellipse cx="256" cy="256" rx="216" ry="72" fill="none" stroke="url(#ring)" stroke-width="9"
    transform="rotate(-22 256 256)" opacity="0.9"/>
  <ellipse cx="256" cy="256" rx="216" ry="72" fill="none" stroke="${INK}" stroke-width="3"
    transform="rotate(-22 256 256)" opacity="0.55"/>
  <circle cx="424" cy="128" r="17" fill="${PLASMA}" opacity="0.95"/>
</svg>`;

/* ── Social card ──────────────────────────────────────────────────────────────
 * Authored on a 1200×1200 canvas with the artwork in a 1200×630 band (y 285–915)
 * because QuickLook always rasterises to a square. The band is then cropped out
 * with sips, which is exact and needs no browser.
 * ──────────────────────────────────────────────────────────────────────────── */

const BAND_TOP = 285;
const BAND = 630;

const social = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <defs>
    <radialGradient id="warm" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${SOLAR}" stop-opacity="0.30"/>
      <stop offset="1" stop-color="${SOLAR}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="cool" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="${PLASMA}" stop-opacity="0.16"/>
      <stop offset="1" stop-color="${PLASMA}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="planet" cx="38%" cy="30%" r="72%">
      <stop offset="0" stop-color="${SOLAR_SOFT}"/>
      <stop offset="0.55" stop-color="${SOLAR}"/>
      <stop offset="1" stop-color="#b8620f"/>
    </radialGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${SOLAR}" stop-opacity="0.05"/>
      <stop offset="0.35" stop-color="${SOLAR}" stop-opacity="0.9"/>
      <stop offset="1" stop-color="${SOLAR}" stop-opacity="0.05"/>
    </linearGradient>
    <clipPath id="band"><rect x="0" y="${BAND_TOP}" width="1200" height="${BAND}"/></clipPath>
  </defs>

  <rect width="1200" height="1200" fill="${INK}"/>

  <g clip-path="url(#band)">
    <rect y="${BAND_TOP}" width="1200" height="${BAND}" fill="${INK}"/>

    <!-- atmosphere -->
    <ellipse cx="1010" cy="${BAND_TOP + 90}" rx="520" ry="420" fill="url(#warm)"/>
    <ellipse cx="130" cy="${BAND_TOP + 560}" rx="470" ry="310" fill="url(#cool)"/>

    <!-- instrument rings -->
    <circle cx="1000" cy="${BAND_TOP + 315}" r="352" fill="none" stroke="${SOLAR}" stroke-width="1" opacity="0.11"/>
    <circle cx="1000" cy="${BAND_TOP + 315}" r="248" fill="none" stroke="${PAPER}" stroke-width="1" opacity="0.055"/>

    <!-- hairline rules -->
    <g stroke="${PAPER}" stroke-width="1" opacity="0.04">
      <path d="M72 ${BAND_TOP + 44}h1056M72 ${BAND_TOP + 586}h1056"/>
      <path d="M72 ${BAND_TOP + 44}v542"/>
    </g>

    <!-- copy -->
    <text x="72" y="${BAND_TOP + 176}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
          font-size="15" fill="${SOLAR}" letter-spacing="8.4">A FIELD GUIDE TO THE EXTRAORDINARY</text>

    <text x="70" y="${BAND_TOP + 330}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
          font-size="104" font-weight="600" fill="${PAPER}" letter-spacing="-6.4">BEYOND THE</text>
    <text x="66" y="${BAND_TOP + 447}" font-family="Georgia, Times New Roman, serif"
          font-style="italic" font-size="108" fill="${SOLAR_SOFT}" letter-spacing="-2">familiar.</text>

    <text x="72" y="${BAND_TOP + 512}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
          font-size="20" fill="${MUTED}" letter-spacing="0.4">Real spacecraft imagery · real orbital mechanics</text>

    <text x="72" y="${BAND_TOP + 572}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
          font-size="13" fill="${DIM}" letter-spacing="4.4">ORBITAL — AN INTERACTIVE ATLAS OF THE COSMOS</text>

    <!-- the mark -->
    <g transform="translate(772 ${BAND_TOP + 170}) scale(0.6)">
      <circle cx="256" cy="256" r="230" fill="none" stroke="${SOLAR}" stroke-width="1.5" opacity="0.18"/>
      <circle cx="256" cy="256" r="128" fill="url(#planet)"/>
      <ellipse cx="256" cy="256" rx="248" ry="84" fill="none" stroke="url(#ring)" stroke-width="10"
        transform="rotate(-22 256 256)"/>
      <circle cx="470" cy="92" r="16" fill="${PLASMA}" opacity="0.9"/>
    </g>
  </g>
</svg>`;

/* ── Render ───────────────────────────────────────────────────────────────── */

async function rasterise(svg, file, size) {
  const source = join(work, `${file}.svg`);
  await writeFile(source, svg);
  const dir = join(work, file);
  await mkdir(dir, { recursive: true });
  await run('qlmanage', ['-t', '-s', String(size), '-o', dir, source], { maxBuffer: 1024 * 1024 * 8 })
    .catch(() => {});
  const produced = join(dir, `${file}.svg.png`);
  if (!existsSync(produced)) throw new Error(`QuickLook produced nothing for ${file}`);
  await run('sips', ['-s', 'format', 'png', produced, '--out', `${root}assets/${file}`]);
  console.log(`  assets/${file}`);
}

console.log('Generating icons and social card…');
await rasterise(mark(512, { rounded: false }), 'icon-512.png', 512);
await rasterise(mark(512, { rounded: false }), 'apple-touch-icon.png', 180);
await run('sips', ['-z', '192', '192', `${root}assets/icon-512.png`, '--out', `${root}assets/icon-192.png`]);
console.log('  assets/icon-192.png');

await rasterise(social, 'og.png', 1200);
// Crop the 630px band out of the square raster.
await run('sips', ['-c', String(BAND), '1200', '--cropOffset', String(BAND_TOP), '0',
  `${root}assets/og.png`, '--out', `${root}assets/og-crop.png`]);
await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '86',
  `${root}assets/og-crop.png`, '--out', `${root}assets/og.jpg`]);
await rm(`${root}assets/og.png`, { force: true });
await rm(`${root}assets/og-crop.png`, { force: true });
console.log('  assets/og.jpg (1200×630)');

await rm(work, { recursive: true, force: true });
console.log('Done.');
