// The front page: the roster by role and sub-role, the latest patch, the balance ledger (every hero against every
// season), and the history in a few figures.
import { h, esc, getJSON, lang, t, L, heroName, subroleName, seasonLong, seasonShort, patchLong, glyph, tally, sweepName, showTipBy, hideTip, portrait, roleIcon, eventLine, withUnit } from './lib.js';

const ROLES = ['tank', 'damage', 'support'];
const ledgerState = { range: 'recent', sort: 'role' };

export function renderHome(root, I, { openSearch }) {
  const P = I.patches;
  const LIVE = P.length - 1;
  const heroes = I.heroes;
  const url = (hero, p, at = '') => `/${hero.slug}/${p != null && p !== LIVE ? `?t=${P[p].id}` : ''}${at ? `#${encodeURIComponent(at)}` : ''}`;
  const tickStart = I.ticks.map((x) => x.p);
  // every patch belongs to the season half it follows (a hotfix belongs to the main patch before it)
  const tickOf = (p) => {
    let i = 0;
    while (i + 1 < tickStart.length && tickStart[i + 1] <= p) i++;
    return i;
  };
  /** What a card of changes needs to know: whose, and of which patches. */
  const tipData = (hero, ps) => ({ h: hero.slug, ps: ps.join(',') });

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

  // ---- roster: the hero gallery of the game, a role at a time, its sub-roles side by side
  const lastMain = I.ticks.at(-1).p;
  const roster = h('section', { class: 'roster' });
  const tile = (hero) => {
    const since = hero.m.filter((x) => x[0] >= lastMain);
    const [b, n, o] = since.reduce((a, x) => [a[0] + x[1], a[1] + x[2], a[2] + x[3]], [0, 0, 0]);
    return h(
      'a',
      { class: 'tile', href: url(hero), data: since.length ? tipData(hero, since.map((x) => x[0])) : null },
      h('span', { class: 'tile-p' }, portrait(I, hero)),
      h('span', { class: 'tile-n' }, heroName(hero)),
      b || n || o ? h('span', { class: 'tile-m', html: tally(b, n, o) }) : null,
    );
  };
  for (const role of ROLES) {
    const list = heroes.filter((x) => x.role === role);
    const subs = [...new Set(list.map((x) => x.subrole ?? ''))].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b));
    roster.append(
      h(
        'div',
        { class: `role role-${role}` },
        h('h2', { class: 'role-h' }, h('span', { class: 'role-i', html: roleIcon(role, 18) }), t(role), h('i', {}, String(list.length))),
        h(
          'div',
          { class: 'subs' },
          subs.map((sub) => {
            const group = list.filter((x) => (x.subrole ?? '') === sub);
            return h(
              'div',
              { class: 'sub' },
              sub ? h('h3', { class: 'sub-h', title: lang === 'zh' ? I.subroles?.[sub]?.d ?? '' : '' }, subroleName(I, sub), h('i', {}, String(group.length))) : null,
              h('div', { class: 'tiles' }, group.map(tile)),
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
        h(
          'a',
          { class: 'lt-i', href: url(hero, p), data: tipData(hero, [p]) },
          portrait(I, hero),
          h('span', { class: 'lt-n' }, heroName(hero)),
          h('span', { class: 'lt-m', html: tally(m[1], m[2], m[3]) }),
        );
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
                swept.map(({ hero }, i) => [i ? (lang === 'zh' ? '、' : ', ') : null, h('a', { href: url(hero, p), data: tipData(hero, [p]) }, heroName(hero))]),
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
                data: { k: kind, ...tipData(r.hero, c.ps) },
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

  // ---- the history in a few figures
  const records = h('section', { class: 'records' });
  {
    const total = (hero) => hero.m.reduce((n, x) => n + x[1] + x[2] + x[3], 0);
    const lastOf = (hero, i) => hero.m.reduce((p, x) => (x[i] > 0 ? x[0] : p), null);
    /** The first three by a figure, and whoever shares the third's figure (five at most), each with its place. */
    const top = (list, value) => {
      const sorted = [...list].sort((a, b) => value(b) - value(a));
      let k = Math.min(3, sorted.length);
      while (k < sorted.length && k < 5 && value(sorted[k]) === value(sorted[k - 1])) k++;
      return sorted.slice(0, k).map((x) => ({ x, place: 1 + sorted.findIndex((y) => value(y) === value(x)) }));
    };
    const figure = (n, unit, mark) => h('span', { class: 'rc-f' }, mark ? h('i', { html: glyph({ tone: mark }, 13) }) : null, h('b', {}, String(n)), unit ? h('small', {}, unit) : null);
    const row = ({ place, href, pic, name, sub, fig, trail, ext }) =>
      h(
        'a',
        { class: `rc-r${place === 1 ? ' rc-1' : ''}`, href, ...(ext ? { target: '_blank', rel: 'noopener' } : {}) },
        h('i', { class: 'rc-k' }, String(place)),
        pic ? h('span', { class: 'rc-p' }, pic) : null,
        h('span', { class: 'rc-t' }, h('b', {}, name), sub ? h('small', {}, sub) : null, trail ? h('small', { class: 'rc-tr' }, trail) : null),
        fig,
      );
    const card = (title, rows, note) => h('article', { class: 'rc' }, h('h3', { class: 'rc-h' }, title, note ? h('i', {}, note) : null), rows);
    const heroRows = (list, value, fig, sub) => top(list, value).map(({ x, place }) => row({ place, href: url(x), pic: portrait(I, x), name: heroName(x), sub: sub?.(x), fig: fig(x) }));
    const drought = (i, label) =>
      heroRows(
        heroes.filter((x) => lastOf(x, i) != null),
        (x) => -lastOf(x, i),
        (x) => h('span', { class: 'rc-f rc-date' }, h('b', {}, P[lastOf(x, i)].d), h('small', {}, label)),
        (x) => seasonLong(I, P[lastOf(x, i)].s),
      );
    const icon = (hero, k) => (k ? h('img', { class: 'ic', src: `/img/ability/${hero.slug}/${k}.webp`, alt: '', width: 36, height: 36, loading: 'lazy' }) : portrait(I, hero));
    const ranked = (list) => {
      const k = list.findIndex((x, i) => i >= 3 && x.n !== list[i - 1].n);
      return (k < 0 ? list.slice(0, 5) : list.slice(0, Math.min(k, 5))).map((x) => ({ x, place: 1 + list.findIndex((y) => y.n === x.n) }));
    };
    const perPatch = new Map();
    for (const hero of heroes) {
      for (const [p, b, n, o] of hero.m) {
        if (!(b + n + o)) continue;
        const c = perPatch.get(p) ?? perPatch.set(p, { p, n: 0, heroes: 0 }).get(p);
        c.n += b + n + o;
        c.heroes++;
      }
    }
    const lines = heroes.reduce((n, x) => n + x.n, 0);
    const arrow = ' → ';
    const trailOf = (x) => x.t.map((v, i) => (v == null ? '⋯' : i === x.t.length - 1 ? withUnit(v, x.u) : v)).join(arrow).replaceAll(`${arrow}⋯${arrow}`, ' ⋯ ');

    records.append(
      h('header', { class: 'rc-top' }, h('h2', { class: 'sec' }, t('records')), h('p', {}, t('recScope', P[0].d, P[LIVE].d, P.length, lines))),
      h(
        'div',
        { class: 'rc-grid' },
        card(t('recNerfed'), heroRows(heroes, (x) => x.nerf, (x) => figure(x.nerf, '', 'nerf'))),
        card(t('recBuffed'), heroRows(heroes, (x) => x.buff, (x) => figure(x.buff, '', 'buff'))),
        card(t('recTouched'), heroRows(heroes, total, (x) => figure(total(x), t('uLines')))),
        card(t('recSpared'), heroRows(heroes.filter((x) => x.since === 0), (x) => -x.nerf, (x) => figure(x.nerf, '', 'nerf')), t('recLaunch')),
        card(t('recNoBuff'), drought(1, t('lastBuff'))),
        card(t('recNoNerf'), drought(2, t('lastNerf'))),
        card(
          t('recAbility'),
          ranked(I.stats?.ab ?? []).map(({ x, place }) => {
            const hero = heroes[x.h];
            return row({ place, href: url(hero, null, x.w), pic: icon(hero, x.k), name: L(x, 'a', 'z'), sub: heroName(hero), fig: h('span', { class: 'rc-f' }, h('b', {}, String(x.n)), h('small', {}, t('uLines')), h('em', { html: tally(x.b, x.d) })) });
          }),
        ),
        card(
          t('recNumber'),
          ranked(I.stats?.num ?? []).map(({ x, place }) => {
            const hero = heroes[x.h];
            return row({ place, href: url(hero, null, x.w), pic: portrait(I, hero), name: L(x, 'a', 'z'), sub: [heroName(hero), x.g ? L(x, 'g', 'gz') : null].filter(Boolean).join(' · '), trail: trailOf(x), fig: figure(x.n, t('uTimes')) });
          }),
        ),
        card(
          t('recPatch'),
          top([...perPatch.values()], (c) => c.n).map(({ x, place }) => row({ place, href: P[x.p].url, ext: true, name: patchLong(I, x.p), sub: `${P[x.p].d} · ${t('nHeroes', x.heroes)}`, fig: figure(x.n, t('uLines')) })),
        ),
      ),
    );
  }

  // ---- what changed, on a card beside whatever is pointed at: a hero of the latest patch, a tile of the roster, a
  // cell of the ledger. The first card waits a moment, so that crossing the page sets none off; the next comes at once.
  let tipFor = null;
  let tipTimer = 0;
  let tipSeen = -1e9;
  let tipShown = false;
  const home = h('div', { class: 'home' }, intro, roster, latest, ledger, records);
  async function changesTip(el) {
    const hero = heroes.find((v) => v.slug === el.dataset.h);
    const ps = el.dataset.ps.split(',').map(Number);
    const [b, n, o] = hero.m.filter((x) => ps.includes(x[0])).reduce((a, x) => [a[0] + x[1], a[1] + x[2], a[2] + x[3]], [0, 0, 0]);
    const headHtml = `<div class="tip-h"><b>${esc(heroName(hero))}</b><time>${esc(patchLong(I, ps[0]))}${ps.length > 1 ? ` +${ps.length - 1}` : ''}</time></div>${b + n + o ? `<p class="tip-s">${tally(b, n, o)}</p>` : ''}`;
    const place = (html) => {
      showTipBy(html, el.getBoundingClientRect(), el.matches('.tile, .lg-v'));
      tipShown = true;
    };
    let d;
    try {
      // usually there already: pointing at a link to a hero fetches that hero's file
      d = await Promise.race([getJSON(`/heroes/${hero.slug}.json`), new Promise((done) => setTimeout(done, 120))]);
      if (!d && tipFor === el) place(headHtml + `<p class="tip-s dim">${t('loading')}…</p>`);
      d ??= await getJSON(`/heroes/${hero.slug}.json`);
    } catch {
      return;
    }
    if (tipFor !== el) return;
    const lines = [];
    for (const r of d.rows) for (const e of r.ev) if (ps.includes(e.p)) lines.push({ e, g: r.g ? L(r, 'g', 'gz') : t('general') });
    const order = { buff: 0, nerf: 1 };
    lines.sort((a, c) => (order[a.e.tone] ?? 2) - (order[c.e.tone] ?? 2));
    const shown = lines.slice(0, 9);
    place(headHtml + shown.map(({ e, g }) => eventLine(e, { group: g })).join('') + (lines.length > shown.length ? `<p class="tip-s dim">+${lines.length - shown.length}</p>` : ''));
  }
  const point = (el) => {
    if (el === tipFor) return;
    clearTimeout(tipTimer);
    if (tipShown) tipSeen = performance.now();
    const warm = performance.now() - tipSeen < 350;
    tipShown = false;
    tipFor = el;
    hideTip();
    if (el) tipTimer = setTimeout(() => changesTip(el), warm ? 0 : 160);
  };
  home.addEventListener('pointerover', (ev) => ev.pointerType !== 'touch' && point(ev.target.closest?.('[data-ps]') ?? null));
  home.addEventListener('pointerleave', () => point(null));
  home.addEventListener('focusin', (ev) => ev.target.matches?.(':focus-visible') && point(ev.target.closest?.('[data-ps]') ?? null));
  home.addEventListener('focusout', () => point(null));

  root.replaceChildren(home);
  drawLedger();
  return () => {
    clearTimeout(tipTimer);
    tipFor = null;
  };
}
