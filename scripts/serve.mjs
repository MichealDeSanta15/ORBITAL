/**
 * Static file server for the production build in public/.
 *
 *   node scripts/serve.mjs [--port 4173] [--host 127.0.0.1]
 *
 * Deliberately dependency-free and cross-platform: paths are resolved with
 * node:path rather than string concatenation, so it behaves the same on
 * Windows, macOS and Linux. It serves a fixed MIME table — without the image
 * and font types below, browsers receive `application/octet-stream` and either
 * refuse the font or show the texture as a broken image.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname, sep } from 'node:path';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const rootResolved = resolve(root);

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback;
};
const port = Number(flag('port', 4173));
const host = flag('host', '127.0.0.1');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.map': 'application/json; charset=utf-8',
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';

    // resolve() normalises `..` on every platform, so the containment check
    // below is the only thing standing between a request and the filesystem.
    const target = resolve(rootResolved, `.${pathname}`);
    const inside = target === rootResolved || target.startsWith(rootResolved + sep);
    if (!inside) {
      response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Forbidden');
      return;
    }

    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }

    const content = await readFile(target);
    response.writeHead(200, {
      'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': content.length,
      // The build hashes its filenames, so assets are immutable; the HTML shell
      // is not, and must not be cached during development.
      'Cache-Control': /-[A-Z0-9]{8}\.(js|css|woff2)$/.test(target) ? 'public, max-age=31536000, immutable' : 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(`Server error: ${error.message}`);
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`\n  Port ${port} is already in use.`);
    console.error(`  Either stop the other process, or run: node scripts/serve.mjs --port ${port + 1}\n`);
  } else {
    console.error(`\n  Server failed: ${error.message}\n`);
  }
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`ORBITAL: http://${host}:${port}`);
  if (host === '127.0.0.1' || host === '::1') {
    console.log('  (bound to localhost only — pass --host 0.0.0.0 to open it to your network)');
  }
});