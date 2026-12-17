// Chinese for the data: shared by the translation routine (scripts/zh.mjs), the build and the check.

/** Loose key for lining up the same English sentence from two sources. */
export const K = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The numbers of a sentence, as a sorted list: two renderings of one line must carry the same ones. */
export const numbersOf = (s) =>
  (String(s).match(/(?<![\d.])\.\d+|\d+(?:[.,]\d+)*/g) ?? [])
    .map((n) => String(Number(n.replace(/,(\d{3})/g, '$1').replace(',', '.'))))
    .sort()
    .join(' ');

/** A heading of the notes without its slot suffix ("Fire Strike - Ability 2", "Tight Grip – Minor Perk"). */
export const bareHeading = (s) =>
  s
    .replace(/\s+[-–—]\s+(?:primary|secondary|ability\s*\d|ultimate|passive)[\w\s&]*$/i, '')
    .replace(/\s*[-–—]+\s*(?:minor|major) perk$/i, '')
    .replace(/^(?:minor|major) perk\s*[-–—]+\s*/i, '')
    .trim();
export const bareHeadingZh = (s) =>
  s
    .replace(/\s*(?:—+|–|-)\s*(?:次级威能|主要威能|技能\s*\d|主要攻击模式|辅助攻击模式|终极技能|被动(?:技能)?)\s*$/, '')
    .replace(/^(?:次级威能|主要威能)\s*(?:—+|–|-)\s*/, '')
    .trim();

/** The publisher's notes end lines with a full stop and quote names with straight quotes: the site shows neither. */
export function tidyZh(s) {
  let open = false;
  return s
    .trim()
    .replace(/[。.]+$/, '')
    .replace(/"/g, () => ((open = !open) ? '“' : '”'))
    .replace(/(?<![\d.])\.(\d)/g, '0.$1')
    .replace(/\s+/g, ' ');
}

/** Units of a card value, where the value is nothing but numbers and units ("14 seconds", "40 – 60 meters"). */
export function zhUnits(s) {
  return s
    .replace(/\s*meters? per second/gi, '米/秒')
    .replace(/\s*m\/s\b/g, '米/秒')
    .replace(/\s*(?:shots|rounds) per second/gi, '发/秒')
    .replace(/\s*shots\/s\b/gi, '发/秒')
    .replace(/\s*per second/gi, '/秒')
    .replace(/\s*\/s\b/g, '/秒')
    .replace(/\s*(?:seconds?|secs?)\b\.?/gi, '秒')
    .replace(/(\d)\s*s\b/g, '$1秒')
    .replace(/\s*(?:meters?|metres?)\b/gi, '米')
    .replace(/(\d)\s*m\b/g, '$1米')
    .replace(/\s*degrees?\b/gi, '°')
    .replace(/\s*points\b/gi, '点')
    .replace(/\s*rounds\b/gi, '发')
    .replace(/\s*shots\b/gi, '发');
}
export const isPlainValue = (s) => !/[A-Za-z]{2,}/.test(zhUnits(s));

/**
 * Where the tracked numbers of an English value sit in its Chinese rendering: the k-th "45" of one is the k-th "45"
 * of the other. Returns the list of positions, or null if a number cannot be found.
 */
export function mapTokens(en, zh, tokens) {
  const scan = (s) => [...s.matchAll(/\d+(?:\.\d+)?/g)].map((m) => ({ at: m.index, text: m[0] }));
  const E = scan(en);
  const Z = scan(zh);
  const out = [];
  for (const tok of tokens) {
    const text = en.slice(tok.at, tok.at + tok.len);
    const same = E.filter((x) => x.text === text);
    const k = same.findIndex((x) => x.at === tok.at);
    const hit = Z.filter((x) => x.text === text)[k];
    if (k < 0 || !hit) return null;
    out.push(hit.at);
  }
  return out;
}

// ---- putting the Chinese into the site's data (the build and the check share this) ---------------------------------

/** The site's own translation first (it also carries corrections), then the publisher's words. */
export const zhOf = (cur, cat, en) => cur?.[cat]?.[en] ?? cur?.official?.[cat]?.[en] ?? null;

/** A value of the card: `z` its Chinese, `za` where its tracked numbers sit in that rendering. */
function zhValue(v, z, gaps, what) {
  if (!z) return void gaps.push(`${what}: ${v.s}`);
  if (v.n?.length) {
    const za = mapTokens(v.s, z, v.n);
    if (!za) return void gaps.push(`${what}, numbers not found in the Chinese: ${v.s} -> ${z}`);
    if (z !== v.s) v.za = za;
  }
  if (z !== v.s) v.z = z;
}

/** Adds the Chinese to one hero's data in place; returns what has none. */
export function applyZhHero(d, cur, heroZh) {
  const gaps = [];
  const name = (en) => zhOf(cur, 'names', en) ?? (gaps.push(`name: ${en}`), undefined);
  const line = (en) => zhOf(cur, 'lines', en) ?? (gaps.push(`line: ${en}`), undefined);
  const value = (v) => zhValue(v, isPlainValue(v.s) ? zhUnits(v.s) : zhOf(cur, 'values', v.s), gaps, 'value');
  if (heroZh) d.zh = heroZh;
  for (const s of d.hp) s.v.forEach(value);
  for (const a of d.abilities) {
    a.zh = name(a.name);
    if (a.desc) zhValue(a.desc, zhOf(cur, 'descs', a.desc.s), gaps, 'description');
    for (const s of a.stats) s.v.forEach(value);
  }
  for (const p of d.perks) {
    p.zh = name(p.name);
    if (p.was) p.wasZh = zhOf(cur, 'names', p.was) ?? undefined;
  }
  for (const r of d.rows) {
    if (r.g) r.gz = name(r.g);
    if (r.a) r.az = zhOf(cur, 'labels', r.a) ?? (gaps.push(`label: ${r.a}`), undefined);
    for (const e of r.ev) {
      e.z = line(e.t);
      if (e.sub) e.zs = e.sub.map((s) => line(s) ?? s);
    }
  }
  return gaps;
}

/** The same for the index: hero names, sub-roles, season names, changes given to every hero. */
export function applyZhIndex(index, G) {
  const gaps = [];
  for (const hero of index.heroes) {
    const zh = G.heroes?.[hero.slug];
    // the publisher's site prints D.VA in capitals; the game and its players write D.Va
    if (zh && zh.toLowerCase() !== hero.name.toLowerCase()) hero.zh = zh;
    else if (!hero.zh) hero.zh = hero.name;
  }
  index.subroles = Object.fromEntries(Object.entries(G.subroles ?? {}).map(([en, v]) => [en, { zh: v.zh, d: v.desc }]));
  for (const s of index.seasons) if (s.name) s.zh = zhOf(G, 'seasons', s.name) ?? (gaps.push(`season: ${s.name}`), undefined);
  for (const g of index.globals) {
    g.gz = zhOf(G, 'names', g.g) ?? (gaps.push(`name: ${g.g}`), undefined);
    g.z = zhOf(G, 'lines', g.t) ?? (gaps.push(`line: ${g.t}`), undefined);
    if (g.sub) g.zs = g.sub.map((s) => zhOf(G, 'lines', s) ?? s);
  }
  return gaps;
}
