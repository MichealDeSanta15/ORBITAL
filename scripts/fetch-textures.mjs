/**
 * Texture acquisition pipeline.
 *
 * Downloads real planetary imagery from public sources into assets/textures,
 * normalises each file (power-of-two, sRGB JPEG), and writes an attribution
 * manifest. Re-runnable: files that already validate are skipped.
 *
 *   node scripts/fetch-textures.mjs [--force]
 *
 * Sources
 *  - Solar System Scope (CC-BY 4.0) : albedo/bump/cloud/night/star atlases
 *  - NASA / JPL / USGS via Wikimedia Commons (public domain)
 *  - Event Horizon Telescope via Wikimedia Commons (CC-BY 4.0)
 *  - threex.planets mirror on jsDelivr (MIT) used as an availability fallback
 */
import { mkdir, writeFile, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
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
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = `${ROOT}assets/textures/`;
const FORCE = process.argv.includes('--force');

const SSS = 'https://www.solarsystemscope.com/textures/download/';
const WIKI = 'https://upload.wikimedia.org/wikipedia/commons/';
const THREE_X = 'https://cdn.jsdelivr.net/gh/jeromeetienne/threex.planets@master/images/';

/**
 * jobs: [{ file, name, size, sources: [{url, referer, credit}] }]
 * `size` is the target long edge in pixels after resizing.
 */
const JOBS = [
  // ── The star at the centre ────────────────────────────────────────────────
  { file: 'sun.jpg', name: 'Sun (photosphere)', size: 2048, sources: [
    { url: `${SSS}2k_sun.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}sunmap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  // ── Terrestrial worlds ────────────────────────────────────────────────────
  { file: 'earth_day.jpg', name: 'Earth — true colour albedo', size: 4096, sources: [
    { url: `${SSS}8k_earth_daymap.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope / NASA Blue Marble (CC-BY 4.0)' },
    { url: `${THREE_X}earthmap1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'earth_clouds.jpg', name: 'Earth — cloud layer', size: 2048, sources: [
    { url: `${SSS}8k_earth_clouds.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}earthcloudmap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'earth_night.jpg', name: 'Earth — night lights', size: 2048, sources: [
    { url: `${SSS}8k_earth_nightmap.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope / NASA Black Marble (CC-BY 4.0)' },
  ]},
  { file: 'earth_bump.jpg', name: 'Earth — relief', size: 2048, sources: [
    { url: `${THREE_X}earthbump1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'mercury.jpg', name: 'Mercury', size: 2048, sources: [
    { url: `${SSS}2k_mercury.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}mercurymap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'venus_surface.jpg', name: 'Venus — surface', size: 2048, sources: [
    { url: `${SSS}8k_venus_surface.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}venusmap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'venus_atmosphere.jpg', name: 'Venus — cloud deck', size: 2048, sources: [
    { url: `${SSS}2k_venus_atmosphere.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
  ]},
  { file: 'mars.jpg', name: 'Mars', size: 2048, sources: [
    { url: `${SSS}8k_mars.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}marsmap1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'mars_bump.jpg', name: 'Mars — relief', size: 1024, sources: [
    { url: `${THREE_X}marsbump1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  // ── Gas & ice giants ─────────────────────────────────────────────────────
  { file: 'jupiter.jpg', name: 'Jupiter', size: 2048, sources: [
    { url: `${SSS}8k_jupiter.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope / NASA (CC-BY 4.0)' },
    { url: `${THREE_X}jupitermap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'saturn.jpg', name: 'Saturn', size: 2048, sources: [
    { url: `${SSS}8k_saturn.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}saturnmap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'saturn_ring.png', name: 'Saturn — ring system (alpha)', size: 1024, sources: [
    { url: `${SSS}8k_saturn_ring_alpha.png`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}saturnringcolor.jpg`, credit: 'threex.planets (MIT)', opaque: true },
  ]},
  { file: 'uranus.jpg', name: 'Uranus', size: 2048, sources: [
    { url: `${SSS}2k_uranus.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}uranusmap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'neptune.jpg', name: 'Neptune', size: 2048, sources: [
    { url: `${SSS}2k_neptune.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
    { url: `${THREE_X}neptunemap.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  // ── Dwarf planets ────────────────────────────────────────────────────────
  { file: 'pluto.jpg', name: 'Pluto — global mosaic (New Horizons)', size: 2048, sources: [
    { url: `${WIKI}3/30/Pluto-map-sept-16-2015.jpg`, credit: 'NASA / JHUAPL / SwRI (public domain)' },
    { url: `${THREE_X}plutomap1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'ceres.jpg', name: 'Ceres — albedo (artistic)', size: 1024, sources: [
    { url: `${SSS}2k_ceres_fictional.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
  ]},
  { file: 'vesta.jpg', name: 'Vesta — global map (Dawn)', size: 1024, sources: [
    { url: `${WIKI}6/6c/Vesta_map_for_GeoHack.png`, credit: 'NASA / JPL-Caltech / USGS (public domain)' },
  ]},
  { file: 'eris.jpg', name: 'Eris — albedo (artistic)', size: 1024, sources: [
    { url: `${SSS}2k_eris_fictional.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
  ]},
  { file: 'haumea.jpg', name: 'Haumea — albedo (artistic)', size: 1024, sources: [
    { url: `${SSS}2k_haumea_fictional.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
  ]},
  { file: 'makemake.jpg', name: 'Makemake — albedo (artistic)', size: 1024, sources: [
    { url: `${SSS}2k_makemake_fictional.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
  ]},
  // ── Moons ────────────────────────────────────────────────────────────────
  { file: 'moon.jpg', name: 'The Moon', size: 2048, sources: [
    { url: `${SSS}8k_moon.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope / NASA LRO (CC-BY 4.0)' },
    { url: `${THREE_X}moonmap1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'moon_bump.jpg', name: 'The Moon — relief', size: 1024, sources: [
    { url: `${THREE_X}moonbump1k.jpg`, credit: 'threex.planets (MIT)' },
  ]},
  { file: 'io.jpg', name: 'Io — global mosaic (Galileo)', size: 2048, sources: [
    { url: `${WIKI}4/48/Io_for_GeoHacks.jpg`, credit: 'NASA / JPL / USGS (public domain)' },
  ]},
  { file: 'europa.jpg', name: 'Europa — global mosaic (Galileo)', size: 1024, sources: [
    { url: `${WIKI}2/26/Europa_Voyager_GalileoSSI_global_mosaic.jpg`, credit: 'NASA / JPL / USGS (public domain)' },
  ]},
  { file: 'ganymede.jpg', name: 'Ganymede — map (Voyager/Galileo)', size: 1800, sources: [
    { url: `${WIKI}d/db/Map_of_Ganymede_by_Bj%C3%B6rn_J%C3%B3nsson.jpg`, credit: 'Björn Jónsson / NASA (public domain)' },
  ]},
  { file: 'callisto.jpg', name: 'Callisto — global map (USGS)', size: 1024, sources: [
    { url: `${WIKI}9/96/Callisto_USGS_global_small.jpg`, credit: 'USGS / NASA (public domain)' },
  ]},
  { file: 'titan.jpg', name: 'Titan — surface map (Cassini)', size: 1877, sources: [
    { url: `${WIKI}7/7b/2009_Map_of_Titan_cylindrical_projection.jpg`, credit: 'NASA / JPL / USGS (public domain)' },
  ]},
  { file: 'enceladus.jpg', name: 'Enceladus — map (Cassini)', size: 2048, sources: [
    { url: `${WIKI}a/ac/Map_of_Enceladus_December_2008_PIA11145.jpg`, credit: 'NASA / JPL / SSI (public domain)' },
  ]},
  // ── Deep sky ─────────────────────────────────────────────────────────────
  { file: 'stars_milkyway.jpg', name: 'Milky Way panorama', size: 4096, sources: [
    { url: `${SSS}8k_stars_milky_way.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope / ESO (CC-BY 4.0)' },
    { url: `${THREE_X}galaxy_starfield.png`, credit: 'threex.planets (MIT)', opaque: true },
  ]},
  { file: 'stars.jpg', name: 'Star field', size: 2048, sources: [
    { url: `${SSS}2k_stars.jpg`, referer: 'https://www.solarsystemscope.com/textures/', credit: 'Solar System Scope (CC-BY 4.0)' },
  ]},
  { file: 'sgr_a.jpg', name: 'M87* — first black hole image (EHT)', size: 1024, sources: [
    { url: `${WIKI}4/4f/Black_hole_-_Messier_87_crop_max_res.jpg`, credit: 'Event Horizon Telescope Collaboration (CC-BY 4.0)' },
  ]},
];

const UA = 'OrbitalExplorer/2.0 (educational project; texture fetch)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isImage = (buf) =>
  (buf[0] === 0xff && buf[1] === 0xd8) || // jpeg
  (buf[0] === 0x89 && buf[1] === 0x50) || // png
  (buf.length > 4 && buf.toString('latin1', 0, 4) === 'GIF8') ||
  (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP');

async function download(url, referer) {
  const headers = { 'user-agent': UA, accept: 'image/avif,image/webp,image/jpeg,image/png,*/*' };
  if (referer) headers.referer = referer;
  const res = await fetch(url, { headers, redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 4096) throw new Error(`suspiciously small (${buf.length}B)`);
  if (!isImage(buf)) throw new Error('not an image (probably an HTML error page)');
  return buf;
}

async function normalise(tmpPath, outPath, size, opaque) {
  // sips ships with macOS; -Z resamples the long edge, sRGB JPEG keeps it small.
  const args = ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', String(size)];
  if (opaque) args.push('--deleteColorManagementProperties');
  await run('sips', [...args, tmpPath, '--out', outPath]);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const manifest = existsSync(`${OUT}manifest.json`) && !FORCE
    ? JSON.parse(await readFile(`${OUT}manifest.json`, 'utf8'))
    : { generated: new Date().toISOString(), textures: [] };
  const done = new Map(manifest.textures.map((t) => [t.file, t]));
  let ok = 0, skipped = 0, failed = [];

  for (const job of JOBS) {
    const outPath = `${OUT}${job.file}`;
    const prev = done.get(job.file);
    if (!FORCE && prev && existsSync(outPath)) {
      const size = (await stat(outPath)).size;
      if (size > 4096) { skipped++; continue; }
    }
    let lastError;
    for (const source of job.sources) {
      try {
        const buf = await download(source.url, source.referer);
        const tmp = `/tmp/orbital-tex-${job.file}`;
        await writeFile(tmp, buf);
        await normalise(tmp, outPath, job.size, source.opaque);
        const { size } = await stat(outPath);
        done.set(job.file, {
          file: job.file, name: job.name, credit: source.credit,
          bytes: size, source: source.url, fetched: new Date().toISOString(),
        });
        console.log(`  ✓ ${job.file.padEnd(22)} ${(size / 1024).toFixed(0).padStart(5)} KB  ← ${new URL(source.url).host}`);
        ok++;
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
      }
      await sleep(150);
    }
    if (lastError) {
      if (existsSync(outPath)) { console.log(`  ~ ${job.file} kept previous copy (${lastError.message})`); skipped++; }
      else { console.log(`  ✗ ${job.file.padEnd(22)} ${lastError.message}`); failed.push(job.file); }
    }
  }

  manifest.generated = new Date().toISOString();
  manifest.textures = [...done.values()].sort((a, b) => a.file.localeCompare(b.file));
  manifest.failed = failed;
  await writeFile(`${OUT}manifest.json`, JSON.stringify(manifest, null, 2));

  const total = manifest.textures.reduce((sum, t) => sum + t.bytes, 0);
  console.log(`\n${ok} fetched, ${skipped} up to date, ${failed.length} failed — ${(total / 1048576).toFixed(1)} MB total`);
  if (failed.length) process.exitCode = 1;
}

main();
