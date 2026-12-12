/**
 * Headless screenshot harness.
 *
 *   node scripts/shoot.mjs <url-or-file> <out.png> [--wait=3000] [--w=1440] [--h=1000]
 *   node scripts/shoot.mjs --matrix          # hero shots of every scene
 *
 * Renders with the WebGL backend in a real Chrome build (Brave/Chrome present on
 * this machine) so shaders are exercised exactly as a visitor would.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = promisify(execFile);

const CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

const browser = CANDIDATES.find(existsSync);
if (!browser) { console.error('No Chrome-family browser found.'); process.exit(1); }

const args = process.argv.slice(2);
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => {
  const [k, v = 'true'] = a.replace(/^--/, '').split('=');
  return [k, v];
}));
const positional = args.filter((a) => !a.startsWith('--'));

const width = Number(flags.w || 1440);
const height = Number(flags.h || 1000);
const wait = Number(flags.wait || 5000);
const outDir = flags.out || '/tmp/orbital-shots';
const profile = join(tmpdir(), 'orbital-chrome-profile');

async function shoot(url, out, { w = width, h = height, delay = wait, fullPage = false } = {}) {
  const target = out.startsWith('/') ? out : join(outDir, out);
  const dir = target.slice(0, target.lastIndexOf('/'));
  await mkdir(dir, { recursive: true });
  const common = [
    '--headless=new', '--disable-gpu-sandbox', '--no-sandbox', '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--use-gl=angle', '--use-angle=metal', '--enable-unsafe-swiftshader',
    '--force-device-scale-factor=1', '--disable-features=Translate,MediaRouter',
    `--user-data-dir=${profile}`,
    `--window-size=${w},${h}`,
    `--virtual-time-budget=${delay}`,
    '--run-all-compositor-stages-before-draw',
    '--enable-webgl', '--ignore-gpu-blocklist',
  ];
  const shot = fullPage ? '--screenshot-full-page' : null;
  const cmd = [browser, ...common, ...(shot ? [shot] : []), `--screenshot=${target}`, url];
  try {
    const { stderr } = await run(cmd[0], cmd.slice(1), { maxBuffer: 1024 * 1024 * 32 });
    if (process.env.VERBOSE) console.error(stderr.slice(-2000));
  } catch (error) {
    // Chrome exits non-zero on some headless teardowns even when the file is written.
    if (!existsSync(target)) throw error;
  }
  const { stdout } = await run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', target]).catch(() => ({ stdout: '' }));
  console.log(`${target}  ${stdout.split('\n').filter(Boolean).slice(-2).join(' ')}`);
  return target;
}

if (flags.matrix) {
  const base = flags.base || 'http://127.0.0.1:4173';
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  const scenes = (flags.scenes || 'origin,departure,atlas,orrery,nebula,horizon,galaxies,ladder,missions,beyond').split(',');
  for (const scene of scenes) {
    await shoot(`${base}/index.html#${scene}`, `${scene}.png`, { delay: Number(flags.step || 6000) });
  }
} else if (positional.length >= 2) {
  await shoot(positional[0], positional[1], { fullPage: flags.full === 'true', w: Number(flags.w || width), h: Number(flags.h || height) });
} else {
  console.log('usage: node scripts/shoot.mjs <url> <out.png> [--wait=5000] [--w=1440] [--h=1000] [--full]');
  console.log('       node scripts/shoot.mjs --matrix [--base=http://…] [--scenes=a,b,c]');
}
