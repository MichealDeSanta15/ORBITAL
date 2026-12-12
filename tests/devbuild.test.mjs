/**
 * The dev build is a different esbuild configuration from production (no
 * hashing, inline sourcemaps, no minification), and it is the one `npm run dev`
 * actually runs. The main build test only ever exercised production, which is
 * exactly how `Two output files share the same path: public/chunks/chunk.js`
 * reached a user: shared chunks are all named "chunk", and without a [hash]
 * they collide.
 *
 * This builds for real into a scratch directory, so the test cannot pass
 * against a config that would fail in the browser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const scratchDir = (name) => join(tmpdir(), `orbital-devbuild-${process.pid}-${name}`);

/** Run the build with --dev into the scratch directory. */
async function devBuild(target = scratch) {
  // `run` is the promisified form. Awaiting raw execFile() resolves instantly
  // with the ChildProcess, which silently skips the build altogether.
  await run(process.execPath, ['scripts/build.mjs', '--dev', '--out', target], {
    cwd: root, maxBuffer: 1024 * 1024 * 16,
  });
  return target;
}

test('the dev build compiles without colliding output paths', { timeout: 120_000 }, async () => {
  const scratch = scratchDir('collide');
  await rm(scratch, { recursive: true, force: true });
  try {
    // If chunkNames lacks a [hash], this throws
    // "Two output files share the same path but have different contents".
    await devBuild(scratch);

    for (const page of ['index.html', 'explore.html', 'credits.html']) {
      assert.ok(existsSync(join(scratch, page)), `dev build did not emit ${page}`);
    }

    // Entry filenames are stable in dev (that is the point — readable stack
    // traces), but every emitted file must still be unique on disk.
    const files = await readdir(join(scratch, 'chunks'));
    assert.ok(new Set(files).size === files.length, 'duplicate chunk filenames');
    assert.ok(files.length > 1, 'expected several shared chunks');

    const html = await readFile(join(scratch, 'index.html'), 'utf8');
    assert.ok(/main\.js/.test(html), 'index.html does not reference the dev entry bundle');
    assert.ok(!/main-[A-Z0-9]{8}\.js/.test(html), 'dev build should not hash entry names');
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test('the dev build emits an offline shell that includes every chunk', { timeout: 120_000 }, async () => {
  const scratch = scratchDir('shell');
  await rm(scratch, { recursive: true, force: true });
  try {
    await devBuild(scratch);
    const sw = await readFile(join(scratch, 'sw.js'), 'utf8');
    const shell = JSON.parse(sw.match(/const SHELL = (\[[^\]]+\]);/)[1]);

    const chunks = (await readdir(join(scratch, 'chunks'))).map((file) => `./chunks/${file}`);
    for (const chunk of chunks) {
      assert.ok(shell.includes(chunk), `offline shell is missing ${chunk}`);
    }

    // The shell derives URLs relative to the output directory. It used to look
    // for a hardcoded "public/" segment, so a differently-named output folder
    // silently produced a shell with no chunks at all.
    assert.ok(shell.every((url) => !url.includes('..')), 'shell leaked a path outside the build');
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});