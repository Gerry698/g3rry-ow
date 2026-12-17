// Local preview: builds into dist/, serves it on http://127.0.0.1:4174/, and rebuilds when a source file changes.
// Nothing here that a static host could not do, so what works here works on GitHub Pages.
import http from 'node:http';
import { createReadStream, statSync, watch } from 'node:fs';
import { join, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const port = +(process.env.PORT || 4174);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

// One build at a time; a build that trips over files still being written (the data scripts rewrite data/site) is
// tried again shortly after.
async function rebuild(tries = 6) {
  for (let i = 0; i < tries; i++) {
    try {
      return await build();
    } catch (error) {
      console.error(`build: ${error.message}`);
      await new Promise((done) => setTimeout(done, 700));
    }
  }
}
let building = rebuild();
await building;
let pending = null;
for (const dir of ['src', 'data/site', 'data/curated', 'assets/img']) {
  try {
    watch(join(root, dir), { recursive: true }, () => {
      clearTimeout(pending);
      pending = setTimeout(() => (building = building.then(() => rebuild())), 300);
    });
  } catch {
    /* optional directory */
  }
}

http
  .createServer(async (request, response) => {
    await building;
    let pathname = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    let file = join(dist, pathname);
    if (!file.startsWith(dist)) return response.writeHead(403).end();
    let status = 200;
    try {
      if (statSync(file).isDirectory()) return response.writeHead(302, { location: pathname + '/' }).end();
    } catch {
      file = join(dist, '404.html');
      status = 404;
    }
    response.writeHead(status, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(file)
      .on('error', () => response.destroy())
      .pipe(response);
  })
  .listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
