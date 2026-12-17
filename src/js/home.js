// The front page: the latest patch, the roster by role, and the balance matrix (every hero against every half season).
import { h, esc, t, heroName, seasonLong, kindName, patchShort, glyph, showTip, hideTip, portrait } from './lib.js';

const ROLES = ['tank', 'damage', 'support'];

export function renderHome(root, I) {
  const P = I.patches;
  const LIVE = P.length - 1;
  const heroes = I.heroes;
  const tickOfPatch = new Map();
  // every patch belongs to the season half it follows
  {
    let cur = 0;
    const starts = I.ticks.map((x) => x.p);
    for (let p = 0; p < P.length; p++) {
      while (cur + 1 < starts.length && starts[cur + 1] <= p) cur++;
      tickOfPatch.set(p, cur);
    }
  }
  const url = (hero, p) => `/${hero.slug}/${p != null && p !== LIVE ? `?t=${P[p].id}` : ''}`;

  // ---- latest patch: who was touched
  const lastMain = I.ticks.at(-1).p;
  const recent = [];
  for (let p = LIVE; p >= lastMain; p--) recent.push(p);
  const touched = (p) =>
    heroes
      .map((hero) => ({ hero, m: hero.m.find((x) => x[0] === p) }))
      .filter((x) => x.m)
      .sort((a, b) => b.m[1] + b.m[2] + b.m[3] - (a.m[1] + a.m[2] + a.m[3]));
  const latest = h('section', { class: 'latest' });
  for (const p of recent) {
    const list = touched(p);
    if (!list.length) continue;
    const ups = list.filter((x) => x.m[1] > x.m[2]).length;
    const downs = list.filter((x) => x.m[2] > x.m[1]).length;
    latest.append(
      h(
        'div',
        { class: `lt${P[p].k === 'hotfix' ? ' lt-hot' : ''}` },
        h(
          'header',
          { class: 'lt-h' },
          h('span', { class: 'eyebrow' }, p === recent.find((x) => touched(x).length) ? t('latest') : kindName(P[p].k)),
          h('b', {}, `${seasonLong(I, P[p].s)} · ${kindName(P[p].k)}`),
          h('time', {}, P[p].d),
          h('span', { class: 'lt-c', html: `${glyph({ tone: 'buff' })}${ups} ${glyph({ tone: 'nerf' })}${downs}` }),
          h('a', { class: 'ext', href: P[p].url, target: '_blank', rel: 'noopener' }, `${t('notes')} ↗`),
        ),
        h(
          'div',
          { class: 'lt-list' },
          list.map(({ hero, m }) =>
            h(
              'a',
              { class: 'lt-i', href: url(hero, p), title: heroName(hero) },
              portrait(I, hero),
              h('span', { class: 'lt-n' }, heroName(hero)),
              h('span', { class: 'lt-m', html: `${m[1] ? `${glyph({ tone: 'buff' })}${m[1]}` : ''}${m[2] ? `${glyph({ tone: 'nerf' })}${m[2]}` : ''}${!m[1] && !m[2] ? `${glyph({ tone: 'shift' })}${m[3]}` : ''}` }),
            ),
          ),
        ),
      ),
    );
  }

  // ---- roster
  const roster = h('section', { class: 'roster' });
  for (const role of ROLES) {
    const list = heroes.filter((x) => x.role === role);
    roster.append(
      h(
        'div',
        { class: `role role-${role}` },
        h('h2', { class: 'role-h' }, t(role), h('span', {}, String(list.length))),
        h(
          'div',
          { class: 'tiles' },
          list.map((hero) => {
            const m = hero.m.find((x) => x[0] >= lastMain && x[1] + x[2] > 0);
            return h(
              'a',
              { class: 'tile', href: url(hero), data: { name: `${hero.name} ${hero.zh ?? ''}`.toLowerCase() } },
              h('span', { class: 'tile-p' }, portrait(I, hero)),
              h('span', { class: 'tile-n' }, heroName(hero)),
              m ? h('span', { class: 'tile-m', html: `${m[1] ? glyph({ tone: 'buff' }) : ''}${m[2] ? glyph({ tone: 'nerf' }) : ''}` }) : null,
            );
          }),
        ),
      ),
    );
  }

  // ---- matrix
  const matrix = h('section', { class: 'matrix' });
  const mxBox = h('div', { class: 'mx-box' });
  matrix.append(h('header', { class: 'mx-h' }, h('h2', { class: 'sec' }, t('matrix')), h('p', {}, t('matrixSub'))), mxBox);

  function drawMatrix() {
    const labelW = 132;
    const W = Math.max(mxBox.clientWidth, 720);
    const n = I.ticks.length;
    const cw = (W - labelW - 4) / n;
    const rh = 15;
    const top = 30;
    let y = top;
    let s = '';
    // columns: seasons
    I.ticks.forEach((tick, i) => {
      if (tick.h !== 0) return;
      const S = I.seasons[tick.s];
      const x = labelW + i * cw;
      const epoch = I.epochs.find((e) => e.p === tick.p);
      if (cw * 2 >= 18 || S.n % 2 === 1) s += `<text class="ax-n" x="${(x + cw).toFixed(1)}" y="${top - 8}">${S.n}</text>`;
      if (epoch) s += `<text class="ax-era ax-ep" x="${x.toFixed(1)}" y="9">${esc(t('epochShort', I.epochs.indexOf(epoch)))}</text>`;
    });
    const rows = [];
    for (const role of ROLES) {
      s += `<text class="mx-role" x="0" y="${y + 12}">${esc(t(role))}</text>`;
      y += 20;
      for (const hero of heroes.filter((x) => x.role === role)) {
        rows.push({ hero, y });
        const cells = new Map();
        for (const [p, b, nn, o, mass] of hero.m) {
          const i = tickOfPatch.get(p);
          const c = cells.get(i) ?? { b: 0, n: 0, o: 0, mass: 0, p: I.ticks[i].p };
          c.b += b;
          c.n += nn;
          c.o += o;
          c.mass += mass;
          cells.set(i, c);
        }
        const since = tickOfPatch.get(hero.since);
        s += `<a href="${url(hero)}"><text class="mx-n" x="${labelW - 10}" y="${y + 11}">${esc(heroName(hero))}</text></a>`;
        if (since > 0) s += `<rect class="mx-pre" x="${labelW}" y="${y + 1}" width="${(since * cw - 1).toFixed(1)}" height="${rh - 3}"/>`;
        s += `<line class="mx-l" x1="${(labelW + since * cw).toFixed(1)}" x2="${W - 4}" y1="${y + rh / 2 - 0.5}" y2="${y + rh / 2 - 0.5}"/>`;
        for (const [i, c] of cells) {
          const x = labelW + i * cw + 1;
          const w = Math.max(3, cw - 2);
          const all = c.b + c.n + c.o;
          const half = (rh - 3) / 2;
          const op = (k) => (k >= 3 ? 1 : k === 2 ? 0.8 : 0.58);
          let cell = '';
          if (c.mass && c.mass === all) cell = `<rect class="mx-g" x="${x.toFixed(1)}" y="${y + 1}" width="${w.toFixed(1)}" height="${rh - 3}" rx="1"/>`;
          else {
            if (c.b) cell += `<rect class="mx-b" opacity="${op(c.b)}" x="${x.toFixed(1)}" y="${y + 1}" width="${w.toFixed(1)}" height="${(c.n ? half - 0.5 : rh - 3).toFixed(1)}" rx="1"/>`;
            if (c.n) cell += `<rect class="mx-r" opacity="${op(c.n)}" x="${x.toFixed(1)}" y="${(c.b ? y + 1 + half + 0.5 : y + 1).toFixed(1)}" width="${w.toFixed(1)}" height="${(c.b ? half - 0.5 : rh - 3).toFixed(1)}" rx="1"/>`;
            if (!c.b && !c.n) cell = `<rect class="mx-o" x="${(x + w / 2 - 1.5).toFixed(1)}" y="${y + rh / 2 - 2}" width="3" height="3"/>`;
          }
          s += `<a href="${url(hero, c.p)}" class="mx-c" data-h="${hero.slug}" data-i="${i}" data-c="${c.b},${c.n},${c.o}">${cell}<rect class="hit" x="${(x - 1).toFixed(1)}" y="${y}" width="${cw.toFixed(1)}" height="${rh}"/></a>`;
        }
        y += rh;
      }
      y += 8;
    }
    // epoch rules across the whole chart
    for (const e of I.epochs) {
      const i = I.ticks.findIndex((x) => x.p === e.p);
      if (i > 0) s = `<line class="mx-e" x1="${(labelW + i * cw).toFixed(1)}" x2="${(labelW + i * cw).toFixed(1)}" y1="14" y2="${y}"/>` + s;
    }
    mxBox.innerHTML = `<svg width="${W}" height="${y}" viewBox="0 0 ${W} ${y}" role="img" aria-label="${esc(t('matrix'))}">${s}</svg>`;
  }
  mxBox.addEventListener('pointermove', (ev) => {
    const c = ev.target.closest?.('.mx-c');
    if (!c) return hideTip();
    const hero = heroes.find((x) => x.slug === c.dataset.h);
    const tick = I.ticks[+c.dataset.i];
    const [b, n, o] = c.dataset.c.split(',').map(Number);
    showTip(
      `<div class="tip-h"><b>${esc(heroName(hero))}</b><span>${esc(patchShort(I, tick.p))} · ${P[tick.p].d}</span></div>` +
        `<p class="tip-s">${b ? `${glyph({ tone: 'buff' })}${b} ` : ''}${n ? `${glyph({ tone: 'nerf' })}${n} ` : ''}${o ? `${glyph({ tone: 'shift' })}${o}` : ''}</p>`,
      ev.clientX,
      ev.clientY,
    );
  });
  mxBox.addEventListener('pointerleave', hideTip);

  root.replaceChildren(h('div', { class: 'home' }, h('div', { class: 'home-top' }, roster, latest), matrix));
  drawMatrix();
  let raf = 0;
  let lastW = mxBox.clientWidth;
  new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (mxBox.clientWidth !== lastW) (lastW = mxBox.clientWidth), drawMatrix();
    });
  }).observe(mxBox);
}

