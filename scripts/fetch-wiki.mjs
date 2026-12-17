// Fetch each hero's page from the Overwatch Fandom wiki as wikitext, through the MediaWiki API (never the HTML).
// The wiki's ability tables are the baseline of current values; its per-hero change log is a cross-check of what
// we read out of the official notes.
//
//   node scripts/fetch-wiki.mjs            pages not yet cached
//   node scripts/fetch-wiki.mjs --refresh  everything again (the wiki is edited after every patch)
import { cachedGet, stats } from '../lib/cache.mjs';

const API = 'https://overwatch.fandom.com/api.php';
const refresh = process.argv.includes('--refresh');
const url = (params) => API + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
export const pageKey = (title) => `fandom/wikitext/${title.replace(/[^\p{L}\p{N}.-]+/gu, '_')}.json`;

const list = await cachedGet(
  url({ action: 'query', list: 'categorymembers', cmtitle: 'Category:Heroes', cmlimit: '500' }),
  'fandom/category-heroes.json',
  { refresh },
);
const heroes = JSON.parse(list.body.toString('utf8'))
  .query.categorymembers.filter((m) => m.ns === 0 && m.title !== 'Heroes')
  .map((m) => m.title);

for (const title of [...heroes, 'Template:Heroes', 'Perk', 'Roles', 'Sub-Roles']) {
  const page = await cachedGet(
    url({ action: 'parse', page: title, prop: 'wikitext|revid', redirects: '1' }),
    pageKey(title),
    { refresh },
  );
  const json = JSON.parse(page.body.toString('utf8'));
  if (json.error) throw new Error(`${title}: ${json.error.info}`);
  if (!page.fromCache) console.log(`fetched ${title}  rev ${json.parse.revid}  ${json.parse.wikitext.length} chars`);
}
console.log(`${heroes.length} heroes; network requests: ${stats.network}, from cache: ${stats.cached}`);
