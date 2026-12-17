// From structure to meaning.
//
//   data/parsed/patches.json  (the official notes, as written)
//   data/parsed/wiki.json     (the current kit, as numbers)
//   data/curated/*.json       (seasons, overrides, hero names)
// ->
//   data/site/index.json          seasons, patches, heroes
//   data/site/heroes/<slug>.json  the hero's kit, every change, the perk lanes, and what each number used to be
//   work/report.txt               what did not line up (read it after every data update)
//
// The history is the official notes'. The wiki supplies today's numbers; walking the notes backwards from those
// numbers gives the hero at any earlier patch. Where the notes and the wiki disagree the report says so.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT } from '../lib/cache.mjs';
import { familyOf, readLine, toneOf } from '../lib/lines.mjs';
import { classifyHeading, classifyPatchTitle, roleOf } from '../lib/modes.mjs';

const load = async (p) => JSON.parse(await readFile(join(ROOT, p), 'utf8'));
const rawPatches = await load('data/parsed/patches.json');
const wiki = await load('data/parsed/wiki.json');
const seasons = await load('data/curated/seasons.json');
const overrides = await load('data/curated/patch-overrides.json');
const heroTable = await load('data/curated/heroes.json');
// buff / nerf as read line by line (scripts/zh.mjs merge writes it); the keyword rule below covers what is not in it yet
const TONES = await load('data/curated/tones.json').catch(() => ({}));
// a heading of the notes that names an ability by another name than the kit does: { hero slug: { heading: kit name } }
const ABILITY_ALIASES = await load('data/curated/ability-aliases.json').catch(() => ({}));
let retoned = 0;

const report = [];
const note = (section, line) => report.push([section, line]);

const key = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
const slugOf = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Edit distance, capped: the notes misspell names ("Inspring Strike", "Barrior Projector"). */
function distance(a, b, cap = 3) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}
/** The entry of `names` (a Map of key -> value) that `name` most plausibly means, or undefined. */
function fuzzy(names, name) {
  const k = key(name);
  if (names.has(k)) return names.get(k);
  if (k.length < 6) return undefined;
  let best;
  let bestD = 3;
  for (const [candidate, value] of names) {
    if (candidate.length < 6) continue;
    const d = distance(k, candidate, 2);
    if (d < bestD) (bestD = d), (best = value);
  }
  return best;
}

// ---- patches: date, season, place on the main axis ----------------------------------------------------------------
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function titleDate(title) {
  const m = /([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(title);
  if (!m) return null;
  const month = MONTHS.indexOf(m[1].toLowerCase());
  if (month === -1) return null;
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

const mainTicks = []; // the axis: one tick per season half
seasons.forEach((s, si) => {
  mainTicks.push({ id: s.start, season: si, half: 0 });
  if (s.mid) mainTicks.push({ id: s.mid, season: si, half: 1 });
});
const tickOf = new Map(mainTicks.map((t, i) => [t.id, i]));

const patches = rawPatches.map((p, i) => {
  const anchorDate = p.id.slice(0, 10);
  const stated = titleDate(p.title);
  // The title's date is the day the patch shipped; a few titles carry no date, a few anchors are days early.
  const date = stated && Math.abs(Date.parse(stated) - Date.parse(anchorDate)) < 8 * 86400e3 ? stated : anchorDate;
  return { i, id: p.id, anchor: p.anchor, month: p.month, title: p.title, date, sections: p.sections };
});
for (const t of mainTicks) if (!patches.some((p) => p.id === t.id)) throw new Error(`seasons.json names a patch that does not exist: ${t.id}`);

// ---- which sections are the core game -----------------------------------------------------------------------------
function modesOf(patch) {
  const whole = overrides[patch.id]?.patch ?? classifyPatchTitle(patch.title);
  let ctx = { own: 'other', after: 'unknown', title: '' };
  return patch.sections.map((s, i) => {
    const role = roleOf(s.title);
    let mode;
    if (role || !s.title) mode = ctx.after;
    else {
      ctx = { ...classifyHeading(s.title), title: s.title };
      mode = ctx.own;
    }
    mode = whole ?? overrides[patch.id]?.sections?.[i] ?? mode;
    if (mode === 'unknown' && s.blocks.some((b) => b.type === 'hero')) {
      throw new Error(
        `${patch.id}: hero changes under "${s.title}" after the heading "${ctx.title}", which no rule knows. ` +
          `Add a rule to lib/modes.mjs or an entry to data/curated/patch-overrides.json.`,
      );
    }
    return { mode, role, context: ctx.title };
  });
}

// ---- heroes -------------------------------------------------------------------------------------------------------
const heroByKey = new Map();
const heroes = heroTable.map((h) => {
  const w = wiki.find((x) => x.name === h.name);
  const hero = { ...h, slug: slugOf(h.name), wiki: w ?? null, events: [], icon: null };
  heroByKey.set(key(h.name), hero);
  for (const a of h.aliases ?? []) heroByKey.set(key(a), hero);
  return hero;
});
const findHero = (name) => heroByKey.get(key(name.replace(/\((?:rework|new|reworked)\)/i, '')));

// ---- lines that speak about another mode, inside a core block -----------------------------------------------------
function otherModeOnly(text) {
  if (/non-6v6/i.test(text)) return false;
  return /\(6v6\)|\b(?:in|for) (?:the )?6v6\b|6v6 only|\(stadium\)|\bin stadium\b|\(open queue\)|non-role queue|open queue modes/i.test(text);
}
const stripModeNote = (text) =>
  text
    .replace(/\s*(?:for|in) non-6v6 (?:game )?modes/i, '')
    .replace(/\s*\(5v5(?: only)?\)\s*/i, ' ')
    .replace(/^\s*[-•]\s*/, '')
    .trim();

const PERK_SUFFIX = /\s*[-–—:(]?\s*\(?\b(minor|major)\s+perk\b\)?\.?\s*$/i;
const PERK_WORD = /\s*\(?\bperk\b\)?\s*$/i;
const PERK_PREFIX = /^(minor|major)\s+perk\s*[-–—:]\s*(\S.*)$/i; // "Minor Perk – Claws Out"
// headings that name no ability: what stands under them is said about the hero
const HERO_LEVEL = /^(?:general|perk costs?|hit ?box(?:es)? changes?)$|:\s*$/i;

/** Headings written as list items ("Tight Grip – Minor Perk" with its changes nested under it) become groups. */
// A heading as the site shows it: the notes sometimes append the input slot ("Fire Strike - Ability 2") or a perk
// slot. Matching still reads the full heading (the slot picks between a weapon's fire modes).
function shownGroup(name) {
  if (!name) return name;
  return name
    .replace(/\s+[-–—]\s+(?:primary|secondary|ability\s*\d|ultimate|passive)[\w\s&]*$/i, '')
    .replace(/\s+[-–—]\s+(?:minor|major) perk$/i, '')
    .replace(/^(?:minor|major) perk\s+[-–—]\s+/i, '')
    .trim();
}

function normalizeGroups(groups) {
  const out = [];
  for (const g of groups) {
    const kept = [];
    for (const l of g.lines) {
      const looksLikeHeading = l.sub?.length && (PERK_SUFFIX.test(l.t) || (g.name === null && !/\d/.test(l.t) && l.t.length < 60 && !/[.]$/.test(l.t)));
      if (looksLikeHeading) out.push({ name: l.t, icon: null, lines: l.sub.map((t) => ({ t })) });
      else kept.push(l);
    }
    if (kept.length) out.push({ ...g, lines: kept });
  }
  // two headings the page ran together: "Friendly Imaging - Minor Perk • Removed. Enhanced Duplication"
  return out.flatMap((g) => {
    const m = g.name && /^(.+?\s*[-–—]\s*(?:minor|major) perk)\s*•\s*(removed\.)\s*(.+)$/i.exec(g.name);
    if (!m) return [g];
    const slot = /minor/i.test(m[1]) ? 'Minor' : 'Major';
    return [{ name: m[1], icon: null, lines: [{ t: 'Removed.' }] }, { ...g, name: `${m[3]} - ${slot} Perk` }];
  });
}

// ---- walk the notes -----------------------------------------------------------------------------------------------
const globals = []; // changes that are not one hero's: all heroes, a role, a sub-role
let coreBlocks = 0;
for (const patch of patches) {
  const modes = modesOf(patch);
  patch.core = 0;
  patch.sections.forEach((section, si) => {
    const { mode, role, context } = modes[si];
    if (mode !== 'core') return;
    const perkIntro = /^hero perks$/i.test(context.trim());
    const heroIntro = /^introducing |^new hero\b/i.test(section.title) || /^introducing |^new hero\b/i.test(context);
    const hitVolumes = /hit volumes/i.test(context);
    for (const block of section.blocks) {
      if (block.type === 'hero') {
        const hero = findHero(block.hero);
        if (!hero) {
          note('unknown hero name in a core section', `${patch.id}  "${block.hero}"`);
          continue;
        }
        coreBlocks++;
        if (block.icon) hero.icon = block.icon;
        hero.icons ??= {};
        if (role && !hero.noteRole) hero.noteRole = role;
        if (role) hero.lastRole = role;
        const groups = normalizeGroups(block.groups);
        groups.forEach((g, gi) => {
          if (g.name && otherModeOnly(g.name)) return;
          let name = g.name ? stripModeNote(g.name) : null;
          let slotHint = null;
          let m;
          if (name && (m = PERK_PREFIX.exec(name))) {
            slotHint = m[1].toLowerCase();
            name = m[2].trim();
          } else if (name && (m = PERK_SUFFIX.exec(name))) {
            slotHint = m[1].toLowerCase();
            name = name.replace(PERK_SUFFIX, '').replace(/\s*[-–—:]\s*$/, '').trim();
            // "Steamroller – Minor -> Major Perk": the heading itself says the perk changed slots
            name = name.replace(/\s*[-–—]\s*(?:minor|major)\s*(?:->|→|>|to)\s*$/i, '').trim();
          } else if (name && PERK_WORD.test(name) && !/^perks?$/i.test(name)) {
            name = name.replace(PERK_WORD, '').replace(/\s*[-–—:]\s*$/, '').trim();
            slotHint = 'perk';
          }
          const isNewName = name ? /\((?:new|reworked?)\)/i.test(name) : false;
          if (name) name = name.replace(/\s*\((?:new|reworked?)\)/i, '').trim();
          if (name && !slotHint) name = ABILITY_ALIASES[hero.slug]?.[name] ?? name;
          if (name && !slotHint && HERO_LEVEL.test(name)) name = null;
          if (perkIntro) slotHint = gi < 2 ? 'minor' : 'major';
          if (g.icon && name) hero.icons[key(name.split(/\s[-–—]\s|\s*\(/)[0])] = g.icon;
          for (const line of g.lines) {
            if (otherModeOnly(line.t)) continue;
            const text = stripModeNote(line.t);
            const sub = (line.sub ?? []).filter((t) => !otherModeOnly(t)).map(stripModeNote);
            if (!text && !sub.length) continue;
            if (/^fixed (?:a|an|the|several) /i.test(text)) continue; // a bug fix that wandered into the balance list
            hero.events.push({
              pi: patch.i,
              group: name,
              ...(g.icon ? { icon: g.icon } : {}),
              slotHint,
              perkIntro,
              heroIntro,
              isNewName,
              hitVolumes,
              t: text,
              ...(sub.length ? { sub } : {}),
            });
            patch.core++;
          }
        });
      } else {
        // a general block inside the hero-balance part of a patch: role passives, global rules
        const balanceContext = /hero|^(?:tank|damage|support)/i.test(section.title) || role;
        if (!balanceContext || perkIntro || heroIntro || patch.id === '2022-10-04') continue;
        const title = block.title ?? '';
        // not balance: a hero joining the roster, controller settings, interface notes
        if (/new hero|roster updates|aim assist/i.test(title)) continue;
        for (const g of block.groups ?? []) {
          const named = `${title} · ${g.name ?? ''}`;
          const sub = /\b(\w+)\s+sub-?role/i.exec(named)?.[1] ?? /sub-?roles?\s*·\s*(\w+)/i.exec(named)?.[1];
          const scope = sub ? `subrole:${sub.toLowerCase()}` : role ? `role:${role}` : 'all';
          for (const line of g.lines) {
            if (otherModeOnly(line.t)) continue;
            if (/rumble|UI element|health bars now display|scoreboard|apply to both 5v5 and 6v6|has been added to|is immediately available/i.test(line.t)) continue;
            globals.push({
              pi: patch.i,
              scope,
              group: [title, g.name].filter((x) => x && !/^general(?: changes| updates)?$/i.test(x)).join(' · ') || 'General',
              t: stripModeNote(line.t),
              ...(line.sub?.length ? { sub: line.sub } : {}),
            });
            patch.core++;
          }
        }
      }
    }
  });
}

// ---- place every patch on the axis --------------------------------------------------------------------------------
// Main patches sit on whole ticks. A patch between two of them (a hotfix) sits in the gap after the main patch it
// follows, spaced evenly with the other in-between patches that changed anything in the core game.
{
  let current = -1;
  const between = new Map();
  for (const p of patches) {
    if (tickOf.has(p.id)) {
      current = tickOf.get(p.id);
      p.tick = current;
      p.kind = mainTicks[current].half === 0 ? 'launch' : 'mid';
      p.season = mainTicks[current].season;
      p.x = current;
    } else {
      p.tick = Math.max(current, 0);
      p.kind = 'hotfix';
      p.season = mainTicks[Math.max(current, 0)].season;
      if (p.core > 0) {
        if (!between.has(p.tick)) between.set(p.tick, []);
        between.get(p.tick).push(p);
      }
    }
  }
  for (const [tick, list] of between) list.forEach((p, j) => (p.x = tick + (j + 1) / (list.length + 1)));
}

// ---- the wiki kit: today's numbers, tokenised so that each number can carry its own past --------------------------
const NUM_RE = /-?\d+(?:\.\d+)?/g;
const FAMILY_FIELDS = {
  cooldown: ['cooldown'],
  reload: ['reload_time'],
  ammo: ['ammo', 'ammo_drain'],
  spread: ['spread'],
  pspeed: ['pspeed'],
  psize: ['pradius'],
  falloff: ['damage_falloff_range'],
  firerate: ['fire_rate', 'cast_time'],
  cast: ['cast_time'],
  duration: ['duration'],
  heal: ['heal'],
  damage: ['damage', 'headshot_mod'],
  overhealth: ['overhealth'],
  armor: ['armor', 'health'],
  shield: ['shields', 'health'],
  barrier: ['barrier_health', 'health'],
  health: ['health', 'barrier_health', 'overhealth', 'shields', 'armor'],
  range: ['range', 'damage_falloff_range'],
  radius: ['radius', 'aoe', 'pradius'],
  mspeed: ['mspeed', 'mspeed_buff', 'mspeed_pen', 'mspeed_slow'],
  knockback: ['kbspeed', 'knockback', 'kbmod'],
  charges: ['charges'],
  angle: ['view_angle', 'spread'],
  ultcost: ['ult_req'],
};
const DERIVED = new Set(['dps', 'hps']); // computed by the wiki from other fields: no past of their own

function buildKit(hero) {
  const w = hero.wiki;
  if (!w) return { hp: [], abilities: [] };
  const hp = [
    ['health', w.health],
    ['armor', w.armor],
    ['shield', w.shield],
  ]
    .filter(([, v]) => v)
    .map(([f, v]) => ({ f, v: v.split('\n').map((s) => tokenise(s)) }));
  const abilities = w.abilities.map((a, ai) => ({
    id: ai,
    name: a.name,
    kind: a.kind,
    ...(a.variant ? { variant: a.variant } : {}),
    ...(a.key ? { key: a.key } : {}),
    ...(a.desc ? { desc: a.desc } : {}),
    ...(a.removed ? { removed: true } : {}),
    stats: Object.entries(a.stats)
      .filter(([f]) => !DERIVED.has(f))
      .map(([f, values]) => ({ f, v: values.map((s) => tokenise(s)) })),
    // the one-line description carries numbers too ("grants a 25% movement speed boost"): they have a past as well
    descv: a.desc ? tokenise(a.desc) : null,
  }));
  return { hp, abilities };
}

/** "0.5 seconds (sleep min)" -> { s: text, n: [{at, len, cur}] } : the numbers in a value, each able to hold a history */
function tokenise(s) {
  const n = [];
  for (const m of s.matchAll(NUM_RE)) {
    // a minus sign is only a sign at the start or after a space or bracket ("20 – 40" is a range, not minus forty)
    let text = m[0];
    let at = m.index;
    if (text.startsWith('-') && at > 0 && !/[\s(]/.test(s[at - 1])) {
      text = text.slice(1);
      at += 1;
    }
    n.push({ at, len: text.length, cur: text, now: Math.abs(Number(text)), sign: text.startsWith('-') ? 1 : 0 });
  }
  return { s, n };
}

// ---- per hero: events -> rows, links, perks -----------------------------------------------------------------------
const perkIntroPatch = patches.find((p) => p.id === '2025-02-18');
const lastPatch = patches.at(-1);
for (const hero of heroes) {
  if (!hero.since) continue;
  const p = patches.find((x) => x.id === hero.since);
  if (!p) throw new Error(`heroes.json: ${hero.name} arrives with a patch that does not exist: ${hero.since}`);
  hero.releasePi = p.i;
}
let perkTicks = 0;
let perkTicksFull = 0;
const wikiLogEnd = (hero) => (hero.wiki?.changelog?.owpvp ?? []).map((e) => e.date).sort().at(-1) ?? null;

let linked = 0;
let numeric = 0;
let staleFixed = 0;

for (const hero of heroes) {
  const kit = buildKit(hero);
  hero.kit = kit;
  const abilityByKey = new Map();
  for (const a of kit.abilities) {
    const k = key(a.name);
    if (!abilityByKey.has(k)) abilityByKey.set(k, []);
    abilityByKey.get(k).push(a);
  }
  const perkNames = new Map(); // key -> canonical name, from the wiki and from the notes that introduced perks
  for (const a of kit.abilities) if (a.kind === 'minor' || a.kind === 'major') perkNames.set(key(a.name), a.name);
  for (const e of hero.events) {
    if (!(e.perkIntro || e.slotHint) || !e.group) continue;
    const known = fuzzy(perkNames, e.group);
    if (known) e.group = known;
    else perkNames.set(key(e.group), e.group);
  }
  const abilityNames = new Map(kit.abilities.map((a) => [key(a.name), a.name]));

  const matchAbility = (group) => {
    if (!group) return [];
    const exact = abilityByKey.get(key(group));
    if (exact) return exact;
    const base = group.split(/\s[-–—]\s|\s*\(|:\s/)[0];
    const byBase = abilityByKey.get(key(base));
    if (byBase) {
      const q = group.slice(base.length).toLowerCase();
      const narrowed = byBase.filter((a) => a.variant && q.includes(a.variant.toLowerCase().split(' ')[0]));
      return narrowed.length ? narrowed : byBase;
    }
    const gk = key(base);
    // "Ultimate", "Primary Fire": the notes name the slot instead of the ability
    const slot = { ultimate: (a) => a.kind === 'ultimate', primaryfire: (a) => a.key === 'primary fire', secondaryfire: (a) => a.key === 'secondary fire' }[gk];
    if (slot) {
      const live = kit.abilities.filter((a) => !a.removed && a.kind !== 'minor' && a.kind !== 'major');
      const held = live.filter(slot);
      if (held.length === 1) return held;
      const weapons = live.filter((a) => a.kind === 'weapon' && !a.key);
      if (gk === 'primaryfire' && !held.length && weapons.length === 1) return weapons;
      return [];
    }
    // "Discord Orb" for Orb of Discord, "Heal Blossom" for Healing Blossom: the same words, put or bent another way
    const bag = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && w !== 'of' && w !== 'the').map((w) => w.replace(/(?:ing|s)$/, '')).sort().join(' ');
    const sameWords = kit.abilities.filter((a) => bag(a.name.split(/\s[-–—]\s|\s*\(/)[0]) === bag(base));
    if (sameWords.length) return sameWords;
    if (gk.length < 5) return [];
    const one = gk.replace(/s$/, ''); // "Chainguns" for the two chainguns
    const loose = [...abilityByKey.entries()].filter(([k]) => k.length >= 5 && (k.includes(gk) || gk.includes(k) || (one.length >= 5 && k.includes(one)))).flatMap(([, v]) => v);
    if (loose.length) return loose;
    const near = fuzzy(abilityNames, base);
    return near ? abilityByKey.get(key(near)) : [];
  };

  // -- parse every line
  hero.events.forEach((e, order) => {
    e.order = order;
    e.r = readLine(e.t);
    const context = `${e.group ?? ''} ${e.hitVolumes ? 'hit volume' : ''}`;
    e.perk = e.group && (e.slotHint || perkNames.has(key(e.group))) ? perkNames.get(key(e.group)) ?? e.group : null;
    e.abilities = e.perk ? matchAbility(e.perk) : matchAbility(e.group);
    // a heading that is no ability of this hero ("Take Aim"): a remark under it is a remark about the hero
    if (e.group && !e.perk && !e.abilities.length && !e.isNewName && !e.heroIntro && e.r.kind !== 'num' && e.r.kind !== 'rel') e.group = null;
    if (e.perkIntro || e.heroIntro || e.isNewName) {
      e.tone = 'new'; // the description of something that arrives, numbers and all
    } else if (e.r.kind === 'num' || e.r.kind === 'rel') {
      e.tone = toneOf(e.r.dir, e.r.attr || e.group || '', context);
    } else {
      const t = e.t.toLowerCase();
      e.tone = /^new\b|^added\b/.test(t) ? 'new' : /^removed\b|has been removed|^no longer available/.test(t) ? 'removed' : e.r.lean ? toneOf(e.r.lean.dir, e.r.lean.attr, context) : 'shift';
    }
    // a line that has been read by a person (data/curated/tones.json) keeps that reading
    const judged = TONES[hero.slug]?.[`${patches[e.pi].id}|${e.t}`];
    if (judged) {
      if (judged !== e.tone) retoned++;
      e.tone = judged;
    }
  });

  // -- walk backwards from today's numbers
  const fieldsOf = (ability, family) => {
    const wanted = family ? FAMILY_FIELDS[family] ?? [] : [];
    return ability.stats.filter((s) => wanted.includes(s.f));
  };
  const overlap = (a, b) => {
    const words = (s) => new Set(s.toLowerCase().match(/[a-z]{3,}/g) ?? []);
    const A = words(a);
    let n = 0;
    for (const w of words(b)) if (A.has(w)) n++;
    return n;
  };
  const findToken = (pools, value, attrText) => {
    const hits = [];
    for (const pool of pools)
      for (const stat of pool.stats)
        for (const val of stat.v)
          for (const tok of val.n) if (Math.abs(Math.abs(Number(tok.cur)) - Math.abs(value)) < 1e-9) hits.push({ stat, val, tok, score: overlap(attrText, `${val.s} ${stat.f}`) });
    if (!hits.length) return null;
    hits.sort((a, b) => b.score - a.score);
    const best = hits[0];
    const ambiguous = hits.length > 1 && hits[1].score === best.score && hits[1].tok !== best.tok;
    return { ...best, ambiguous };
  };
  const heroPool = { stats: kit.hp };
  const logEnd = wikiLogEnd(hero);
  const backwards = hero.events.filter((e) => e.r.kind === 'num').sort((a, b) => b.pi - a.pi || b.order - a.order);
  for (const e of backwards) {
    numeric++;
    const attrText = `${e.r.attr} ${e.r.note ?? ''}`;
    const family = familyOf(attrText) ?? familyOf(e.group ?? '');
    const heroLevel = !e.group || key(e.group) === key(hero.name);
    let pools;
    if (heroLevel) pools = [{ stats: kit.hp.filter((s) => !family || (FAMILY_FIELDS[family] ?? []).includes(s.f) || (family === 'shield' && s.f === 'shield')) }];
    else pools = e.abilities.map((a) => ({ stats: fieldsOf(a, family) }));
    const descPools = e.abilities.filter((a) => a.descv).map((a) => ({ stats: [{ f: 'desc', v: [a.descv] }] }));
    let hit = findToken(pools, e.r.to, attrText);
    let stale = false;
    if (!hit && !heroLevel && e.abilities.length) {
      // not in the fields its words point to: accept the number if it occurs exactly once anywhere in the ability
      const wide = findToken(e.abilities.map((a) => ({ stats: a.stats })), e.r.to, attrText);
      if (wide && !wide.ambiguous) hit = { ...wide, weak: true };
      if (!hit) {
        const inDesc = findToken(descPools, e.r.to, attrText);
        if (inDesc && !inDesc.ambiguous) hit = inDesc;
      }
    }
    if (!hit && e.r.from !== e.r.to) {
      // The wiki still shows the old number: the note is newer than the page. Only for a hero's latest word on it.
      const old = findToken(pools, e.r.from, attrText);
      const newerThanWiki = !logEnd || patches[e.pi].date > logEnd;
      if (old && !old.ambiguous && !old.tok.hist && newerThanWiki) {
        hit = old;
        stale = true;
        old.tok.now = Math.abs(e.r.to);
        old.tok.stale = old.tok.cur;
        old.tok.cur = e.r.toS.split(/\s/)[0];
        staleFixed++;
        note('wiki page older than the notes (the notes win)', `${hero.name}  ${e.group ?? '(hero)'}  ${e.t}`);
      }
    }
    if (!hit) continue;
    linked++;
    (hit.tok.hist ??= []).unshift({ pi: e.pi, from: e.r.fromS.split(/\s/)[0], to: e.r.toS.split(/\s/)[0] });
    hit.tok.cur = e.r.fromS.split(/\s/)[0];
    e.link = hit.tok;
    e.linkStat = hit.stat.f;
    if (hit.ambiguous) e.linkAmbiguous = true;
    if (hit.weak) e.linkWeak = true;
    if (stale) e.linkStale = true;
    // "Damage and healing increased from 70 to 75" speaks of two numbers on the card
    if (!heroLevel && /damage and heal|heal(?:ing)? and damage/i.test(attrText)) {
      const twin = hit.stat.f.startsWith('heal') ? 'damage' : 'heal';
      const second = findToken(e.abilities.map((a) => ({ stats: fieldsOf(a, twin) })), e.r.to, attrText);
      if (second && second.tok !== hit.tok && !second.ambiguous) {
        (second.tok.hist ??= []).unshift({ pi: e.pi, from: e.r.fromS.split(/\s/)[0], to: e.r.toS.split(/\s/)[0] });
        second.tok.cur = e.r.fromS.split(/\s/)[0];
        (e.also ??= []).push(second.tok);
      }
    }
  }
  // tokens now hold their oldest known value in `cur`; put today's back and keep the trail in hist
  const everyToken = [...kit.hp, ...kit.abilities.flatMap((a) => [...a.stats, ...(a.descv ? [{ v: [a.descv] }] : [])])].flatMap((s) => s.v.flatMap((v) => v.n));
  for (const tok of everyToken) {
    if (tok.hist) {
      tok.cur = tok.hist.at(-1).to;
      // a chain that does not join up means a change the notes never recorded
      for (let i = 1; i < tok.hist.length; i++) {
        if (Number(tok.hist[i].from) !== Number(tok.hist[i - 1].to)) tok.hist[i].gap = true;
      }
    }
  }

  // -- rows: one line of the timeline per thing that changed
  const rows = new Map();
  const rowOrder = [];
  const tokenId = new Map();
  for (const e of hero.events) {
    const groupKey = e.perk ? `perk:${key(e.perk)}` : e.group ? `ab:${key((e.abilities[0]?.name ?? e.group).split(/\s[-–—]\s|\s*\(/)[0])}` : 'hero';
    let attrKey;
    if (e.link) {
      if (!tokenId.has(e.link)) tokenId.set(e.link, tokenId.size);
      attrKey = `L${tokenId.get(e.link)}`;
    } else if (e.r.kind === 'num' || e.r.kind === 'rel') {
      attrKey = `U:${familyOf(e.r.attr) ?? ''}:${key(e.r.attr)}`;
    } else {
      attrKey = 'text';
    }
    const id = `${groupKey}|${attrKey}`;
    if (!rows.has(id)) {
      rows.set(id, { id, groupKey, attrKey, events: [] });
      rowOrder.push(id);
    }
    rows.get(id).events.push(e);
    e.row = id;
    if (e.link) e.link.row = id;
    for (const tok of e.also ?? []) tok.row = id;
  }
  // join unlinked rows of one group that are the same number under two wordings: same family, and the values chain
  for (const a of [...rows.values()]) {
    if (!a.attrKey.startsWith('U:') || !rows.has(a.id)) continue;
    const fam = a.attrKey.split(':')[1];
    if (!fam) continue;
    for (const b of [...rows.values()]) {
      if (b === a || b.groupKey !== a.groupKey || !b.attrKey.startsWith('U:') || b.attrKey.split(':')[1] !== fam || !rows.has(b.id)) continue;
      const na = a.events.filter((e) => e.r.kind === 'num');
      const nb = b.events.filter((e) => e.r.kind === 'num');
      if (!na.length || !nb.length) continue;
      const chains = (first, second) => first.at(-1).pi < second[0].pi && first.at(-1).r.to === second[0].r.from;
      if (chains(na, nb) || chains(nb, na)) {
        a.events.push(...b.events);
        a.events.sort((x, y) => x.pi - y.pi || x.order - y.order);
        for (const e of b.events) e.row = a.id;
        rows.delete(b.id);
      }
    }
  }
  hero.rows = rowOrder.filter((id) => rows.has(id)).map((id) => rows.get(id));

  // -- perks: who held which slot, and when
  const perks = new Map();
  const introPi = perkIntroPatch.i;
  const firstPi = hero.events.length ? Math.min(...hero.events.map((e) => e.pi)) : introPi;
  const wikiPerk = (name) => kit.abilities.find((a) => (a.kind === 'minor' || a.kind === 'major') && key(a.name) === key(name));
  const byPerkPatch = new Map();
  for (const e of hero.events) {
    if (!e.perk) continue;
    const k = `${e.pi}|${key(e.perk)}`;
    if (!byPerkPatch.has(k)) byPerkPatch.set(k, { pi: e.pi, name: e.perk, events: [] });
    byPerkPatch.get(k).events.push(e);
  }
  const other = (slot) => (slot === 'minor' ? 'major' : 'minor');
  for (const step of [...byPerkPatch.values()].sort((a, b) => a.pi - b.pi)) {
    const texts = step.events.flatMap((e) => [e.t, ...(e.sub ?? [])]).join(' \n ');
    const hint = step.events.find((e) => e.slotHint === 'minor' || e.slotHint === 'major')?.slotHint ?? null;
    const lines = step.events.flatMap((e) => [e.t, ...(e.sub ?? [])]);
    const isNew = step.events.some((e) => e.perkIntro || e.isNewName) || lines.some((l) => /^new(?:\s+(?:minor|major))?(?:\s+perk)?\s*(?:[.:–-]|$)/i.test(l));
    const removed = lines.some((l) => /^(?:this perk (?:has been|was) )?removed\.?$|^perk (?:has been |was )?removed|^removed (?:this perk|from the game)/i.test(l));
    const toKit = /moved (?:in)?to (?:the |her |his |their )?base kit|now part of (?:the |her |his |their )?base kit|added to (?:the |her |his |their )?base kit|moved from (?:minor |major )?perk to base kit|is now baseline/i.test(texts);
    let toSlot = null;
    let m;
    if ((m = /moved from (minor|major)(?: perk)? to (minor|major)/i.exec(texts))) toSlot = m[2].toLowerCase();
    else if ((m = /(?:changed|moved|swapped|converted|promoted|demoted)\s+(?:in)?to\s+(?:a |an |the )?(minor|major)(?: perk| slot)?/i.exec(texts))) toSlot = m[1].toLowerCase();
    else if ((m = /now (?:a|an) (minor|major) perk/i.exec(texts))) toSlot = m[1].toLowerCase();
    let perk = perks.get(key(step.name));
    if (!perk) {
      const w = wikiPerk(step.name);
      const slotNow = toSlot ? other(toSlot) : hint ?? w?.kind ?? 'minor';
      perk = {
        name: step.name,
        segs: [{ slot: slotNow, from: isNew ? step.pi : Math.max(introPi, Math.min(firstPi, step.pi)), known: isNew }],
        end: null,
      };
      // a perk the notes change without having announced it: it came with the hero, or with perks themselves
      if (!isNew) perk.segs[0].from = hero.releasePi != null ? Math.max(hero.releasePi, introPi) : introPi;
      perks.set(key(step.name), perk);
    } else if (perk.end && !isNew) {
      // changed after it was removed: the removal was another mode's, or the perk came back
      note('perk changed after its removal (taken as its return)', `${hero.name}  ${perk.name}  ${patches[step.pi].id}`);
      perk.segs.push({ slot: hint ?? perk.segs.at(-1).slot, from: step.pi, known: false, back: true });
      perk.end = null;
    } else if (perk.end && isNew) {
      perk.segs.push({ slot: hint ?? perk.segs.at(-1).slot, from: step.pi, known: true });
      perk.end = null;
    }
    const seg = perk.segs.at(-1);
    if (toSlot && seg.slot !== toSlot && seg.from !== step.pi) {
      seg.to = step.pi;
      perk.segs.push({ slot: toSlot, from: step.pi, known: true, moved: true });
    } else if (toSlot) {
      seg.slot = toSlot;
    } else if (hint && seg.slot !== hint && seg.from !== step.pi) {
      // the notes call it by the other slot without ever saying it moved
      seg.to = step.pi;
      perk.segs.push({ slot: hint, from: step.pi, known: false, moved: true });
    }
    if (removed || toKit) {
      perk.segs.at(-1).to = step.pi;
      perk.end = { pi: step.pi, how: toKit ? 'kit' : 'removed' };
    }
  }
  // perks the notes never mention: the wiki knows them
  for (const a of kit.abilities) {
    if (a.kind !== 'minor' && a.kind !== 'major') continue;
    if (perks.has(key(a.name))) continue;
    const from = hero.releasePi != null ? Math.max(hero.releasePi, introPi) : Math.max(introPi, firstPi);
    perks.set(key(a.name), {
      name: a.name,
      segs: [{ slot: a.kind, from, known: false, ...(a.removed ? { to: null, lost: true } : {}) }],
      end: a.removed ? { pi: null, how: 'removed' } : null,
      silent: true,
    });
  }
  // -- what the notes leave unsaid, settled by the rule of the game: two minor and two major perks at any time
  {
    const all = [...perks.values()];
    const now = lastPatch.i + 1;
    const lower = Math.max(introPi, hero.releasePi ?? introPi);
    const mentions = (perk) => hero.events.filter((e) => e.perk && key(e.perk) === key(perk.name)).map((e) => e.pi);
    const segEnd = (perk, seg) => seg.to ?? (perk.end ? perk.end.pi ?? seg.from : now);
    // the wiki knows today's slot better than a slot the notes only implied
    for (const perk of all) {
      const w = wikiPerk(perk.name);
      const seg = perk.segs.at(-1);
      if (perk.end || !w || w.removed || seg.slot === w.kind || seg.known) continue;
      const before = perk.segs.at(-2);
      if (seg.moved && before?.slot === w.kind) {
        perk.segs.pop();
        delete before.to;
      } else seg.slot = w.kind;
    }
    // alive by the notes, gone on the wiki: it left when the next perk of its slot arrived
    for (const perk of all) {
      const w = wikiPerk(perk.name);
      if (perk.end || (w && !w.removed)) continue;
      const seg = perk.segs.at(-1);
      // announced after the wiki's own log ends: the page has not caught up, the notes stand
      if (seg.known && logEnd && patches[seg.from].date > logEnd) continue;
      const last = Math.max(seg.from, ...mentions(perk));
      // a name the wiki does not know, followed by a perk of the same slot that nobody announced: one perk, renamed
      const heir = !w && all.find((o) => o !== perk && !o.segs[0].known && !o.was && o.segs[0].slot === seg.slot && wikiPerk(o.name) && mentions(o).length && Math.min(...mentions(o)) > last);
      if (heir) {
        heir.segs[0].from = perk.segs[0].from;
        heir.segs[0].known = perk.segs[0].known;
        heir.was = perk.name;
        perk.ghost = true;
        note('perk renamed (two names in the notes, one perk)', `${hero.name}  ${perk.name} -> ${heir.name}`);
        continue;
      }
      const arrivals = all
        .filter((o) => o !== perk)
        .flatMap((o) => o.segs.filter((s) => s.slot === seg.slot && s.known && s.from > seg.from && s.from >= last).map((s) => s.from))
        .sort((a, b) => a - b);
      const at = arrivals[0] ?? last;
      seg.to = at;
      perk.end = { pi: at, how: 'removed', guess: true };
      note('perk alive by the notes, gone or unknown on the wiki (ended where its slot was refilled)', `${hero.name}  ${perk.name}  ${patches[at].id}`);
      // a name only the notes use, never announced: no bar of its own (its changes still show as lines)
      if (!w && perk.segs.every((s) => !s.known)) perk.ghost = true;
    }
    // a start nobody announced: the earliest moment its slot had room, no later than its first mention
    const unplaced = all.filter((p) => !p.ghost && !p.segs[0].known && !p.segs[0].lost);
    for (const p of unplaced) p.segs[0].open = true;
    const count = (slot, t, except) =>
      all.reduce((n, o) => (o === except || o.ghost ? n : n + o.segs.filter((s) => s.slot === slot && !s.open && !s.lost && s.from <= t && t < segEnd(o, s)).length), 0);
    unplaced.sort((a, b) => (a.silent ? 1 : 0) - (b.silent ? 1 : 0) || Math.min(now, ...mentions(a)) - Math.min(now, ...mentions(b)));
    for (const perk of unplaced) {
      const seg = perk.segs[0];
      const upper = Math.min(now - 1, segEnd(perk, seg) - 1, ...mentions(perk));
      const ends = all.flatMap((o) => (o === perk || o.ghost ? [] : o.segs.filter((s) => s.slot === seg.slot && !s.open && !s.lost).map((s) => segEnd(o, s))));
      const candidates = [...new Set([lower, ...ends.filter((t) => t > lower && t <= upper)])].sort((a, b) => a - b);
      const free = (from) => {
        for (let t = from; t <= upper; t++) if (count(seg.slot, t, perk) >= 2) return false;
        return true;
      };
      seg.from = candidates.find(free) ?? candidates.at(-1);
      delete seg.open;
    }
    // how well the rule holds, counted on the season ticks
    for (const t of mainTicks) {
      const pi = patches.find((p) => p.id === t.id).i;
      if (pi < lower) continue;
      perkTicks++;
      if (count('minor', pi, null) === 2 && count('major', pi, null) === 2) perkTicksFull++;
    }
  }
  // today's perks are the wiki's: say where the notes and the wiki part ways
  for (const perk of perks.values()) {
    const w = wikiPerk(perk.name);
    const alive = !perk.end;
    if (!alive && w && !w.removed) note('perk removed by the notes, current on the wiki', `${hero.name}  ${perk.name}`);
    if (alive && w && !w.removed && perk.segs.at(-1).slot !== w.kind) note('perk slot differs from the wiki', `${hero.name}  ${perk.name}: notes ${perk.segs.at(-1).slot}, wiki ${w.kind}`);
    perk.wikiId = w?.id ?? null;
  }
  hero.perks = [...perks.values()].filter((p) => !p.ghost && !p.segs.some((s) => s.lost));
}

note('summary', `lines whose buff / nerf reading comes from data/curated/tones.json and differs from the keyword rule: ${retoned}`);
// ---- changes handed to many heroes at once: the same hero-level number, in one patch, on eight heroes or more -------
{
  const count = new Map();
  for (const hero of heroes) {
    const seen = new Set();
    for (const e of hero.events) {
      const heroLevel = !e.group || key(e.group) === key(hero.name) || e.hitVolumes;
      if (!heroLevel || e.r.kind === 'text') continue;
      e.massKey = `${e.pi}|${e.hitVolumes ? 'hv' : familyOf(e.r.attr) ?? key(e.r.attr)}`;
      if (seen.has(e.massKey)) continue;
      seen.add(e.massKey);
      count.set(e.massKey, (count.get(e.massKey) ?? 0) + 1);
    }
  }
  let mass = 0;
  for (const hero of heroes) for (const e of hero.events) if (e.massKey && count.get(e.massKey) >= 8) (e.mass = true), (e.massKind = e.massKey.split('|')[1]), mass++;
  note('summary', `hero lines that are one change handed to eight heroes or more: ${mass}`);
}
// A sweep through the abilities themselves: one kind of number (knockback, say) touched on eight heroes or more in a
// single patch, when no other patch touches that kind on a third as many. It is one decision of the designers,
// not eleven histories: the site draws it once, on the lane of game-wide changes.
{
  const kindOf = (e) => (e.r.kind === 'text' ? familyOf(e.t) : familyOf(e.r.attr));
  const seen = new Map(); // kind -> patch -> heroes
  for (const hero of heroes)
    for (const e of hero.events) {
      if (e.mass || e.tone === 'new' || e.tone === 'removed') continue;
      const kind = kindOf(e);
      if (!kind) continue;
      if (!seen.has(kind)) seen.set(kind, new Map());
      const byPatch = seen.get(kind);
      if (!byPatch.has(e.pi)) byPatch.set(e.pi, new Set());
      byPatch.get(e.pi).add(hero);
    }
  let swept = 0;
  for (const [kind, byPatch] of seen) {
    for (const [pi, set] of byPatch) {
      const elsewhere = Math.max(1, ...[...byPatch].filter(([other]) => other !== pi).map(([, x]) => x.size));
      if (set.size < 8 || set.size < elsewhere * 3) continue;
      for (const hero of set) for (const e of hero.events) if (e.pi === pi && !e.mass && e.tone !== 'new' && e.tone !== 'removed' && kindOf(e) === kind) (e.mass = true), (e.massKind = kind), swept++;
      note('summary', `sweep: ${kind} on ${set.size} heroes in ${patches[pi]?.id ?? pi}`);
    }
  }
  note('summary', `ability lines that belong to such a sweep: ${swept}`);
}

// ---- cross-check against the wiki's own change log ----------------------------------------------------------------
{
  let both = 0;
  let onlyNotes = 0;
  let onlyWiki = 0;
  for (const hero of heroes) {
    const log = (hero.wiki?.changelog?.owpvp ?? []).filter((e) => e.date >= '2022-10-04');
    if (!log.length) continue;
    const end = log.map((e) => e.date).sort().at(-1);
    const wikiDates = new Set(log.map((e) => e.date));
    const noteDates = new Set(hero.events.map((e) => patches[e.pi].date).filter((d) => d <= end));
    const near = (d, set) => [...set].some((x) => Math.abs(Date.parse(x) - Date.parse(d)) <= 5 * 86400e3);
    for (const d of noteDates) {
      if (near(d, wikiDates)) both++;
      else {
        onlyNotes++;
        note('in the notes, not in the wiki log', `${hero.name}  ${d}  ${hero.events.filter((e) => patches[e.pi].date === d).map((e) => `${e.group ?? ''}: ${e.t}`).join(' / ').slice(0, 150)}`);
      }
    }
    for (const entry of log) {
      if (near(entry.date, noteDates)) continue;
      const globalsThatDay = globals.some((g) => Math.abs(Date.parse(patches[g.pi].date) - Date.parse(entry.date)) <= 5 * 86400e3);
      const text = entry.groups.map((g) => `${g.name ?? ''}: ${g.lines.map((l) => l.t).join(' / ')}`).join(' | ').slice(0, 170);
      if (globalsThatDay && /global|passive|all heroes|role/i.test(text)) continue;
      onlyWiki++;
      note('in the wiki log, not in the notes (core)', `${hero.name}  ${entry.date}  ${text}`);
    }
  }
  note('summary', `hero-patch pairs in both the notes and the wiki log: ${both}; only in the notes: ${onlyNotes}; only in the wiki log: ${onlyWiki}`);
}

// ---- write --------------------------------------------------------------------------------------------------------
const outDir = join(ROOT, 'data', 'site');
await rm(outDir, { recursive: true, force: true });
await mkdir(join(outDir, 'heroes'), { recursive: true });

const usedPatch = new Set();
for (const hero of heroes) for (const e of hero.events) usedPatch.add(e.pi);
for (const g of globals) usedPatch.add(g.pi);
for (const hero of heroes) for (const perk of hero.perks) for (const seg of perk.segs) for (const pi of [seg.from, seg.to, perk.end?.pi]) if (pi != null) usedPatch.add(pi);
for (const p of patches) if (p.kind !== 'hotfix') usedPatch.add(p.i);
const patchList = patches.filter((p) => usedPatch.has(p.i));
const newIndex = new Map(patchList.map((p, i) => [p.i, i]));

const patchUrl = (p) => {
  const [y, m] = p.month.split('-');
  return `https://overwatch.blizzard.com/en-us/news/patch-notes/live/${y}/${m}#${p.anchor}`;
};

const eventOut = (e, extra = {}) => ({
  p: newIndex.get(e.pi),
  t: e.t,
  ...(e.sub ? { sub: e.sub } : {}),
  tone: e.tone,
  ...(e.r?.kind === 'num' ? { a: e.r.attr, from: e.r.fromS, to: e.r.toS, u: e.r.unit, nf: e.r.from, nt: e.r.to } : {}),
  ...(e.r?.kind === 'rel' ? { a: e.r.attr, by: e.r.by, u: e.r.unit, d: e.r.dir } : {}),
  ...(e.heroIntro ? { intro: 1 } : {}),
  ...(e.hitVolumes ? { hv: 1 } : {}),
  ...(e.mass ? { gl: 1 } : {}),
  ...extra,
});

const globalOut = globals.map((g) => {
  const r = readLine(g.t);
  return {
    p: newIndex.get(g.pi),
    scope: g.scope,
    g: g.group,
    t: g.t,
    ...(g.sub ? { sub: g.sub } : {}),
    tone: TONES._global?.[`${patches[g.pi].id}|${g.t}`] ?? (r.kind === 'text' ? (r.lean ? toneOf(r.lean.dir, r.lean.attr, g.group) : 'shift') : toneOf(r.dir, r.attr, g.group)),
    ...(r.kind === 'num' ? { a: r.attr, from: r.fromS, to: r.toS, u: r.unit, nf: r.from, nt: r.to } : {}),
  };
});

// A sign stays part of the text ("-50%"): the notes give the size of a penalty, never its sign.
const signed = (tok) => tok.sign;
const tokenOut = (tok) => ({
  at: tok.at + signed(tok),
  len: tok.len - signed(tok),
  ...(tok.stale ? { cur: String(tok.cur).replace(/^-/, '') } : {}),
  ...(tok.row ? { r: tok.row } : {}),
  ...(tok.hist ? { h: tok.hist.map((h) => ({ p: newIndex.get(h.pi), from: h.from, to: h.to, ...(h.gap ? { gap: 1 } : {}) })) } : {}),
});
const statOut = (s) => ({ f: s.f, v: s.v.map((v) => ({ s: v.s, ...(v.n.some((t) => t.hist || t.stale) ? { n: v.n.filter((t) => t.hist || t.stale).map(tokenOut) } : {}) })) });

const index = {
  generated: new Date().toISOString().slice(0, 10),
  seasons: seasons.map((s) => ({ era: s.era, n: s.n, ...(s.name ? { name: s.name } : {}) })),
  ticks: mainTicks.map((t) => ({ p: newIndex.get(patches.find((p) => p.id === t.id).i), s: t.season, h: t.half })),
  patches: patchList.map((p) => ({ id: p.id, d: p.date, k: p.kind, s: p.season, x: Math.round((p.x ?? p.tick) * 1000) / 1000, url: patchUrl(p) })),
  globals: globalOut,
  // turning points worth a flag on the axis; each is a fact of the notes themselves
  epochs: [
    { id: '2022-10-04', en: 'Overwatch 2 launches: 5v5', zh: '《守望先锋 2》上线：5v5' },
    { id: '2024-02-13', en: 'Season 9: health pools and projectile sizes', zh: '第 9 赛季：全员生命值与弹道尺寸' },
    { id: '2025-02-18', en: 'Perks arrive', zh: '威能系统上线' },
    { id: '2026-02-09', en: 'Season numbering restarts', zh: '赛季重新编号' },
  ].map((e) => ({ p: newIndex.get(patches.find((p) => p.id === e.id).i), en: e.en, zh: e.zh })),
  heroes: [],
};

for (const hero of heroes) {
  const rowOut = hero.rows.map((row) => {
    const first = row.events[0];
    const numericEvents = row.events.filter((e) => e.r.kind === 'num');
    const label = (numericEvents.at(-1) ?? row.events.find((e) => e.r.kind === 'rel'))?.r.attr ?? null;
    return {
      id: row.id,
      g: shownGroup(first.perk ?? first.group) ?? null,
      ...(first.perk ? { perk: 1 } : {}),
      ...(first.abilities[0] ? { ab: first.abilities[0].id } : {}),
      ...(first.hitVolumes ? { hv: 1 } : {}),
      ...(row.attrKey === 'text' ? { text: 1 } : { a: label }),
      ...(row.events.some((e) => e.link) ? { stat: row.events.find((e) => e.link).linkStat } : {}),
      ev: row.events.map((e) => eventOut(e)),
    };
  });
  const data = {
    name: hero.name,
    slug: hero.slug,
    ...(hero.zh ? { zh: hero.zh } : {}),
    role: hero.role,
    subrole: hero.subrole,
    ...(hero.wiki?.released ? { released: hero.wiki.released } : {}),
    since: hero.releasePi != null ? newIndex.get(hero.releasePi) : 0,
    icon: hero.icon,
    icons: hero.icons ?? {},
    hp: hero.kit.hp.map(statOut),
    abilities: hero.kit.abilities.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      ...(a.variant ? { variant: a.variant } : {}),
      ...(a.key ? { key: a.key } : {}),
      ...(a.descv ? { desc: statOut({ f: 'desc', v: [a.descv] }).v[0] } : {}),
      ...(a.removed ? { removed: 1 } : {}),
      stats: a.stats.map(statOut),
    })),
    perks: hero.perks.map((p) => ({
      name: p.name,
      ...(p.was ? { was: p.was } : {}),
      ...(p.wikiId != null ? { ab: p.wikiId } : {}),
      segs: p.segs.map((s) => ({ slot: s.slot, from: newIndex.get(s.from) ?? null, ...(s.to != null ? { to: newIndex.get(s.to) } : {}), ...(s.known ? {} : { guess: 1 }), ...(s.moved ? { moved: 1 } : {}) })),
      ...(p.end ? { end: { p: p.end.pi != null ? newIndex.get(p.end.pi) : null, how: p.end.how, ...(p.end.guess ? { guess: 1 } : {}) } } : {}),
    })),
    rows: rowOut,
  };
  await writeFile(join(outDir, 'heroes', hero.slug + '.json'), JSON.stringify(data) + '\n');
  const tones = { buff: 0, nerf: 0, shift: 0, new: 0, removed: 0 };
  const perPatch = new Map();
  for (const e of hero.events) {
    tones[e.tone]++;
    const p = newIndex.get(e.pi);
    if (!perPatch.has(p)) perPatch.set(p, [p, 0, 0, 0, 0]);
    const cell = perPatch.get(p);
    // a change handed to many heroes at once is counted apart: it is not this hero's buff or nerf
    if (e.mass) cell[4]++;
    else cell[e.tone === 'buff' ? 1 : e.tone === 'nerf' ? 2 : 3]++;
  }
  for (const e of hero.events) if (e.mass) tones[e.tone]--;
  index.heroes.push({
    name: hero.name,
    slug: hero.slug,
    ...(hero.zh ? { zh: hero.zh } : {}),
    role: hero.role,
    subrole: hero.subrole,
    since: hero.releasePi != null ? newIndex.get(hero.releasePi) : 0,
    n: hero.events.length,
    // per patch: [patch, buffs, nerfs, other, lines handed to many heroes at once (counted apart)]
    m: [...perPatch.values()].sort((a, b) => a[0] - b[0]),
    buff: tones.buff,
    nerf: tones.nerf,
    last: hero.events.length ? newIndex.get(Math.max(...hero.events.map((e) => e.pi))) : null,
  });
}
// the sweeps themselves, for the pages that name them once instead of on every hero: [{ p, k, n }]
{
  const sweeps = new Map();
  for (const hero of heroes)
    for (const e of hero.events) {
      if (!e.mass) continue;
      const id = `${newIndex.get(e.pi)}|${e.massKind}`;
      if (!sweeps.has(id)) sweeps.set(id, new Set());
      sweeps.get(id).add(hero.slug);
    }
  index.sweeps = [...sweeps].map(([id, set]) => ({ p: Number(id.split('|')[0]), k: id.split('|')[1], n: set.size })).sort((a, b) => a.p - b.p || b.n - a.n);
}
await writeFile(join(outDir, 'index.json'), JSON.stringify(index) + '\n');

// ---- report -------------------------------------------------------------------------------------------------------
const sections = new Map();
for (const [s, l] of report) {
  if (!sections.has(s)) sections.set(s, []);
  sections.get(s).push(l);
}
const totalEvents = heroes.reduce((n, h) => n + h.events.length, 0);
let text = `resolve report, ${new Date().toISOString()}\n\n`;
text += `core hero blocks: ${coreBlocks}; hero change lines: ${totalEvents}; global lines: ${globals.length}\n`;
text += `numeric lines: ${numeric}; linked to a number on the hero's card: ${linked} (${((linked / numeric) * 100).toFixed(1)}%); of those, wiki older than the notes: ${staleFixed}\n`;
text += `season ticks at which a hero's perks number two minor and two major: ${perkTicksFull} of ${perkTicks}\n`;
text += `numeric lines not on the card (attributes the wiki does not list, or a chain the notes broke): ${numeric - linked}\n`;
for (const [s, lines] of sections) text += `\n## ${s} (${lines.length})\n${lines.join('\n')}\n`;
await mkdir(join(ROOT, 'work'), { recursive: true });
await writeFile(join(ROOT, 'work', 'report.txt'), text);
console.log(text.split('\n').slice(2, 6).join('\n'));
for (const [s, lines] of sections) console.log(`${String(lines.length).padStart(5)}  ${s}`);
console.log(`wrote ${heroes.length} heroes, ${patchList.length} patches -> data/site/`);

if (process.argv.includes('--unlinked')) {
  const rows = [];
  for (const hero of heroes)
    for (const e of hero.events)
      if (e.r.kind === 'num' && !e.link)
        rows.push(`${e.abilities.length ? (e.perk ? 'PERK ' : 'ABIL ') : e.group ? 'NOAB ' : 'HERO '}${patches[e.pi].date} ${hero.name} | ${e.group ?? ''} | ${e.t}`);
  await writeFile(join(ROOT, 'work', 'unlinked.txt'), rows.join('\n') + '\n');
  const c = {};
  for (const r of rows) c[r.slice(0, 4)] = (c[r.slice(0, 4)] ?? 0) + 1;
  console.log('unlinked numeric lines:', c);
}
