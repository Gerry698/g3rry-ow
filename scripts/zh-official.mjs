// The official Chinese of the game, as far as the publisher's own pages give it:
//   - hero names, sub-roles, today's abilities and perks: the mainland hero data file, paired with the English hero
//     pages (same abilities and perks, in the same order);
//   - patch-note lines since February 2025: the mainland patch notes, paired line by line with the English notes.
// A pair is kept only when it can be checked: same place in the same block, and the same numbers in both lines.
//
// Output: data/parsed/zh-official.json  (read by scripts/zh.mjs; not a published file)
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeMixed } from '../lib/cache.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RAW = join(ROOT, 'data', 'raw');
const readJSON = async (p) => JSON.parse(await readFile(p, 'utf8'));
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '');
const text = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

const heroList = (await readJSON(join(ROOT, 'data', 'site', 'index.json'))).heroes; // name and slug of every hero charted
const slugOfName = new Map(heroList.map((h) => [norm(h.name), h.slug]));
const pageOf = new Map((await readdir(join(RAW, 'blizzard', 'heroes'))).filter((f) => f.endsWith('.html')).map((f) => [norm(f.slice(0, -5)), f.slice(0, -5)]));

// ---- heroes, abilities, perks --------------------------------------------------------------------------------------
const config = (await readJSON(join(RAW, 'blizzard-cn', 'heroes', 'heroConfigs.json'))).heroConfigs;
const heroes = {};
const subroles = {};
const zhToSlug = new Map();
const problems = [];
const unpaired = [];
const settledPath = join(ROOT, 'data', 'curated', 'zh-names.json');
const settled = existsSync(settledPath) ? JSON.parse(readFileSync(settledPath, 'utf8')) : {};
for (const c of config) {
  const slug = heroList.find((h) => norm(h.slug) === norm(c.id))?.slug;
  if (!slug) {
    problems.push(`hero data: no hero for id ${c.id}`);
    continue;
  }
  const zh = c.name.trim();
  zhToSlug.set(norm2(zh), slug);
  const out = (heroes[slug] = { zh, names: {}, descs: {} });
  let page;
  try {
    page = decodeMixed(await readFile(join(RAW, 'blizzard', 'heroes', `${pageOf.get(norm(slug)) ?? slug}.html`)));
  } catch {
    problems.push(`${slug}: no English hero page`);
    continue;
  }
  const sub = /<p slot="description">([^<]+)<\/p><\/blz-list-item>/.exec(page.slice(page.indexOf('subrole-container')))?.[1];
  if (sub && c.subRole?.displayName) {
    out.subrole = sub.trim();
    subroles[sub.trim()] = { zh: c.subRole.displayName.trim(), desc: c.subRole.description?.trim() ?? '' };
  }
  const abilities = [...page.matchAll(/<blz-tab-control id="[^"]+"[^>]*label="([^"]+)"/g)].map((m) => text(m[1]));
  const skills = c.skillIntros ?? [];
  // The clip's file name carries the English name ("…AnaSleepDart…"): pair by it; where a clip names none of the
  // abilities, pair by position, and only if both pages list the same number.
  const clipOf = (k) => norm(k.video?.split('/').pop() ?? '');
  const taken = new Set();
  const pairUp = (en, k) => {
    taken.add(k);
    out.names[en] = k.name.trim();
    const desc = text(k.desc ?? '');
    if (desc) out.descs[en] = desc;
  };
  // longest names first, and a clip names one ability only ("EMP" is inside other words)
  for (const en of [...abilities].sort((a, b) => b.length - a.length)) {
    const hits = skills.filter((k) => !taken.has(k) && clipOf(k).includes(norm(en)));
    if (hits.length === 1 && norm(en).length >= 4) pairUp(en, hits[0]);
  }
  // settled by hand: a new hero whose abilities the notes have not named yet (data/curated/zh-names.json)
  for (const [en, zh] of Object.entries(settled[slug] ?? {})) {
    const k = skills.find((x) => x.name.trim() === zh);
    if (k && abilities.includes(en) && !out.names[en]) pairUp(en, k);
    else if (!k) problems.push(`${slug}: ${en} -> ${zh} is not a skill of the Chinese hero data`);
  }
  // Never by position: the two sites do not list a hero's abilities in the same order. What the clips do not name
  // comes from the headings of the notes, or from the table above.
  for (const en of abilities) if (!out.names[en]) unpaired.push(`${slug}: ${en}`);
  const perks = [...page.matchAll(/<div class="perk-details (?:left|right) (minor|major) (\d)">.*?<h3 slot="subheading">([^<]+)<\/h3><div slot="description">(.*?)<\/div>/gs)].map((m) => ({
    kind: m[1],
    n: +m[2],
    name: text(m[3]),
  }));
  const cn = [c.MinorPerk1, c.MinorPerk2, c.MajorPerk1, c.MajorPerk2].map((p) => p?.[0]);
  if (perks.length === 4 && cn.every(Boolean)) {
    perks.sort((a, b) => a.n - b.n);
    perks.forEach((p, i) => {
      out.names[p.name] = cn[i].Name.trim();
      out.descs[p.name] = text(cn[i].Description ?? '');
    });
  } else problems.push(`${slug}: ${perks.length} perks on the English page`);
}
function norm2(s) {
  return s.replace(/[\s:：·.\-—]/g, '').toLowerCase();
}

// ---- patch notes ---------------------------------------------------------------------------------------------------
const EN = (await readJSON(join(ROOT, 'data', 'parsed', 'patches.json'))).filter((p) => p.id >= '2025-02');
const CN = await readJSON(join(ROOT, 'data', 'parsed', 'patches-cn.json'));
const nums = (s) =>
  (s.match(/\d+(?:[.,]\d+)*/g) ?? [])
    .map((n) => String(Number(n.replace(/,(\d{3})/g, '$1').replace(',', '.'))))
    .sort()
    .join(' ');
const dayOf = (id) => Date.parse(id.slice(0, 10) + 'T00:00:00Z') / 86400e3;
const blocksOf = (p) => p.sections.flatMap((s, si) => s.blocks.map((b) => ({ ...b, si, section: s.title })));
const heroBlocks = (p) => blocksOf(p).filter((b) => b.type === 'hero');
const slugEn = (b) => slugOfName.get(norm(b.hero)) ?? null;
const slugCn = (b) => zhToSlug.get(norm2(b.hero)) ?? null;

const pairs = []; // {patch, slug|null, gEn, gZh, en, zh}
const groupNames = {}; // slug -> {en: Map(zh -> count)}
const stats = { patches: 0, blocks: 0, blocksPaired: 0, lines: 0, linesPaired: 0, numberMismatch: 0 };
const usedCn = new Set();
for (const e of EN) {
  const eh = heroBlocks(e);
  if (!eh.length) continue;
  stats.patches++;
  stats.blocks += eh.length;
  for (const b of eh) for (const g of b.groups) stats.lines += g.lines.length;
  const key = (list, slug) => list.map(slug).join(',');
  let best = null;
  for (const c of CN) {
    const gap = dayOf(c.id) - dayOf(e.id);
    if (gap < 0 || gap > 3 || usedCn.has(c.id)) continue;
    const ch = heroBlocks(c);
    if (!ch.length) continue;
    const a = eh.map(slugEn);
    const z = ch.map(slugCn);
    let same = 0;
    const seen = new Map();
    for (const s of z) seen.set(s, (seen.get(s) ?? 0) + 1);
    for (const s of a) if (seen.get(s)) (same++, seen.set(s, seen.get(s) - 1));
    const score = same / Math.max(a.length, z.length);
    if (!best || score > best.score) best = { c, ch, score, exact: key(eh, slugEn) === key(ch, slugCn) };
  }
  if (!best || best.score < 0.6) continue;
  usedCn.add(best.c.id);
  // pair hero blocks: the n-th block of a hero in one with the n-th block of the same hero in the other
  const nth = new Map();
  const cnBy = new Map();
  for (const b of best.ch) {
    const s = slugCn(b);
    const k = `${s}#${(nth.get(s) ?? 0) + 1}`;
    nth.set(s, (nth.get(s) ?? 0) + 1);
    cnBy.set(k, b);
  }
  nth.clear();
  for (const b of eh) {
    const s = slugEn(b);
    const k = `${s}#${(nth.get(s) ?? 0) + 1}`;
    nth.set(s, (nth.get(s) ?? 0) + 1);
    const z = cnBy.get(k);
    if (!s || !z || z.groups.length !== b.groups.length) continue;
    stats.blocksPaired++;
    b.groups.forEach((g, gi) => {
      const zg = z.groups[gi];
      if (g.name && zg.name) {
        const m = ((groupNames[s] ??= {})[g.name] ??= new Map());
        m.set(zg.name, (m.get(zg.name) ?? 0) + 1);
      }
      if (g.lines.length !== zg.lines.length) return;
      g.lines.forEach((l, li) => {
        const zl = zg.lines[li];
        const push = (en, zh) => {
          if (nums(en) !== nums(zh)) return void stats.numberMismatch++;
          stats.linesPaired++;
          pairs.push({ patch: e.id, slug: s, gEn: g.name ?? null, gZh: zg.name ?? null, en, zh });
        };
        push(l.t, zl.t);
        if (l.sub && zl.sub && l.sub.length === zl.sub.length) l.sub.forEach((t, i) => pairs.push({ patch: e.id, slug: s, gEn: g.name ?? null, gZh: zg.name ?? null, en: t, zh: zl.sub[i], sub: 1 }));
      });
    });
  }
  // the general blocks of a paired patch (role passives, "all heroes"): same section order, same block order
  const eg = blocksOf(e).filter((b) => b.type === 'general');
  const cg = blocksOf(best.c).filter((b) => b.type === 'general');
  if (eg.length === cg.length)
    eg.forEach((b, i) => {
      const z = cg[i];
      const el = b.groups.flatMap((g) => g.lines);
      const zl = z.groups.flatMap((g) => g.lines);
      if (el.length !== zl.length || !el.length) return;
      const titleOk = el.every((l, k) => nums(l.t) === nums(zl[k].t));
      if (!titleOk) return;
      pairs.push({ patch: e.id, slug: null, gEn: b.title, gZh: z.title, en: null, zh: null, title: 1 });
      el.forEach((l, k) => pairs.push({ patch: e.id, slug: null, gEn: b.title, gZh: z.title, en: l.t, zh: zl[k].t }));
    });
}

// heading pairs seen in the notes: the Chinese name of an ability or perk, including ones no longer in the game
const names = {};
for (const [slug, byEn] of Object.entries(groupNames)) {
  names[slug] = {};
  for (const [en, m] of Object.entries(byEn)) {
    const [zh, n] = [...m].sort((a, b) => b[1] - a[1])[0];
    names[slug][en] = { zh, n, also: [...m].length > 1 ? [...m].map(([k]) => k) : undefined };
  }
}

await writeFile(join(ROOT, 'data', 'parsed', 'zh-official.json'), JSON.stringify({ heroes, subroles, noteNames: names, pairs }, null, 1) + '\n');
console.log(`heroes ${Object.keys(heroes).length}, sub-roles ${Object.keys(subroles).length}`);
console.log(`today's names from the hero data: ${Object.values(heroes).reduce((n, h) => n + Object.keys(h.names).length, 0)}`);
console.log(`patches with hero blocks since 2025-02: ${stats.patches}; paired with a Chinese patch: ${usedCn.size}`);
console.log(`hero blocks ${stats.blocks}, paired ${stats.blocksPaired}; lines ${stats.lines}, paired ${stats.linesPaired}, dropped for different numbers ${stats.numberMismatch}`);
console.log(`headings named in both languages: ${Object.values(names).reduce((n, h) => n + Object.keys(h).length, 0)}`);
if (problems.length) console.log('not paired:\n  ' + problems.join('\n  '));
console.log(`abilities whose Chinese name the hero pages do not settle (left to the notes): ${unpaired.length}`);
