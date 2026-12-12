/**
 * Static smoke tests for the shipped build.
 *
 * The browser-based suite needs Playwright browsers, which are not installed on
 * every machine. These tests instead parse the real build output and assert the
 * things a visitor would notice immediately if they were wrong:
 *
 *   · every local URL in every page resolves to a file in public/
 *   · the hashed bundle is referenced and the old path is gone
 *   · the service worker precache list is complete and valid
 *   · the manifest is valid JSON with real icons
 *   · no source map or absolute path leaks into production
 *
 *   node --test tests/build.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'public');

const built = existsSync(join(out, 'index.html'));

test('the production build exists', { skip: !built && 'run `npm run build` first' }, () => {
  assert.ok(existsSync(join(out, 'index.html')));
  assert.ok(existsSync(join(out, 'sw.js')));
});

test('every local reference in every page resolves', { skip: !built }, async () => {
  const pages = (await readdir(out)).filter((file) => file.endsWith('.html'));
  assert.ok(pages.length >= 3, `expected at least 3 pages, found ${pages.join(', ')}`);

  for (const page of pages) {
    const html = await readFile(join(out, page), 'utf8');
    const refs = [
      ...html.matchAll(/(?:href|src)="\.\/([^"#?]+)"/g),
      ...html.matchAll(/(?:href|src)="([^":#?][^"#?]*)"/g),
    ].map((match) => match[1]);

    for (const ref of refs) {
      if (ref.startsWith('http') || ref.startsWith('mailto:')) continue;
      assert.ok(existsSync(join(out, ref)), `${page} → missing ${ref}`);
    }
  }
});

test('pages reference the hashed bundle, never the raw source', { skip: !built }, async () => {
  const html = await readFile(join(out, 'index.html'), 'utf8');
  assert.ok(!html.includes('./src/main.mjs'), 'index.html still points at source');
  assert.match(html, /src="\.\/main-[A-Z0-9]+\.js"/, 'index.html must load a hashed entry');
  assert.match(html, /href="\.\/main-[A-Z0-9]+\.css"/, 'index.html must load a hashed stylesheet');

  const explore = await readFile(join(out, 'explore.html'), 'utf8');
  assert.ok(!explore.includes('./src/explore.mjs'));
  assert.match(explore, /src="\.\/explore-[A-Z0-9]+\.js"/);
});

test('the shipped bundle is minified and self-contained', { skip: !built }, async () => {
  const files = await readdir(out);
  const entry = files.find((file) => /^main-[A-Z0-9]+\.js$/.test(file));
  assert.ok(entry, 'main bundle missing');

  const source = await readFile(join(out, entry), 'utf8');
  assert.ok(source.length > 20000, 'bundle suspiciously small');
  // Minified bundles keep newlines inside template literals (GLSL), so measure
  // average line length instead of raw line count.
  const lines = source.split('\n');
  const average = source.length / lines.length;
  assert.ok(average > 200, `average line length ${average.toFixed(0)} — code is not minified`);
  const comments = (source.match(/^\s*\/\*[\s\S]*?\*\/\s*$/gm) ?? [])
    .filter((comment) => !comment.includes('ORBITAL v2'));   // the build banner is intentional
  assert.equal(comments.length, 0, 'block comments survived minification');
  assert.ok(!source.includes('sourceMappingURL'), 'source map leaked into production');
  assert.ok(!source.includes('/Users/'), 'absolute build path leaked into the bundle');
  assert.ok(!source.includes('from"./src/'), 'bundle still imports source paths');
  // No "is it indented?" assertion: the bundle carries GLSL in template
  // literals, and shader source is legitimately indented. The average line
  // length above is the honest proxy for minification.
  assert.ok(!/\n\s{4,}(const|let|var|function)\s/.test(source.replace(/`[^`]*`/g, '')),
    'indentation survived minification outside template literals');

  // Every relative import inside the bundle must exist.
  for (const [, spec] of source.matchAll(/from"(\.[^"]+\.js)"/g)) {
    assert.ok(existsSync(join(out, spec)), `bundle imports missing ${spec}`);
  }
});

test('no stale vendor directory survives in the output', { skip: !built }, () => {
  assert.equal(existsSync(join(out, 'vendor')), false,
    'the copied vendor/ tree should be gone — Three.js is bundled now');
});

test('the service worker precaches files that exist', { skip: !built }, async () => {
  const sw = await readFile(join(out, 'sw.js'), 'utf8');
  const match = sw.match(/const SHELL = (\[[^\]]+\]);/);
  assert.ok(match, 'service worker has no SHELL list');
  const shell = JSON.parse(match[1]);
  assert.ok(shell.length >= 5);

  for (const url of shell) {
    if (url === './' || url === '/') { assert.ok(existsSync(join(out, 'index.html'))); continue; }
    const path = url.replace(/^\.\//, '');
    assert.ok(existsSync(join(out, path)), `service worker precaches missing ${url}`);
  }
  assert.ok(sw.includes('skipWaiting'), 'worker must take over promptly');
  assert.ok(sw.includes("url.origin !== location.origin"), 'worker must not cache cross-origin API calls');
});

test('the offline shell covers every page, chunk and font', { skip: !built }, async () => {
  const sw = await readFile(join(out, 'sw.js'), 'utf8');
  const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]+\]);/)[1]);

  // Every page must boot from cache, bundling included.
  for (const page of ['index.html', 'explore.html', 'credits.html']) {
    assert.ok(shell.includes(`./${page}`), `offline shell is missing ${page}`);
  }

  // Every emitted chunk and font must be precached: the bundles import them,
  // so a missing chunk turns an offline visit into a blank page.
  const files = await readdir(out);
  const find = async (dir) => (await readdir(join(out, dir)).catch(() => []))
    .map((file) => `${dir}/${file}`);

  const code = [...files, ...(await find('chunks'))]
    .filter((file) => /\.(js|css)$/.test(file))
    // The worker cannot meaningfully precache itself, and its own fetch
    // handler explicitly skips it.
    .filter((file) => file !== 'sw.js');

  for (const file of code) {
    assert.ok(shell.includes(`./${file}`), `offline shell is missing ${file}`);
  }

  // Fonts are emitted hashed at the root by the CSS pipeline.
  const fonts = files.filter((file) => file.endsWith('.woff2'));
  assert.ok(fonts.length >= 4, `expected at least 4 self-hosted fonts, found ${fonts.length}`);
  for (const font of fonts) {
    assert.ok(shell.includes(`./${font}`), `offline shell is missing ${font}`);
  }

  // …and there must be exactly one copy of each, not a hashed *and* a verbatim
  // set. Two copies is 120 KB of dead weight in every deploy.
  const strayFonts = await readdir(join(out, 'assets/fonts')).catch(() => []);
  assert.equal(strayFonts.length, 0, `fonts were copied verbatim as well as hashed: ${strayFonts.join(', ')}`);
});

test('both pages register the service worker', { skip: !built }, async () => {
  const files = await readdir(out);
  const chunks = files.filter((f) => /\.js$/.test(f));

  const chunkDir = join(out, 'chunks');
  if (existsSync(chunkDir)) {
    for (const file of await readdir(chunkDir)) {
      if (file.endsWith('.js')) chunks.push(`chunks/${file}`);
    }
  }

  let found = false;
  for (const file of chunks) {
    const source = await readFile(join(out, file), 'utf8');
    if (source.includes('serviceWorker.register')) found = true;
  }
  assert.ok(found, 'no bundle calls navigator.serviceWorker.register');
});

test('the web app manifest is valid and points at real icons', { skip: !built }, async () => {
  const manifest = JSON.parse(await readFile(join(out, 'manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.name.length > 4);
  assert.ok(manifest.short_name.length <= 12);
  assert.equal(manifest.display, 'standalone');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  for (const icon of manifest.icons) {
    const path = icon.src.replace(/^\.\//, '');
    assert.ok(existsSync(join(out, path)), `manifest icon missing: ${icon.src}`);
    assert.match(icon.sizes, /^\d+x\d+$/);
  }
});

test('the asset manifest credits every shipped texture', { skip: !built }, async () => {
  const manifest = JSON.parse(await readFile(join(out, 'asset-manifest.json'), 'utf8'));
  assert.ok(manifest.built, 'manifest needs a build timestamp');
  assert.ok(manifest.entry.main, 'manifest needs the entry bundle');
  assert.ok(manifest.textures >= 30, `expected ≥30 textures, got ${manifest.textures}`);

  const textures = await readdir(join(out, 'assets/textures'));
  for (const file of textures.filter((f) => /\.(jpg|png)$/.test(f))) {
    const entry = manifest.credits.find((credit) => credit.file === file);
    assert.ok(entry, `${file} has no credit entry`);
    assert.ok(entry.credit?.length, `${file} credit is empty`);
  }
});

test('social and icon assets are the expected dimensions', { skip: !built }, async () => {
  // Read PNG dimensions straight from the IHDR chunk.
  const pngSize = async (file) => {
    const buffer = await readFile(join(out, file));
    assert.equal(buffer.toString('ascii', 12, 16), 'IHDR', `${file} is not a PNG`);
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  };

  assert.deepEqual(await pngSize('assets/icon-512.png'), { width: 512, height: 512 });
  assert.deepEqual(await pngSize('assets/icon-192.png'), { width: 192, height: 192 });

  const og = await readFile(join(out, 'assets/og.jpg'));
  assert.equal(og[0], 0xff, 'og.jpg is not a JPEG');
  assert.equal(og[1], 0xd8, 'og.jpg is not a JPEG');
  assert.ok(og.length > 20000, 'og.jpg is too small to contain an image');
});

test('total shipped weight stays within a sane budget', { skip: !built }, async () => {
  async function weigh(directory) {
    let total = 0;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) total += await weigh(path);
      else total += (await stat(path)).size;
    }
    return total;
  }
  const bytes = await weigh(out);
  const mb = bytes / 1048576;
  assert.ok(mb < 30, `build is ${mb.toFixed(1)} MB — over budget`);
});

test('every texture in the bundle is a real image, not an error page', { skip: !built }, async () => {
  for (const file of await readdir(join(out, 'assets/textures'))) {
    if (!/\.(jpg|png)$/.test(file)) continue;
    const buffer = await readFile(join(out, 'assets/textures', file));
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
    const isPng = buffer.toString('ascii', 0, 4) === '\x89PNG';
    assert.ok(isJpeg || isPng, `${file} is not a valid image (first bytes: ${buffer.subarray(0, 8).toString('hex')})`);
    assert.ok(buffer.length > 4000, `${file} is only ${buffer.length} bytes — probably a placeholder`);
    // Catch an HTML error page served with an image extension.
    assert.ok(!buffer.subarray(0, 200).toString('utf8').includes('<html'), `${file} is an HTML error page`);
  }
});

test('the story page is readable with JavaScript disabled', { skip: !built }, async () => {
  const html = await readFile(join(out, 'index.html'), 'utf8');

  // The boot splash is removed at runtime. With scripting off nothing removes
  // it, so CSS must. This was a real bug: no-JS visitors saw only a splash
  // screen reading "Calibrating the instrument" and never reached the article.
  assert.match(html, /<html[^>]*class="no-js"/, 'the no-js hook is gone from <html>');

  const cssFile = (await readdir(out)).find((file) => /^main-.*\.css$/.test(file));
  assert.ok(cssFile, 'no main stylesheet was emitted');
  const css = await readFile(join(out, cssFile), 'utf8');
  // The minifier merges selector lists, so match the rule rather than a block:
  // `.no-js .boot,.no-js .hero-meta{display:none}` is a legitimate output.
  assert.match(css, /\.no-js \.boot[^{}]*\{[^{}]*display:\s*none/,
    '.no-js does not hide the boot overlay');

  // The real heading must exist in the markup, not be generated by JS.
  assert.match(html, /<h1[^>]*id="origin-title"/, 'the page heading is not in the markup');
  assert.ok(/<h1/.test(html));
});

test('the font filter works with Windows path separators', async () => {
  const { isFontFile } = await import('../scripts/lib/paths.mjs');

  // fs.cp hands the filter a platform-native path. On Windows that means
  // backslashes, and a filter that only matches '/' copies a duplicate font
  // set — which then fails the no-duplicate-fonts assertion below. Both forms
  // must be recognised.
  const posix = '/repo/assets/fonts/inter-var-latin.woff2';
  const windows = 'C:\\repo\\assets\\fonts\\inter-var-latin.woff2';
  assert.equal(isFontFile(posix), true);
  assert.equal(isFontFile(windows), true, 'a Windows font path was not recognised');

  // …and must not over-match an unrelated file that merely shares a prefix.
  assert.equal(isFontFile('/repo/assets/fonts-old/x.woff2'), false);
  assert.equal(isFontFile('/repo/assets/textures/earth_day.jpg'), false);
});

test('closed dialogs cannot occupy layout', { skip: !built }, async () => {
  const cssFile = (await readdir(out)).find((file) => /^main-.*\.css$/.test(file));
  assert.ok(cssFile, 'no main stylesheet');
  const css = await readFile(join(out, cssFile), 'utf8');

  // Three panels set `display: grid`, which beat the UA stylesheet's
  // `dialog { display: none }`. Closed dialogs then rendered in normal flow at
  // the end of the page, adding ~2,000px of dead scroll and appearing to
  // "stack at the bottom of the site".
  assert.match(css, /dialog:not\(\[open\]\)\s*\{\s*display:\s*none/,
    'closed dialogs are not hidden — they will render in the page flow');
});
