// Hero portraits (from the official hero gallery: one page lists all of them) and ability icons, downsized for the site.
//
//   node scripts/images.mjs            fetch what is missing (cached, about one request a second), write assets/img
//   node scripts/images.mjs --redo     draw every picture again from the cached originals (no request for a cached one)
//   node scripts/images.mjs --refresh  fetch every image again
//
// An ability's icon comes from the first of these that has it:
//   1. the patch notes, which show an icon beside every ability they change;
//   2. the hero's own page on the official site (cached by fetch-cn.mjs): the kit, and the four perks of today;
//   3. the weapon, for its alternate fire or scoped mode, and the same passive on another hero (Wall Climb);
//   4. the wiki's ability table (the file it names, asked through the MediaWiki API), for the passives left over.
//
// The originals go to data/raw/ like every other fetched page and are not committed; the small copies under
// assets/img/ are. A manifest (assets/img/manifest.json) tells the site which ability has an icon.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, RAW, cachedGet, decodeMixed, stats } from '../lib/cache.mjs';
import { key } from '../src/js/snap.js';

const refresh = process.argv.includes('--refresh');
const redo = refresh || process.argv.includes('--redo');
const heroDir = join(ROOT, 'data', 'site', 'heroes');
const out = join(ROOT, 'assets', 'img');
await mkdir(join(out, 'hero'), { recursive: true });
await mkdir(join(out, 'ability'), { recursive: true });

const keyOf = (url) => `blizzard/img/${url.split('/').pop()}`;
const flat = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const abilityKey = (name) => key(name.split(/\s[-–—]\s|\s*\(/)[0]);
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"');

const gallery = new Map(); // hero -> {portrait, slug of its page}
{
  const { body } = await cachedGet('https://overwatch.blizzard.com/en-us/heroes/', 'blizzard/heroes/index.html', { refresh });
  for (const m of decodeMixed(body).matchAll(/<a class="hero-card"[^>]*>[\s\S]*?heroCardPortrait"[^>]*src="([^"]+)"/g)) {
    const id = /id="([\w-]+)"/.exec(m[0])?.[1];
    const page = /href="\/(?:en-us\/)?heroes\/([\w-]+)\/?"/.exec(m[0])?.[1];
    if (id) gallery.set(flat(id), { portrait: m[1], page });
  }
}

/** The icons a hero's official page shows: its abilities by their label, its perks by the picture's caption. */
async function pageIcons(hero) {
  const page = gallery.get(flat(hero.name))?.page;
  const found = new Map();
  if (!page) return found;
  const cacheKey = `blizzard/heroes/${page}.html`;
  if (!existsSync(join(RAW, cacheKey))) return found; // fetch-cn.mjs caches these pages; nothing is requested from here
  const html = decodeMixed((await cachedGet(`https://overwatch.blizzard.com/en-us/heroes/${page}/`, cacheKey)).body);
  for (const m of html.matchAll(/<blz-tab-control id="[^"]*"[^>]*label="([^"]+)"[^>]*>[\s\S]*?<blz-image slot="icon" src="([^"]+)"/g)) found.set(abilityKey(unescape(m[1])), m[2]);
  for (const m of html.matchAll(/<div class="perk-icon perk-details-icon"><img alt="([^"]+)" src="([^"]+)"/g)) if (!found.has(abilityKey(unescape(m[1])))) found.set(abilityKey(unescape(m[1])), m[2]);
  return found;
}

/** The file the wiki's ability table names for each ability of a hero. */
async function wikiFiles(hero) {
  const path = join(RAW, 'fandom', 'wikitext', `${hero.name.replace(/[^\p{L}\p{N}.-]+/gu, '_')}.json`);
  const files = new Map();
  if (!existsSync(path)) return files;
  const text = JSON.parse(await readFile(path, 'utf8')).parse?.wikitext ?? '';
  for (const m of text.matchAll(/\bability_name\s*=\s*([^\n|]+?)\s*\n\s*\|\s*ability_image\s*=\s*([^\n|]*)/g)) if (m[2].trim()) files.set(m[1].trim(), m[2].trim());
  return files;
}
async function wikiImage(file) {
  const api = 'https://overwatch.fandom.com/api.php?' + new URLSearchParams({ action: 'query', titles: `File:${file}`, prop: 'imageinfo', iiprop: 'url', format: 'json', formatversion: '2' });
  const info = JSON.parse((await cachedGet(api, `fandom/imageinfo/${file.replace(/[^\w.-]+/g, '_')}.json`, { refresh })).body.toString('utf8'));
  return info.query?.pages?.[0]?.imageinfo?.[0]?.url ?? null;
}

// ---- what every hero needs -------------------------------------------------------------------------------------------
const heroes = [];
for (const file of (await readdir(heroDir)).sort()) heroes.push(JSON.parse(await readFile(join(heroDir, file), 'utf8')));
const sources = new Map(); // slug -> Map(key -> {url, cache})
const count = { notes: 0, page: 0, shared: 0, wiki: 0 };
for (const hero of heroes) {
  const mine = new Map();
  for (const [k, url] of Object.entries(hero.icons ?? {})) (mine.set(k, { url, cache: keyOf(url) }), count.notes++);
  for (const [k, url] of await pageIcons(hero)) if (!mine.has(k)) (mine.set(k, { url, cache: keyOf(url) }), count.page++);
  sources.set(hero.slug, mine);
}
const byName = new Map(); // an ability's name -> an icon some hero has for it
for (const hero of heroes) for (const a of hero.abilities) if (sources.get(hero.slug).has(abilityKey(a.name)) && !byName.has(abilityKey(a.name))) byName.set(abilityKey(a.name), sources.get(hero.slug).get(abilityKey(a.name)));
const without = [];
for (const hero of heroes) {
  const mine = sources.get(hero.slug);
  const live = hero.abilities.filter((a) => !a.removed && a.kind !== 'minor' && a.kind !== 'major');
  const weapon = live.find((a) => a.kind === 'weapon' && mine.has(abilityKey(a.name)));
  let files = null;
  for (const a of live) {
    const k = abilityKey(a.name);
    if (mine.has(k)) continue;
    if (a.kind === 'weapon' && weapon) (mine.set(k, mine.get(abilityKey(weapon.name))), count.shared++);
    else if (byName.has(k)) (mine.set(k, byName.get(k)), count.shared++);
    else {
      files ??= await wikiFiles(hero);
      const file = files.get(a.name);
      const url = file && /\.(png|webp|jpe?g)$/i.test(file) ? await wikiImage(file) : null;
      if (url) (mine.set(k, { url, cache: `fandom/img/${file.replace(/[^\w.-]+/g, '_')}` }), count.wiki++);
      else without.push(`${hero.name}: ${a.name}`);
    }
  }
}

// ---- draw ------------------------------------------------------------------------------------------------------------
/** An icon cut to its own outline and set in the middle of a square: the originals carry uneven margins. */
async function drawIcon(body, to, size) {
  let img = sharp(body).ensureAlpha();
  try {
    img = sharp(await img.clone().trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 }).png().toBuffer());
  } catch {
    /* nothing but margin, or nothing to cut: draw it as it came */
  }
  await img.resize(size, size, { fit: 'contain', position: 'centre', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp({ quality: 90, alphaQuality: 90 }).toFile(to);
}

const manifest = { hero: [], ability: {} };
let written = 0;
let failed = 0;
for (const hero of heroes) {
  const face = gallery.get(flat(hero.name))?.portrait ?? hero.icon;
  if (!gallery.has(flat(hero.name))) console.error(`${hero.name}: not in the hero gallery${hero.icon ? ', using the patch notes icon' : ''}`);
  if (face) {
    const to = join(out, 'hero', `${hero.slug}.webp`);
    try {
      if (redo || !existsSync(to)) {
        const { body } = await cachedGet(face, keyOf(face), { refresh });
        await sharp(body).resize(256, 256, { fit: 'cover', position: 'top' }).webp({ quality: 82, alphaQuality: 90 }).toFile(to);
        written++;
      }
      manifest.hero.push(hero.slug);
    } catch (error) {
      failed++;
      console.error(`${hero.name}: portrait: ${error.message}`);
    }
  }
  for (const [name, src] of [...sources.get(hero.slug)].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const to = join(out, 'ability', hero.slug, `${name}.webp`);
    try {
      if (redo || !existsSync(to)) {
        const { body } = await cachedGet(src.url, src.cache, { refresh });
        await mkdir(join(to, '..'), { recursive: true });
        await drawIcon(body, to, 72);
        written++;
      }
      (manifest.ability[hero.slug] ??= []).push(name);
    } catch (error) {
      failed++;
      console.error(`${hero.name}: ${name}: ${error.message}`);
    }
  }
}

await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest) + '\n');
console.log(
  `portraits: ${manifest.hero.length}; ability icons: ${Object.values(manifest.ability).reduce((n, a) => n + a.length, 0)} ` +
    `(patch notes ${count.notes}, hero pages ${count.page}, shared ${count.shared}, wiki ${count.wiki}); ` +
    `written: ${written}; failed: ${failed}; network requests: ${stats.network}, from cache: ${stats.cached}`,
);
if (without.length) console.log(`abilities of today without an icon: ${without.length}\n  ${without.join('\n  ')}`);
