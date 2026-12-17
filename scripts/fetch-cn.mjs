// Fetch the official Chinese (mainland) sources into data/raw/blizzard-cn/, and the English hero pages that pair with
// them into data/raw/blizzard/heroes/. They give the site its Chinese: hero, ability and perk names as the game
// shows them, and the patch notes as published in Chinese (the mainland service reopened in February 2025, so its
// archive starts there).
//
//   node scripts/fetch-cn.mjs                    whatever is not cached yet
//   node scripts/fetch-cn.mjs --refresh=latest   also the lists, and months cached before they had ended
//   node scripts/fetch-cn.mjs --refresh          everything again
//
// Nothing is addressed by a pattern made up here: the month list is the one the site's own page script reads
// (news/patch-page/patch.json), the hero data file is the one the heroes page loads, and the English hero pages are
// the links of the English hero gallery.
import { cachedGet, decodeMixed, readMeta, stats } from '../lib/cache.mjs';

const arg = process.argv.find((a) => a.startsWith('--refresh'));
const refreshAll = arg === '--refresh';
const refreshLatest = arg === '--refresh=latest';
const lists = { refresh: refreshAll || refreshLatest };

function fetchedAfterMonthEnded(meta, month) {
  if (!meta?.fetchedAt) return false;
  const [y, m] = month.split('-').map(Number);
  return Date.parse(meta.fetchedAt) > Date.UTC(y, m, 1) + 2 * 86400e3;
}

// ---- patch notes --------------------------------------------------------------------------------------------------
const list = JSON.parse((await cachedGet('https://ow.blizzard.cn/news/patch-page/patch.json', 'blizzard-cn/patch-notes/patch.json', lists)).body.toString('utf8'));
const months = new Map();
for (const item of list.list ?? []) {
  const m = /patch-notes\/live\/(\d{4})\/(\d{1,2})/.exec(item.url ?? '');
  if (m) months.set(`${m[1]}-${m[2].padStart(2, '0')}`, new URL(item.url, 'https://ow.blizzard.cn/').href);
}
if (!months.size) throw new Error('patch.json lists no months: the archive has changed shape');
for (const [month, url] of [...months].sort()) {
  const key = `blizzard-cn/patch-notes/live/${month}.html`;
  const meta = await readMeta(key);
  const refresh = refreshAll || (refreshLatest && meta && !fetchedAfterMonthEnded(meta, month));
  const page = await cachedGet(url, key, { refresh });
  if (!page.fromCache) console.log(`fetched ${month}  ${page.meta.bytes} bytes`);
  if (!page.body.toString('utf8').includes('PatchNotes-body')) console.warn(`${month}: no patch-notes body in the page`);
}
console.log(`patch notes: ${months.size} months, ${[...months.keys()].sort()[0]} to ${[...months.keys()].sort().at(-1)}`);

// ---- hero data ----------------------------------------------------------------------------------------------------
const heroesPage = (await cachedGet('https://ow.blizzard.cn/heroes/', 'blizzard-cn/heroes/index.html', lists)).body.toString('utf8');
const entry = /src="([^"]+\/heroes\/index_[0-9a-f]+\.js)"/.exec(heroesPage)?.[1];
if (!entry) throw new Error('heroes page: entry script not found');
const entryJs = (await cachedGet(entry, 'blizzard-cn/heroes/index.js', lists)).body.toString('utf8');
const configPath = /static\/heroConfigs[_.\w-]*\.json/.exec(entryJs)?.[0];
if (!configPath) throw new Error('heroes script: heroConfigs file not named in it');
const configUrl = new URL(configPath, entry.replace(/js\/heroes\/[^/]+$/, '')).href;
const config = JSON.parse((await cachedGet(configUrl, 'blizzard-cn/heroes/heroConfigs.json', lists)).body.toString('utf8'));
console.log(`hero data: ${config.heroConfigs.length} heroes (${configUrl.split('/').pop()})`);

// ---- English hero pages (the same abilities and perks, in the same order) -------------------------------------------
const gallery = decodeMixed((await cachedGet('https://overwatch.blizzard.com/en-us/heroes/', 'blizzard/heroes/index.html', lists)).body);
const slugs = [...gallery.matchAll(/<a class="hero-card"[^>]*href="\/(?:en-us\/)?heroes\/([\w-]+)\/?"/g)].map((m) => m[1]);
if (slugs.length < 50) throw new Error(`hero gallery: only ${slugs.length} hero links`);
for (const slug of slugs) {
  await cachedGet(`https://overwatch.blizzard.com/en-us/heroes/${slug}/`, `blizzard/heroes/${slug}.html`, { refresh: refreshAll });
}
console.log(`English hero pages: ${slugs.length}`);
console.log(`network requests: ${stats.network}, served from cache: ${stats.cached}`);
