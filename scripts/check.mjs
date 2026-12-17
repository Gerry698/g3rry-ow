// Checks the built site (dist/) before it is published: every page and file it points to exists, the data holds
// together, and a few numbers with a known history read correctly at a past patch.
//
//   node scripts/build.mjs && node scripts/check.mjs
import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenAt, tokenLive, textAt, key } from '../src/js/snap.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const problems = [];
const fail = (message) => problems.push(message);
const must = (ok, message) => ok || fail(message);
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));

must(existsSync(DIST), 'dist/ is missing: run the build first');
if (problems.length) finish();

// ---- the frame ----------------------------------------------------------------------------------------------------
for (const file of ['index.html', '404.html', 'CNAME', '.nojekyll', 'robots.txt', 'sitemap.xml', 'favicon.svg']) {
  must(existsSync(join(DIST, file)), `dist/${file} is missing`);
}
must((await readFile(join(DIST, 'CNAME'), 'utf8')).trim() === 'ow.g3rry.com', 'CNAME is not ow.g3rry.com');

const home = await readFile(join(DIST, 'index.html'), 'utf8');
const boot = JSON.parse(/__OW = (\{[^;]+\});/.exec(home)?.[1] ?? '{}');
must(boot.a && boot.d, 'index.html does not say where the code and the data are');
const dataDir = join(DIST, boot.d ?? '');
const index = await json(join(dataDir, 'index.json'));

/** Every local file a page asks for by src or href must be in dist. */
async function checkPage(file) {
  const html = await readFile(join(DIST, file), 'utf8');
  must(!/\{\{[A-Z_]+\}\}/.test(html), `${file}: a template field was left unfilled`);
  must(!/unofficial/i.test(html), `${file}: filler copy is back`);
  for (const m of html.matchAll(/(?:src|href)="(\/[^"#?]*)"/g)) {
    const target = m[1].endsWith('/') ? join(m[1], 'index.html') : m[1];
    must(existsSync(join(DIST, target)), `${file}: points at ${m[1]}, which is not in dist`);
  }
}
await checkPage('index.html');
await checkPage('404.html');

// ---- the index ----------------------------------------------------------------------------------------------------
const P = index.patches.length;
const inRange = (p) => Number.isInteger(p) && p >= 0 && p < P;
must(P > 80, `only ${P} patches`);
must(index.heroes.length >= 55, `only ${index.heroes.length} heroes`);
for (let i = 1; i < P; i++) must(index.patches[i - 1].id < index.patches[i].id, `patches out of order at ${index.patches[i].id}`);
for (const tick of index.ticks) must(inRange(tick.p), `a season tick points outside the patch list (${tick.p})`);
for (const g of index.globals) must(inRange(g.p), `a global change points outside the patch list (${g.p})`);
must(new Set(index.heroes.map((h) => h.slug)).size === index.heroes.length, 'two heroes share a slug');

// ---- every hero ---------------------------------------------------------------------------------------------------
const heroes = new Map();
let tokens = 0;
let events = 0;
for (const entry of index.heroes) {
  const where = `${entry.slug}:`;
  must(existsSync(join(DIST, entry.slug, 'index.html')), `${where} no page`);
  if (existsSync(join(DIST, entry.slug, 'index.html'))) await checkPage(join(entry.slug, 'index.html'));
  const file = join(dataDir, 'heroes', `${entry.slug}.json`);
  if (!existsSync(file)) {
    fail(`${where} no data file`);
    continue;
  }
  const hero = await json(file);
  heroes.set(entry.slug, hero);
  must(hero.slug === entry.slug && hero.name === entry.name, `${where} the data file is another hero's`);
  must(['tank', 'damage', 'support'].includes(hero.role), `${where} role "${hero.role}"`);
  must(inRange(hero.since), `${where} "since" is outside the patch list`);

  const rowIds = new Set(hero.rows.map((r) => r.id));
  must(rowIds.size === hero.rows.length, `${where} two rows share an id`);
  const abilityIds = new Set(hero.abilities.map((a) => a.id));
  const values = [...hero.hp.flatMap((f) => f.v), ...hero.abilities.flatMap((a) => [...(a.desc ? [a.desc] : []), ...a.stats.flatMap((s) => s.v)])];
  for (const v of values) {
    for (const tok of v.n ?? []) {
      tokens++;
      must(tok.at >= 0 && tok.at + tok.len <= v.s.length, `${where} a number sits outside its text ("${v.s}")`);
      if (tok.r) must(rowIds.has(tok.r), `${where} a number points at a missing row (${tok.r})`);
      let last = -1;
      for (const step of tok.h ?? []) {
        must(inRange(step.p) && step.p >= last, `${where} a number's history is out of order ("${v.s}")`);
        last = step.p;
      }
      // the card's own number is where the history must end, unless the notes are newer than the card
      if (tok.h?.length && !tok.h.some((s) => s.gap)) {
        const shown = v.s.slice(tok.at, tok.at + tok.len).replace(/,/g, '');
        if (tok.cur === undefined) must(Number(tokenLive(tok)) === Number(shown), `${where} "${v.s}": history ends at ${tokenLive(tok)}, the card says ${shown}`);
      }
    }
  }
  for (const row of hero.rows) {
    if (row.ab) must(abilityIds.has(row.ab), `${where} row ${row.id} belongs to a missing ability (${row.ab})`);
    for (const ev of row.ev) {
      events++;
      must(inRange(ev.p), `${where} row ${row.id} has a change outside the patch list`);
      must(['buff', 'nerf', 'shift', 'new', 'removed'].includes(ev.tone), `${where} row ${row.id}: tone "${ev.tone}"`);
    }
  }
  for (const perk of hero.perks) {
    for (const seg of perk.segs) {
      must(['minor', 'major'].includes(seg.slot), `${where} perk ${perk.name}: slot "${seg.slot}"`);
      must(inRange(seg.from) && (seg.to === undefined || (inRange(seg.to) && seg.to >= seg.from)), `${where} perk ${perk.name}: tenure outside the patch list`);
    }
    if (perk.end) must(inRange(perk.end.p), `${where} perk ${perk.name}: end outside the patch list`);
  }
}

// ---- the Chinese of everything ------------------------------------------------------------------------------------
// The Chinese page shows no English but a hero's own name beside its Chinese one, so every string of the data needs
// its Chinese: a name, a label, a description, a value with words in it, a line of the notes.
const zhGaps = [];
const gap = (what) => zhGaps.push(what);
const HAN = /[\u3400-\u9fff]/;
for (const entry of index.heroes) {
  if (!entry.zh) gap(`${entry.slug}: hero name`);
  if (entry.subrole && !index.subroles?.[entry.subrole]?.zh) gap(`${entry.slug}: sub-role ${entry.subrole}`);
  const hero = heroes.get(entry.slug);
  if (!hero) continue;
  for (const a of hero.abilities) {
    if (!a.zh) gap(`${entry.slug}: ability ${a.name}`);
    if (a.desc && !a.desc.z) gap(`${entry.slug}: description of ${a.name}`);
    for (const st of a.stats) for (const v of st.v) if (!v.z && /[A-Za-z]{2,}/.test(v.s)) gap(`${entry.slug}: value "${v.s}"`);
  }
  for (const f of hero.hp) for (const v of f.v) if (!v.z && /[A-Za-z]{2,}/.test(v.s)) gap(`${entry.slug}: value "${v.s}"`);
  for (const perk of hero.perks) if (!perk.zh) gap(`${entry.slug}: perk ${perk.name}`);
  for (const row of hero.rows) {
    if (row.a && !row.az) gap(`${entry.slug}: label "${row.a}"`);
    if (row.g && !row.gz) gap(`${entry.slug}: heading "${row.g}"`);
    for (const ev of row.ev) if (!ev.z) gap(`${entry.slug}: line "${ev.t}"`);
  }
}
for (const season of index.seasons) if (season.name && !season.zh) gap(`season name "${season.name}"`);
for (const g of index.globals) if (!g.z || (g.g && !g.gz)) gap(`global line "${g.t}"`);
for (const what of zhGaps.slice(0, 20)) fail(`no Chinese for ${what}`);
if (zhGaps.length > 20) fail(`… and ${zhGaps.length - 20} more strings without Chinese`);

// ---- buffs and nerfs ----------------------------------------------------------------------------------------------
// A verdict that was once wrong stays checked: a perk that now costs two more seconds of cooldown is a nerf.
const lineTone = (slug, patch, text) => heroes.get(slug)?.rows.flatMap((r) => r.ev).find((e) => index.patches[e.p].id === patch && e.t === text)?.tone;
must(lineTone('sojourn', '2026-12-08', 'Now also increases Power Slide cooldown by 2 seconds.') === 'nerf', 'Sojourn 2026-12-08: the longer Power Slide cooldown is not read as a nerf');
// One change handed to many heroes at once is counted apart from each hero's own buffs and nerfs.
const sweepAt = (kind, patch) => (index.sweeps ?? []).some((x) => x.k === kind && index.patches[x.p].id === patch);
must(sweepAt('knockback', '2026-12-08'), 'the 2026-12-08 knockback pass is not marked as one sweep');
must(sweepAt('hv', '2026-10-06'), 'the 2026-10-06 hit-volume pass is not marked as one sweep');
for (const entry of index.heroes) {
  must(entry.m.every((cell) => cell.length === 5 && inRange(cell[0])), `${entry.slug}: a patch cell is malformed`);
  const buffs = entry.m.reduce((n, cell) => n + cell[1], 0);
  const nerfs = entry.m.reduce((n, cell) => n + cell[2], 0);
  must(buffs === entry.buff && nerfs === entry.nerf, `${entry.slug}: the totals (${entry.buff}/${entry.nerf}) are not the sum of the patches (${buffs}/${nerfs})`);
}

// ---- what the search looks through ---------------------------------------------------------------------------------
if (existsSync(join(dataDir, 'search.json')) && existsSync(join(dataDir, 'py.json'))) {
  const search = await json(join(dataDir, 'search.json'));
  const sounds = new Set(Object.values(await json(join(dataDir, 'py.json'))).join(''));
  must(search.e.length > 3000, `the search holds only ${search.e.length} entries`);
  const silent = new Set();
  for (const [kind, hero, en, zh, , , parentZh] of search.e) {
    must(kind >= 0 && kind <= 3 && index.heroes[hero], `a search entry is malformed ("${en}")`);
    for (const c of `${zh}${parentZh}`) if (HAN.test(c) && !sounds.has(c)) silent.add(c);
  }
  must(silent.size === 0, `no pinyin for ${[...silent].join('')}: run scripts/pinyin.mjs`);
  for (const kind of [0, 1, 2, 3]) must(search.e.some((e) => e[0] === kind), `the search has no entries of kind ${kind}`);
} else fail('search.json or py.json is missing');

// ---- pictures -----------------------------------------------------------------------------------------------------
for (const slug of index.img?.hero ?? []) must(existsSync(join(DIST, 'img', 'hero', `${slug}.webp`)), `portrait missing: ${slug}`);
for (const [slug, names] of Object.entries(index.img?.ability ?? {})) {
  for (const name of names) must(existsSync(join(DIST, 'img', 'ability', slug, `${name}.webp`)), `ability icon missing: ${slug}/${name}`);
}
must((index.img?.hero ?? []).length >= 55, `only ${(index.img?.hero ?? []).length} portraits`);
{
  // every ultimate has an icon in the game, so each one a hero has today has one here; the kit at large may miss a few
  const bare = [];
  for (const [slug, hero] of heroes) {
    const icons = new Set(index.img?.ability?.[slug] ?? []);
    for (const a of hero.abilities) {
      if (a.removed || icons.has(key(a.name.split(/\s[-–—]\s|\s*\(/)[0]))) continue;
      if (a.kind === 'ultimate') fail(`${slug}: the ultimate ${a.name} has no icon`);
      else bare.push(`${slug}/${a.name}`);
    }
  }
  must(bare.length <= 5, `${bare.length} abilities and perks have no icon (run scripts/images.mjs): ${bare.slice(0, 8).join(', ')}`);
}

// ---- the records at the end of the home page -----------------------------------------------------------------------
{
  const st = index.stats ?? {};
  must(st.ab?.length >= 3 && st.num?.length >= 3, 'the home page has no records (index.stats)');
  for (const x of [...(st.ab ?? []), ...(st.num ?? [])]) must(index.heroes[x.h] && x.n > 0 && x.w, `a record is malformed (${x.a})`);
  for (const x of st.num ?? []) must(x.t.filter((v) => v !== null).length >= x.n, `the record for ${x.a} has a shorter trail than its count`);
  for (const entry of index.heroes) must(index.subroles?.[entry.subrole], `${entry.slug}: no sub-role, the roster cannot place it`);
}

// ---- numbers with a known past ------------------------------------------------------------------------------------
// Each line is a fact from the official notes, read back through the same code the site uses.
const patchIndex = (id) => index.patches.findIndex((p) => p.id === id);
function expect(slug, pick, at, want, what) {
  const hero = heroes.get(slug);
  const v = hero && pick(hero);
  if (!v) return fail(`${what}: the value is not in the data`);
  const t = at === 'live' ? P - 1 : patchIndex(at);
  if (t < 0) return fail(`${what}: no patch ${at}`);
  const got = textAt(v, t);
  must(got.startsWith(want), `${what}: expected ${want} at ${at}, read "${got}"`);
}
const hp = (field) => (hero) => hero.hp.find((f) => f.f === field)?.v[0];
const abilityStat = (ability, field) => (hero) => hero.abilities.find((a) => key(a.name) === key(ability) && !a.removed)?.stats.find((s) => s.f === field)?.v[0];
expect('ana', hp('health'), '2022-10-04', '200', 'Ana health at launch');
expect('ana', hp('health'), '2024-02-13', '250', 'Ana health after the Season 9 health increase');
expect('ana', hp('health'), 'live', '250', 'Ana health today');
expect('ana', abilityStat('Biotic Rifle', 'damage'), '2022-10-04', '70', 'Ana rifle damage at launch');
expect('ana', abilityStat('Biotic Rifle', 'damage'), '2022-12-06', '70', 'Ana rifle damage at the Season 2 launch');
expect('ana', abilityStat('Biotic Rifle', 'damage'), '2022-12-15', '75', 'Ana rifle damage after the 2022-12-15 hotfix');
expect('ana', abilityStat('Biotic Rifle', 'damage'), '2023-08-10', '70', 'Ana rifle damage after Season 6');
expect('reinhardt', hp('armor'), '2022-10-04', '300', 'Reinhardt armor at launch');
expect('reinhardt', hp('armor'), '2023-04-11', '250', 'Reinhardt armor after Season 4');
expect('reinhardt', hp('armor'), 'live', '300', 'Reinhardt armor today');

// A history step never starts from a different number than the previous step ended on, unless marked as a gap.
let breaks = 0;
for (const hero of heroes.values()) {
  for (const v of [...hero.hp.flatMap((f) => f.v), ...hero.abilities.flatMap((a) => a.stats.flatMap((s) => s.v))]) {
    for (const tok of v.n ?? []) {
      (tok.h ?? []).forEach((step, i, all) => {
        if (i && !step.gap && Number(all[i - 1].to) !== Number(step.from)) breaks++;
      });
      if (tok.h?.length) must(tokenAt(tok, -1) === tok.h[0].from, 'a number read before all patches is not its first known value');
    }
  }
}
must(breaks === 0, `${breaks} history steps do not start where the previous one ended (and are not marked as gaps)`);

// ---- nothing that should not be published -------------------------------------------------------------------------
async function walk(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, out);
    else out.push(path);
  }
  return out;
}
const files = await walk(DIST);
let bytes = 0;
for (const file of files) {
  const size = (await stat(file)).size;
  bytes += size;
  must(size < 1_500_000, `${file.slice(DIST.length + 1)} is ${(size / 1e6).toFixed(1)} MB`);
  if (/\.(html|js|css|json|txt|xml|svg)$/.test(file)) {
    const text = await readFile(file, 'utf8');
    must(!/localhost|127\.0\.0\.1/.test(text), `${file.slice(DIST.length + 1)} mentions a local address`);
    must(!/\b[A-Z]:\\|\b[A-Z]:\/Users\b/.test(text), `${file.slice(DIST.length + 1)} holds a local path`);
  }
}

finish(`${index.heroes.length} hero pages, ${P} patches, ${events} changes, ${tokens} tracked numbers, every string in Chinese, ${files.length} files (${(bytes / 1e6).toFixed(1)} MB)`);

function finish(summary) {
  if (problems.length) {
    for (const p of problems.slice(0, 60)) console.error(`  ✗ ${p}`);
    if (problems.length > 60) console.error(`  … and ${problems.length - 60} more`);
    console.error(`check failed: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
    process.exit(1);
  }
  console.log(`check passed: ${summary}`);
  process.exit(0);
}
