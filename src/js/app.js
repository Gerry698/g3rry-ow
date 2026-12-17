// Entry: the frame around every page (name, hero finder, language, footer) and the choice of page.
import { BOOT, h, getJSON, lang, setLang, t, heroName, portrait } from './lib.js';

const main = document.getElementById('main');
const top = document.getElementById('top');
const foot = document.getElementById('foot');

function frame(I) {
  // ---- hero finder: type, arrow, enter
  const input = h('input', { class: 'find-i', type: 'search', placeholder: t('search'), 'aria-label': t('search'), autocomplete: 'off', spellcheck: 'false' });
  const list = h('div', { class: 'find-l', hidden: true, role: 'listbox' });
  let hits = [];
  let cur = 0;
  const paint = () => {
    list.replaceChildren(
      ...hits.map((hero, i) =>
        h('a', { class: `find-o${i === cur ? ' on' : ''}`, href: `/${hero.slug}/`, role: 'option', 'aria-selected': String(i === cur) }, portrait(I, hero), h('span', {}, heroName(hero)), h('i', {}, t(hero.role))),
      ),
    );
    list.hidden = !hits.length;
  };
  const search = () => {
    const q = input.value.trim().toLowerCase();
    const flat = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    hits = q
      ? I.heroes
          .map((hero) => {
            const names = [flat(hero.name), hero.zh ?? '', hero.slug];
            const rank = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.includes(q)) ? 1 : 2;
            return { hero, rank };
          })
          .filter((x) => x.rank < 2)
          .sort((a, b) => a.rank - b.rank)
          .slice(0, 8)
          .map((x) => x.hero)
      : [];
    cur = 0;
    paint();
  };
  input.addEventListener('input', search);
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      cur = (cur + (ev.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length);
      paint();
      ev.preventDefault();
    } else if (ev.key === 'Enter' && hits[cur]) location.href = `/${hits[cur].slug}/`;
    else if (ev.key === 'Escape') {
      input.value = '';
      search();
      input.blur();
    }
  });
  input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 150));
  input.addEventListener('focus', () => hits.length && (list.hidden = false));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === '/' && !ev.target.closest('input, textarea')) {
      ev.preventDefault();
      input.focus();
    }
  });

  const langBtn = (code, label) =>
    h(
      'button',
      {
        type: 'button',
        'aria-pressed': String(lang === code),
        onclick: () => {
          if (lang === code) return;
          setLang(code);
          const u = new URL(location.href);
          u.searchParams.delete('lang');
          location.replace(u);
        },
      },
      label,
    );
  top.replaceChildren(
    h('a', { class: 'brand', href: '/' }, h('i', { class: 'brand-m', 'aria-hidden': 'true' }), h('span', { class: 'brand-t' }, t('brand')), h('span', { class: 'brand-s' }, t('brandSub'))),
    h('div', { class: 'find' }, input, h('kbd', {}, '/'), list),
    h('div', { class: 'lang', role: 'group', 'aria-label': 'Language' }, langBtn('zh', '中'), langBtn('en', 'EN')),
  );
  foot.replaceChildren(
    h('p', {}, t('footer1')),
    h('p', {}, t('footer2')),
    h('p', { class: 'foot-m' }, `${t('dataAsOf')} ${I.generated} · ${I.patches.at(-1).id} · `, t('partOf'), ' ', h('a', { href: 'https://g3rry.com/' }, 'g3rry.com')),
  );
}

async function start(I) {
  frame(I);
  document.body.dataset.page = BOOT.page;
  try {
    if (BOOT.page === 'hero') {
      const { renderHero } = await import('./hero.js');
      await renderHero(main, I, BOOT.slug);
    } else if (BOOT.page === 'home') {
      const { renderHome } = await import('./home.js');
      renderHome(main, I);
    } else {
      main.replaceChildren(h('div', { class: 'lost' }, h('h1', {}, '404'), h('p', {}, t('notFound')), h('a', { class: 'lk', href: '/' }, `${t('home')} →`)));
    }
  } catch (error) {
    console.error(error);
    main.replaceChildren(h('div', { class: 'lost' }, h('h1', {}, '—'), h('p', {}, String(error.message ?? error))));
  }
}

start(await getJSON('/index.json'));
