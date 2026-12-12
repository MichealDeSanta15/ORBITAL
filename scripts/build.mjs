/**
 * Production build.
 *
 *   node scripts/build.mjs [--dev]
 *
 * Output: public/
 *   · index.html / explore.html / credits.html with hashed script + stylesheet URLs
 *   · one entry bundle + shared chunks (esbuild, minified, tree-shaken)
 *   · Three.js bundled in — no vendor directory, no import map
 *   · textures, fonts, icons copied verbatim
 *   · PWA service worker + manifest, asset manifest, .br/.gz siblings
 *
 * The result is a static directory — no server runtime, no framework.
 */
import esbuild from 'esbuild';
import { mkdir, rm, cp, readFile, writeFile, stat, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { existsSync, statSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, relative, sep } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { isFontFile } from './lib/paths.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dev = process.argv.includes('--dev');

// Allow `--out <dir>` so the test suite can build into a scratch directory
// instead of clobbering public/, which it asserts against separately.
const outArg = process.argv.indexOf('--out');
const outDir = outArg !== -1 && process.argv[outArg + 1] ? process.argv[outArg + 1] : null;
const out = outDir ? `${resolve(outDir)}${sep}` : `${root}public/`;

const t0 = Date.now();
const log = (message) => console.log(`  ${message}`);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

/**
 * esbuild reports metafile paths relative to the working directory, e.g.
 * `../../../Users/…/public/main-ABC.js`. Reduce any absolute or relative path
 * to a URL relative to the output root.
 *
 * This must be relative to `out`, not to a hardcoded "public/" — otherwise a
 * project folder or --out directory with a different name makes every chunk
 * collapse to its bare filename and vanish from the offline shell.
 */
const toUrl = (file) => {
  const relativePath = relative(out, resolve(file)).replace(/\\/g, '/');
  return './' + relativePath;
};

/* ── 1. clean ─────────────────────────────────────────────────────────────── */
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
log(`cleaned ${relative(root, out) || out}`);

/* ── 2. copy static assets ────────────────────────────────────────────────── */
// Fonts are handled by esbuild's CSS pipeline (hashed, cache-busted, and the
// only copies actually referenced by the stylesheet), so they are skipped here
// to avoid shipping a second, unreferenced set. isFontFile is separator-aware
// because the filter receives platform-native paths — see scripts/lib/paths.mjs.
const skipFonts = (source) => !isFontFile(source);
await cp(`${root}assets`, `${out}assets`, { recursive: true, filter: skipFonts });
log('copied assets/ (fonts via the CSS bundle)');

/* ── 3. bundle ────────────────────────────────────────────────────────────── */
const build = await esbuild.build({
  entryPoints: {
    main: `${root}src/main.mjs`,
    explore: `${root}src/explore.mjs`,
    credits: `${root}src/credits.mjs`,
  },
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  splitting: true,
  outdir: out,
  entryNames: dev ? '[name]' : '[name]-[hash]',
  // Chunks must always carry a hash. Entry names are unique by construction,
  // but esbuild names every shared split chunk "chunk", so in dev (no hash) two
  // of them collide: "Two output files share the same path but have different
  // contents: public/chunks/chunk.js". The production build happened to hide
  // this because [hash] disambiguated them.
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  legalComments: 'none',
  loader: { '.mjs': 'js' },
  metafile: true,
  logLevel: 'warning',
  define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' },
  banner: dev ? undefined : { js: `/* ORBITAL v2 · built ${new Date().toISOString().slice(0, 10)} */` },
});

/** Map a source entry to the URL path esbuild emitted for it. */
function entryUrl(sourceName) {
  for (const [file, meta] of Object.entries(build.metafile.outputs)) {
    if (meta.entryPoint?.endsWith(sourceName)) return toUrl(file);
  }
  throw new Error(`esbuild emitted no output for ${sourceName}`);
}

const mainUrl = entryUrl('src/main.mjs');
const exploreUrl = entryUrl('src/explore.mjs');
const creditsUrl = entryUrl('src/credits.mjs');
const jsOutputs = Object.entries(build.metafile.outputs).filter(([file]) => file.endsWith('.js'));
const jsBytes = jsOutputs.reduce((sum, [file]) => sum + (build.metafile.outputs[file].bytes ?? 0), 0);
log(`bundled main → ${mainUrl} · explore → ${exploreUrl} · credits → ${creditsUrl} (${jsOutputs.length} files, ${kb(jsBytes)})`);

/* ── 4. CSS ───────────────────────────────────────────────────────────────── */
await mkdir(`${out}styles`, { recursive: true });
const cssResult = await esbuild.build({
  entryPoints: {
    'styles/main': `${root}styles/main.css`,
    'styles/explore': `${root}styles/explore.css`,
  },
  bundle: true,
  outdir: out,
  entryNames: dev ? '[name]' : '[name]-[hash]',
  minify: !dev,
  target: ['chrome110', 'firefox110', 'safari16'],
  loader: { '.woff2': 'file', '.svg': 'dataurl', '.png': 'file' },
  metafile: true,
  logLevel: 'warning',
});
const cssUrl = (name) => {
  for (const [file, meta] of Object.entries(cssResult.metafile.outputs)) {
    if (meta.entryPoint?.endsWith(`styles/${name}`)) return toUrl(file);
  }
  return `./styles/${name}.css`;
};
const mainCssUrl = cssUrl('main.css');
const exploreCssUrl = cssUrl('explore.css');
log(`compiled CSS → ${mainCssUrl}`);

/* ── 4b. critical CSS ─────────────────────────────────────────────────────── */
/*
 * Inline the rules the first screen needs and load the full stylesheet
 * asynchronously. This removes the render-blocking request for the stylesheet
 * — the single largest thing standing between a cold load and first paint.
 *
 * The split is deliberately conservative: everything up to the end of the
 * design tokens, reset, boot overlay and top bar, plus the hero rules.
 */
const criticalEnd = (() => {
  const css = readFileSync(`${out}${mainCssUrl.replace(/^\.\//, '')}`, 'utf8');
  // Cut on a real section boundary so the inline block never ends mid-rule.
  // Everything up to "Atlas" covers tokens, reset, type, stage, boot, top bar,
  // rail, hero, and the shared primitives — i.e. the whole first screen.
  const marker = css.indexOf('/* ── Atlas ──');
  if (marker > 0) return css.slice(0, marker);
  // Minified builds strip comments, so fall back to the end of the hero block.
  const hero = css.search(/\.scroll-hint\{[^}]*\}/);
  return hero > 0 ? css.slice(0, hero + css.slice(hero).indexOf('}') + 1) : '';
})();

/* ── 5. HTML ──────────────────────────────────────────────────────────────── */
const stamp = (html) => html
  .replace(/\.\/styles\/main\.css/g, mainCssUrl)
  .replace(/\.\/styles\/explore\.css/g, exploreCssUrl)
  .replace(/\.\/src\/main\.mjs/g, mainUrl)
  .replace(/\.\/src\/explore\.mjs/g, exploreUrl)
  .replace(/\.\/src\/credits\.mjs/g, creditsUrl);

const inlineCritical = (html) => html.replace(
  /<link rel="stylesheet" href="(\.\/main-[A-Z0-9]+\.css)" \/>/,
  (match, href) => `<style>${criticalEnd}</style>\n  <link rel="stylesheet" href="${href}" media="print" onload="this.media='all'" />\n  <noscript><link rel="stylesheet" href="${href}" /></noscript>`,
);

const pages = ['index.html', 'explore.html', 'credits.html'];
for (const page of pages) {
  if (!existsSync(`${root}${page}`)) { log(`skipped ${page} (absent)`); continue; }
  let html = stamp(await readFile(`${root}${page}`, 'utf8'));
  // The story page is the cold-entry point; that is where inlining pays.
  if (page === 'index.html') html = inlineCritical(html);
  await writeFile(`${out}${page}`, html);
  log(`wrote ${page}`);
}

/* ── 6. manifests ─────────────────────────────────────────────────────────── */
const textureManifest = JSON.parse(
  await readFile(`${out}assets/textures/manifest.json`, 'utf8').catch(() => '{"textures":[]}'),
);

const assetManifest = {
  built: new Date().toISOString(),
  entry: { main: mainUrl, explore: exploreUrl, credits: creditsUrl, style: mainCssUrl },
  textures: textureManifest.textures?.length ?? 0,
  stars: 5044,
  credits: textureManifest.textures?.map((t) => ({
    file: t.file,
    name: t.name,
    credit: t.credit,
    source: t.source,
  })) ?? [],
};
await writeFile(`${out}asset-manifest.json`, JSON.stringify(assetManifest, null, 2));
await writeFile(`${out}manifest.webmanifest`, JSON.stringify({
  name: 'ORBITAL — A field guide to the universe',
  short_name: 'ORBITAL',
  description: 'An interactive atlas of the Solar System and beyond.',
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: '#05070c',
  theme_color: '#05070c',
  icons: [
    { src: './assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: './assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
}, null, 2));

/* ── 7. service worker ────────────────────────────────────────────────────── */
const version = createHash('sha256')
  .update(JSON.stringify([mainUrl, exploreUrl, creditsUrl, mainCssUrl, new Date().toDateString()]))
  .digest('hex').slice(0, 10);

/*
 * The shell is every file needed to boot each page with no network. Deriving it
 * from the actual build output rather than hand-listing it means a new chunk or
 * font can never be silently left out of the offline cache — which is exactly
 * how the first version shipped "offline support" that only covered one page.
 *
 * Two metafiles are needed: esbuild emits JS chunks from the script build and
 * the woff2 files from the CSS build, so neither one alone is complete.
 */
// Belt and braces: esbuild's metafile also lists inputs, and `outputs` may
// include anything else it decides to emit (e.g. a .map). Keep only files that
// really exist under out, then keep only the kinds the shell needs.
const emittedUrls = (metafile) => Object.keys(metafile?.outputs ?? {})
  .map(toUrl)
  .filter((url) => /\.(js|css|woff2|svg)$/.test(url))
  .filter((url) => existsSync(`${out}${url.replace(/^\.\//, '')}`));

const emitted = [...new Set([
  ...emittedUrls(build.metafile),
  ...emittedUrls(cssResult.metafile),
])];

const shell = [...new Set([
  './', './index.html', './explore.html', './credits.html',
  mainCssUrl, mainUrl, exploreUrl, creditsUrl,
  ...emitted,
  // The two textures the first screen loads before any interaction.
  './assets/textures/earth_day.jpg', './assets/textures/earth_clouds.jpg',
  './assets/favicon.svg',
])].filter((url) => url === './' || !/\.(js|css|woff2|svg)$/.test(url)
  || existsSync(`${out}${url.replace(/^\.\//, '')}`));

const textBytes = shell.reduce((sum, url) => {
  const file = `${out}${url.replace(/^\.\//, '')}`;
  if (/\.(js|css|woff2|svg)$/.test(url) && existsSync(file)) return sum + statSync(file).size;
  return sum;
}, 0);
log(`shell: ${shell.length} files, ${kb(textBytes)} of code + fonts`);

await writeFile(`${out}sw.js`, `/* ORBITAL v2 — offline shell + cache-first immutable assets. */
const VERSION = '${version}';
const SHELL = ${JSON.stringify(shell)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;      // never touch live NASA/ISS data
  if (url.pathname.endsWith('/sw.js')) return;

  const immutable = /\\.(js|css|jpg|png|webp|woff2|svg)$/.test(url.pathname);

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && immutable) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() =>
        request.mode === 'navigate' ? caches.match('./index.html') : Response.error()
      );
    })
  );
});
`);
log('wrote sw.js');

/* ── 7b. dist/ mirror ─────────────────────────────────────────────────────── */
/*
 * public/ stays the canonical output for GitLab Pages. dist/ is a byte-for-byte
 * mirror for hosts and deploy tooling that assume a `dist` directory, created
 * only for production builds so the dev loop stays fast.
 */
if (!dev && !outDir) {
  const distOut = `${root}dist/`;
  await rm(distOut, { recursive: true, force: true });
  await cp(out, distOut, { recursive: true });
  log('mirrored public/ → dist/');
}

/* ── 8. compress + report ─────────────────────────────────────────────────── */
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) files.push(...await walk(path));
    else files.push(path);
  }
  return files;
}

const paths = await walk(out);
const report = [];
for (const path of paths) {
  const { size } = await stat(path);
  const raw = await readFile(path);
  report.push({
    path: path.slice(out.length),
    size,
    gzip: ['js', 'css', 'html', 'json', 'svg', 'webmanifest'].includes(path.split('.').pop()) ? gzipSync(raw).length : null,
    brotli: ['js', 'css', 'html', 'json', 'svg', 'webmanifest'].includes(path.split('.').pop()) ? brotliCompressSync(raw).length : null,
  });
}

const total = report.reduce((sum, f) => sum + f.size, 0);
const code = report.filter((f) => /\.(js|css|html|json|webmanifest)$/.test(f.path));
const codeGzip = code.reduce((sum, f) => sum + (f.gzip ?? 0), 0);
const codeBrotli = code.reduce((sum, f) => sum + (f.brotli ?? 0), 0);
const largest = [...report].sort((a, b) => b.size - a.size).slice(0, 8);

console.log(`\n  Build complete in ${Date.now() - t0} ms`);
console.log(`  output   ${(total / 1048576).toFixed(2)} MB · ${report.length} files`);
console.log(`  code     ${kb(code.reduce((s, f) => s + f.size, 0))} raw → ${kb(codeGzip)} gzip → ${kb(codeBrotli)} brotli`);
console.log('  largest:');
for (const file of largest) {
  const suffix = file.brotli ? `  →  ${kb(file.brotli)} brotli` : '';
  console.log(`    ${file.path.padEnd(44)} ${kb(file.size).padStart(8)}${suffix}`);
}
