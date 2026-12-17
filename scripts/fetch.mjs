// Fetch Blizzard's patch-notes archive into data/raw/blizzard/.
//
//   node scripts/fetch.mjs                    months not yet cached, nothing else
//   node scripts/fetch.mjs --refresh=latest   also the index, and any month cached before that month had ended
//   node scripts/fetch.mjs --refresh          everything again
//   --from=2022-10  --to=2026-12  --types=live,ptr
//
// The archive is not walked by a URL pattern we made up: the index page carries the list of months per type
// (`patchNotesDates`), the address shape is taken from the links the pages themselves use, and every page's own
// previous / next links are checked against that list.
import { cachedGet, decodeMixed, readMeta, stats } from '../lib/cache.mjs';

const INDEX_URL = 'https://overwatch.blizzard.com/en-us/news/patch-notes/';
const INDEX_KEY = 'blizzard/patch-notes/index.html';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(a);
    if (!m) throw new Error(`unknown argument ${a}`);
    return [m[1], m[2] ?? true];
  }),
);
const refreshAll = args.refresh === true;
const refreshLatest = args.refresh === 'latest';
const from = args.from ?? '2022-10'; // Overwatch 2 went live 2022-10-04; earlier months are a later chapter
const to = args.to ?? '9999-12';
const types = String(args.types ?? 'live').split(',');

const monthKey = (type, month) => `blizzard/patch-notes/${type}/${month}.html`;

/** A month's page is final once it was fetched after the month was over (two days of slack for time zones). */
function fetchedAfterMonthEnded(meta, month) {
  if (!meta?.fetchedAt) return false;
  const [y, m] = month.split('-').map(Number);
  const end = Date.UTC(y, m, 1) + 2 * 86400e3;
  return Date.parse(meta.fetchedAt) > end;
}

const index = await cachedGet(INDEX_URL, INDEX_KEY, { refresh: refreshAll || refreshLatest });
const indexHtml = decodeMixed(index.body);

const datesMatch = /patchNotesDates\s*=\s*(\{.*?\})\s*[;<]/s.exec(indexHtml);
if (!datesMatch) throw new Error('index page: patchNotesDates not found; the archive has changed shape');
const dates = JSON.parse(datesMatch[1]);

// The address shape, from a month link the index page itself carries (…/patch-notes/<type>/<yyyy>/<mm>).
const linkRe = /href="((?:https?:\/\/[^"/]+)?\/[^"]*?patch-notes\/)([a-z]+)\/(\d{4})\/(\d{1,2})\/?"/g;
const sample = linkRe.exec(indexHtml);
let base = INDEX_URL;
let pad = 2;
if (sample) {
  const prefix = sample[1].startsWith('http') ? sample[1] : new URL(sample[1], INDEX_URL).href;
  // The pages link without the locale ("/news/patch-notes/…") and the server redirects; keep the locale we asked for.
  base = prefix.includes('/en-us/') ? prefix : INDEX_URL;
  pad = sample[4].length;
}
const monthUrl = (type, month) => {
  const [y, m] = month.split('-');
  return `${base}${type}/${y}/${pad === 2 ? m : String(Number(m))}`;
};

let fetched = 0;
const stale = [];
const strays = new Set();
for (const type of types) {
  const months = (dates[type] ?? []).filter((m) => m >= from && m <= to).sort();
  if (!months.length) {
    console.warn(`no months listed for type "${type}"`);
    continue;
  }
  const known = new Set(dates[type]);
  for (const month of months) {
    const key = monthKey(type, month);
    const meta = await readMeta(key);
    const unfinished = meta && !fetchedAfterMonthEnded(meta, month);
    const refresh = refreshAll || (refreshLatest && unfinished);
    if (unfinished && !refresh) stale.push(`${type}/${month}`);
    const page = await cachedGet(monthUrl(type, month), key, { refresh });
    if (!page.fromCache) {
      fetched++;
      console.log(`fetched ${type}/${month}  ${page.meta.bytes} bytes`);
    }
    const html = decodeMixed(page.body);
    if (!html.includes('PatchNotes-body')) throw new Error(`${type}/${month}: no patch-notes body in the page`);
    // Cross-check: the page's own previous / next links must name months the index lists.
    for (const m of html.matchAll(/PatchNotesPaginationLink[^>]*?href="[^"]*?patch-notes\/([a-z]+)\/(\d{4})\/(\d{1,2})/g)) {
      const linked = `${m[2]}-${m[3].padStart(2, '0')}`;
      if (m[1] === type && !known.has(linked)) strays.add(`${m[1]}/${linked}`);
    }
  }
  console.log(`${type}: ${months.length} months, ${months[0]} to ${months.at(-1)}`);
}

console.log(`network requests: ${stats.network}, served from cache: ${stats.cached}`);
if (stale.length) {
  console.log(
    `cached while the month was still running (pass --refresh=latest to update): ${stale.join(', ')}`,
  );
}
if (strays.size) {
  console.warn(`pages link to months the index does not list: ${[...strays].join(', ')}`);
  process.exitCode = 1;
}
