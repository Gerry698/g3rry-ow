// The hero page: one time axis for everything.
//
// Every number of the kit is a row: [label] [its value at the cursor] [a track: the values it has held, with a mark
// at each change]. The cursor on the season axis crosses all tracks, so the column of values is the hero as they
// were at that patch. Perks ride the same axis as bars in their slots.
import {
  h, esc, getJSON, lang, t, tField, tKind, tKey, heroName, seasonShort, seasonLong, kindName, patchShort, markSvg, glyph,
  showTip, hideTip, eventLine, patchHead, portrait,
} from './lib.js';
import { partsAt, key } from './snap.js';

const ROW_H = 28;
const KIND_ORDER = { weapon: 0, ability: 1, ultimate: 2, passive: 3 };
const abbr = (s) =>
  s
    .replace(/\s*meters? per second/gi, ' m/s')
    .replace(/\s*per second/gi, '/s')
    .replace(/\bseconds?\b\.?/gi, 's')
    .replace(/\bsec\b\.?/gi, 's')
    .replace(/\bmeters?\b/gi, 'm');
const num = (s) => String(s ?? '').split(/\s/)[0];
const TIGHT = new Set(['%', '×', '°']);
const withUnit = (v, u) => (!u ? v : TIGHT.has(u) ? `${v}${u}` : `${v} ${u}`);
const shortUnit = (u) => (TIGHT.has(u) ? u : '');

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
      if (e.tone === 'new' || (e.tone === 'removed' && ev.tone !== 'new')) ev.tone = e.tone;
      if (e.from != null && ev.from == null) {
        ev.from = num(e.from);
        ev.to = num(e.to);
        ev.u = e.u ?? '';
        if (ev.tone !== 'new' && ev.tone !== 'removed') ev.tone = e.tone;
      }
    }
    const events = [...byP.values()].sort((a, b) => a.p - b.p);
    return { id: r.id, type: r.text ? 'text' : 'num', label: r.text ? t('changes') : r.a, events, noted: true };
  };

  const mk = (id, title, kind, extra = {}) => ({ id, title, kind, rows: [], ...extra });
  const hero = mk('hero', t('general'), 'hero');
  for (const s of d.hp) s.v.forEach((v, i) => hero.rows.push({ id: `hp:${s.f}:${i}`, type: 'stat', label: tField(s.f), v, track: valueTrack(v) }));

  const icons = new Set(I.img?.ability?.[d.slug] ?? []);
  const iconOf = (name) => {
    const k = key(name.split(/\s[-–—]\s|\s*\(/)[0]);
    return icons.has(k) ? `/img/ability/${d.slug}/${k}.webp` : null;
  };
  const byAb = new Map();
  for (const a of d.abilities) {
    const g = mk(`a${a.id}`, a.name, a.kind, { a, variant: a.variant, keyName: a.key, removed: !!a.removed, icon: iconOf(a.name) });
    if (a.desc) g.desc = { id: `a${a.id}:desc`, type: 'desc', v: a.desc, track: valueTrack(a.desc) };
    for (const s of a.stats) {
      s.v.forEach((v, i) => g.rows.push({ id: `a${a.id}:${s.f}:${i}`, type: 'stat', label: tField(s.f), again: i > 0, v, track: valueTrack(v) }));
    }
    byAb.set(a.id, g);
  }
  const loose = new Map();
  for (const r of d.rows) {
    if (linked.has(r.id)) continue;
    let g;
    if (r.ab != null && byAb.has(r.ab)) g = byAb.get(r.ab);
    else if (r.g) {
      const k = key(r.g);
      if (!loose.has(k)) loose.set(k, mk(`x${k}`, r.g, r.perk ? 'minor' : 'ability', { loose: true, isPerk: !!r.perk, icon: iconOf(r.g) }));
      g = loose.get(k);
    } else g = hero;
    g.rows.push(noteRow(r));
  }
  // changes that are not this hero's alone: all heroes, the role, the sub-role
  {
    const scopes = new Set(['all', `role:${d.role}`, `subrole:${(d.subrole ?? '').toLowerCase()}`]);
    const byP = new Map();
    for (const g of I.globals) {
      if (!scopes.has(g.scope) || g.p < d.since) continue;
      const named = /\b(tank|damage|support)\b/i.exec(g.g)?.[1].toLowerCase();
      if (g.scope === 'all' && named && named !== d.role) continue;
      if (!byP.has(g.p)) byP.set(g.p, { p: g.p, tone: g.tone, gl: 1, lines: [] });
      const ev = byP.get(g.p);
      ev.lines.push({ ...g, gl: 1, t: `${g.g}: ${g.t}` });
      if (ev.tone !== g.tone) ev.tone = 'shift';
    }
    if (byP.size) hero.rows.push({ id: 'global', type: 'text', label: t('globalRow'), events: [...byP.values()].sort((a, b) => a.p - b.p), noted: true, global: true });
  }
  for (const g of [hero, ...byAb.values(), ...loose.values()]) {
    g.rows.sort((a, b) => (a.type === 'text') - (b.type === 'text'));
    g.events = mergeEvents([...(g.desc?.track?.events ?? []), ...g.rows.flatMap((r) => (r.track ?? r).events ?? [])]);
  }

  const perkByAb = new Map(d.perks.filter((p) => p.ab != null).map((p) => [p.ab, p]));
  const perkByName = new Map(d.perks.map((p) => [key(p.name), p]));
  const kit = [];
  const perkGroups = [];
  const retired = [];
  for (const g of byAb.values()) {
    if (g.kind === 'minor' || g.kind === 'major') {
      g.perk = perkByAb.get(g.a.id) ?? perkByName.get(key(g.title)) ?? null;
      if (g.perk || g.events.length) perkGroups.push(g);
    } else if (g.removed) {
      if (g.events.length) retired.push(g);
    } else kit.push(g);
  }
  for (const g of loose.values()) {
    if (g.isPerk) {
      g.perk = perkByName.get(key(g.title)) ?? null;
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
    const L = lanes[bar.seg.slot];
    let lane = L.find((ln) => ln.at(-1).to <= bar.from);
    if (!lane) L.push((lane = []));
    lane.push(bar);
  }
  for (const slot of ['minor', 'major']) while (lanes[slot].length < 2) lanes[slot].push([]);

  // every line, by patch: the patch panel and the log read from here
  const byPatch = new Map();
  const push = (p, group, e, perk) => {
    if (!byPatch.has(p)) byPatch.set(p, []);
    byPatch.get(p).push({ group, e, perk });
  };
  for (const r of d.rows) for (const e of r.ev) push(e.p, r.g ?? t('general'), e, !!r.perk);
  for (const r of hero.rows) if (r.global) for (const ev of r.events) for (const e of ev.lines) push(ev.p, t('globalRow'), { ...e, t: e.t }, false);

  const sections = [
    { id: 'kit', groups: [hero, ...kit] },
    { id: 'perks', title: t('perks'), groups: perkGroups, lanes: bars.length ? lanes : null },
    { id: 'retired', title: t('retired'), groups: retired },
  ].filter((s) => s.groups.length || s.lanes);
  const rowIndex = new Map();
  for (const s of sections) for (const g of s.groups) for (const r of [...(g.desc ? [g.desc] : []), ...g.rows]) rowIndex.set(r.id, r);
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

// ---- page -----------------------------------------------------------------------------------------------------------
export async function renderHero(root, I, slug) {
  const entry = I.heroes.find((x) => x.slug === slug);
  const d = await getJSON(`/heroes/${slug}.json`);
  const P = I.patches;
  const LIVE = P.length - 1;
  const M = buildModel(d, I);
  const q = new URLSearchParams(location.search);
  const asked = P.findIndex((p) => p.id === q.get('t'));
  const st = {
    t: asked >= d.since ? asked : LIVE,
    hf: q.get('hf') !== '0',
    view: q.get('view') === 'log' ? 'log' : 'kit',
    changed: q.get('changed') === '1',
    zoom: q.get('z') ?? 'life',
    open: new Set(),
    shut: new Set(),
  };
  const perkEra = I.epochs[2].p;
  const era2026 = I.epochs[3].p;
  const zooms = [
    { id: 'life', label: t('all'), from: d.since },
    { id: 'perks', label: t('perksEra'), from: perkEra },
    { id: '2026', label: '2026', from: era2026 },
  ].filter((z, i) => i === 0 || z.from > d.since);
  if (!zooms.some((z) => z.id === st.zoom)) st.zoom = 'life';

  const syncURL = () => {
    const u = new URLSearchParams();
    if (st.t !== LIVE) u.set('t', P[st.t].id);
    if (!st.hf) u.set('hf', '0');
    if (st.view === 'log') u.set('view', 'log');
    if (st.changed) u.set('changed', '1');
    if (st.zoom !== 'life') u.set('z', st.zoom);
    const qs = u.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
  };

  // ---- geometry: patch -> pixel on the shared axis
  const V = { W: 0, x0: 0, x1: P[LIVE].x };
  const px = (x) => ((x - (V.x0 - 0.6)) / (V.x1 - V.x0 + 2.7)) * V.W;
  const pxP = (p) => px(P[p].x);
  const steps = () => P.map((_, i) => i).filter((i) => i >= d.since && (st.hf || P[i].k !== 'hotfix' || i === st.t));

  // ---- header
  const hpBox = h('div', { class: 'hp' });
  const patchBox = h('div', { class: 'hh-patch' });
  const head = h(
    'header',
    { class: 'hh' },
    h('div', { class: 'hh-pt' }, portrait(I, d)),
    h(
      'div',
      { class: 'hh-id' },
      h('p', { class: 'eyebrow' }, `${t(d.role)}${d.subrole ? ` · ${d.subrole}` : ''}`),
      h('h1', {}, d.name, lang === 'zh' && d.zh ? h('span', { class: 'h1-zh' }, d.zh) : null),
      hpBox,
      h(
        'p',
        { class: 'hh-sum' },
        h('span', { html: `${glyph({ tone: 'buff' })}<b>${entry.buff}</b> ${t('buffs')}` }),
        h('span', { html: `${glyph({ tone: 'nerf' })}<b>${entry.nerf}</b> ${t('nerfs')}` }),
        h('span', { class: 'dim' }, `${entry.n} ${t('lines')} · ${t('since')} ${P[d.since].d}`),
      ),
    ),
    patchBox,
  );

  // ---- sticky bar: state, controls, axis
  const stateEl = h('div', { class: 'state' });
  const btn = (label, title, on, cls = '') => h('button', { class: `ib ${cls}`, type: 'button', title, 'aria-label': title, onclick: on }, label);
  const chip = (label, on, pressed) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(pressed), onclick: on }, label);
  const viewTabs = h('div', { class: 'seg', role: 'tablist' });
  const toggles = h('div', { class: 'toggles' });
  const axis = h('div', { class: 'axis' });
  const axisCursor = h('div', { class: 'axis-cur', 'aria-hidden': 'true' });
  const axisBox = h('div', { class: 'bar-axis', tabindex: '0', role: 'slider', 'aria-label': t('asOf') }, axis, axisCursor);
  const zoomBox = h('div', { class: 'zooms' });
  const bar = h(
    'div',
    { class: 'bar' },
    h('div', { class: 'bar-l' }, h('div', { class: 'bar-r1' }, btn('‹', t('prev'), () => step(-1)), btn('›', t('next'), () => step(1)), stateEl), h('div', { class: 'bar-r2' }, viewTabs, toggles)),
    h('div', { class: 'bar-ax' }, axisBox, zoomBox),
  );

  const kitEl = h('div', { class: 'kit' });
  const logEl = h('div', { class: 'log', hidden: true });
  const page = h('article', { class: 'hero' }, head, bar, kitEl, logEl);
  root.replaceChildren(page);

  // ---- patch panel and log share one renderer
  const patchBody = (p) => {
    const items = M.byPatch.get(p) ?? [];
    if (!items.length) return '';
    const groups = new Map();
    for (const it of items) {
      if (!groups.has(it.group)) groups.set(it.group, []);
      groups.get(it.group).push(it.e);
    }
    return [...groups].map(([g, evs]) => `<div class="pb-g"><h4>${esc(g)}</h4>${evs.map((e) => eventLine(e)).join('')}</div>`).join('');
  };
  const notesLink = (p) => `<a class="ext" href="${P[p].url}" target="_blank" rel="noopener">${t('notes')} ↗</a>`;

  function drawPatchPanel() {
    const body = patchBody(st.t);
    const lastP = [...M.byPatch.keys()].filter((p) => p <= st.t).sort((a, b) => b - a)[0];
    patchBox.innerHTML =
      `<div class="pp-h"><span class="eyebrow">${t('changesIn')}</span><b>${esc(patchShort(I, st.t))}</b><time>${P[st.t].d}</time>${notesLink(st.t)}</div>` +
      (body
        ? `<div class="pp-b">${body}</div>`
        : `<p class="pp-none">${esc(t('noChanges', heroName(d)))}${lastP != null ? ` <button class="lk" data-goto="${lastP}">${t('lastChanged')}: ${esc(patchShort(I, lastP))} · ${P[lastP].d}</button>` : ''}</p>`);
  }
  patchBox.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-goto]');
    if (b) setT(+b.dataset.goto);
  });

  function drawHp() {
    const read = (f) => {
      const s = d.hp.find((x) => x.f === f);
      return s ? parseFloat(partsAt(s.v[0], st.t).map((p) => p.text).join('')) || 0 : 0;
    };
    const parts = [
      ['health', read('health')],
      ['armor', read('armor')],
      ['shield', read('shield') + read('shields')],
    ].filter(([, n]) => n > 0);
    const total = parts.reduce((n, [, v]) => n + v, 0);
    if (!total) return (hpBox.hidden = true);
    const pips = parts.map(([f, n]) => `<span class="pips pips-${f}" title="${tField(f)} ${n}">${'<i></i>'.repeat(Math.max(1, Math.round(n / 25)))}</span>`).join('');
    hpBox.innerHTML = `${pips}<b>${total}</b><span class="hp-l">${parts.map(([f, n]) => `${n} ${tField(f)}`).join(' + ')}</span>`;
  }

  // ---- values at the cursor
  function valueHTML(row) {
    const at = (row.track ?? row).events?.find((e) => e.p === st.t);
    const mark = at ? glyph(at) : '';
    if (row.type === 'stat' || row.type === 'desc') {
      const html = partsAt(row.v, st.t)
        .map((p) => (p.num ? `<b${p.past ? ` class="past" title="${t('liveIs')}: ${esc(p.live)}"` : ''}>${esc(p.text)}</b>` : esc(row.type === 'desc' ? p.text : abbr(p.text))))
        .join('');
      return mark + `<span class="vt">${html}</span>` + (row.track?.stale ? `<i class="q" title="${esc(t('wikiNewer'))}">i</i>` : '');
    }
    if (row.type === 'num') {
      const valued = row.events.filter((e) => e.from != null);
      if (!valued.length) return mark;
      let v = valued[0].from;
      for (const e of valued) if (e.p <= st.t) v = e.to;
      const past = Number(v) !== Number(valued.at(-1).to);
      const u = valued.at(-1).u;
      return mark + `<span class="vt noted" title="${esc(t('fromNotes'))}"><b${past ? ` class="past" title="${t('liveIs')}: ${esc(valued.at(-1).to)}"` : ''}>${esc(v)}</b>${TIGHT.has(u) ? u : u ? ` ${esc(u)}` : ''}</span>`;
    }
    return mark;
  }

  // ---- tracks
  function trackSvg(row) {
    const evs = (row.track ?? row).events;
    if (!evs?.length || V.W <= 0) return '';
    const y = ROW_H / 2;
    const start = Math.max(0, pxP(d.since) - 10);
    let s = `<line class="ln" x1="${start.toFixed(1)}" x2="${V.W}" y1="${y}" y2="${y}"/>`;
    const valued = evs.filter((e) => e.from != null);
    if (valued.length) {
      const xs = [start, ...valued.map((e) => pxP(e.p)), V.W];
      const labels = [valued[0].from, ...valued.map((e) => e.to)];
      const ps = [-1, ...valued.map((e) => e.p), Infinity];
      const unit = shortUnit(valued.at(-1).u);
      labels.forEach((label, i) => {
        const a = Math.max(xs[i], 0) + (i ? 9 : 4);
        const b = Math.min(xs[i + 1], V.W) - (i < labels.length - 1 ? 9 : 6);
        const text = `${label}${unit}`;
        const w = text.length * 6.3 + 8;
        if (b - a < w) return;
        const cx = i === labels.length - 1 && b - a > 90 ? a + w / 2 + 6 : (a + b) / 2;
        s += `<rect class="lbg" x="${(cx - w / 2).toFixed(1)}" y="${y - 7}" width="${w.toFixed(1)}" height="14"/>`;
        s += `<text class="lv" x="${cx.toFixed(1)}" y="${y + 4}" data-a="${ps[i]}" data-b="${ps[i + 1]}">${esc(text)}</text>`;
      });
    }
    evs.forEach((e, i) => {
      const x = pxP(e.p);
      if (x < -6 || x > V.W + 6) return;
      const hot = P[e.p].k === 'hotfix';
      if (hot && !st.hf) {
        s += `<line class="nick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y - 3}" y2="${y + 3}"/>`;
        return;
      }
      s += markSvg(e, x, y, { small: hot });
      s += `<rect class="hit" x="${(x - 9).toFixed(1)}" y="0" width="18" height="${ROW_H}" data-i="${i}"/>`;
    });
    return `<svg width="${V.W}" height="${ROW_H}" viewBox="0 0 ${V.W} ${ROW_H}" aria-hidden="true">${s}</svg>`;
  }
  // a collapsed group, or a perk's bar: buffs above the line, nerfs below
  function stripMarks(events, y, small = true) {
    let s = '';
    events.forEach((m, i) => {
      const x = pxP(m.p);
      if (x < -6 || x > V.W + 6) return;
      if (P[m.p].k === 'hotfix' && !st.hf) return;
      const gl = m.gl ? 1 : 0;
      if (m.buff) s += markSvg({ tone: 'buff', gl }, x, m.nerf ? y - 4.5 : y, { small });
      if (m.nerf) s += markSvg({ tone: 'nerf', gl }, x, m.buff ? y + 4.5 : y, { small });
      if (!m.buff && !m.nerf) s += markSvg({ tone: m.special ?? 'shift', gl }, x, y, { small });
      s += `<rect class="hit" x="${(x - 8).toFixed(1)}" y="${y - 12}" width="16" height="24" data-i="${i}"/>`;
    });
    return s;
  }

  // ---- kit table
  const refs = { rows: new Map(), groups: new Map(), lanes: [] };
  function drawKit() {
    refs.rows.clear();
    refs.groups.clear();
    refs.lanes = [];
    const out = [];
    const guides = h('div', { class: 'guides', 'aria-hidden': 'true' });
    out.push(guides, h('div', { class: 'cursor', 'aria-hidden': 'true' }));
    for (const sec of M.sections) {
      const groups = sec.groups.filter((g) => !st.changed || g.events.length);
      if (!groups.length && !sec.lanes) continue;
      if (sec.title) out.push(h('h2', { class: 'sec' }, sec.title));
      if (sec.lanes) out.push(drawLanes(sec.lanes));
      for (const g of groups) out.push(drawGroup(g, sec.id));
    }
    kitEl.replaceChildren(...out);
    drawGuides(guides);
  }

  function drawGroup(g, secId) {
    const shut = st.shut.has(g.id) || (secId === 'retired' && !st.open.has(g.id));
    const counts = g.events.reduce((n, m) => ((n.b += m.buff), (n.n += m.nerf), n), { b: 0, n: 0 });
    const meta = [g.variant, g.keyName ? tKey(g.keyName) : null, g.kind !== 'hero' && !g.perk && !g.isPerk ? tKind(g.kind) : null].filter(Boolean).join(' · ');
    const tenure = h('span', { class: 'grp-ten' });
    const strip = h('div', { class: 'trk grp-trk' });
    const headRow = h(
      'div',
      { class: `row grp-h${g.icon ? ' has-ic' : ''}`, data: { g: g.id } },
      h(
        'button',
        { class: 'grp-b', type: 'button', 'aria-expanded': String(!shut), onclick: () => toggleGroup(g, secId) },
        g.icon ? h('img', { class: 'ic', src: g.icon, alt: '', width: 20, height: 20, loading: 'lazy' }) : h('span', { class: 'ic ic-none' }),
        h('span', { class: 'grp-n' }, g.title),
        meta ? h('span', { class: 'grp-m' }, meta) : null,
        h('span', { class: 'grp-r' }, tenure, counts.b || counts.n ? h('span', { class: 'cnt', html: `${counts.b ? `${glyph({ tone: 'buff' })}${counts.b}` : ''}${counts.n ? `${glyph({ tone: 'nerf' })}${counts.n}` : ''}` }) : null),
      ),
      strip,
    );
    const body = h('div', { class: 'grp-body', hidden: shut });
    if (g.desc) body.append(drawRow(g.desc));
    for (const r of g.rows) {
      if (st.changed && !(r.track ?? r).events?.length) continue;
      body.append(...drawRowWithHistory(r));
    }
    const el = h('section', { class: `grp grp-${g.kind}${g.removed ? ' grp-gone' : ''}`, data: { g: g.id } }, headRow, body);
    refs.groups.set(g.id, { g, el, strip, tenure, body, shut });
    return el;
  }

  function drawRow(r) {
    const has = !!(r.track ?? r).events?.length;
    const val = h('div', { class: 'val' });
    const trk = h('div', { class: 'trk' });
    let el;
    if (r.type === 'desc') {
      el = h('div', { class: 'row row-desc', data: { id: r.id } }, h('div', { class: 'desc' }, val), trk);
    } else {
      const lab = has
        ? h('button', { class: 'lab', type: 'button', 'aria-expanded': String(st.open.has(r.id)), onclick: () => toggleRow(r) }, r.again ? h('span', { class: 'ditto' }, r.label) : r.label)
        : h('div', { class: 'lab' }, r.again ? h('span', { class: 'ditto' }, r.label) : r.label);
      el = h('div', { class: `row${has ? ' row-ch' : ''}${r.global ? ' row-gl' : ''}`, data: { id: r.id } }, lab, val, trk);
    }
    refs.rows.set(r.id, { r, el, val, trk });
    return el;
  }
  function drawRowWithHistory(r) {
    const el = drawRow(r);
    return st.open.has(r.id) ? [el, historyEl(r)] : [el];
  }
  function historyEl(r) {
    const evs = [...(r.track ?? r).events].reverse();
    return h('div', {
      class: 'hist',
      data: { for: r.id },
      html: evs
        .map(
          (e) =>
            `<div class="hist-e${e.p === st.t ? ' cur' : ''}"><button class="lk hist-p" data-goto="${e.p}"><b>${esc(patchShort(I, e.p))}</b> <time>${P[e.p].d}</time></button>` +
            `<div>${e.lines.map((l) => eventLine(l)).join('') || `<div class="evl">${glyph(e)}<div>${esc(e.from)} → ${esc(e.to)}</div></div>`}` +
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
  function toggleGroup(g, secId) {
    const ref = refs.groups.get(g.id);
    ref.shut = !ref.shut;
    if (secId === 'retired') ref.shut ? st.open.delete(g.id) : st.open.add(g.id);
    else ref.shut ? st.shut.add(g.id) : st.shut.delete(g.id);
    ref.body.hidden = ref.shut;
    ref.el.querySelector('.grp-b').setAttribute('aria-expanded', String(!ref.shut));
    paintGroupStrip(ref);
  }
  function paintGroupStrip(ref) {
    ref.strip.innerHTML =
      ref.shut && ref.g.events.length && V.W > 0
        ? `<svg width="${V.W}" height="${ROW_H + 4}" viewBox="0 0 ${V.W} ${ROW_H + 4}" aria-hidden="true"><line class="ln ln-soft" x1="${Math.max(0, pxP(d.since) - 10).toFixed(1)}" x2="${V.W}" y1="16" y2="16"/>${stripMarks(ref.g.events, 16, false)}</svg>`
        : '';
  }

  // ---- perk lanes
  function drawLanes(lanes) {
    const box = h('div', { class: 'lanes' });
    for (const slot of ['minor', 'major']) {
      lanes[slot].forEach((lane, i) => {
        const val = h('div', { class: 'val lane-v' });
        const trk = h('div', { class: 'trk lane-t' });
        box.append(h('div', { class: `row lane lane-${slot}${i === 0 ? ' lane-first' : ''}` }, h('div', { class: 'lab lane-l' }, i === 0 ? t(slot) : ''), val, trk));
        refs.lanes.push({ lane, slot, val, trk });
      });
    }
    return box;
  }
  function paintLanes() {
    for (const L of refs.lanes) {
      const kids = [];
      let marks = '';
      L.lane.forEach((b, bi) => {
        const a = pxP(b.from);
        const endP = b.to === Infinity ? null : b.to;
        const z = endP == null ? V.W + 4 : pxP(endP);
        if (z < 0) return;
        const left = Math.max(a, -4);
        const last = b.i === b.perk.segs.length - 1;
        const end = last ? b.perk.end : null;
        const next = !last ? b.perk.segs[b.i + 1] : null;
        const cap = end ? (end.how === 'kit' ? '→' : '×') : next ? (next.slot === 'major' ? '↓' : '↑') : '';
        kids.push(
          h(
            'button',
            {
              class: `pbar${b.seg.guess ? ' pbar-guess' : ''}${endP == null ? ' pbar-live' : ''}${b.seg.moved ? ' pbar-moved' : ''}`,
              type: 'button',
              style: { left: `${left.toFixed(1)}px`, width: `${Math.max(6, z - left - 3).toFixed(1)}px` },
              data: { bar: `${refs.lanes.indexOf(L)}:${bi}`, from: b.from, to: endP ?? 1e9 },
            },
            h('span', { class: 'pbar-n' }, b.perk.name),
            cap ? h('i', { class: 'pbar-cap' }, cap) : null,
          ),
        );
        const g = b.perk.group;
        if (g) {
          const mine = g.events.filter((m) => m.p < (endP ?? Infinity) && (m.p > b.from || (m.p === b.from && b.i > 0 && (m.buff || m.nerf))));
          marks += stripMarks(mine, 27).replace(/data-i="(\d+)"/g, (_, k) => `data-pe="${refs.lanes.indexOf(L)}:${bi}:${g.events.indexOf(mine[+k])}"`);
        }
      });
      L.trk.replaceChildren(...kids);
      if (marks) L.trk.insertAdjacentHTML('beforeend', `<svg class="lane-m" width="${V.W}" height="34" viewBox="0 0 ${V.W} 34" aria-hidden="true">${marks}</svg>`);
    }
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
    const desc = g?.desc ? partsAt(g.desc.v, Math.min(st.t, b.to === Infinity ? LIVE : b.to - 1)).map((p) => p.text).join('') : '';
    return (
      `<div class="tip-h"><b>${esc(b.perk.name)}</b><span>${t(b.seg.slot)}</span></div>` +
      (b.perk.was ? `<p class="tip-s">${t('formerly')} ${esc(b.perk.was)}</p>` : '') +
      (desc ? `<p class="tip-d">${esc(desc)}</p>` : '') +
      `<p class="tip-s">${esc(patchShort(I, b.from))} · ${P[b.from].d} → ${esc(until)}${fate ? ` · ${fate}` : ''}</p>` +
      (b.seg.guess ? `<p class="warn">${esc(t('startGuess'))}</p>` : '') +
      (last && b.perk.end?.guess ? `<p class="warn">${esc(t('endGuess'))}</p>` : '')
    );
  }

  // ---- axis
  function drawGuides(box) {
    const lines = [];
    for (const tick of I.ticks) {
      if (tick.h !== 0) continue;
      const x = pxP(tick.p);
      if (x < 0 || x > V.W) continue;
      lines.push(h('i', { class: I.epochs.some((e) => e.p === tick.p) ? 'g-epoch' : '', style: { left: `${x.toFixed(1)}px` } }));
    }
    box.replaceChildren(...lines);
  }
  function drawAxis() {
    const W = V.W;
    if (W <= 0) return;
    const H = 66;
    const base = 36;
    let s = '';
    const col = px(1) - px(0);
    // seasons
    const every = col * 2 >= 22 ? 1 : col * 2 >= 11 ? 2 : 4;
    let eraDone = '';
    for (const tick of I.ticks) {
      if (tick.h !== 0) continue;
      const x = pxP(tick.p);
      if (x < -1 || x > W) continue;
      const S = I.seasons[tick.s];
      const epoch = I.epochs.find((e) => e.p === tick.p);
      s += `<line class="ax-t${epoch ? ' ax-e' : ''}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${epoch ? 4 : base + 14}" y2="${H - 14}"/>`;
      if (S.n % every === 0 || S.n === 1) s += `<text class="ax-n" x="${(x + col).toFixed(1)}" y="${H - 2}">${S.n}</text>`;
      const name = epoch ? t('epochShort', I.epochs.indexOf(epoch)) : S.era !== eraDone && x < col * 2 ? t('epochShort', S.era === '2026' ? 3 : 0) : null;
      eraDone = S.era;
      if (name) {
        const tight = x > W - zoomBox.offsetWidth - name.length * 7 - 12;
        s += `<text class="ax-era${epoch ? ' ax-ep' : ''}"${tight ? ' text-anchor="end"' : ''} x="${(tight ? x - 5 : Math.max(x, 0) + 5).toFixed(1)}" y="11">${esc(name)}</text>`;
      }
    }
    s += `<line class="ax-b" x1="0" x2="${W}" y1="${base}" y2="${base}"/>`;
    if (d.since > 0) {
      const x = pxP(d.since) - col * 0.5;
      if (x > 0) s += `<rect class="ax-pre" x="0" y="16" width="${x.toFixed(1)}" height="${H - 30}"/><text class="ax-pre-t" x="${(x - 6).toFixed(1)}" y="${base - 6}">${esc(t('notYet'))}</text>`;
    }
    // the hero's own record: buffs up, nerfs down
    const bw = Math.max(2, Math.min(7, col * 0.5));
    for (const [p, b, n, o, mass] of entry.m) {
      const hot = P[p].k === 'hotfix';
      if (hot && !st.hf) continue;
      const x = pxP(p);
      if (x < 0 || x > W) continue;
      const w = hot ? Math.max(1.5, bw * 0.45) : bw;
      const cls = mass && mass === b + n + o ? 'sg-g' : null;
      const bar = (count, up) => {
        const len = 3 + Math.min(count, 5) * 2.6;
        return `<rect class="${cls ?? (up ? 'sg-b' : 'sg-n')}${hot ? ' sg-hot' : ''}" x="${(x - w / 2).toFixed(1)}" y="${(up ? base - 1.5 - len : base + 1.5).toFixed(1)}" width="${w.toFixed(1)}" height="${len.toFixed(1)}" rx="1"/>`;
      };
      if (b) s += bar(b, true);
      if (n) s += bar(n, false);
      if (!b && !n && o) s += `<circle class="sg-o" cx="${x.toFixed(1)}" cy="${base}" r="${hot ? 1.4 : 2}"/>`;
    }
    axis.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${s}</svg>`;
  }

  // ---- log
  function drawLog() {
    const ps = [...M.byPatch.keys()].sort((a, b) => b - a);
    logEl.innerHTML = ps.length
      ? ps
          .map(
            (p) =>
              `<section class="lp${p === st.t ? ' cur' : ''}${P[p].k === 'hotfix' ? ' lp-hot' : ''}" data-p="${p}">` +
              `<header><button class="lk lp-t" data-goto="${p}"><b>${esc(seasonLong(I, P[p].s))}</b> · ${esc(kindName(P[p].k))}</button><time>${P[p].d}</time>${notesLink(p)}</header>` +
              `<div class="pp-b">${patchBody(p)}</div></section>`,
          )
          .join('')
      : `<p class="pp-none">${t('noHistory')}</p>`;
  }
  logEl.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-goto]');
    if (b) setT(+b.dataset.goto);
  });

  // ---- painting on change
  function paintState() {
    const live = st.t === LIVE;
    stateEl.innerHTML =
      `<span class="st-k${live ? ' st-live' : ''}">${live ? t('live') : t('asOf')}</span>` +
      `<b>${esc(seasonShort(I, P[st.t].s))}</b><span class="st-kind">${esc(kindName(P[st.t].k))}</span><time>${P[st.t].d}</time>` +
      (live ? '' : `<button class="chip chip-live" type="button" data-live>${t('toLive')} →</button>`);
    page.style.setProperty('--cx', `${pxP(st.t).toFixed(1)}px`);
    page.classList.toggle('is-past', !live);
    axisBox.setAttribute('aria-valuetext', `${patchShort(I, st.t)} ${P[st.t].d}`);
  }
  stateEl.addEventListener('click', (ev) => ev.target.closest('[data-live]') && setT(LIVE));

  function paintValues() {
    for (const { r, val, el } of refs.rows.values()) {
      val.innerHTML = valueHTML(r);
      el.classList.toggle('row-now', !!(r.track ?? r).events?.some((e) => e.p === st.t));
    }
    for (const node of kitEl.querySelectorAll('text.lv')) {
      const on = +node.dataset.a <= st.t && st.t < (node.dataset.b === 'Infinity' ? Infinity : +node.dataset.b);
      node.classList.toggle('on', on);
    }
    for (const ref of refs.groups.values()) {
      const perk = ref.g.perk;
      if (!perk) continue;
      const seg = perk.segs.find((s) => s.from <= st.t && st.t < (s.to ?? Infinity));
      ref.el.classList.toggle('grp-off', !seg);
      const first = perk.segs[0];
      const lastSeg = perk.segs.at(-1);
      const until = lastSeg.to == null ? t('now') : seasonShort(I, P[lastSeg.to].s);
      ref.tenure.textContent = `${t((seg ?? lastSeg).slot)} · ${seasonShort(I, P[first.from].s)} → ${until}`;
    }
    for (const L of refs.lanes) {
      const b = L.lane.find((x) => x.from <= st.t && st.t < x.to);
      L.val.textContent = b ? b.perk.name : '—';
      L.val.classList.toggle('dim', !b);
      for (const node of L.trk.querySelectorAll('.pbar')) node.classList.toggle('on', +node.dataset.from <= st.t && st.t < +node.dataset.to);
    }
    for (const node of kitEl.querySelectorAll('.hist-e')) node.classList.toggle('cur', +node.querySelector('[data-goto]').dataset.goto === st.t);
  }
  function paintTracks() {
    for (const { r, trk } of refs.rows.values()) trk.innerHTML = trackSvg(r);
    for (const ref of refs.groups.values()) paintGroupStrip(ref);
    paintLanes();
    const guides = kitEl.querySelector('.guides');
    if (guides) drawGuides(guides);
  }
  function paintControls() {
    viewTabs.replaceChildren(
      ...['kit', 'log'].map((v) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(st.view === v), onclick: () => setView(v) }, t(v === 'kit' ? 'table' : 'log'))),
    );
    toggles.replaceChildren(
      chip(t('changedOnly'), () => ((st.changed = !st.changed), syncURL(), paintControls(), drawKit(), paintTracks(), paintValues()), st.changed),
      chip(t('hotfixes'), () => ((st.hf = !st.hf), syncURL(), paintControls(), drawAxis(), paintTracks(), paintValues()), st.hf),
    );
    zoomBox.replaceChildren(...(zooms.length > 1 ? zooms.map((z) => chip(z.label, () => setZoom(z.id), st.zoom === z.id)) : []));
  }
  function setView(v) {
    st.view = v;
    kitEl.hidden = v !== 'kit';
    logEl.hidden = v !== 'log';
    page.classList.toggle('view-log', v === 'log');
    if (v === 'log') drawLog();
    syncURL();
    paintControls();
  }
  function setZoom(id) {
    st.zoom = id;
    V.x0 = P[zooms.find((z) => z.id === id).from].x;
    syncURL();
    paintControls();
    drawAxis();
    paintTracks();
    paintState();
    paintValues();
  }
  function setT(p, { quiet = false } = {}) {
    p = Math.max(d.since, Math.min(LIVE, p));
    if (p === st.t && !quiet) return;
    st.t = p;
    paintState();
    drawHp();
    drawPatchPanel();
    paintValues();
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
  const nearest = (clientX, box) => {
    const x = clientX - box.getBoundingClientRect().left;
    let best = st.t;
    let bestD = Infinity;
    for (const p of steps()) {
      const dist = Math.abs(pxP(p) - x);
      if (dist < bestD) (bestD = dist), (best = p);
    }
    return best;
  };
  let dragging = false;
  axisBox.addEventListener('pointerdown', (ev) => {
    dragging = true;
    axisBox.setPointerCapture(ev.pointerId);
    setT(nearest(ev.clientX, axisBox));
  });
  axisBox.addEventListener('pointermove', (ev) => {
    if (dragging) return setT(nearest(ev.clientX, axisBox));
    const p = nearest(ev.clientX, axisBox);
    const m = entry.m.find((x) => x[0] === p);
    showTip(
      patchHead(I, p) +
        (m ? `<p class="tip-s">${m[1] ? `${glyph({ tone: 'buff' })}${m[1]} ` : ''}${m[2] ? `${glyph({ tone: 'nerf' })}${m[2]} ` : ''}${m[3] ? `${glyph({ tone: 'shift' })}${m[3]}` : ''}</p>` : '') +
        (I.epochs.find((e) => e.p === p) ? `<p class="tip-s">${esc(t('epoch', I.epochs.find((e) => e.p === p)))}</p>` : ''),
      ev.clientX,
      ev.clientY,
    );
  });
  const endDrag = () => (dragging = false);
  axisBox.addEventListener('pointerup', endDrag);
  axisBox.addEventListener('pointercancel', endDrag);
  axisBox.addEventListener('pointerleave', hideTip);
  const onKey = (ev) => {
    if (ev.target.closest('input, textarea, select') || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'ArrowLeft') step(-1);
    else if (ev.key === 'ArrowRight') step(1);
    else if (ev.key === 'End') setT(LIVE);
    else if (ev.key === 'Home') setT(d.since);
    else return;
    ev.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  const tipFor = (target) => {
    const hit = target.closest?.('.hit');
    if (hit) {
      if (hit.dataset.pe) {
        const [li, bi, k] = hit.dataset.pe.split(':').map(Number);
        const m = refs.lanes[li].lane[bi].perk.group.events[k];
        return { p: m.p, html: patchHead(I, m.p) + m.lines.map((l) => eventLine(l)).join('') };
      }
      const grp = hit.closest('.grp-h');
      if (grp) {
        const m = refs.groups.get(grp.dataset.g).g.events[+hit.dataset.i];
        return { p: m.p, html: patchHead(I, m.p) + m.lines.map((l) => eventLine(l)).join('') };
      }
      const row = M.rowIndex.get(hit.closest('.row').dataset.id);
      const e = (row.track ?? row).events[+hit.dataset.i];
      return {
        p: e.p,
        html:
          patchHead(I, e.p) +
          (e.from != null ? `<p class="tip-v">${glyph(e)}<span>${esc(withUnit(e.from, e.u))}</span><i>→</i><b>${esc(withUnit(e.to, e.u))}</b></p>` : '') +
          e.lines.map((l) => eventLine(l)).join('') +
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
    const go = ev.target.closest('[data-goto]');
    if (go) return setT(+go.dataset.goto);
    const tip = tipFor(ev.target);
    if (tip?.p != null) {
      setT(tip.p);
      if (ev.pointerType === 'touch' || !matchMedia('(hover: hover)').matches) showTip(tip.html, ev.clientX, ev.clientY);
      return;
    }
    const pbar = ev.target.closest('.pbar');
    if (pbar) {
      const b = barOf(pbar.dataset.bar);
      const ref = b.perk.group && refs.groups.get(b.perk.group.id);
      if (ref) {
        if (ref.shut) toggleGroup(ref.g, 'perks');
        ref.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        ref.el.classList.add('flash');
        setTimeout(() => ref.el.classList.remove('flash'), 1200);
      }
      return;
    }
    const trk = ev.target.closest('.trk');
    if (trk && !ev.target.closest('button')) setT(nearest(ev.clientX, trk));
    else hideTip();
  });

  // ---- size
  const measure = () => {
    const w = Math.floor(axisBox.clientWidth);
    if (w === V.W) return false;
    V.W = w;
    return true;
  };
  const relayout = () => {
    drawAxis();
    paintTracks();
    paintState();
    paintValues();
  };
  V.x0 = P[zooms.find((z) => z.id === st.zoom).from].x;
  paintControls();
  drawKit();
  measure();
  relayout();
  drawHp();
  drawPatchPanel();
  setView(st.view);
  let raf = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => measure() && relayout());
  }).observe(axisBox);
}
