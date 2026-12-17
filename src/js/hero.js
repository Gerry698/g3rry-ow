// The hero page: one time axis for everything.
//
// Every number of the kit that has a history is a row: [label] [its value at the cursor] [a track: the values it has
// held, with a mark at each change]. The cursor on the season axis crosses all tracks, so the column of values is the
// hero as they were at that patch. Perks ride the same axis as bars in their slots. Numbers that never changed are
// listed compactly under each ability; changes given to many heroes at once share one lane instead of a row each.
//
// Everything on the axis is placed in percent of the hero's whole life, inside a layer whose width and offset are two
// CSS variables: zooming and panning move every track at once, and the browser animates it.
import {
  h, esc, lang, t, tField, tKind, tKey, tVariant, tUnit, L, vL, withUnit, heroName, subroleName, seasonShort, kindName, patchShort, patchLong, glyph, tally,
  showTip, hideTip, eventLine, patchHead, portrait, roleIcon,
} from './lib.js';
import { partsAt, key } from './snap.js';

const KIND_ORDER = { weapon: 0, ability: 1, ultimate: 2, passive: 3 };
const TIGHT = new Set(['%', '×', '°']);
const abbr = (s) =>
  s
    .replace(/\s*meters? per second/gi, ' m/s')
    .replace(/\s*per second/gi, '/s')
    .replace(/\bseconds?\b\.?/gi, 's')
    .replace(/\bsec\b\.?/gi, 's')
    .replace(/\bmeters?\b/gi, 'm');
// the wiki writes alternatives as "5 seconds;;default::12 seconds;;in combat"
const tidy = (s) => s.replace(/;;([^:;]+)(::)?/g, (_, label, more) => (lang === 'zh' ? `（${label.trim()}）` : ` (${label.trim()})`) + (more ? ' / ' : '')).replace(/::/g, ' / ');
const num = (s) => String(s ?? '').split(/\s/)[0];
const kept = new Map(); // what the reader had open, per hero: survives a language switch and going back

// ---- model ----------------------------------------------------------------------------------------------------------
function buildModel(d, I) {
  const rowsById = new Map(d.rows.map((r) => [r.id, r]));
  const linked = new Set();
  const findEv = (rowId, step) => {
    const r = rowsById.get(rowId);
    if (!r) return null;
    return r.ev.find((e) => e.p === step.p && e.nf != null && Math.abs(e.nf) === Math.abs(Number(step.from))) ?? r.ev.find((e) => e.p === step.p) ?? null;
  };
  // the changes of one value of the card, from the numbers inside it
  const valueTrack = (v) => {
    const toks = (v.n ?? []).filter((k) => k.h?.length);
    if (!toks.length) return null;
    const main = toks.reduce((a, b) => (b.h.length > a.h.length ? b : a));
    const events = [];
    for (const tok of toks) {
      if (tok.r) linked.add(tok.r);
      for (const step of tok.h) {
        const e = findEv(tok.r, step);
        let ev = events.find((x) => x.p === step.p);
        if (!ev) events.push((ev = { p: step.p, tone: e?.tone ?? 'shift', gl: e?.gl ? 1 : 0, lines: [] }));
        if (e && !ev.lines.includes(e)) ev.lines.push(e);
        if (tok === main) {
          ev.from = step.from;
          ev.to = step.to;
          ev.u = e?.u ?? '';
          if (step.gap) ev.gap = 1;
          if (e) ev.tone = e.tone;
        }
      }
    }
    events.sort((a, b) => a.p - b.p);
    return { events, stale: toks.some((k) => k.cur != null) };
  };
  // a line of the notes that no number of the card answers to
  const noteRow = (r) => {
    const byP = new Map();
    for (const e of r.ev) {
      let ev = byP.get(e.p);
      if (!ev) byP.set(e.p, (ev = { p: e.p, tone: e.tone, gl: e.gl ? 1 : 0, lines: [] }));
      ev.lines.push(e);
      if (!e.gl) ev.gl = 0;
      if (e.tone === 'new' || (e.tone === 'removed' && ev.tone !== 'new')) ev.tone = e.tone;
      if (e.from != null && ev.from == null) {
        ev.from = num(e.from);
        ev.to = num(e.to);
        ev.u = e.u ?? '';
        if (ev.tone !== 'new' && ev.tone !== 'removed') ev.tone = e.tone;
      }
    }
    const events = [...byP.values()].sort((a, b) => a.p - b.p);
    return { id: r.id, type: r.text ? 'text' : 'num', label: r.text ? t('changes') : L(r, 'a', 'az'), events, noted: true };
  };

  const mk = (id, title, kind, extra = {}) => ({ id, title, kind, rows: [], facts: [], ...extra });
  const hero = mk('hero', t('general'), 'hero', { icon: I.img?.hero?.includes(d.slug) ? `/img/hero/${d.slug}.webp` : null });
  const statRow = (id, s, v, i) => {
    const track = valueTrack(v);
    return { id, type: 'stat', label: tField(s.f), again: i > 0, v, track };
  };
  for (const s of d.hp) s.v.forEach((v, i) => hero.rows.push(statRow(`hp:${s.f}:${i}`, s, v, i)));

  const icons = new Set(I.img?.ability?.[d.slug] ?? []);
  const iconOf = (name) => {
    const k = key(name.split(/\s[-–—]\s|\s*\(/)[0]);
    return icons.has(k) ? `/img/ability/${d.slug}/${k}.webp` : null;
  };
  const byAb = new Map();
  for (const a of d.abilities) {
    const g = mk(`a${a.id}`, L(a), a.kind, { a, variant: a.variant, keyName: a.key, removed: !!a.removed, icon: iconOf(a.name) });
    if (a.desc) g.desc = { id: `a${a.id}:desc`, type: 'desc', v: a.desc, track: valueTrack(a.desc) };
    for (const s of a.stats) s.v.forEach((v, i) => g.rows.push(statRow(`a${a.id}:${s.f}:${i}`, s, v, i)));
    byAb.set(a.id, g);
  }
  // one lane for what was given to many heroes at once: the hero's share of a sweep, and the role's changes
  const lane = new Map();
  const toLane = (p, line, tone) => {
    if (!lane.has(p)) lane.set(p, { p, tone, gl: 1, lines: [] });
    const ev = lane.get(p);
    ev.lines.push(line);
    if (ev.tone !== tone) ev.tone = 'shift';
  };
  const loose = new Map();
  for (const r of d.rows) {
    const where = r.g ? L(r, 'g', 'gz') : null;
    for (const e of r.ev) if (e.gl) toLane(e.p, { ...e, where }, e.tone);
    if (linked.has(r.id)) continue;
    if (r.ev.every((e) => e.gl)) continue; // it lives on the lane, not in a row of its own
    let g;
    if (r.ab != null && byAb.has(r.ab)) g = byAb.get(r.ab);
    else if (r.g) {
      const k = key(r.g);
      if (!loose.has(k)) loose.set(k, mk(`x${k}`, L(r, 'g', 'gz'), r.perk ? 'minor' : 'ability', { loose: true, isPerk: !!r.perk, icon: iconOf(r.g) }));
      g = loose.get(k);
    } else g = hero;
    g.rows.push(noteRow(r));
  }
  {
    const scopes = new Set(['all', `role:${d.role}`, `subrole:${(d.subrole ?? '').toLowerCase()}`]);
    for (const g of I.globals) {
      if (!scopes.has(g.scope) || g.p < d.since) continue;
      const named = /\b(tank|damage|support)\b/i.exec(g.g)?.[1].toLowerCase();
      if (g.scope === 'all' && named && named !== d.role) continue;
      toLane(g.p, { ...g, gl: 1, where: L(g, 'g', 'gz') }, g.tone);
    }
  }
  const laneRow = lane.size ? { id: 'global', type: 'text', label: t('globalRow'), events: [...lane.values()].sort((a, b) => a.p - b.p), noted: true, global: true } : null;

  // a number whose only history is a sweep reads like one that never changed: listed, not given a row
  const quiet = (r) => {
    const evs = (r.track ?? r).events;
    return !evs?.length || (r.type === 'stat' && evs.every((e) => e.gl));
  };
  for (const g of [hero, ...byAb.values(), ...loose.values()]) {
    g.facts = g.rows.filter(quiet);
    g.rows = g.rows.filter((r) => !quiet(r)).sort((a, b) => (a.type === 'text') - (b.type === 'text'));
    g.events = mergeEvents([...(g.desc?.track?.events ?? []), ...g.rows.flatMap((r) => (r.track ?? r).events ?? [])].filter((e) => !e.gl));
  }
  if (laneRow) hero.rows.push(laneRow);

  const perkByAb = new Map(d.perks.filter((p) => p.ab != null).map((p) => [p.ab, p]));
  const perkByName = new Map(d.perks.map((p) => [key(p.name), p]));
  const kit = [];
  const perkGroups = [];
  const retired = [];
  for (const g of byAb.values()) {
    if (g.kind === 'minor' || g.kind === 'major') {
      g.perk = perkByAb.get(g.a.id) ?? perkByName.get(key(g.a.name)) ?? null;
      if (g.perk || g.events.length) perkGroups.push(g);
    } else if (g.removed) {
      if (g.events.length) retired.push(g);
    } else kit.push(g);
  }
  for (const [k, g] of loose) {
    if (g.isPerk) {
      g.perk = perkByName.get(k) ?? null;
      if (g.perk) g.title = L(g.perk);
      perkGroups.push(g);
    } else kit.push(g);
  }
  kit.sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9));
  const endOf = (g) => (g.perk ? (g.perk.end ? g.perk.end.p ?? -1 : Infinity) : -1);
  const slotOf = (g) => g.perk?.segs.at(-1).slot ?? g.kind;
  perkGroups.sort((a, b) => endOf(b) - endOf(a) || (slotOf(a) === 'major') - (slotOf(b) === 'major'));
  for (const g of perkGroups) if (g.perk) g.perk.group = g;

  // slot lanes: two minor, two major; a third appears only where the notes and the wiki cannot be reconciled
  const lanes = { minor: [], major: [] };
  const bars = d.perks
    .flatMap((perk) => perk.segs.map((seg, i) => ({ perk, seg, i, from: seg.from, to: seg.to ?? Infinity })))
    .filter((b) => b.from != null && b.to > b.from)
    .sort((a, b) => a.from - b.from || b.to - a.to);
  for (const bar of bars) {
    const list = lanes[bar.seg.slot];
    let ln = list.find((x) => x.at(-1).to <= bar.from);
    if (!ln) list.push((ln = []));
    ln.push(bar);
  }
  for (const slot of ['minor', 'major']) while (lanes[slot].length < 2) lanes[slot].push([]);

  // every line, by patch: the patch panel and the log read from here
  const byPatch = new Map();
  const push = (p, group, e) => {
    if (!byPatch.has(p)) byPatch.set(p, []);
    byPatch.get(p).push({ group, e });
  };
  for (const r of d.rows) for (const e of r.ev) push(e.p, e.gl ? t('globalRow') : r.g ? L(r, 'g', 'gz') : t('general'), e.gl && r.g ? { ...e, where: L(r, 'g', 'gz') } : e);
  if (laneRow) for (const ev of laneRow.events) for (const e of ev.lines) if (e.scope) push(ev.p, t('globalRow'), e);

  const sections = [
    { id: 'kit', groups: [hero, ...kit] },
    { id: 'perks', title: t('perks'), groups: perkGroups, lanes: bars.length ? lanes : null },
    { id: 'retired', title: t('retired'), groups: retired },
  ].filter((s) => s.groups.length || s.lanes);
  const rowIndex = new Map();
  for (const s of sections) for (const g of s.groups) for (const r of [...(g.desc ? [g.desc] : []), ...g.rows, ...g.facts]) rowIndex.set(r.id, { r, g, s });
  return { sections, rowIndex, byPatch, hero };
}

/** Marks of several rows folded into one per patch (for a collapsed group and for the bars of a perk). */
function mergeEvents(events) {
  const byP = new Map();
  for (const e of events) {
    if (!byP.has(e.p)) byP.set(e.p, { p: e.p, buff: 0, nerf: 0, other: 0, gl: 1, lines: [] });
    const m = byP.get(e.p);
    m[e.tone === 'buff' ? 'buff' : e.tone === 'nerf' ? 'nerf' : 'other']++;
    if (!e.gl) m.gl = 0;
    if (e.tone === 'new' || e.tone === 'removed') m.special = e.tone;
    for (const l of e.lines) if (!m.lines.includes(l)) m.lines.push(l);
  }
  return [...byP.values()].sort((a, b) => a.p - b.p);
}
const lineOf = (l) => eventLine(l, { group: l.where });

// ---- page -----------------------------------------------------------------------------------------------------------
export function renderHero(root, I, d, { keep = false } = {}) {
  // where a search result points, read before anything tidies the address
  const wanted = keep ? '' : decodeURIComponent(location.hash.slice(1));
  const entry = I.heroes.find((x) => x.slug === d.slug);
  const P = I.patches;
  const LIVE = P.length - 1;
  const M = buildModel(d, I);
  const q = new URLSearchParams(location.search);
  const asked = P.findIndex((p) => p.id === q.get('t'));
  const old = keep ? kept.get(d.slug) : null;
  const st = old ?? {
    t: asked >= d.since ? asked : LIVE,
    hf: q.get('hf') !== '0',
    view: q.get('view') === 'log' ? 'log' : 'kit',
    changed: q.get('changed') === '1',
    zoom: q.get('z') ?? 'all',
    open: new Set(),
    shut: new Set(),
    tone: 'all',
  };
  kept.set(d.slug, st);

  // ---- geometry: the hero's life in axis units, and the window on it
  const X0 = P[d.since].x - 0.8;
  const X1 = P[LIVE].x + 1.7;
  const SPAN = X1 - X0;
  const pct = (x) => ((x - X0) / SPAN) * 100;
  const pctP = (p) => pct(P[p].x);
  const f = (n) => `${n.toFixed(3)}%`;
  const perkEra = I.epochs[2].p;
  const seasonStarts = I.ticks.filter((k) => k.h === 0).map((k) => P[k.p].x);
  const lastSeasons = (n) => (seasonStarts.at(-n) ?? X0) - 0.6; // the current season counts as one of them
  const zooms = [
    { id: 'all', label: t('all'), a: X0 },
    { id: 'perks', label: t('sincePerks'), a: P[perkEra].x - 0.6 },
    { id: 'r6', label: t('lastN', 6), a: lastSeasons(6) },
    { id: 'r3', label: t('lastN', 3), a: lastSeasons(3) },
  ].filter((z, i) => i === 0 || z.a > X0 + 1.5);
  // a closer window keeps a little air after the live patch, in proportion to itself
  for (const z of zooms) z.b = z.id === 'all' ? X1 : Math.min(X1, P[LIVE].x + Math.max(0.45, (P[LIVE].x - z.a) * 0.17));
  if (st.va == null) {
    const z = zooms.find((x) => x.id === st.zoom) ?? zooms[0];
    st.zoom = z.id;
    st.va = z.a;
    st.vb = z.b;
  }

  const syncURL = () => {
    const u = new URLSearchParams();
    if (st.t !== LIVE) u.set('t', P[st.t].id);
    if (!st.hf) u.set('hf', '0');
    if (st.view === 'log') u.set('view', 'log');
    if (st.changed) u.set('changed', '1');
    if (st.zoom !== 'all' && st.zoom !== 'free') u.set('z', st.zoom);
    const qs = u.toString();
    history.replaceState(history.state, '', location.pathname + (qs ? `?${qs}` : ''));
  };
  const steps = () => P.map((_, i) => i).filter((i) => i >= d.since && (st.hf || P[i].k !== 'hotfix' || i === st.t));

  // ---- header
  const hpBox = h('div', { class: 'hp' });
  const patchBox = h('aside', { class: 'pp' });
  const head = h(
    'header',
    { class: 'hh' },
    h('div', { class: 'hh-pt' }, portrait(I, d, 'hh-img')),
    h(
      'div',
      { class: 'hh-id' },
      h('p', { class: 'hh-role' }, h('span', { class: `role-chip role-${d.role}`, html: `${roleIcon(d.role, 15)}<span>${esc(t(d.role))}</span>` }), d.subrole ? h('span', { class: 'hh-sub', title: lang === 'zh' ? I.subroles?.[d.subrole]?.d ?? '' : '' }, subroleName(I, d.subrole)) : null),
      h('h1', {}, heroName(d), lang === 'zh' && d.zh && d.zh !== d.name ? h('span', { class: 'h1-en' }, d.name) : null),
      hpBox,
      h(
        'p',
        { class: 'hh-sum' },
        h('span', { class: 'hh-b', html: `${glyph({ tone: 'buff' }, 16)}<b>${entry.buff}</b> ${t('buffs')}` }),
        h('span', { class: 'hh-n', html: `${glyph({ tone: 'nerf' }, 16)}<b>${entry.nerf}</b> ${t('nerfs')}` }),
        h('span', { class: 'dim' }, `${entry.n} ${t('lines')} · ${t('since')} ${P[d.since].d}`),
      ),
    ),
    patchBox,
  );

  // ---- sticky bar: where the cursor is, the controls, the axis
  const stateEl = h('div', { class: 'state' });
  const ib = (label, title, on, cls = '') => h('button', { class: `ib ${cls}`, type: 'button', title, 'aria-label': title, onclick: on }, label);
  const chip = (label, on, pressed) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed), onclick: on }, label);
  const viewTabs = h('div', { class: 'seg', role: 'tablist' });
  const toggles = h('div', { class: 'toggles' });
  const zoomBox = h('div', { class: 'zooms' });
  const axisIn = h('div', { class: 'tl-in' });
  const axisBox = h('div', { class: 'ax tl', tabindex: '0', role: 'slider', 'aria-label': t('asOf') }, axisIn);
  const mmWin = h('i', { class: 'mm-w' });
  const mm = h('div', { class: 'mm', 'aria-hidden': 'true' }, mmWin);
  const bar = h(
    'div',
    { class: 'bar' },
    h('div', { class: 'bar-top' }, h('div', { class: 'bar-nav' }, ib('‹', t('prev'), () => step(-1)), ib('›', t('next'), () => step(1)), stateEl), h('div', { class: 'bar-ctl' }, zoomBox, toggles, viewTabs)),
    h('div', { class: 'bar-ax' }, axisBox, mm),
  );

  const kitEl = h('div', { class: 'kit' });
  const logEl = h('div', { class: 'log', hidden: true });
  const page = h('article', { class: 'hero' }, head, bar, kitEl, logEl);
  root.replaceChildren(page);

  // ---- the patch at the cursor
  const patchBody = (p, tone = 'all') => {
    const items = (M.byPatch.get(p) ?? []).filter((it) => tone === 'all' || it.e.tone === tone);
    if (!items.length) return '';
    const groups = new Map();
    for (const it of items) {
      if (!groups.has(it.group)) groups.set(it.group, []);
      groups.get(it.group).push(it.e);
    }
    return [...groups].map(([g, evs]) => `<div class="pb-g"><h4>${esc(g)}</h4>${evs.map(lineOf).join('')}</div>`).join('');
  };
  const notesLink = (p) => `<a class="ext" href="${P[p].url}" target="_blank" rel="noopener">${t('notes')} ↗</a>`;
  function drawPatchPanel() {
    const here = patchBody(st.t);
    const lastP = here ? st.t : [...M.byPatch.keys()].filter((p) => p <= st.t).sort((a, b) => b - a)[0];
    if (lastP == null) {
      patchBox.innerHTML = `<p class="pp-none">${esc(t('noChangesYet', heroName(d)))}</p>`;
      return;
    }
    patchBox.innerHTML =
      `<div class="pp-h"><span class="eyebrow">${here ? t('changesIn') : t('lastChange')}</span>` +
      `<button class="lk pp-t" data-goto="${lastP}"><b>${esc(patchLong(I, lastP))}</b><time>${P[lastP].d}</time></button>${notesLink(lastP)}</div>` +
      `<div class="pp-b">${patchBody(lastP)}</div>`;
  }
  patchBox.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-goto]');
    if (b) setT(+b.dataset.goto);
  });

  function drawHp() {
    const read = (fld) => {
      const s = d.hp.find((x) => x.f === fld);
      return s ? parseFloat(partsAt(s.v[0], st.t).map((p) => p.text).join('')) || 0 : 0;
    };
    const parts = [
      ['health', read('health')],
      ['armor', read('armor')],
      ['shield', read('shield') + read('shields')],
    ].filter(([, n]) => n > 0);
    const total = parts.reduce((n, [, v]) => n + v, 0);
    if (!total) return (hpBox.hidden = true);
    const pips = parts.map(([fld, n]) => `<span class="pips pips-${fld}" title="${tField(fld)} ${n}">${'<i></i>'.repeat(Math.max(1, Math.round(n / 25)))}</span>`).join('');
    hpBox.innerHTML = `<span class="hp-pips">${pips}</span><b>${total}</b><span class="hp-l">${parts.map(([fld, n]) => `${n} ${tField(fld)}`).join(' + ')}</span>`;
  }

  // ---- a value at the cursor
  const eventsOf = (r) => (r.track ?? r).events ?? [];
  function valueHTML(row) {
    if (row.type === 'stat' || row.type === 'desc') {
      const v = vL(row.v);
      const html = partsAt(v, st.t)
        .map((p) => (p.num ? `<b${p.past ? ` class="past" title="${t('liveIs')}: ${esc(p.live)}"` : ''}>${esc(p.text)}</b>` : esc(tidy(row.type === 'desc' || lang === 'zh' ? p.text : abbr(p.text)))))
        .join('');
      return `<span class="vt">${html}</span>` + (row.track?.stale ? `<i class="q" title="${esc(t('wikiNewer'))}">i</i>` : '');
    }
    if (row.type === 'num') {
      const valued = row.events.filter((e) => e.from != null);
      if (!valued.length) return '';
      let v = valued[0].from;
      for (const e of valued) if (e.p <= st.t) v = e.to;
      const past = Number(v) !== Number(valued.at(-1).to);
      const u = valued.at(-1).u;
      const unit = tUnit(u);
      return `<span class="vt noted" title="${esc(t('fromNotes'))}"><b${past ? ` class="past" title="${t('liveIs')}: ${esc(valued.at(-1).to)}"` : ''}>${esc(v)}</b>${unit ? esc(TIGHT.has(u) || lang === 'zh' ? unit : ` ${unit}`) : ''}</span>`;
    }
    return '';
  }

  // ---- tracks: segments carry the value a number held, marks sit where it changed
  const start = pctP(d.since) - (0.35 / SPAN) * 100;
  // A number draws its own steps: the line sits higher while the number is larger, and the value is written on it.
  function trackHTML(row) {
    const evs = eventsOf(row);
    if (!evs.length) return '';
    const valued = evs.filter((e) => e.from != null);
    let s = '';
    let yAt = () => null;
    if (valued.length) {
      const labels = [valued[0].from, ...valued.map((e) => e.to)];
      const nums = labels.map(Number);
      const lo = Math.min(...nums);
      const hi = Math.max(...nums);
      const yOf = (i) => (nums.every(Number.isFinite) && hi > lo ? 84 - ((nums[i] - lo) / (hi - lo)) * 34 : 68);
      const xs = [start, ...valued.map((e) => pctP(e.p)), 100];
      const ps = [-1, ...valued.map((e) => e.p), 1e9];
      const u = valued.at(-1).u;
      labels.forEach((label, i) => {
        const y = yOf(i);
        s += `<span class="sg" style="left:${f(xs[i])};width:${f(xs[i + 1] - xs[i])};--y:${y.toFixed(1)}%" data-a="${ps[i]}" data-b="${ps[i + 1]}"><b>${esc(TIGHT.has(u) ? `${label}${u}` : label)}</b></span>`;
        const y0 = i ? yOf(i - 1) : y;
        if (y0 !== y) s += `<i class="st" style="left:${f(xs[i])};top:${Math.min(y0, y).toFixed(1)}%;height:${Math.abs(y - y0).toFixed(1)}%"></i>`;
      });
      yAt = (p) => yOf(valued.filter((e) => e.p <= p).length);
    } else s += `<i class="ln" style="left:${f(start)}"></i>`;
    evs.forEach((e, i) => {
      const hot = P[e.p].k === 'hotfix';
      const y = yAt(e.p);
      s += `<button class="mk${hot ? ' mk-hot' : ''}" type="button" style="left:${f(pctP(e.p))}${y != null ? `;--y:${y.toFixed(1)}%` : ''}" data-i="${i}" data-p="${e.p}" tabindex="-1">${glyph(e, hot ? 12 : 16)}</button>`;
    });
    return s;
  }
  // a collapsed group, or a perk's bar: buffs above the line, nerfs below
  function stripHTML(events, attr = 'i') {
    let s = '';
    events.forEach((m, i) => {
      const hot = P[m.p].k === 'hotfix';
      const gl = m.gl ? 1 : 0;
      const size = hot ? 11 : 13;
      const marks = (m.buff ? glyph({ tone: 'buff', gl }, size) : '') + (m.nerf ? glyph({ tone: 'nerf', gl }, size) : '') + (!m.buff && !m.nerf ? glyph({ tone: m.special ?? 'shift', gl }, size) : '');
      s += `<button class="mk mk-s${hot ? ' mk-hot' : ''}${m.buff && m.nerf ? ' mk-2' : ''}" type="button" style="left:${f(pctP(m.p))}" data-${attr}="${i}" data-p="${m.p}" tabindex="-1">${marks}</button>`;
    });
    return s;
  }
  const tl = (cls, html = '') => h('div', { class: `tl ${cls}` }, h('div', { class: 'tl-in', html }));

  // ---- kit table
  const refs = { rows: new Map(), groups: new Map(), lanes: [] };
  function drawKit() {
    refs.rows.clear();
    refs.groups.clear();
    refs.lanes = [];
    const out = [];
    for (const sec of M.sections) {
      const groups = sec.groups.filter((g) => !st.changed || g.events.length || g.rows.length);
      if (!groups.length && !sec.lanes) continue;
      if (sec.title) out.push(h('h2', { class: 'sec', id: `sec-${sec.id}` }, sec.title));
      if (sec.lanes) out.push(drawLanes(sec.lanes));
      for (const g of groups) out.push(drawGroup(g, sec.id));
    }
    kitEl.replaceChildren(...out);
    drawGuides();
    if (W) placeLabels();
  }

  function drawGroup(g, secId) {
    const shut = st.shut.has(g.id) || ((secId === 'retired' || (secId === 'perks' && g.perk?.end)) && !st.open.has(g.id));
    const counts = g.events.reduce((n, m) => ((n.b += m.buff), (n.n += m.nerf), n), { b: 0, n: 0 });
    const meta = [g.variant ? tVariant(g.variant) : null, g.keyName && (!g.variant || tKey(g.keyName) !== tVariant(g.variant)) ? tKey(g.keyName) : null, g.kind !== 'hero' && !g.perk && !g.isPerk ? tKind(g.kind) : null]
      .filter(Boolean)
      .filter((x, i, all) => all.indexOf(x) === i)
      .join(' · ');
    const tenure = h('span', { class: 'grp-ten' });
    const strip = tl('grp-trk');
    const headRow = h(
      'div',
      { class: 'row grp-h', data: { g: g.id } },
      h(
        'button',
        { class: 'grp-b', type: 'button', 'aria-expanded': String(!shut), onclick: () => toggleGroup(g) },
        g.icon ? h('img', { class: 'ic', src: g.icon, alt: '', width: 36, height: 36, loading: 'lazy' }) : h('span', { class: `ic ic-none ic-${g.kind}` }),
        h('span', { class: 'grp-t' }, h('span', { class: 'grp-n' }, g.title), meta || g.perk ? h('span', { class: 'grp-m' }, meta, tenure) : null),
        counts.b || counts.n ? h('span', { class: 'cnt', html: tally(counts.b, counts.n) }) : null,
        h('i', { class: 'caret', 'aria-hidden': 'true' }),
      ),
      strip,
    );
    const body = h('div', { class: 'grp-body', hidden: shut });
    if (g.desc) body.append(drawRow(g.desc));
    for (const r of g.rows) body.append(...drawRowWithHistory(r));
    let facts = null;
    if (g.facts.length && !st.changed) {
      facts = h('dl', { class: 'facts' }, g.facts.map((r) => h('div', { class: 'fact', data: { id: r.id } }, h('dt', {}, r.label), h('dd', {}))));
      body.append(facts);
    }
    const el = h('section', { class: `grp grp-${g.kind}${g.removed ? ' grp-gone' : ''}${g.perk || g.isPerk ? ' grp-perk' : ''}`, data: { g: g.id }, id: `g-${g.id}` }, headRow, body);
    refs.groups.set(g.id, { g, el, strip: strip.firstChild, tenure, body, shut, facts });
    return el;
  }

  function drawRow(r) {
    const has = eventsOf(r).length > 0;
    const val = h('div', { class: 'val' });
    const trk = tl('trk', trackHTML(r));
    let el;
    if (r.type === 'desc') el = h('div', { class: 'row row-desc', data: { id: r.id } }, h('div', { class: 'desc' }, val), trk);
    else {
      const n = eventsOf(r).length;
      const lab = h(
        'button',
        { class: 'lab', type: 'button', 'aria-expanded': String(st.open.has(r.id)), onclick: () => toggleRow(r), disabled: !has },
        h('span', { class: r.again ? 'ditto' : '' }, r.label),
        has ? h('i', { class: 'lab-n' }, String(n)) : null,
      );
      el = h('div', { class: `row row-ch${r.global ? ' row-gl' : ''}${r.type === 'text' ? ' row-text' : ''}`, data: { id: r.id } }, lab, val, trk);
    }
    refs.rows.set(r.id, { r, el, val, trk: trk.firstChild });
    return el;
  }
  const drawRowWithHistory = (r) => (st.open.has(r.id) ? [drawRow(r), historyEl(r)] : [drawRow(r)]);
  function historyEl(r) {
    const evs = [...eventsOf(r)].reverse();
    return h('div', {
      class: 'hist',
      data: { for: r.id },
      html: evs
        .map(
          (e) =>
            `<div class="hist-e${e.p === st.t ? ' cur' : ''}"><button class="lk hist-p" data-goto="${e.p}"><b>${esc(patchShort(I, e.p))}</b><time>${P[e.p].d}</time></button>` +
            `<div class="hist-b">${e.lines.map(lineOf).join('') || `<div class="evl">${glyph(e)}<div>${esc(withUnit(e.from, e.u))} → ${esc(withUnit(e.to, e.u))}</div></div>`}` +
            `${e.gap ? `<p class="warn">${esc(t('gapNote'))}</p>` : ''}</div>${notesLink(e.p)}</div>`,
        )
        .join(''),
    });
  }
  function toggleRow(r) {
    const ref = refs.rows.get(r.id);
    if (st.open.has(r.id)) {
      st.open.delete(r.id);
      ref.el.nextElementSibling?.matches('.hist') && ref.el.nextElementSibling.remove();
    } else {
      st.open.add(r.id);
      ref.el.after(historyEl(r));
    }
    ref.el.querySelector('.lab').setAttribute('aria-expanded', String(st.open.has(r.id)));
  }
  function toggleGroup(g, force) {
    const ref = refs.groups.get(g.id);
    const shut = force != null ? !force : !ref.shut;
    if (shut === ref.shut) return;
    ref.shut = shut;
    if (shut) (st.open.delete(g.id), st.shut.add(g.id));
    else (st.shut.delete(g.id), st.open.add(g.id));
    ref.body.hidden = shut;
    ref.el.querySelector('.grp-b').setAttribute('aria-expanded', String(!shut));
    paintGroupStrip(ref);
  }
  const paintGroupStrip = (ref) => {
    ref.strip.innerHTML = ref.shut && ref.g.events.length ? `<i class="ln ln-soft" style="left:${f(start)}"></i>${stripHTML(ref.g.events)}` : '';
  };

  // ---- perk lanes: who held which slot, and when
  function drawLanes(lanes) {
    const box = h('div', { class: 'lanes' });
    for (const slot of ['minor', 'major']) {
      lanes[slot].forEach((lane, i) => {
        const val = h('div', { class: 'val lane-v' });
        const li = refs.lanes.length;
        let html = '';
        lane.forEach((b, bi) => {
          const a = pctP(b.from);
          const z = b.to === Infinity ? 100.5 : pctP(b.to);
          const last = b.i === b.perk.segs.length - 1;
          const end = last ? b.perk.end : null;
          const next = !last ? b.perk.segs[b.i + 1] : null;
          const cap = end ? (end.how === 'kit' ? '→' : '×') : next ? (next.slot === 'major' ? '↓' : '↑') : '';
          const g = b.perk.group;
          const mine = g ? g.events.filter((m) => m.p < b.to && (m.p > b.from || (m.p === b.from && b.i > 0 && (m.buff || m.nerf)))) : [];
          b.marks = mine;
          html +=
            `<button class="pbar${b.seg.guess ? ' pbar-guess' : ''}${b.to === Infinity ? ' pbar-live' : ''}" type="button" style="left:${f(a)};width:${f(z - a)}" data-bar="${li}:${bi}" data-from="${b.from}" data-to="${b.to === Infinity ? 1e9 : b.to}">` +
            `<span class="pbar-n">${esc(L(b.perk))}</span>${cap ? `<i class="pbar-cap">${cap}</i>` : ''}</button>` +
            stripHTML(mine, 'pe').replace(/data-pe="(\d+)"/g, (_, k) => `data-pe="${li}:${bi}:${k}"`);
        });
        const trk = tl('trk lane-t', html);
        box.append(h('div', { class: `row lane lane-${slot}${i === 0 ? ' lane-first' : ''}` }, h('div', { class: 'lab lane-l' }, i === 0 ? tKind(slot) : ''), val, trk));
        refs.lanes.push({ lane, slot, val, trk: trk.firstChild });
      });
    }
    return box;
  }
  const barOf = (id) => {
    const [li, bi] = id.split(':').map(Number);
    return refs.lanes[li].lane[bi];
  };
  function barTip(b) {
    const g = b.perk.group;
    const until = b.to === Infinity ? t('now') : `${patchShort(I, b.to)} · ${P[b.to].d}`;
    const last = b.i === b.perk.segs.length - 1;
    const fate = last && b.perk.end ? (b.perk.end.how === 'kit' ? t('toKit') : t('removed')) : !last ? t('movedTo', t(b.perk.segs[b.i + 1].slot)) : '';
    const desc = g?.desc ? partsAt(vL(g.desc.v), Math.min(st.t, b.to === Infinity ? LIVE : b.to - 1)).map((p) => p.text).join('') : '';
    return (
      `<div class="tip-h"><b>${esc(L(b.perk))}</b><time>${tKind(b.seg.slot)}</time></div>` +
      (b.perk.was ? `<p class="tip-s">${t('formerly')} ${esc(L(b.perk, 'was', 'wasZh'))}</p>` : '') +
      (desc ? `<p class="tip-d">${esc(desc)}</p>` : '') +
      `<p class="tip-s">${esc(patchShort(I, b.from))} · ${P[b.from].d} → ${esc(until)}${fate ? ` · ${fate}` : ''}</p>` +
      (b.seg.guess ? `<p class="warn">${esc(t('startGuess'))}</p>` : '') +
      (last && b.perk.end?.guess ? `<p class="warn">${esc(t('endGuess'))}</p>` : '')
    );
  }

  // ---- axis: seasons, turning points, and the hero's own record (buffs up, nerfs down)
  function seasonMarks(withLabels) {
    let s = '';
    for (const tick of I.ticks) {
      if (P[tick.p].x < X0) continue;
      const x = pctP(tick.p);
      const S = I.seasons[tick.s];
      const epoch = I.epochs.find((e) => e.p === tick.p);
      if (tick.h !== 0) {
        // the mid-season patch is named once the window is close enough to have room for it
        if (withLabels) s += `<i class="ax-m" style="left:${f(x)}"></i><span class="ax-n ax-mid" style="left:${f(x)}">${esc(t('halfMid'))}<small>${P[tick.p].d}</small></span>`;
        continue;
      }
      const level = S.n === 1 || S.n % 4 === 1 ? 1 : S.n % 2 === 1 ? 2 : 3;
      s += `<i class="ax-t${epoch ? ' ax-e' : ''}" style="left:${f(x)}"></i>`;
      if (withLabels) {
        s += `<span class="ax-n lv${level}" style="left:${f(x)}">${S.n === 1 && S.era === '2026' ? '<em>2026</em>' : ''}S${S.n}<small>${P[tick.p].d}</small></span>`;
        if (epoch) s += `<span class="ax-ep" style="left:${f(x)}">${esc(t('epochShort', I.epochs.indexOf(epoch)))}</span>`;
      }
    }
    return s;
  }
  const curEl = h('i', { class: 'cur' });
  function drawAxis() {
    let s = seasonMarks(true);
    if (d.since > 0) s += `<span class="ax-pre" style="width:${f(start)}"><em>${esc(t('notYet'))}</em></span>`;
    const top = Math.max(1, ...entry.m.map((m) => Math.max(m[1], m[2])));
    const unit = 100 / Math.min(6, top);
    for (const [p, b, n, o, mass] of entry.m) {
      const hot = P[p].k === 'hotfix';
      const allMass = mass && !(b + n + o);
      const bars = (b ? `<i class="sg-b" style="height:${Math.min(100, b * unit).toFixed(0)}%"></i>` : '<i></i>') + (n ? `<i class="sg-n" style="height:${Math.min(100, n * unit).toFixed(0)}%"></i>` : '<i></i>');
      s += `<span class="ax-b${hot ? ' ax-hot' : ''}${allMass ? ' ax-g' : ''}${!b && !n ? ' ax-o' : ''}" style="left:${f(pctP(p))}">${bars}</span>`;
    }
    axisIn.innerHTML = s;
    axisIn.append(curEl);
    // the whole life in miniature, with the window on it
    mm.querySelectorAll('.mm-b').forEach((n) => n.remove());
    let m = '';
    for (const [p, b, n] of entry.m) if (b || n) m += `<i class="mm-b ${b >= n ? 'mm-up' : 'mm-dn'}" style="left:${f(pctP(p))}"></i>`;
    mm.insertAdjacentHTML('afterbegin', m);
  }
  // The season lines and the cursor are drawn inside each track, never across a row of words: one background of
  // hairlines, shared by every track through a variable.
  function drawGuides() {
    const lines = [];
    for (const tick of I.ticks) {
      if (tick.h !== 0 || P[tick.p].x < X0) continue;
      const c = I.epochs.some((e) => e.p === tick.p) ? '#f99e1a5c' : '#ffffff12';
      lines.push(`linear-gradient(${c}, ${c}) ${f(pctP(tick.p))} 0 / 1px 100% no-repeat`);
    }
    kitEl.style.setProperty('--guides', lines.join(', ') || 'none');
  }

  // ---- log
  function drawLog() {
    const ps = [...M.byPatch.keys()].sort((a, b) => b - a);
    const tones = ['all', 'buff', 'nerf'];
    const filter = h('div', { class: 'seg log-f', role: 'group' }, tones.map((tone) => h('button', { type: 'button', 'aria-pressed': String(st.tone === tone), onclick: () => ((st.tone = tone), drawLog()) }, tone === 'all' ? t('filterAll') : t(tone))));
    const body = ps
      .map((p) => {
        const html = patchBody(p, st.tone);
        if (!html) return '';
        return (
          `<section class="lp${p === st.t ? ' cur' : ''}${P[p].k === 'hotfix' ? ' lp-hot' : ''}" data-p="${p}">` +
          `<header><button class="lk lp-t" data-goto="${p}"><b>${esc(patchLong(I, p))}</b><time>${P[p].d}</time></button>${notesLink(p)}</header>` +
          `<div class="pp-b">${html}</div></section>`
        );
      })
      .join('');
    logEl.replaceChildren(filter, h('div', { class: 'log-l', html: body || `<p class="pp-none">${t('noHistory')}</p>` }));
  }
  logEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-goto]');
    if (b) setT(+b.dataset.goto);
  });

  // ---- the window on the axis
  let W = 0;
  function applyView(animate = true) {
    const span = st.vb - st.va;
    page.classList.toggle('no-anim', !animate);
    page.style.setProperty('--zw', `${((SPAN / span) * 100).toFixed(3)}%`);
    page.style.setProperty('--zx', `${(-((st.va - X0) / SPAN) * 100).toFixed(4)}%`);
    mmWin.style.left = f(((st.va - X0) / SPAN) * 100);
    mmWin.style.width = f((span / SPAN) * 100);
    mm.classList.toggle('mm-full', span >= SPAN - 0.01);
    const perSeason = (W * 2) / span;
    page.dataset.dens = perSeason >= 44 ? '1' : perSeason >= 22 ? '2' : '3';
    page.dataset.near = perSeason >= 220 ? '2' : perSeason >= 96 ? '1' : '0';
    for (const node of zoomBox.querySelectorAll('[data-z]')) node.setAttribute('aria-pressed', String(node.dataset.z === st.zoom));
    placeLabels();
  }
  // A value that began before the window keeps its label at the window's edge; so does the name on a perk's bar.
  function placeLabels() {
    const inner = W * (SPAN / (st.vb - st.va));
    const edge = ((st.va - X0) / SPAN) * inner;
    for (const node of kitEl.querySelectorAll('.sg, .pbar')) {
      const off = edge - (parseFloat(node.style.left) / 100) * inner;
      const room = (parseFloat(node.style.width) / 100) * inner - off;
      const label = node.firstElementChild;
      const shift = off > 0 && room > 56 ? off : 0;
      if (node.classList.contains('pbar')) node.style.paddingLeft = shift ? `${shift + 9}px` : '';
      else if (label) label.style.left = shift ? `${shift + 10}px` : '';
    }
  }
  function setView(a, b, { id = 'free', animate = true } = {}) {
    let span = Math.min(SPAN, Math.max(3, b - a));
    a = Math.max(X0, Math.min(X1 - span, a));
    st.va = a;
    st.vb = a + span;
    st.zoom = span >= SPAN - 0.01 ? 'all' : id;
    applyView(animate);
    syncURL();
  }
  const zoomBy = (factor, around = (st.va + st.vb) / 2) => {
    const span = (st.vb - st.va) * factor;
    const k = (around - st.va) / (st.vb - st.va);
    setView(around - span * k, around - span * k + span);
  };
  const reveal = (p) => {
    const x = P[p].x;
    const span = st.vb - st.va;
    if (x < st.va + span * 0.04) setView(x - span * 0.2, x - span * 0.2 + span, { id: st.zoom });
    else if (x > st.vb - span * 0.04) setView(x - span * 0.8, x - span * 0.8 + span, { id: st.zoom });
  };

  // ---- painting on change
  function paintState() {
    const live = st.t === LIVE;
    stateEl.innerHTML =
      `<span class="st-k${live ? ' st-live' : ''}">${live ? t('live') : t('asOf')}</span>` +
      `<b>${esc(seasonShort(I, P[st.t].s))}</b><span class="st-kind">${esc(kindName(P[st.t].k))}</span><time>${P[st.t].d}</time>` +
      (live ? '' : `<button class="chip chip-live" type="button" data-live>${t('toLive')} →</button>`);
    page.style.setProperty('--cx', f(pctP(st.t)));
    page.classList.toggle('is-past', !live);
    axisBox.setAttribute('aria-valuetext', `${patchShort(I, st.t)} ${P[st.t].d}`);
  }
  stateEl.addEventListener('click', (ev) => ev.target.closest('[data-live]') && setT(LIVE));

  function paintValues() {
    for (const { r, val, el } of refs.rows.values()) {
      val.innerHTML = valueHTML(r);
      el.classList.toggle('row-now', eventsOf(r).some((e) => e.p === st.t));
    }
    for (const ref of refs.groups.values()) {
      if (ref.facts) for (const node of ref.facts.children) node.lastChild.innerHTML = valueHTML(M.rowIndex.get(node.dataset.id).r);
      const perk = ref.g.perk;
      if (!perk) continue;
      const seg = perk.segs.find((s) => s.from <= st.t && st.t < (s.to ?? Infinity));
      ref.el.classList.toggle('grp-off', !seg);
      const first = perk.segs[0];
      const lastSeg = perk.segs.at(-1);
      const until = lastSeg.to == null ? t('now') : seasonShort(I, P[lastSeg.to].s);
      ref.tenure.textContent = `${tKind((seg ?? lastSeg).slot)} · ${seasonShort(I, P[first.from].s)} → ${until}`;
    }
    for (const node of kitEl.querySelectorAll('.sg')) node.classList.toggle('on', +node.dataset.a <= st.t && st.t < +node.dataset.b);
    for (const node of kitEl.querySelectorAll('.mk')) node.classList.toggle('at', +node.dataset.p === st.t);
    for (const ln of refs.lanes) {
      const b = ln.lane.find((x) => x.from <= st.t && st.t < x.to);
      const icon = b?.perk.group?.icon;
      ln.val.innerHTML = b ? `${icon ? `<img class="ic ic-s" src="${icon}" alt="" width="26" height="26" loading="lazy">` : ''}<span>${esc(L(b.perk))}</span>` : '<span class="dim">—</span>';
      for (const node of ln.trk.querySelectorAll('.pbar')) node.classList.toggle('on', +node.dataset.from <= st.t && st.t < +node.dataset.to);
    }
    for (const node of kitEl.querySelectorAll('.hist-e')) node.classList.toggle('cur', +node.querySelector('[data-goto]').dataset.goto === st.t);
  }
  function paintControls() {
    viewTabs.replaceChildren(...['kit', 'log'].map((v) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(st.view === v), onclick: () => setPane(v) }, t(v === 'kit' ? 'table' : 'log'))));
    toggles.replaceChildren(
      chip(t('changedOnly'), () => ((st.changed = !st.changed), syncURL(), paintControls(), drawKit(), paintAll()), st.changed),
      chip(t('hotfixes'), () => ((st.hf = !st.hf), syncURL(), paintControls(), page.classList.toggle('no-hf', !st.hf)), st.hf),
    );
    zoomBox.replaceChildren(
      ...zooms.map((z) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(st.zoom === z.id), data: { z: z.id }, onclick: () => setView(z.a, z.b, { id: z.id }) }, z.label)),
      ib('−', t('zoomOut'), () => zoomBy(1.6), 'ib-s'),
      ib('+', t('zoomIn'), () => zoomBy(1 / 1.6, P[st.t].x), 'ib-s'),
    );
  }
  function paintAll() {
    for (const ref of refs.groups.values()) paintGroupStrip(ref);
    paintState();
    paintValues();
  }
  function setPane(v) {
    hideTip();
    st.view = v;
    kitEl.hidden = v !== 'kit';
    logEl.hidden = v !== 'log';
    page.classList.toggle('view-log', v === 'log');
    if (v === 'log') drawLog();
    syncURL();
    paintControls();
  }
  function setT(p, { quiet = false } = {}) {
    p = Math.max(d.since, Math.min(LIVE, p));
    if (p === st.t && !quiet) return;
    st.t = p;
    paintState();
    drawHp();
    drawPatchPanel();
    paintValues();
    reveal(p);
    if (st.view === 'log') for (const node of logEl.querySelectorAll('.lp')) node.classList.toggle('cur', +node.dataset.p === p);
    syncURL();
  }
  function step(dir) {
    const list = steps();
    const i = list.indexOf(st.t);
    const next = list[Math.max(0, Math.min(list.length - 1, i + dir))];
    if (next != null) setT(next);
  }

  // ---- interaction
  const xAt = (clientX, box) => {
    const r = box.getBoundingClientRect();
    return st.va + ((clientX - r.left) / r.width) * (st.vb - st.va);
  };
  const nearest = (clientX, box) => {
    const x = xAt(clientX, box);
    let best = st.t;
    let bestD = Infinity;
    for (const p of steps()) {
      const dist = Math.abs(P[p].x - x);
      if (dist < bestD) (bestD = dist), (best = p);
    }
    return best;
  };
  let dragging = false;
  axisBox.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    dragging = true;
    axisBox.setPointerCapture(ev.pointerId);
    setT(nearest(ev.clientX, axisBox));
  });
  axisBox.addEventListener('pointermove', (ev) => {
    if (dragging) return setT(nearest(ev.clientX, axisBox));
    if (ev.pointerType === 'touch') return;
    const p = nearest(ev.clientX, axisBox);
    const m = entry.m.find((x) => x[0] === p);
    const epoch = I.epochs.find((e) => e.p === p);
    showTip(patchHead(I, p) + (m ? `<p class="tip-s">${tally(m[1], m[2], m[3])}</p>` : `<p class="tip-s dim">${t('nothing')}</p>`) + (epoch ? `<p class="tip-s">${esc(L(epoch, 'en', 'zh'))}</p>` : ''), ev.clientX, ev.clientY);
  });
  const endDrag = () => (dragging = false);
  axisBox.addEventListener('pointerup', endDrag);
  axisBox.addEventListener('pointercancel', endDrag);
  axisBox.addEventListener('pointerleave', hideTip);
  // pinch or ctrl+wheel zooms about the pointer; a sideways wheel pans; a plain wheel still scrolls the page
  const onWheel = (ev) => {
    if (ev.ctrlKey || ev.metaKey) {
      ev.preventDefault();
      const around = xAt(ev.clientX, axisBox);
      const span = (st.vb - st.va) * Math.exp(ev.deltaY * 0.01);
      const k = (around - st.va) / (st.vb - st.va);
      setView(around - span * k, around - span * k + span, { animate: false });
    } else if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) || ev.shiftKey) {
      ev.preventDefault();
      const dx = ((Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY) / Math.max(1, W)) * (st.vb - st.va);
      setView(st.va + dx, st.vb + dx, { animate: false });
    }
  };
  bar.addEventListener('wheel', onWheel, { passive: false });
  kitEl.addEventListener('wheel', (ev) => (ev.ctrlKey || ev.metaKey) && ev.target.closest('.tl') && onWheel(ev), { passive: false });
  // the miniature: drag the window, or click to move it there
  let mmDrag = null;
  mm.addEventListener('pointerdown', (ev) => {
    const r = mm.getBoundingClientRect();
    const x = X0 + ((ev.clientX - r.left) / r.width) * SPAN;
    const span = st.vb - st.va;
    if (x < st.va || x > st.vb) setView(x - span / 2, x + span / 2, { id: 'free' });
    mmDrag = { x: ev.clientX, a: st.va, w: r.width };
    mm.setPointerCapture(ev.pointerId);
  });
  mm.addEventListener('pointermove', (ev) => {
    if (!mmDrag) return;
    const dx = ((ev.clientX - mmDrag.x) / mmDrag.w) * SPAN;
    const span = st.vb - st.va;
    setView(mmDrag.a + dx, mmDrag.a + dx + span, { animate: false });
  });
  const mmEnd = () => (mmDrag = null);
  mm.addEventListener('pointerup', mmEnd);
  mm.addEventListener('pointercancel', mmEnd);

  const onKey = (ev) => {
    if (ev.target.closest?.('input, textarea, select') || ev.metaKey || ev.ctrlKey || ev.altKey || document.documentElement.classList.contains('sr-open')) return;
    if (ev.key === 'ArrowLeft') step(-1);
    else if (ev.key === 'ArrowRight') step(1);
    else if (ev.key === 'End') setT(LIVE);
    else if (ev.key === 'Home') setT(d.since);
    else if (ev.key === '+' || ev.key === '=') zoomBy(1 / 1.6, P[st.t].x);
    else if (ev.key === '-') zoomBy(1.6);
    else return;
    ev.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  const tipFor = (target) => {
    const mk = target.closest?.('.mk');
    if (mk) {
      if (mk.dataset.pe) {
        const [li, bi, k] = mk.dataset.pe.split(':').map(Number);
        const m = refs.lanes[li].lane[bi].marks[k];
        return { p: m.p, html: patchHead(I, m.p) + m.lines.map(lineOf).join('') };
      }
      const grp = mk.closest('.grp-h');
      if (grp) {
        const m = refs.groups.get(grp.dataset.g).g.events[+mk.dataset.i];
        return { p: m.p, html: patchHead(I, m.p) + m.lines.map(lineOf).join('') };
      }
      const row = M.rowIndex.get(mk.closest('.row').dataset.id).r;
      const e = eventsOf(row)[+mk.dataset.i];
      return {
        p: e.p,
        html:
          patchHead(I, e.p) +
          (e.from != null ? `<p class="tip-v">${glyph(e)}<span>${esc(withUnit(e.from, e.u))}</span><i>→</i><b>${esc(withUnit(e.to, e.u))}</b></p>` : '') +
          e.lines.slice(0, 12).map(lineOf).join('') +
          (e.lines.length > 12 ? `<p class="tip-s dim">+${e.lines.length - 12}</p>` : '') +
          (e.gl ? `<p class="tip-s tip-gl">${esc(t('global'))}</p>` : '') +
          (e.gap ? `<p class="warn">${esc(t('gapNote'))}</p>` : ''),
      };
    }
    const pbar = target.closest?.('.pbar');
    if (pbar) return { html: barTip(barOf(pbar.dataset.bar)) };
    return null;
  };
  kitEl.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch') return;
    const tip = tipFor(ev.target);
    tip ? showTip(tip.html, ev.clientX, ev.clientY) : hideTip();
  });
  kitEl.addEventListener('pointerleave', hideTip);
  kitEl.addEventListener('click', (ev) => {
    const goto = ev.target.closest('[data-goto]');
    if (goto) return setT(+goto.dataset.goto);
    const tip = tipFor(ev.target);
    if (tip?.p != null) {
      setT(tip.p);
      if (!matchMedia('(hover: hover)').matches) showTip(tip.html, ev.clientX, ev.clientY);
      return;
    }
    const pbar = ev.target.closest('.pbar');
    if (pbar) {
      const b = barOf(pbar.dataset.bar);
      if (b.perk.group) focus(`g:${b.perk.group.id}`);
      return;
    }
    const trk = ev.target.closest('.tl');
    if (trk && !ev.target.closest('.grp-b')) setT(nearest(ev.clientX, trk));
    else hideTip();
  });

  /** Bring a group or a row into view and point at it (a search result, a perk's bar). */
  function focus(target, instant = false) {
    let el = null;
    if (target.startsWith('g:')) {
      const ref = refs.groups.get(target.slice(2));
      if (!ref) return;
      toggleGroup(ref.g, true);
      el = ref.el;
    } else {
      const hit = M.rowIndex.get(target);
      if (!hit) return;
      const ref = refs.groups.get(hit.g.id);
      if (ref) toggleGroup(ref.g, true);
      el = refs.rows.get(target)?.el ?? ref?.facts?.querySelector(`[data-id="${CSS.escape(target)}"]`) ?? ref?.el;
    }
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2400);
  }

  // ---- first paint
  page.classList.toggle('no-hf', !st.hf);
  paintControls();
  drawAxis();
  drawKit();
  W = axisBox.clientWidth;
  applyView(false);
  paintAll();
  drawHp();
  drawPatchPanel();
  setPane(st.view);
  const ro = new ResizeObserver(() => {
    const w = axisBox.clientWidth;
    if (w && w !== W) {
      W = w;
      applyView(false);
    }
  });
  ro.observe(axisBox);
  if (wanted) {
    setPane('kit');
    focus(wanted, true); // the page opens on the row that was asked for
  }
  requestAnimationFrame(() => page.classList.remove('no-anim'));

  return () => {
    document.removeEventListener('keydown', onKey);
    ro.disconnect();
    hideTip();
  };
}
