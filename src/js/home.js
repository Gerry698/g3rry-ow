// The front page: the roster by role, the latest patch, and the balance ledger (every hero against every season).
import { h, esc, getJSON, lang, t, L, heroName, seasonLong, seasonShort, patchLong, glyph, tally, sweepName, showTip, hideTip, portrait, roleIcon, eventLine } from './lib.js';

const ROLES = ['tank', 'damage', 'support'];
const ledgerState = { range: 'recent', sort: 'role' };

export function renderHome(root, I, { openSearch }) {
  const P = I.patches;
  const LIVE = P.length - 1;
  const heroes = I.heroes;
  const url = (hero, p) => `/${hero.slug}/${p != null && p !== LIVE ? `?t=${P[p].id}` : ''}`;
  const tickStart = I.ticks.map((x) => x.p);
  // every patch belongs to the season half it follows (a hotfix belongs to the main patch before it)
  const tickOf = (p) => {
    let i = 0;
    while (i + 1 < tickStart.length && tickStart[i + 1] <= p) i++;
    return i;
  };

  // ---- opening: what this is, and the way in
  const intro = h(
    'section',
    { class: 'intro' },
    h('h1', {}, lang === 'zh' ? h('span', {}, '守望先锋', h('b', {}, '平衡时间线')) : h('span', {}, 'Overwatch ', h('b', {}, 'Balance Timeline'))),
    h('p', {}, t('tagline')),
    h(
      'button',
      { class: 'intro-find', type: 'button', onclick: openSearch },
      h('span', { html: '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m10.500 10.500 3.700 3.700" stroke="currentColor" stroke-width="1.600" stroke-linecap="round"/></svg>' }),
      h('span', {}, t('search')),
      h('kbd', {}, '/'),
    ),
  );

  // ---- roster
  const lastMain = I.ticks.at(-1).p;
  const roster = h('section', { class: 'roster' });
  for (const role of ROLES) {
    const list = heroes.filter((x) => x.role === role);
    roster.append(
      h(
        'div',
        { class: `role role-${role}` },
        h('h2', { class: 'role-h' }, h('span', { class: 'role-i', html: roleIcon(role, 18) }), t(role), h('i', {}, String(list.length))),
        h(
          'div',
          { class: 'tiles' },
          list.map((hero) => {
            const recent = hero.m.filter((x) => x[0] >= lastMain).reduce((a, x) => [a[0] + x[1], a[1] + x[2]], [0, 0]);
            return h(
              'a',
              { class: 'tile', href: url(hero) },
              h('span', { class: 'tile-p' }, portrait(I, hero)),
              h('span', { class: 'tile-n' }, heroName(hero)),
              recent[0] || recent[1] ? h('span', { class: 'tile-m', html: tally(recent[0], recent[1]) }) : null,
            );
          }),
        ),
      ),
    );
  }

  // ---- latest patch: who was touched, and which way
  const latest = h('section', { class: 'latest' });
  {
    const touched = (p) =>
      heroes
        .map((hero) => ({ hero, m: hero.m.find((x) => x[0] === p) }))
        .filter((x) => x.m)
        .sort((a, b) => b.m[1] - b.m[2] - (a.m[1] - a.m[2]) || b.m[1] - a.m[1]);
    const recent = [];
    for (let p = LIVE; p >= lastMain; p--) if (touched(p).length) recent.push(p);
    latest.append(h('h2', { class: 'sec' }, t('latest')));
    for (const p of recent) {
      const list = touched(p);
      const ups = list.filter((x) => x.m[1] > x.m[2]);
      const downs = list.filter((x) => x.m[2] > x.m[1]);
      const mixed = list.filter((x) => x.m[1] === x.m[2] && x.m[1] + x.m[3] > 0);
      // one change handed to many heroes is said once, not on every hero
      const sweeps = (I.sweeps ?? []).filter((x) => x.p === p);
      const swept = list.filter((x) => x.m[4]);
      const item = ({ hero, m }) =>
        h('a', { class: 'lt-i', href: url(hero, p) }, portrait(I, hero), h('span', { class: 'lt-n' }, heroName(hero)), h('span', { class: 'lt-m', html: tally(m[1], m[2], m[3]) }));
      const col = (cls, label, items) => (items.length ? h('div', { class: `lt-col ${cls}` }, h('h3', {}, label, h('i', {}, String(items.length))), h('div', { class: 'lt-list' }, items.map(item))) : null);
      latest.append(
        h(
          'article',
          { class: `lt${P[p].k === 'hotfix' ? ' lt-hot' : ''}` },
          h(
            'header',
            { class: 'lt-h' },
            h('b', {}, patchLong(I, p)),
            h('time', {}, P[p].d),
            h('span', { class: 'lt-c' }, t('heroesChanged', list.length)),
            h('a', { class: 'ext', href: P[p].url, target: '_blank', rel: 'noopener' }, `${t('notes')} ↗`),
          ),
          h('div', { class: 'lt-cols' }, col('lt-up', t('leanBuff'), ups), col('lt-down', t('leanNerf'), downs), col('lt-mix', t('shift'), mixed)),
          sweeps.length && swept.length
            ? h(
                'p',
                { class: 'lt-sweep' },
                h('b', { html: `${glyph({ tone: 'shift', gl: 1 }, 14)}<span>${esc(sweeps.map((x) => t('sweepOf', sweepName(x.k), x.n)).join(lang === 'zh' ? '；' : '; '))}</span>` }),
                swept.map(({ hero }, i) => [i ? (lang === 'zh' ? '、' : ', ') : null, h('a', { href: url(hero, p) }, heroName(hero))]),
              )
            : null,
        ),
      );
    }
  }

  // ---- ledger
  const ledger = h('section', { class: 'ledger' });
  const box = h('div', { class: 'lg-box' });
  const controls = h('div', { class: 'lg-ctl' });
  ledger.append(h('header', { class: 'lg-h' }, h('h2', { class: 'sec' }, t('ledger')), controls), box);

  const perksTick = tickOf(I.epochs[2].p);
  const nTicks = I.ticks.length;
  const ranges = [
    { id: 'recent', label: t('lastN', 6), from: Math.max(0, nTicks - 12) },
    { id: 'perks', label: t('sincePerks'), from: perksTick },
    { id: 'all', label: t('all'), from: 0 },
  ];
  const sorts = [
    { id: 'role', label: t('sortRole') },
    { id: 'net', label: t('sortNet') },
    { id: 'count', label: t('sortCount') },
  ];

  function drawLedger() {
    const range = ranges.find((r) => r.id === ledgerState.range) ?? ranges[0];
    const seg = (items, cur, set) =>
      h(
        'div',
        { class: 'seg', role: 'group' },
        items.map((it) => h('button', { type: 'button', 'aria-pressed': String(it.id === cur), onclick: () => (set(it.id), drawLedger()) }, it.label)),
      );
    controls.replaceChildren(
      h('span', { class: 'lg-l' }, t('range')),
      seg(ranges, range.id, (v) => (ledgerState.range = v)),
      h('span', { class: 'lg-l' }, t('sort')),
      seg(sorts, ledgerState.sort, (v) => (ledgerState.sort = v)),
    );

    // columns: a season half each while they fit; whole seasons over the full history
    const halves = nTicks - range.from <= 24;
    const cols = [];
    for (let i = range.from; i < nTicks; i++) {
      const tick = I.ticks[i];
      if (halves || tick.h === 0 || !cols.length) cols.push({ ticks: [i], s: tick.s, h: tick.h, p: tick.p });
      else cols.at(-1).ticks.push(i);
    }
    const colOf = new Map();
    cols.forEach((c, ci) => c.ticks.forEach((i) => colOf.set(i, ci)));

    const rows = heroes.map((hero) => {
      const cells = cols.map(() => null);
      let b = 0;
      let n = 0;
      let o = 0;
      for (const [p, bb, nn, oo, mass] of hero.m) {
        const ci = colOf.get(tickOf(p));
        if (ci == null) continue;
        const c = (cells[ci] ??= { b: 0, n: 0, o: 0, mass: 0, ps: [] });
        c.b += bb;
        c.n += nn;
        c.o += oo;
        c.mass += mass;
        c.ps.push(p);
        b += bb;
        n += nn;
        o += oo;
      }
      return { hero, cells, b, n, o, since: tickOf(hero.since) };
    });
    const order = (list) =>
      ledgerState.sort === 'net'
        ? [...list].sort((x, y) => y.b - y.n - (x.b - x.n) || y.b - x.b)
        : ledgerState.sort === 'count'
          ? [...list].sort((x, y) => y.b + y.n + y.o - (x.b + x.n + x.o))
          : list;
    const groups = ledgerState.sort === 'role' ? ROLES.map((role) => ({ role, rows: rows.filter((r) => r.hero.role === role) })) : [{ role: null, rows: order(rows) }];
    const maxNet = Math.max(1, ...rows.map((r) => Math.max(r.b, r.n)));

    const table = h('div', { class: `lg${halves ? ' lg-halves' : ' lg-seasons'}`, style: { '--cols': String(cols.length) }, role: 'table' });
    // header: seasons over their halves, the turning points named
    const head = h('div', { class: 'lg-r lg-head', role: 'row' }, h('div', { class: 'lg-n', role: 'columnheader' }, t('hero')));
    cols.forEach((c, ci) => {
      const S = I.seasons[c.s];
      const first = c.h === 0 || ci === 0;
      const epoch = I.epochs.find((e) => c.ticks.some((i) => I.ticks[i].p === e.p));
      head.append(
        h(
          'div',
          { class: `lg-c lg-ch${first ? ' lg-s0' : ''}${epoch ? ' lg-ep' : ''}`, role: 'columnheader', title: `${seasonLong(I, c.s)}${S.name ? ` · ${L(S, 'name')}` : ''} · ${P[c.p].d}` },
          first ? h('b', {}, `S${S.n}`) : null,
          halves ? h('i', {}, t(c.h === 0 ? 'halfStart' : 'halfMid')) : null,
          epoch ? h('em', {}, t('epochShort', I.epochs.indexOf(epoch))) : null,
        ),
      );
    });
    head.append(h('div', { class: 'lg-t', role: 'columnheader' }, t('total')));
    table.append(head);

    for (const g of groups) {
      if (g.role) table.append(h('div', { class: 'lg-role', role: 'row' }, h('span', { html: roleIcon(g.role, 15) }), t(g.role)));
      for (const r of g.rows) {
        const row = h('div', { class: 'lg-r', role: 'row' });
        row.append(h('a', { class: 'lg-n', href: url(r.hero), role: 'rowheader' }, portrait(I, r.hero), h('span', {}, heroName(r.hero))));
        r.cells.forEach((c, ci) => {
          const col = cols[ci];
          const first = col.h === 0 || ci === 0;
          const pre = col.ticks.at(-1) < r.since;
          if (!c) {
            row.append(h('div', { class: `lg-c${first ? ' lg-s0' : ''}${pre ? ' lg-pre' : ''}`, role: 'cell' }));
            return;
          }
          const all = c.b + c.n + c.o;
          const kind = c.mass && !all ? 'g' : c.b && c.n ? 'x' : c.b ? 'b' : c.n ? 'n' : 'o';
          const strength = Math.min(3, Math.max(c.b, c.n, 1));
          row.append(
            h(
              'a',
              {
                class: `lg-c lg-v lg-k${strength}${first ? ' lg-s0' : ''}`,
                href: url(r.hero, c.ps.at(-1)),
                role: 'cell',
                data: { k: kind, h: r.hero.slug, ps: c.ps.join(','), c: `${c.b},${c.n},${c.o}` },
                'aria-label': `${heroName(r.hero)} ${seasonShort(I, col.s)}: ${c.b} ${t('buffs')}, ${c.n} ${t('nerfs')}`,
              },
              c.b ? h('span', { class: 'lg-b' }, `+${c.b}`) : null,
              c.n ? h('span', { class: 'lg-d' }, `−${c.n}`) : null,
              !c.b && !c.n ? h('span', { class: 'lg-o' }, '·') : null,
            ),
          );
        });
        const wb = (r.b / maxNet) * 100;
        const wn = (r.n / maxNet) * 100;
        row.append(
          h(
            'div',
            { class: 'lg-t', role: 'cell' },
            h('span', { class: 'lg-tb' }, r.b ? `+${r.b}` : ''),
            h('span', { class: 'lg-bar', 'aria-hidden': 'true' }, h('i', { class: 'lg-bn', style: { width: `${wn.toFixed(1)}%` } }), h('i', { class: 'lg-bb', style: { width: `${wb.toFixed(1)}%` } })),
            h('span', { class: 'lg-tn' }, r.n ? `−${r.n}` : ''),
          ),
        );
        table.append(row);
      }
    }
    box.replaceChildren(table);
    box.scrollLeft = box.scrollWidth;
  }

  // a cell's lines, read from the hero's own file the first time it is asked for
  let tipFor = null;
  const cellTip = async (cell, x, y) => {
    const hero = heroes.find((v) => v.slug === cell.dataset.h);
    const ps = cell.dataset.ps.split(',').map(Number);
    const [b, n, o] = cell.dataset.c.split(',').map(Number);
    const headHtml = `<div class="tip-h"><b>${esc(heroName(hero))}</b><time>${esc(patchLong(I, ps[0]))}${ps.length > 1 ? ` +${ps.length - 1}` : ''}</time></div><p class="tip-s">${tally(b, n, o)}</p>`;
    tipFor = cell;
    showTip(headHtml + `<p class="tip-s dim">${t('loading')}…</p>`, x, y);
    let d;
    try {
      d = await getJSON(`/heroes/${hero.slug}.json`);
    } catch {
      return;
    }
    if (tipFor !== cell) return;
    const lines = [];
    for (const r of d.rows) for (const e of r.ev) if (ps.includes(e.p)) lines.push({ e, g: r.g ? L(r, 'g', 'gz') : t('general') });
    const order = { buff: 0, nerf: 1 };
    lines.sort((a, c) => (order[a.e.tone] ?? 2) - (order[c.e.tone] ?? 2));
    const shownLines = lines.slice(0, 9);
    showTip(headHtml + shownLines.map(({ e, g }) => eventLine(e, { group: g })).join('') + (lines.length > shownLines.length ? `<p class="tip-s dim">+${lines.length - shownLines.length}</p>` : ''), x, y);
  };
  box.addEventListener('pointermove', (ev) => {
    if (ev.pointerType === 'touch') return;
    const cell = ev.target.closest?.('.lg-v');
    if (!cell) {
      tipFor = null;
      return hideTip();
    }
    if (cell !== tipFor) cellTip(cell, ev.clientX, ev.clientY);
  });
  box.addEventListener('pointerleave', () => {
    tipFor = null;
    hideTip();
  });

  root.replaceChildren(h('div', { class: 'home' }, intro, roster, latest, ledger));
  drawLedger();
  return () => {
    tipFor = null;
  };
}
