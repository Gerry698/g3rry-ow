// A polite, permanent cache of the source pages.
//
// Every page is stored as the bytes the server sent (the patch-notes pages mix UTF-8 with stray Windows-1252 bytes,
// so decoding is the parser's business) with a sidecar that says where and when it came from. A cached page is never
// requested again unless the caller passes `refresh`. Network requests are spaced out and carry a User-Agent that says
// what this is for.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RAW = join(ROOT, 'data', 'raw');

export const USER_AGENT =
  'ow-balance-timeline/0.1 (non-commercial fan site charting Overwatch hero balance history; ' +
  'pages are cached locally and fetched once, about one request per second)';

const GAP_MS = 1100;
let lastRequest = 0;
export const stats = { network: 0, cached: 0 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export async function readMeta(key) {
  try {
    return JSON.parse(await readFile(join(RAW, key + '.meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Is this key in the cache? */
export function isCached(key) {
  return exists(join(RAW, key));
}

/**
 * The bytes at `url`, from the cache when present.
 * @returns {Promise<{body: Buffer, meta: object, fromCache: boolean}>}
 */
export async function cachedGet(url, key, { refresh = false, accept } = {}) {
  const path = join(RAW, key);
  if (!refresh && (await exists(path))) {
    stats.cached++;
    return { body: await readFile(path), meta: await readMeta(key), fromCache: true };
  }
  const wait = lastRequest + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  let res;
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      lastRequest = Date.now();
      res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, ...(accept ? { Accept: accept } : {}) },
        redirect: 'follow',
      });
      if (res.status >= 500 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      break;
    } catch (error) {
      lastError = error;
      res = undefined;
      await sleep(4000 * (attempt + 1)); // transient: back off, at most three tries
    }
  }
  if (!res) throw new Error(`${url}: ${lastError?.message ?? 'no response'}`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  stats.network++;
  const body = Buffer.from(await res.arrayBuffer());
  const meta = {
    url,
    finalUrl: res.url,
    status: res.status,
    fetchedAt: new Date().toISOString(),
    bytes: body.length,
    sha256: createHash('sha256').update(body).digest('hex'),
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body);
  await writeFile(path + '.meta.json', JSON.stringify(meta, null, 2) + '\n');
  return { body, meta, fromCache: false };
}

/**
 * Decode a page that claims UTF-8 but carries stray Windows-1252 bytes (dashes, apostrophes, the ú of Lúcio):
 * every run of high bytes is read as UTF-8 when it is valid UTF-8 and as Windows-1252 otherwise.
 */
export function decodeMixed(buffer) {
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  try {
    return utf8.decode(buffer);
  } catch {
    // fall through to the run-by-run repair
  }
  const cp1252 = new TextDecoder('windows-1252');
  let out = '';
  let i = 0;
  const n = buffer.length;
  while (i < n) {
    let j = i;
    while (j < n && buffer[j] < 0x80) j++;
    if (j > i) out += buffer.latin1Slice(i, j);
    i = j;
    while (j < n && buffer[j] >= 0x80) j++;
    if (j > i) {
      const run = buffer.subarray(i, j);
      try {
        out += utf8.decode(run);
      } catch {
        out += cp1252.decode(run);
      }
      i = j;
    }
  }
  return out;
}
