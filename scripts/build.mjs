// Builds the static site into dist/ from what is committed: src/, assets/, data/site/. No network, no dependencies.
//
// Code and data live under content-hashed folders (/a/<hash>/, /d/<hash>/) so that a deploy never mixes versions;
// pictures and fonts keep stable paths. Every hero gets its own page (dist/<slug>/index.html) so links can be shared.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyZhHero, applyZhIndex } from '../lib/zh.mjs';
import { FIELD } from '../src/js/fields.js';
import { key } from '../src/js/snap.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = async (path, fallback) => (existsSync(path) ? JSON.parse(await readFile(path, 'utf8')) : fallback);
const ORIGIN = 'https://ow.g3rry.com';
const FONTS = [
  ['barlow-condensed', ['500-normal', '600-normal', '600-italic', '700-italic']],
  ['barlow', ['400-normal', '500-normal', '600-normal']],
];

async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path, base)));
    else out.push(path.slice(base.length + 1).replace(/\\/g, '/'));
  }
  return out.sort();
}
async function hashOf(dir, extra = '') {
  const hash = createHash('sha256').update(extra);
  for (const file of await walk(dir)) hash.update(file).update(await readFile(join(dir, file)));
  return hash.digest('hex').slice(0, 10);
}
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Copy the fonts the page uses out of node_modules into assets/fonts (committed, so that the build needs no install). */
export async function vendorFonts() {
  const to = join(ROOT, 'assets', 'fonts');
  await mkdir(to, { recursive: true });
  for (const [family, faces] of FONTS) {
    for (const face of faces) {
      const name = `${family}-latin-${face}.woff2`;
      const from = join(ROOT, 'node_modules', '@fontsource', family, 'files', name);
      if (existsSync(join(to, name))) continue;
      if (!existsSync(from)) throw new Error(`font missing: ${name} (npm install, then build again)`);
      await cp(from, join(to, name));
    }
  }
  const licence = join(ROOT, 'node_modules', '@fontsource', 'barlow', 'LICENSE');
  if (existsSync(licence) && !existsSync(join(to, 'OFL.txt'))) await cp(licence, join(to, 'OFL.txt'));
}

export async function build() {
  const dist = join(ROOT, 'dist');
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  await vendorFonts();

  const index = JSON.parse(await readFile(join(ROOT, 'data', 'site', 'index.json'), 'utf8'));
  const manifestPath = join(ROOT, 'assets', 'img', 'manifest.json');
  index.img = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : { hero: [], ability: {} };

  // the Chinese of the data (data/curated/zh/), and what the search looks through
  const zhDir = join(ROOT, 'data', 'curated', 'zh');
  const gaps = applyZhIndex(index, await readJSON(join(zhDir, '_global.json'), {}));
  const heroData = new Map();
  for (const hero of index.heroes) {
    const d = JSON.parse(await readFile(join(ROOT, 'data', 'site', 'heroes', `${hero.slug}.json`), 'utf8'));
    for (const gap of applyZhHero(d, await readJSON(join(zhDir, `${hero.slug}.json`), {}), hero.zh)) gaps.push(`${hero.slug}: ${gap}`);
    heroData.set(hero.slug, d);
  }
  const search = searchIndex(index, heroData);
  index.stats = records(index, heroData);
  const pinyin = await readJSON(join(ROOT, 'data', 'curated', 'pinyin.json'), {});

  const A = `/a/${await hashOf(join(ROOT, 'src'))}`;
  const D = `/d/${await hashOf(join(ROOT, 'data', 'site'), JSON.stringify(index.img) + (existsSync(zhDir) ? await hashOf(zhDir) : '') + JSON.stringify(pinyin) + search.e.length)}`;
  await cp(join(ROOT, 'src', 'js'), join(dist, A, 'js'), { recursive: true });
  await cp(join(ROOT, 'src', 'css'), join(dist, A, 'css'), { recursive: true });
  await mkdir(join(dist, D, 'heroes'), { recursive: true });
  for (const [slug, d] of heroData) await writeFile(join(dist, D, 'heroes', `${slug}.json`), JSON.stringify(d));
  await writeFile(join(dist, D, 'index.json'), JSON.stringify(index));
  await writeFile(join(dist, D, 'search.json'), JSON.stringify(search));
  await writeFile(join(dist, D, 'py.json'), JSON.stringify(pinyin));
  await cp(join(ROOT, 'assets', 'fonts'), join(dist, 'fonts'), { recursive: true });
  if (existsSync(join(ROOT, 'assets', 'img'))) await cp(join(ROOT, 'assets', 'img'), join(dist, 'img'), { recursive: true, filter: (p) => !p.endsWith('manifest.json') });

  const shell = await readFile(join(ROOT, 'src', 'shell.html'), 'utf8');
  const modules = (names) => names.map((n) => `\n    <link rel="modulepreload" href="${A}/js/${n}.js" />`).join('');
  const page = ({ path, title, desc, boot, preload = '', image = '', js = [] }) =>
    shell
      .replace('{{MODULES}}', modules(js))
      .replaceAll('{{TITLE}}', escAttr(title))
      .replaceAll('{{DESC}}', escAttr(desc))
      .replaceAll('{{CANON}}', ORIGIN + path)
      .replaceAll('{{A}}', A)
      .replaceAll('{{D}}', D)
      .replace('{{OG_IMAGE}}', image ? `\n    <meta property="og:image" content="${ORIGIN}${image}" />` : '')
      .replace('{{PRELOAD}}', preload)
      .replace('{{BOOT}}', JSON.stringify({ a: A, d: D, ...boot }).replace(/</g, '\\u003c'));

  const last = index.patches.at(-1);
  const homeDesc = `Every buff and nerf of every Overwatch hero since Overwatch 2 launched, on one timeline: ${index.heroes.length} heroes, ${index.patches.length} patches, through ${last.id}. Pick a hero, drag to any patch, and read the kit as it was.`;
  await writeFile(join(dist, 'index.html'), page({ path: '/', title: 'Overwatch Balance Timeline — every buff and nerf, hero by hero', desc: homeDesc, boot: { page: 'home' }, js: ['home'] }));
  for (const hero of index.heroes) {
    await mkdir(join(dist, hero.slug), { recursive: true });
    await writeFile(
      join(dist, hero.slug, 'index.html'),
      page({
        path: `/${hero.slug}/`,
        title: `${hero.name} — balance timeline · Overwatch`,
        desc: `${hero.name}: ${hero.buff} buffs and ${hero.nerf} nerfs across ${hero.m.length} patches. Every number of the kit over time, perks in their slots, and a snapshot of ${hero.name} at any patch.`,
        boot: { page: 'hero', slug: hero.slug },
        js: ['hero', 'snap'],
        preload: `\n    <link rel="preload" href="${D}/heroes/${hero.slug}.json" as="fetch" crossorigin />`,
        image: index.img.hero.includes(hero.slug) ? `/img/hero/${hero.slug}.webp` : '',
      }),
    );
  }
  await writeFile(join(dist, '404.html'), page({ path: '/', title: 'Not found — Overwatch Balance Timeline', desc: homeDesc, boot: { page: 'lost' } }));

  await writeFile(join(dist, 'CNAME'), 'ow.g3rry.com\n');
  await writeFile(join(dist, '.nojekyll'), '');
  await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  await writeFile(
    join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      ['/', ...index.heroes.map((x) => `/${x.slug}/`)].map((p) => `  <url><loc>${ORIGIN}${p}</loc><lastmod>${index.generated}</lastmod></url>`).join('\n') +
      `\n</urlset>\n`,
  );
  await writeFile(
    join(dist, 'favicon.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="4" fill="#101a24"/><path d="M15 5h10l-8 22H7z" fill="#f99e1a"/></svg>\n`,
  );
  return { A, D, heroes: index.heroes.length, files: (await walk(dist)).length, gaps, search: search.e.length };
}

/**
 * What the search looks through: [kind, hero, English, Chinese, where on the hero's page, the ability it belongs to
 * (English, Chinese), a word shown at the end of the row]. Kinds: 0 hero, 1 ability, 2 perk, 3 a number or a row of changes.
 */
function searchIndex(index, heroData) {
  const e = [];
  index.heroes.forEach((hero, hi) => {
    const d = heroData.get(hero.slug);
    e.push([0, hi, hero.name, hero.zh ?? '', '', '', '', '']);
    for (const s of d.hp) e.push([3, hi, FIELD.en[s.f] ?? s.f, FIELD.zh[s.f] ?? '', `hp:${s.f}:0`, '', '', valueWord(s.v[0])]);
    const perkAbility = new Map();
    const statRow = new Map(); // a row of the notes that a number of the card answers to -> that number's row
    for (const a of d.abilities) {
      const isPerk = a.kind === 'minor' || a.kind === 'major';
      if (isPerk) perkAbility.set(key(a.name), a);
      else e.push([1, hi, a.name, a.zh ?? '', `g:a${a.id}`, '', '', a.kind]);
      a.stats.forEach((s) =>
        s.v.forEach((v, i) => {
          const id = `a${a.id}:${s.f}:${i}`;
          for (const tok of v.n ?? []) if (tok.r && tok.h?.length && !statRow.has(tok.r)) statRow.set(tok.r, id);
          if (i === 0) e.push([3, hi, FIELD.en[s.f] ?? s.f, FIELD.zh[s.f] ?? '', id, a.name, a.zh ?? '', valueWord(v)]);
        }),
      );
    }
    const looseGroups = new Set(d.rows.filter((r) => r.perk && r.g).map((r) => key(r.g)));
    for (const p of d.perks) {
      const a = p.ab != null ? d.abilities.find((x) => x.id === p.ab) : perkAbility.get(key(p.name));
      const where = a ? `g:a${a.id}` : looseGroups.has(key(p.name)) ? `g:x${key(p.name)}` : '';
      e.push([2, hi, p.name, p.zh ?? '', where, '', '', p.segs.at(-1).slot]);
    }
    for (const r of d.rows) {
      if (!r.a || r.ev.every((x) => x.gl)) continue;
      if (statRow.has(r.id)) continue; // the number on the card already stands for this row
      e.push([3, hi, r.a, r.az ?? '', r.id, r.g ?? '', r.gz ?? '', '']);
    }
  });
  return { e };
}
/**
 * The figures of the front page that need every hero's file: the abilities with the most lines of the notes, and the
 * single numbers that were changed most often, each with the values it went through (null where the notes skip a step).
 * A change handed to many heroes at once counts for nobody.
 */
function records(index, heroData) {
  const abilities = [];
  const numbers = [];
  index.heroes.forEach((hero, hi) => {
    const d = heroData.get(hero.slug);
    const icons = new Set(index.img.ability?.[hero.slug] ?? []);
    const iconOf = (name) => {
      const k = key(name.split(/\s[-–—]\s|\s*\(/)[0]);
      return icons.has(k) ? k : '';
    };
    const byId = new Map(d.abilities.map((a) => [a.id, a]));
    const onCard = new Map(); // a row of the notes -> the number of the card that answers to it
    const link = (v, id) => {
      for (const tok of v.n ?? []) if (tok.r && tok.h?.length && !onCard.has(tok.r)) onCard.set(tok.r, id);
    };
    for (const s of d.hp) s.v.forEach((v, i) => link(v, `hp:${s.f}:${i}`));
    for (const a of d.abilities) a.stats.forEach((s) => s.v.forEach((v, i) => link(v, `a${a.id}:${s.f}:${i}`)));
    const groups = new Map();
    for (const r of d.rows) {
      const evs = r.ev.filter((e) => !e.gl);
      if (!evs.length) continue;
      const a = r.ab != null ? byId.get(r.ab) : null;
      if (a ? a.kind !== 'minor' && a.kind !== 'major' : r.g && !r.perk) {
        const id = a ? `a${a.id}` : `x${key(r.g)}`;
        if (!groups.has(id)) groups.set(id, { h: hi, a: a?.name ?? r.g, z: a?.zh ?? r.gz ?? '', k: iconOf(a?.name ?? r.g), w: `g:${id}`, n: 0, b: 0, d: 0 });
        const g = groups.get(id);
        for (const e of evs) {
          g.n++;
          if (e.tone === 'buff') g.b++;
          else if (e.tone === 'nerf') g.d++;
        }
      }
      const steps = evs.filter((e) => e.from != null && e.to != null).sort((x, y) => x.p - y.p);
      if (steps.length < 2 || !r.a) continue;
      const trail = [String(steps[0].from)];
      for (const e of steps) {
        if (String(e.from) !== trail.at(-1)) trail.push(null, String(e.from));
        trail.push(String(e.to));
      }
      numbers.push({ h: hi, a: r.a, z: r.az ?? '', g: r.g ?? '', gz: r.gz ?? '', w: onCard.get(r.id) ?? r.id, n: steps.length, u: steps[0].u ?? '', t: trail });
    }
    abilities.push(...groups.values());
  });
  const most = (list) => list.sort((x, y) => y.n - x.n || x.h - y.h).slice(0, 6);
  return { ab: most(abilities), num: most(numbers) };
}
/** The value of today, when it is short enough to sit at the end of a search row: ["75", "75"], ["14 seconds", "14秒"]. */
function valueWord(v) {
  if (!v || v.s.length > 18) return '';
  return v.z && v.z !== v.s ? [v.s, v.z] : v.s;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = await build();
  console.log(`dist/: ${out.files} files, ${out.heroes} hero pages, code ${out.A}, data ${out.D}; search: ${out.search} entries`);
  if (out.gaps.length) console.log(`without Chinese: ${out.gaps.length}\n  ` + out.gaps.slice(0, 30).join('\n  '));
}
