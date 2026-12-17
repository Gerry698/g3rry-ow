// Entry: the frame around every page, the router, and the language switch.
//
// Every page has its own HTML file (so links can be shared and opened cold), but once the site is open, moving
// between pages and switching language happen in place: the new view is drawn inside a view transition, so nothing
// flashes and the hero's portrait travels from the roster to the page.
import { BOOT, h, getJSON, lang, setLang, t, heroName, transition, hideTip } from './lib.js';

const main = document.getElementById('main');
const top = document.getElementById('top');
const foot = document.getElementById('foot');
let I;
let route = null;
let dispose = null;

const parse = (url) => {
  const u = new URL(url, location.href);
  const seg = u.pathname.replace(/^\/+|\/+$/g, '');
  if (!seg || seg === 'index.html') return { page: 'home', url: u };
  return I.heroes.some((x) => x.slug === seg) ? { page: 'hero', slug: seg, url: u } : { page: 'lost', url: u };
};

// ---- frame ----------------------------------------------------------------------------------------------------------
let palette = null;
const loadSearch = () => (palette ??= import('./search.js').then((m) => m.createSearch(I, go)));
async function openSearch() {
  (await loadSearch()).open();
}
function frame() {
  const langBtn = (code, label) => h('button', { type: 'button', 'aria-pressed': String(lang === code), onclick: () => switchLang(code) }, label);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  top.replaceChildren(
    h('a', { class: 'brand', href: '/' }, h('i', { class: 'brand-m', 'aria-hidden': 'true' }), h('span', { class: 'brand-t' }, t('brand'))),
    h(
      'button',
      { class: 'find', type: 'button', onclick: openSearch, 'aria-label': t('search') },
      h('span', { class: 'find-ic', html: '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m10.500 10.500 3.700 3.700" stroke="currentColor" stroke-width="1.600" stroke-linecap="round"/></svg>' }),
      h('span', { class: 'find-t' }, t('search')),
      h('kbd', {}, mac ? '⌘K' : 'Ctrl K'),
    ),
    h('div', { class: 'lang', role: 'group', 'aria-label': 'Language' }, langBtn('zh', '中文'), langBtn('en', 'EN')),
  );
  foot.replaceChildren(
    h(
      'p',
      {},
      `${t('sources')}: `,
      h('a', { href: 'https://overwatch.blizzard.com/en-us/news/patch-notes/', target: '_blank', rel: 'noopener' }, t('blizzardNotes')),
      ' · ',
      h('a', { href: 'https://overwatch.fandom.com/', target: '_blank', rel: 'noopener' }, 'Overwatch Wiki'),
      h('span', { class: 'foot-sep' }),
      `${t('dataAsOf')} ${I.patches.at(-1).d}`,
      h('span', { class: 'foot-sep' }),
      h('a', { href: 'https://g3rry.com/' }, 'g3rry.com'),
    ),
    h('p', { class: 'foot-r' }, t('rights')),
  );
}
function title() {
  const site = lang === 'zh' ? '守望先锋平衡时间线' : 'Overwatch Balance Timeline';
  const hero = route?.page === 'hero' ? I.heroes.find((x) => x.slug === route.slug) : null;
  document.title = hero ? `${heroName(hero)} · ${site}` : site;
}

// ---- pages ----------------------------------------------------------------------------------------------------------
async function prepare(r) {
  if (r.page === 'hero') {
    const [mod, data] = await Promise.all([import('./hero.js'), getJSON(`/heroes/${r.slug}.json`)]);
    return (keep) => mod.renderHero(main, I, data, { go, keep });
  }
  if (r.page === 'home') {
    const mod = await import('./home.js');
    return () => mod.renderHome(main, I, { go, openSearch });
  }
  return () => {
    main.replaceChildren(h('div', { class: 'lost' }, h('h1', {}, '404'), h('p', {}, t('notFound')), h('a', { class: 'lk', href: '/' }, `${t('home')} →`)));
    return null;
  };
}
function draw(render, keep = false) {
  hideTip();
  dispose?.();
  frame();
  document.body.dataset.page = route.page;
  dispose = render(keep) ?? null;
  title();
}

/** Go to a page of the site without leaving the document. */
async function go(href, { push = true, from = null, scroll = 0 } = {}) {
  const next = parse(href);
  const leaving = route;
  let render;
  try {
    render = await prepare(next);
  } catch (error) {
    console.error(error);
    location.href = href; // the plain way still works
    return;
  }
  // the portrait the reader clicked, or the one they are coming back to, is one picture across the change
  const PT = 'hero-pt';
  if (leaving?.page === 'hero') from = null; // the page already holds the picture of that name
  if (from) from.style.viewTransitionName = PT;
  await transition(() => {
    if (push) {
      history.replaceState({ ...(history.state ?? {}), y: scrollY }, '');
      history.pushState({}, '', next.url.pathname + next.url.search + next.url.hash);
    }
    if (from) from.style.viewTransitionName = '';
    route = next;
    draw(render);
    if (next.page === 'home' && leaving?.page === 'hero') {
      const back = main.querySelector(`a.tile[href="/${leaving.slug}/"] .pt`);
      if (back) {
        back.style.viewTransitionName = PT;
        setTimeout(() => (back.style.viewTransitionName = ''), 700);
      }
    }
    if (!(push && next.page === 'hero' && next.url.hash)) scrollTo(0, scroll); // a page opened on one of its rows has placed itself
  });
}

async function switchLang(code) {
  if (lang === code) return;
  const render = await prepare(route);
  // The page keeps its place by what the reader is looking at, not by a number of pixels: lines wrap differently in
  // the other language. The two drawings have the same parts in the same order.
  const PARTS = '#main [data-id], #main .grp, #main section, #main .lp';
  const y = scrollY;
  const at = [...document.querySelectorAll(PARTS)].findIndex((el) => el.getBoundingClientRect().top >= 64);
  const was = at >= 0 ? document.querySelectorAll(PARTS)[at].getBoundingClientRect().top : 0;
  document.documentElement.classList.add('vt-lang');
  await transition(() => {
    setLang(code);
    draw(render, true);
    scrollTo(0, y);
    const now = y > 0 && at >= 0 ? document.querySelectorAll(PARTS)[at] : null;
    if (now) scrollBy(0, now.getBoundingClientRect().top - was);
  });
  document.documentElement.classList.remove('vt-lang');
}

// ---- wiring ---------------------------------------------------------------------------------------------------------
const internal = (a) => a && a.origin === location.origin && !a.target && !a.hasAttribute('download') && /^\/(?:[\w-]+\/)?$/.test(a.pathname);
document.addEventListener('click', (ev) => {
  if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const a = ev.target.closest?.('a[href]');
  if (!internal(a)) return;
  ev.preventDefault();
  go(a.href, { from: a.querySelector('.pt') });
});
const warm = (ev) => {
  if (ev.target.closest?.('.find, .intro-find')) loadSearch().then((x) => x.load());
  const a = ev.target.closest?.('a[href]');
  if (!internal(a)) return;
  const r = parse(a.href);
  if (r.page === 'hero') {
    import('./hero.js');
    getJSON(`/heroes/${r.slug}.json`).catch(() => {});
  }
};
document.addEventListener('pointerover', warm, { passive: true });
document.addEventListener('focusin', warm);
addEventListener('popstate', (ev) => go(location.href, { push: false, scroll: ev.state?.y ?? 0 }));
history.scrollRestoration = 'manual';
document.addEventListener('keydown', (ev) => {
  const typing = ev.target.closest?.('input, textarea, select, [contenteditable]');
  if ((ev.key === '/' && !typing) || (ev.key.toLowerCase() === 'k' && (ev.metaKey || ev.ctrlKey))) {
    ev.preventDefault();
    openSearch();
  }
});

I = await getJSON('/index.json');
route = parse(location.href);
try {
  draw(await prepare(route));
} catch (error) {
  console.error(error);
  frame();
  main.replaceChildren(h('div', { class: 'lost' }, h('h1', {}, '—'), h('p', {}, String(error.message ?? error))));
}
document.documentElement.classList.add('ready');
// the search panel is made while nothing else is going on, so the first keystroke after Ctrl K is not lost
(window.requestIdleCallback ?? setTimeout)(() => loadSearch());
