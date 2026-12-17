// Hero portraits (from the official hero gallery: one page lists all of them) and ability icons (as the patch notes
// show them), downsized for the site.
//
//   node scripts/images.mjs            fetch what is missing (cached, about one request a second), write assets/img
//   node scripts/images.mjs --refresh  fetch every image again
//
// The originals go to data/raw/ like every other fetched page and are not committed; the small copies under
// assets/img/ are. A manifest (assets/img/manifest.json) tells the site which ability has an icon.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, cachedGet, decodeMixed, stats } from '../lib/cache.mjs';

const refresh = process.argv.includes('--refresh');
const heroDir = join(ROOT, 'data', 'site', 'heroes');
const out = join(ROOT, 'assets', 'img');
await mkdir(join(out, 'hero'), { recursive: true });
await mkdir(join(out, 'ability'), { recursive: true });

const keyOf = (url) => `blizzard/img/${url.split('/').pop()}`;
const flat = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const gallery = new Map();
{
  const { body } = await cachedGet('https://overwatch.blizzard.com/en-us/heroes/', 'blizzard/heroes/index.html', { refresh });
  for (const m of decodeMixed(body).matchAll(/<a class="hero-card"[^>]*id="([\w-]+)"[\s\S]*?heroCardPortrait"[^>]*src="([^"]+)"/g)) gallery.set(flat(m[1]), m[2]);
}
const manifest = { hero: [], ability: {} };
let written = 0;
let failed = 0;

for (const file of (await readdir(heroDir)).sort()) {
  const hero = JSON.parse(await readFile(join(heroDir, file), 'utf8'));
  const jobs = [];
  const face = gallery.get(flat(hero.name)) ?? hero.icon;
  if (!gallery.has(flat(hero.name))) console.error(`${hero.name}: not in the hero gallery${hero.icon ? ', using the patch notes icon' : ''}`);
  if (face) jobs.push({ url: face, to: join(out, 'hero', `${hero.slug}.webp`), size: 256, hero: true });
  for (const [name, url] of Object.entries(hero.icons ?? {})) {
    jobs.push({ url, to: join(out, 'ability', hero.slug, `${name}.webp`), size: 72, name });
  }
  for (const job of jobs) {
    try {
      if (refresh || !existsSync(job.to)) {
        const { body } = await cachedGet(job.url, keyOf(job.url), { refresh });
        await mkdir(join(job.to, '..'), { recursive: true });
        await sharp(body)
          .resize(job.size, job.size, { fit: job.hero ? 'cover' : 'contain', position: 'top', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .webp({ quality: job.hero ? 82 : 90, alphaQuality: 90 })
          .toFile(job.to);
        written++;
      }
      if (job.hero) manifest.hero.push(hero.slug);
      else (manifest.ability[hero.slug] ??= []).push(job.name);
    } catch (error) {
      failed++;
      console.error(`${hero.name}: ${job.name ?? 'portrait'}: ${error.message}`);
    }
  }
}

await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest) + '\n');
console.log(
  `portraits: ${manifest.hero.length}; ability icons: ${Object.values(manifest.ability).reduce((n, a) => n + a.length, 0)}; ` +
    `written: ${written}; failed: ${failed}; network requests: ${stats.network}, from cache: ${stats.cached}`,
);
