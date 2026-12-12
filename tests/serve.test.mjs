/**
 * The dev server is part of what a contributor runs first, so it gets the same
 * treatment as the app: start it, request the things a browser requests, and
 * assert it answers correctly.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const built = existsSync(`${root}public/index.html`);

/** Start the server on an ephemeral-ish port and wait for it to be listening. */
async function startServer(port) {
  const child = spawn(process.execPath, ['scripts/serve.mjs', '--port', String(port)], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 5000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('http://')) { clearTimeout(timer); resolve(); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited ${code}`)); });
  });
  return child;
}

test('the server serves the right content type for every shipped file kind', { skip: !built }, async () => {
  const port = 4391;
  const child = await startServer(port);
  try {
    const get = (path) => fetch(`http://127.0.0.1:${port}${path}`);

    const page = await get('/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);

    // A texture served as application/octet-stream still *sometimes* renders,
    // but it is wrong and it breaks strict consumers. This was the behaviour
    // before: the MIME table only knew html/css/js/txt.
    const texture = await get('/assets/textures/earth_day.jpg');
    assert.equal(texture.status, 200);
    assert.match(texture.headers.get('content-type'), /image\/jpeg/);

    const manifest = await get('/manifest.webmanifest');
    assert.match(manifest.headers.get('content-type'), /manifest\+json/);

    // Unknown paths must 404 rather than hang or leak a directory listing.
    const missing = await get('/nope.js');
    assert.equal(missing.status, 404);
  } finally {
    child.kill();
  }
});

test('the server refuses to escape the public directory', { skip: !built }, async () => {
  const port = 4392;
  const child = await startServer(port);
  try {
    // --path-as-is stops curl-style normalisation removing the traversal before
    // the request is sent, so the server's own guard is what is being tested.
    for (const path of ['/..%2fpackage.json', '/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json']) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.ok(response.status === 403 || response.status === 404,
        `${path} returned ${response.status}`);
      const body = await response.text();
      assert.ok(!body.includes('"devDependencies"'), `${path} leaked package.json`);
    }
  } finally {
    child.kill();
  }
});
