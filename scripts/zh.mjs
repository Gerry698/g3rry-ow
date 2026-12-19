// The Chinese of the data.
//
// Where the publisher has said it in Chinese (hero, ability and perk names; patch notes since February 2025) the
// site uses those words (scripts/zh-official.mjs pairs them up). Everything else is translated for the site and kept
// in data/curated/zh/<hero>.json, so the build never translates and never needs the network.
//
//   node scripts/zh.mjs            report: what the site shows that has no Chinese yet
//   node scripts/zh.mjs todo       write work/zh/in/<hero>.json: the strings to translate, with their context
//   node scripts/zh.mjs check [hero…]   validate work/zh/out/<hero>.json against its input
//   node scripts/zh.mjs merge      validated outputs -> data/curated/zh/, tone verdicts -> work/zh/tones-review.json
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { K, bareHeading, bareHeadingZh, isPlainValue, numbersOf, tidyZh } from '../lib/zh.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJSON = async (p, fallback) => (existsSync(p) ? JSON.parse(await readFile(p, 'utf8')) : fallback);
const [cmd, ...args] = process.argv.slice(2);
const IN = join(ROOT, 'work', 'zh', 'in');
const REQ = join(ROOT, 'work', 'zh', 'req'); // what each output must contain: read by check and merge, not by the translator
const OUT = join(ROOT, 'work', 'zh', 'out');
const CUR = join(ROOT, 'data', 'curated', 'zh');

const index = await readJSON(join(ROOT, 'data', 'site', 'index.json'));
const official = await readJSON(join(ROOT, 'data', 'parsed', 'zh-official.json'), { heroes: {}, subroles: {}, noteNames: {}, pairs: [] });

// ---- what the publisher has said ----------------------------------------------------------------------------------
const lineBy = new Map();
for (const p of official.pairs) {
  if (!p.en) continue;
  for (const key of [`${p.patch}|${p.slug}|${K(p.en)}`, `${p.slug}|${K(p.en)}`, K(p.en)]) if (!lineBy.has(key)) lineBy.set(key, p.zh);
}
const officialLine = (slug, patch, en) => {
  const zh = lineBy.get(`${patch}|${slug}|${K(en)}`) ?? lineBy.get(`${slug}|${K(en)}`) ?? lineBy.get(K(en));
  return zh && numbersOf(zh) === numbersOf(en) ? tidyZh(zh) : null;
};
function officialNames(slug) {
  const names = new Map();
  for (const [en, zh] of Object.entries(official.heroes[slug]?.names ?? {})) names.set(K(en), zh);
  for (const [en, v] of Object.entries(official.noteNames[slug] ?? {})) {
    const key = K(bareHeading(en));
    if (!names.has(key)) names.set(key, bareHeadingZh(v.zh));
  }
  return names;
}
const globalNames = new Map();
for (const p of official.pairs) if (p.title && p.gEn && p.gZh) globalNames.set(K(p.gEn), p.gZh);

// ---- what the site shows ------------------------------------------------------------------------------------------
async function heroStrings(slug) {
  const d = await readJSON(join(ROOT, 'data', 'site', 'heroes', `${slug}.json`));
  const P = index.patches;
  const names = officialNames(slug);
  const S = { names: new Map(), descs: new Map(), values: new Map(), labels: new Map(), lines: new Map() };
  const kit = [];
  for (const a of d.abilities) {
    const zh = names.get(K(a.name)) ?? null;
    S.names.set(a.name, zh);
    const entry = { name: a.name, zh, kind: a.kind, ...(a.variant ? { variant: a.variant } : {}), ...(a.removed ? { removed: true } : {}) };
    if (a.desc) {
      S.descs.set(a.desc.s, null);
      entry.desc = a.desc.s;
      const ref = official.heroes[slug]?.descs?.[a.name];
      if (ref) entry.official_desc_for_reference = ref;
    }
    entry.values = [];
    for (const s of a.stats)
      for (const v of s.v)
        if (!isPlainValue(v.s)) {
          S.values.set(v.s, null);
          entry.values.push({ field: s.f, en: v.s });
        }
    if (!entry.values.length) delete entry.values;
    kit.push(entry);
  }
  for (const s of d.hp) for (const v of s.v) if (!isPlainValue(v.s)) S.values.set(v.s, null);
  const perks = d.perks.map((p) => {
    const zh = names.get(K(p.name)) ?? null;
    S.names.set(p.name, zh);
    return { name: p.name, zh, slot: p.segs.at(-1).slot, from: P[p.segs[0].from]?.d ?? null, ...(p.end ? { until: P[p.end.p]?.d ?? null } : {}) };
  });
  const headings = [];
  const labelOf = new Map();
  const byPatch = new Map();
  const ids = {};
  let n = 0;
  for (const r of d.rows) {
    if (r.g) {
      const zh = names.get(K(r.g)) ?? null;
      if (!S.names.has(r.g)) headings.push({ en: r.g, zh });
      S.names.set(r.g, S.names.get(r.g) ?? zh);
    }
    if (r.a) {
      S.labels.set(r.a, null);
      labelOf.set(r.a, r.g ?? '(hero)');
    }
    for (const e of r.ev) {
      const pid = P[e.p].id;
      const zh = officialLine(slug, pid, e.t);
      S.lines.set(e.t, S.lines.get(e.t) ?? zh);
      for (const sub of e.sub ?? []) S.lines.set(sub, S.lines.get(sub) ?? officialLine(slug, pid, sub));
      const id = `L${++n}`;
      ids[id] = { p: pid, t: e.t, rule: e.tone };
      if (!byPatch.has(e.p)) byPatch.set(e.p, new Map());
      const groups = byPatch.get(e.p);
      const g = r.g ?? '(hero)';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ id, en: e.t, ...(e.sub ? { sub: e.sub } : {}), ...(zh ? { zh_official: zh } : {}), rule: e.tone, ...(r.perk ? { perk: true } : {}), ...(e.gl ? { given_to_many_heroes: true } : {}) });
    }
  }
  const patches = [...byPatch].sort((a, b) => a[0] - b[0]).map(([p, groups]) => ({ date: P[p].d, groups: [...groups].map(([heading, lines]) => ({ heading, lines })) }));
  return { d, S, kit, perks, headings, patches, ids, labelOf };
}

async function curatedOf(slug) {
  const c = await readJSON(join(CUR, `${slug}.json`), {});
  return { names: {}, descs: {}, values: {}, labels: {}, lines: {}, ...c, official: { names: {}, lines: {}, ...(c.official ?? {}) } };
}
const lookup = (cur, cat, en) => cur[cat]?.[en] ?? cur.official?.[cat]?.[en] ?? null;

const globalStrings = () => {
  const S = { names: new Map(), lines: new Map(), seasons: new Map() };
  const P = index.patches;
  const groups = [];
  const ids = {};
  let n = 0;
  for (const g of index.globals) {
    S.names.set(g.g, globalNames.get(K(g.g)) ?? null);
    const zh = officialLine(null, P[g.p].id, g.t);
    S.lines.set(g.t, S.lines.get(g.t) ?? zh);
    const id = `G${++n}`;
    ids[id] = { p: P[g.p].id, t: g.t, rule: g.tone };
    groups.push({ id, date: P[g.p].d, heading: g.g, scope: g.scope, en: g.t, ...(zh ? { zh_official: zh } : {}), rule: g.tone });
  }
  for (const s of index.seasons) if (s.name) S.seasons.set(s.name, null);
  return { S, groups, ids };
};

// One wording across translators, the publisher's where the notes show it (弹道速度 26 times against 射弹速度 twice).
const HOUSE = [
  [/射弹速度/g, '弹道速度'],
  [/射弹(?:尺寸|大小)/g, '弹道尺寸'],
  [/职责限定(?:模式)?/g, '预设职责'],
  [/磁暴手雷/g, '磁性手雷'],
  [/伤害减免/g, '受伤减免'],
  [/链式步枪/g, '链式机枪'],
];
const house = (zh, cat) => {
  for (const [from, to] of HOUSE) zh = zh.replace(from, to);
  if (cat === 'names') zh = zh.replace(/\s*(?:——|—|-)\s*辅助攻击模式$/, '（辅助攻击模式）');
  return zh;
};

// ---- commands ------------------------------------------------------------------------------------------------------
const slugs = index.heroes.map((h) => h.slug);

if (cmd === 'todo') {
  // A new round starts clean: merge reads every request, and an old output's line ids belong to its own round.
  // The previous round's requests, inputs and outputs are kept under work/zh/done/<time>/.
  const done = join(ROOT, 'work', 'zh', 'done', new Date().toISOString().replace(/[:.]/g, '-'));
  for (const dir of [IN, REQ, OUT]) {
    if (!existsSync(dir)) continue;
    const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
    if (!files.length) continue;
    const to = join(done, dir.split(/[\\/]/).at(-1));
    await mkdir(to, { recursive: true });
    for (const f of files) await rename(join(dir, f), join(to, f));
  }
  for (const dir of [IN, OUT, REQ]) await mkdir(dir, { recursive: true });
  const lines = (o) => '{\n' + Object.entries(o).map(([k, v]) => ` ${JSON.stringify(k)}: ${Array.isArray(v) ? '[\n' + v.map((x) => '  ' + JSON.stringify(x)).join(',\n') + '\n ]' : JSON.stringify(v)}`).join(',\n') + '\n}\n';
  let files = 0;
  for (const slug of slugs) {
    const { d, S, kit, perks, headings, patches, ids, labelOf } = await heroStrings(slug);
    const cur = await curatedOf(slug);
    const need = (cat) => [...S[cat]].filter(([en, zh]) => !zh && !lookup(cur, cat, en)).map(([en]) => en);
    const todo = { names: need('names'), descs: need('descs'), values: need('values'), labels: need('labels'), lines: need('lines') };
    const judged = await readJSON(join(ROOT, 'data', 'curated', 'tones.json'), {});
    const tones = Object.entries(ids).filter(([, v]) => !judged[slug]?.[`${v.p}|${v.t}`]).map(([id]) => id);
    if (!Object.values(todo).some((l) => l.length) && !tones.length) continue;
    files++;
    await writeFile(join(REQ, `${slug}.json`), JSON.stringify({ translate: todo, judge_tone_of: tones, _ids: ids }) + '\n');
    await writeFile(
      join(IN, `${slug}.json`),
      lines({
        hero: { name: d.name, zh: official.heroes[slug]?.zh ?? d.zh ?? null, role: d.role, subrole: d.subrole },
        names_to_translate: todo.names,
        labels_to_translate: todo.labels.map((en) => ({ of: labelOf.get(en), en })),
        kit,
        perks,
        other_headings: headings,
        patch_lines: patches.flatMap((p) => p.groups.flatMap((g) => g.lines.map((l) => ({ id: l.id, date: p.date, of: g.heading, ...l, id_: undefined })))),
      }),
    );
  }
  const { S, groups, ids } = globalStrings();
  const cur = await curatedOf('_global');
  const need = (cat) => [...S[cat]].filter(([en, zh]) => !zh && !lookup(cur, cat, en)).map(([en]) => en);
  const todo = { names: need('names'), lines: need('lines'), seasons: need('seasons') };
  const judgedGlobal = (await readJSON(join(ROOT, 'data', 'curated', 'tones.json'), {}))._global ?? {};
  const globalTones = Object.entries(ids).filter(([, v]) => !judgedGlobal[`${v.p}|${v.t}`]).map(([id]) => id);
  await writeFile(join(REQ, '_global.json'), JSON.stringify({ translate: todo, judge_tone_of: globalTones, _ids: ids }) + '\n');
  await writeFile(join(IN, '_global.json'), lines({ names_to_translate: todo.names, seasons_to_translate: index.seasons.filter((x) => x.name), patch_lines: groups }));
  console.log(`wrote ${files + 1} files to work/zh/in/`);
} else if (cmd === 'check' || cmd === 'merge') {
  const TONES = new Set(['buff', 'nerf', 'neutral', 'new', 'removed']);
  const which = cmd === 'check' && args.length ? args : (await readdir(REQ)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  const review = {};
  let bad = 0;
  for (const slug of which) {
    const input = await readJSON(join(REQ, `${slug}.json`));
    const outPath = join(OUT, `${slug}.json`);
    if (!input) continue;
    if (!existsSync(outPath)) {
      console.log(`${slug}: no output yet`);
      bad++;
      continue;
    }
    let out;
    try {
      out = JSON.parse(await readFile(outPath, 'utf8'));
    } catch (err) {
      console.log(`${slug}: output is not valid JSON (${err.message})`);
      bad++;
      continue;
    }
    const errors = [];
    const warns = [];
    for (const [cat, list] of Object.entries(input.translate)) {
      for (const en of list) {
        const zh = out[cat]?.[en];
        if (typeof zh !== 'string' || !zh.trim()) {
          errors.push(`${cat}: missing "${en}"`);
          continue;
        }
        if (cat !== 'names' && cat !== 'seasons' && numbersOf(zh) !== numbersOf(en)) errors.push(`${cat}: numbers differ: "${en}" -> "${zh}"`);
        if (!/[一-鿿]/.test(zh) && /[A-Za-z]{3,}/.test(en) && cat !== 'names') errors.push(`${cat}: not translated: "${en}" -> "${zh}"`);
        const latin = zh.match(/[A-Za-z][A-Za-z'’.]{2,}/g)?.filter((w) => !/^(?:D\.Va|D\.VA|D\.Mon|HP|B\.O\.B|TP|EMP|UI)\.?$/i.test(w));
        if (latin?.length) warns.push(`${cat}: Latin left in "${zh}" (${latin.join(', ')})`);
      }
    }
    for (const id of input.judge_tone_of) if (!TONES.has(out.tones?.[id])) errors.push(`tones: ${id} missing or not one of ${[...TONES].join('/')}`);
    for (const cat of ['lines']) for (const [en, zh] of Object.entries(out[cat] ?? {})) if (numbersOf(zh) !== numbersOf(en) && !input.translate[cat]?.includes(en)) errors.push(`${cat} (override of an official line): numbers differ: "${en}" -> "${zh}"`);
    if (errors.length) bad++;
    console.log(`${slug}: ${errors.length ? `${errors.length} errors` : 'ok'}${warns.length ? `, ${warns.length} warnings` : ''}`);
    for (const e of errors.slice(0, 40)) console.log(`   ERROR ${e}`);
    if (cmd === 'check') for (const w of warns.slice(0, 40)) console.log(`   warn  ${w}`);
    if (cmd !== 'merge' || errors.length) continue;

    // merge: official text first (recorded so the build does not depend on the parsed archive), then the site's own
    const cur = await curatedOf(slug);
    if (slug === '_global') {
      const { S } = globalStrings();
      for (const [en, zh] of S.names) if (zh) cur.official.names[en] = zh;
      for (const [en, zh] of S.lines) if (zh) cur.official.lines[en] = zh;
    } else {
      const { S } = await heroStrings(slug);
      for (const [en, zh] of S.names) if (zh) cur.official.names[en] = zh;
      for (const [en, zh] of S.lines) if (zh) cur.official.lines[en] = zh;
    }
    for (const cat of ['names', 'descs', 'values', 'labels', 'lines', 'seasons']) {
      for (const [en, zh] of Object.entries(out[cat] ?? {})) {
        if (typeof zh !== 'string' || !zh.trim()) continue;
        const tidy = house(cat === 'lines' || cat === 'descs' ? tidyZh(zh) : zh.trim(), cat);
        if (cur.official[cat]?.[en] === tidy) continue;
        (cur[cat] ??= {})[en] = tidy;
      }
    }
    await mkdir(CUR, { recursive: true });
    const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    const file = {};
    for (const cat of ['names', 'descs', 'values', 'labels', 'lines', 'seasons']) if (cur[cat] && Object.keys(cur[cat]).length) file[cat] = sorted(cur[cat]);
    file.official = { names: sorted(cur.official.names), lines: sorted(cur.official.lines) };
    if (slug === '_global') {
      // the publisher's names of the heroes and of the sub-roles: the build reads them here (data/parsed is not committed)
      const heroes = Object.fromEntries(index.heroes.map((h) => [h.slug, official.heroes[h.slug]?.zh]).filter(([, zh]) => zh));
      file.heroes = Object.keys(heroes).length ? heroes : cur.heroes ?? {};
      file.subroles = Object.keys(official.subroles).length ? official.subroles : cur.subroles ?? {};
    }
    await writeFile(join(CUR, `${slug}.json`), JSON.stringify(file, null, 1) + '\n');
    review[slug] = Object.entries(input._ids).map(([id, v]) => ({ id, ...v, verdict: out.tones?.[id] ?? null, note: out.notes?.[id] ?? null }));
  }
  if (cmd === 'merge') {
    await writeFile(join(ROOT, 'work', 'zh', 'tones-review.json'), JSON.stringify(review, null, 1) + '\n');
    // The verdicts become the record: resolve.mjs reads them over its own rule (a keyword rule cannot know that a
    // longer lockout on enemies is a buff, or that "now also increases a cooldown by 2 seconds" is a nerf).
    const tonesPath = join(ROOT, 'data', 'curated', 'tones.json');
    const tones = await readJSON(tonesPath, {});
    let differ = 0;
    for (const [slug, list] of Object.entries(review)) {
      const mine = (tones[slug] ??= {});
      for (const x of list) {
        if (!x.verdict) continue;
        const tone = x.verdict === 'neutral' ? 'shift' : x.verdict;
        mine[`${x.p}|${x.t}`] = tone;
        if (tone !== x.rule) differ++;
      }
      tones[slug] = Object.fromEntries(Object.entries(mine).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    await writeFile(tonesPath, JSON.stringify(Object.fromEntries(Object.entries(tones).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1) + '\n');
    console.log(`merged; tone verdicts in data/curated/tones.json (${differ} differ from the rule of the day)`);
  }
  if (bad) process.exitCode = 1;
} else {
  let missing = 0;
  let total = 0;
  let fromOfficial = 0;
  for (const slug of slugs) {
    const { S } = await heroStrings(slug);
    const cur = await curatedOf(slug);
    const gaps = [];
    for (const cat of Object.keys(S))
      for (const [en, zh] of S[cat]) {
        total++;
        if (zh || cur.official?.[cat]?.[en]) fromOfficial++;
        else if (!lookup(cur, cat, en)) gaps.push(`${cat}: ${en}`);
      }
    missing += gaps.length;
    if (gaps.length) console.log(`${slug}: ${gaps.length} without Chinese${gaps.length <= 5 ? `\n   ${gaps.join('\n   ')}` : ''}`);
  }
  console.log(`${total} strings on hero pages; ${fromOfficial} in the publisher's words; ${total - fromOfficial - missing} translated for the site; ${missing} missing`);
  if (missing) process.exitCode = 1;
}
