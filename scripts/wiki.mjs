// Read the cached wiki pages into data/parsed/wiki.json: per hero, the facts of the current kit (role, health,
// each ability's and perk's numbers) and the wiki's own change log, which resolve.mjs uses as a cross-check.
//
// Taken from the wiki: numbers and names (facts), and the one-line in-game description of an ability. Not taken:
// the editors' own prose (strategy, detail bullets), which is theirs and stays on the wiki.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RAW, ROOT } from '../lib/cache.mjs';
import { findTemplates, plain, templateParams } from '../lib/wikitext.mjs';

const dir = join(RAW, 'fandom', 'wikitext');

// Parameters of {{Ability details}} that are numbers of the ability, in the order the site shows them.
export const STAT_FIELDS = [
  'health', 'armor', 'shields', 'overhealth', 'barrier_health',
  'damage', 'heal', 'headshot_mod', 'dps', 'hps', 'damage_falloff_range', 'pellets', 'spread',
  'fire_rate', 'ammo', 'ammo_drain', 'reload_time', 'charges', 'energy',
  'cooldown', 'cast_time', 'duration', 'ult_req',
  'range', 'radius', 'aoe', 'height', 'width', 'view_angle', 'pspeed', 'pradius',
  'mspeed', 'mspeed_buff', 'mspeed_pen', 'mspeed_slow', 'kbspeed', 'knockback', 'kbmod',
  'damage_amp', 'damage_red', 'damage_reduction', 'healing_mod',
];

function kindOf(type) {
  const t = type.toLowerCase();
  if (t.includes('minor perk')) return 'minor';
  if (t.includes('major perk')) return 'major';
  if (t.includes('ultimate')) return 'ultimate';
  if (t.includes('passive')) return 'passive';
  if (t.includes('weapon')) return 'weapon';
  return 'ability';
}

function readAbility(inner, vars) {
  const { params } = templateParams(inner);
  const get = (k) => (params[k] ? plain(params[k], vars) : '');
  const type = get('ability_type');
  const [, variantA] = type.split(';;');
  const variantB = /\(([^)]+)\)\s*$/.exec(type)?.[1];
  const stats = {};
  for (const field of STAT_FIELDS) {
    const raw = params[field];
    if (!raw) continue;
    const notes = [];
    const text = plain(raw, vars, notes);
    if (!text || /^(none|n\/a|-|✕|✓)$/i.test(text)) continue;
    stats[field] = text.split('\n').map((s) => s.trim()).filter(Boolean);
  }
  // {{#vardefineecho}} inside parameters we do not show still defines values later abilities repeat
  for (const [k, v] of Object.entries(params)) if (!STAT_FIELDS.includes(k) && v.includes('#vardefine')) plain(v, vars);
  const headshot = get('headshot');
  return {
    name: get('ability_name'),
    kind: kindOf(type),
    ...(variantA || variantB ? { variant: (variantA ?? variantB).trim() } : {}),
    ...(get('key') ? { key: get('key').toLowerCase() } : {}),
    desc: get('official_description'),
    ...(params.removed ? { removed: true } : {}),
    ...(headshot === '✓' ? { crit: true } : headshot === '✕' ? { crit: false } : {}),
    ...(params.ability_keywords ? { keywords: get('ability_keywords').split('::').map((s) => s.trim()).filter(Boolean) } : {}),
    stats,
  };
}

/** The body of one {{PatchTableElement|date|body}}: headings and the bullets under them. */
function readLogBody(body, vars) {
  let text = body;
  for (const dev of findTemplates(text, 'DevComment').reverse()) text = text.slice(0, dev.start) + text.slice(dev.end);
  const groups = [];
  let current = null;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const bullet = /^(\*+)\s*(.*)$/.exec(line);
    if (bullet) {
      const t = plain(bullet[2], vars);
      if (!t) continue;
      if (!current) groups.push((current = { name: null, lines: [] }));
      if (bullet[1].length > 1 && current.lines.length) (current.lines.at(-1).sub ??= []).push(t);
      else current.lines.push({ t });
    } else {
      const t = plain(line.replace(/^[;:]+\s*/, ''), vars).replace(/\n/g, ' ');
      if (!t) continue;
      groups.push((current = { name: t, lines: [] }));
    }
  }
  return groups.filter((g) => g.lines.length);
}

function readChangelog(text, vars) {
  const tabber = findTemplates(text, 'ChangelogsTabber')[0];
  const tabs = {};
  if (!tabber) return tabs;
  const { params } = templateParams(tabber.inner);
  for (const [tab, body] of Object.entries(params)) {
    tabs[tab] = findTemplates(body, 'PatchTableElement').map((el) => {
      const { positional } = templateParams(el.inner);
      return { date: positional[0], groups: readLogBody(positional.slice(1).join('|'), vars) };
    });
  }
  return tabs;
}

const heroes = [];
for (const file of (await readdir(dir)).filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json')).sort()) {
  const page = JSON.parse(await readFile(join(dir, file), 'utf8')).parse;
  const text = page.wikitext;
  const infobox = findTemplates(text, 'Infobox character')[0];
  // Template:Heroes, Perk, Roles… are not heroes; a new hero's page can lack its infobox for a while and still list the kit
  if (!infobox && !/\{\{HeroTabs\}\}/.test(text)) continue;
  const vars = new Map();
  const info = infobox ? templateParams(infobox.inner).params : {};
  const get = (k) => (info[k] ? plain(info[k], vars) : '');
  // "Removed abilities" live under Development; everything before that section is the current kit.
  const removedFrom = text.search(/^=+\s*Removed (?:abilities|perks)\s*=+\s*$/im);
  const abilities = findTemplates(text, 'Ability details').map((t) => {
    const ability = readAbility(t.inner, vars);
    if (removedFrom !== -1 && t.start > removedFrom) ability.removed = true;
    return ability;
  });
  const released = /Released on (\d{1,2} \w+ \d{4})/.exec(text)?.[1] ?? null;
  heroes.push({
    name: page.title,
    revid: page.revid,
    role: get('role').toLowerCase(),
    subrole: get('sub-role') || get('sub_role') || get('subrole'),
    health: get('health'),
    armor: get('armor'),
    shield: get('shield'),
    ...(released ? { released } : {}),
    ...(get('status') ? { status: get('status') } : {}),
    abilities,
    changelog: readChangelog(text, vars),
  });
}

await mkdir(join(ROOT, 'data', 'parsed'), { recursive: true });
await writeFile(join(ROOT, 'data', 'parsed', 'wiki.json'), JSON.stringify(heroes) + '\n');
const count = (f) => heroes.reduce((n, h) => n + f(h), 0);
console.log(
  `${heroes.length} heroes; ${count((h) => h.abilities.filter((a) => !a.removed).length)} current abilities and perks, ` +
    `${count((h) => h.abilities.filter((a) => a.removed).length)} removed; ` +
    `${count((h) => (h.changelog.owpvp ?? []).length)} change-log entries (core game)`,
);
