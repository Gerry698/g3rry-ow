// Read the cached patch-notes pages into one structured list: patch -> section -> block -> group -> line.
//
// This step only recovers structure and keeps the notes' own wording. It decides nothing about game modes,
// seasons, buffs or nerfs: that is scripts/resolve.mjs. Developer comments are dropped here on purpose (they are
// the part of a patch note that is prose rather than fact; the site links to the original instead).
//
// Output: data/parsed/patches.json
//
//   node scripts/parse.mjs             the English archive
//   node scripts/parse.mjs --site=cn   the mainland Chinese archive (same markup) -> data/parsed/patches-cn.json
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { decodeMixed, RAW, ROOT } from '../lib/cache.mjs';

const CN = process.argv.includes('--site=cn');
const FROM = '2022-10';
const dir = join(RAW, CN ? 'blizzard-cn' : 'blizzard', 'patch-notes', 'live');
const OUT = CN ? 'patches-cn.json' : 'patches.json';

const clean = (s) =>
  s
    .replace(/[   ]/g, ' ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

/** A list item: its own text, and the items nested under it. */
function readItem($, li) {
  const $li = $(li);
  const own = clean($li.clone().children('ul,ol').remove().end().text());
  const sub = $li
    .children('ul,ol')
    .children('li')
    .toArray()
    .flatMap((child) => {
      const item = readItem($, child);
      return [item.t, ...(item.sub ?? [])];
    })
    .filter(Boolean);
  return sub.length ? { t: own, sub } : { t: own };
}

/**
 * Rich text as the notes write it: a paragraph that is followed by a list is that list's heading
 * ("Biotic Grenade" / "- Duration reduced from 4 to 3 seconds"); other paragraphs are prose.
 */
function readRich($, container) {
  const groups = [];
  let heading = null;
  let prose = [];
  const flushProse = () => {
    if (heading !== null) prose.push(heading);
    heading = null;
  };
  for (const el of $(container).children().toArray()) {
    const tag = el.tagName;
    if (tag === 'ul' || tag === 'ol') {
      const lines = $(el).children('li').toArray().map((li) => readItem($, li)).filter((l) => l.t || l.sub);
      if (lines.length) groups.push({ name: heading, lines });
      heading = null;
    } else if (/^(p|h[1-6]|div)$/.test(tag)) {
      if ($(el).hasClass('PatchNotes-dev')) continue;
      const t = clean($(el).text());
      if (!t) continue;
      flushProse();
      heading = t;
    }
  }
  flushProse();
  return { groups, prose };
}

function readHero($, el) {
  const $el = $(el);
  const hero = clean($el.find('.PatchNotesHeroUpdate-name').first().text());
  const icon = $el.find('.PatchNotesHeroUpdate-icon').first().attr('src') ?? null;
  const groups = [];
  const prose = [];
  for (const general of $el.find('.PatchNotesHeroUpdate-generalUpdates').toArray()) {
    const rich = readRich($, general);
    groups.push(...rich.groups);
    prose.push(...rich.prose);
  }
  for (const ability of $el.find('.PatchNotesAbilityUpdate').toArray()) {
    const name = clean($(ability).find('.PatchNotesAbilityUpdate-name').first().text());
    const abilityIcon = $(ability).find('.PatchNotesAbilityUpdate-icon').first().attr('src') ?? null;
    let rich = readRich($, $(ability).find('.PatchNotesAbilityUpdate-detailList').first());
    if (!rich.groups.length && !rich.prose.length) {
      // Some entries were typed into the ability's developer-comment field: the changes are the lists in it.
      const dev = readRich($, $(ability).find('.PatchNotesAbilityUpdate-text > .PatchNotes-dev').first());
      rich = { groups: dev.groups, prose: [] };
    }
    const lines = rich.groups.flatMap((g) => (g.name ? [{ t: g.name, sub: g.lines.map((l) => l.t) }] : g.lines));
    for (const p of rich.prose) lines.push({ t: p });
    if (lines.length) groups.push({ name: name || null, lines, ...(abilityIcon ? { icon: abilityIcon } : {}) });
  }
  // A bare paragraph in a hero's block is a change written without a bullet ("Base health reduced from 250 to 225.").
  if (prose.length) groups.unshift({ name: null, lines: prose.map((t) => ({ t })) });
  return { type: 'hero', hero, ...(icon ? { icon } : {}), groups };
}

function readSection($, el) {
  const $el = $(el);
  const cls = ($el.attr('class') ?? '').split(/\s+/).find((c) => c.startsWith('PatchNotes-section-')) ?? '';
  const title = clean($el.children('.PatchNotes-sectionTitle').first().text());
  const blocks = [];
  for (const child of $el.children().toArray()) {
    const $c = $(child);
    if ($c.hasClass('PatchNotes-sectionDescription')) {
      const rich = readRich($, child);
      if (rich.groups.length || rich.prose.length) blocks.push({ type: 'description', ...rich });
    } else if ($c.hasClass('PatchNotesGeneralUpdate')) {
      const name = clean($c.children('.PatchNotesGeneralUpdate-title').first().text());
      const rich = readRich($, $c.children('.PatchNotesGeneralUpdate-description').first());
      blocks.push({ type: 'general', title: name, ...rich });
    } else if ($c.hasClass('PatchNotesHeroUpdate')) {
      blocks.push(readHero($, child));
    }
  }
  return { title, kind: cls.replace('PatchNotes-section-', ''), blocks };
}

const files = (await readdir(dir)).filter((f) => /^\d{4}-\d{2}\.html$/.test(f) && f.slice(0, 7) >= FROM).sort();
const patches = [];
for (const file of files) {
  const month = file.slice(0, 7);
  const $ = cheerio.load(decodeMixed(await readFile(join(dir, file))));
  for (const el of $('.PatchNotes-body .PatchNotes-patch').toArray()) {
    const $el = $(el);
    let anchor = $el.children('.anchor').attr('id') ?? '';
    if (CN && !anchor) {
      // the mainland pages carry no anchors: the date is in the title ("补丁说明——2026年12月9日")
      const m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec($el.children('.PatchNotes-patchTitle').first().text());
      if (m) anchor = `patch-${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    const id = anchor.replace(/^patch-/, '');
    if (CN && !id) continue; // an undated event page (April Fools): not a patch of the core game
    if (!/^\d{4}-\d{2}-\d{2}$/.test(id)) throw new Error(`${file}: a patch without a dated anchor (${anchor})`);
    if ($el.hasClass('PatchNotes-patch--legacy')) throw new Error(`${file}: legacy layout at ${id}; not handled`);
    patches.push({
      id,
      month,
      title: clean($el.children('.PatchNotes-patchTitle').first().text()),
      label: clean($el.find('.PatchNotes-date').first().text()),
      sections: $el.children('.PatchNotes-section').toArray().map((s) => readSection($, s)),
    });
  }
}
patches.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

// Two patches can share an anchor date (2025-06-27): give the later ones a suffix so every patch has its own id.
const seen = new Map();
for (const p of patches) {
  const n = (seen.get(p.id) ?? 0) + 1;
  seen.set(p.id, n);
  p.anchor = `patch-${p.id}`;
  if (n > 1) p.id = `${p.id}.${n}`;
}

await mkdir(join(ROOT, 'data', 'parsed'), { recursive: true });
await writeFile(join(ROOT, 'data', 'parsed', OUT), JSON.stringify(patches) + '\n');

let heroes = 0;
let lines = 0;
for (const p of patches)
  for (const s of p.sections)
    for (const b of s.blocks) {
      if (b.type === 'hero') heroes++;
      for (const g of b.groups ?? []) lines += g.lines.length;
    }
console.log(`${patches.length} patches from ${files.length} months; ${heroes} hero blocks; ${lines} list lines`);
