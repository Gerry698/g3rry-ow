// Search across both languages: heroes, abilities, perks and the rows of their numbers.
//
// A query matches by spelling (English words, Chinese characters), by sound (pinyin, typed as letters or implied by
// the characters: 索解恩 finds 索杰恩) and, failing those, by nearness (a letter or two off). Several words narrow
// down: "ana damage", "安娜 伤害".
import { h, esc, getJSON, lang, t, heroName, L, tKind, tField } from './lib.js';
import { key } from './snap.js';

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const HAN = /[㐀-鿿]/;
// what players type for what the game calls something else
const ALIAS = {
  rez: 'resurrect', res: 'resurrect', nade: 'grenade', cd: 'cooldown', dmg: 'damage', hp: 'health', hitbox: 'hit volume', bubble: 'barrier',
  血量: '生命值', 血: '生命值', 攻速: '射速', 判定: '判定体积', 蓝盾: '护盾', 黄甲: '护甲',
  // names the players use
  hog: 'roadhog', rat: 'junkrat', mccree: 'cassidy', cree: 'cassidy', hammond: 'wrecking ball', jq: 'junker queen', lw: 'lifeweaver', weaver: 'lifeweaver', dva: 'd.va',
  仓鼠: '破坏球', 球: '破坏球', 麦克雷: '卡西迪', 麦爹: '卡西迪', 牛仔: '卡西迪', 大锤: '莱因哈特', 小锤: '布丽吉塔', 猩猩: '温斯顿', 猪: '路霸', 屠夫: '路霸',
  毛妹: '查莉娅', 和尚: '禅雅塔', 法鸡: '法老之鹰', 寡妇: '黑百合', 小美: '美', 老鼠: '狂鼠', 闪光: '猎空', 铁拳: '末日铁拳', dj: '卢西奥', 女王: '渣客女王', 男爵: '巴蒂斯特', 堡垒: '堡垒',
};
// a word that names a kind of thing rather than a thing: "ana ult", "安娜 大招", "sojourn perks"
const KINDS = { ult: 'ultimate', ultimate: 'ultimate', 大招: 'ultimate', 终极: 'ultimate', 终极技能: 'ultimate', passive: 'passive', 被动: 'passive', weapon: 'weapon', 武器: 'weapon', perk: 'perk', perks: 'perk', 威能: 'perk' };

/** Smallest edit distance between `q` and any stretch of `text` (transpositions count once). */
function near(q, text, max) {
  const n = q.length;
  let prev2 = null;
  let prev = new Array(n + 1);
  for (let i = 0; i <= n; i++) prev[i] = i;
  let best = prev[n];
  for (let j = 1; j <= text.length; j++) {
    const cur = new Array(n + 1);
    cur[0] = 0; // a match may start anywhere in the text
    for (let i = 1; i <= n; i++) {
      const cost = q[i - 1] === text[j - 1] ? 0 : 1;
      cur[i] = Math.min(prev[i - 1] + cost, prev[i] + 1, cur[i - 1] + 1);
      if (prev2 && i > 1 && j > 1 && q[i - 1] === text[j - 2] && q[i - 2] === text[j - 1]) cur[i] = Math.min(cur[i], prev2[i - 2] + 1);
    }
    if (cur[n] < best) best = cur[n];
    prev2 = prev;
    prev = cur;
  }
  return best <= max ? best : -1;
}

export function createSearch(I, go) {
  // The panel is there at once and takes what is typed; what it looks through arrives behind it.
  const sound = new Map();
  let entries = [];
  let loaded = null;
  const load = () =>
    (loaded ??= Promise.all([getJSON('/search.json'), getJSON('/py.json')]).then(([S, PY]) => {
      for (const [syllable, chars] of Object.entries(PY)) for (const c of chars) sound.set(c, syllable);
      const heroField = I.heroes.map((hero) => field(hero.name, hero.zh));
      entries = S.e.map(([kind, hi, en, zh, target, pen, pzh, extra]) => ({
        kind,
        hero: I.heroes[hi],
        own: field(en, zh),
        parents: kind === 0 ? [] : [heroField[hi], ...(pen ? [field(pen, pzh)] : [])],
        target,
        extra,
      }));
      if (!veil.hidden) paint();
    }));
  const pinyin = (s) => {
    let full = '';
    let initials = '';
    for (const c of s ?? '') {
      const p = sound.get(c);
      if (p) (full += p), (initials += p[0]);
      else if (/[a-z0-9]/i.test(c)) (full += c.toLowerCase()), (initials += c.toLowerCase());
    }
    return [full, initials];
  };
  const field = (en, zh) => {
    const f = fold(en ?? '');
    const [py, pi] = pinyin(zh);
    return { en, zh: zh ?? '', words: f.split(/[^a-z0-9]+/).filter(Boolean), sq: f.replace(/[^a-z0-9]/g, ''), py, pi };
  };

  // how well one word of the query fits one name: 0 = not at all; under 60 = only by nearness
  function fit(tok, F) {
    if (tok.han) {
      if (F.zh) {
        if (F.zh === tok.raw) return 120;
        if (F.zh.startsWith(tok.raw)) return 104;
        if (F.zh.includes(tok.raw)) return 94;
      }
      // the wrong character with the right sound is a slip, so it ranks as a near miss, above a misspelling
      if (tok.py.length < 4 || !F.py) return 0;
      if (F.py === tok.py) return 58;
      if (F.py.startsWith(tok.py)) return 55;
      if (F.py.includes(tok.py)) return 52;
      const d = tok.py.length >= 5 ? near(tok.py, F.py, tok.py.length >= 8 ? 2 : 1) : -1;
      return d > 0 ? 50 - d * 8 : 0;
    }
    const q = tok.sq;
    if (!q) return 0;
    if (F.sq === q) return 118;
    if (F.words.includes(q)) return 108;
    if (F.sq.startsWith(q)) return 100;
    if (F.words.some((w) => w.startsWith(q))) return 92;
    if (q.length >= 4 && F.sq.includes(q)) return 76;
    if (q.length >= 2 && F.py) {
      if (F.py === q) return 84;
      if (F.pi === q) return 72;
      if (F.py.startsWith(q)) return 70;
      if (q.length >= 3 && F.pi.startsWith(q)) return 62;
      if (q.length >= 4 && F.py.includes(q)) return 60;
    }
    if (q.length < 4) return 0;
    const max = q.length >= 7 ? 2 : 1;
    let d = near(q, F.sq, max);
    if (d < 0 && F.py) d = near(q, F.py, max);
    return d > 0 ? 50 - d * 8 : 0;
  }

  function tokens(query) {
    const out = [];
    for (let raw of query.trim().split(/[\s,，、·:：>›/]+/).filter(Boolean)) {
      // "安娜伤害": a hero's name glued to what is asked about them
      if (HAN.test(raw)) {
        const hero = I.heroes.find((x) => x.zh && raw.length > x.zh.length && raw.startsWith(x.zh));
        if (hero) {
          out.push(make(hero.zh));
          raw = raw.slice(hero.zh.length);
        }
      }
      out.push(make(raw));
    }
    return out;
  }
  const make = (raw, alias = true) => {
    const tok = { raw, han: HAN.test(raw), sq: fold(raw).replace(/[^a-z0-9]/g, ''), py: pinyin(raw)[0] };
    const word = fold(raw);
    tok.kind = KINDS[word];
    if (alias && ALIAS[word]) tok.alt = make(ALIAS[word], false);
    return tok;
  };
  const fitAny = (tok, F) => (tok.alt ? Math.max(fit(tok, F), fit(tok.alt, F)) : fit(tok, F));
  const isKind = (tok, e) => tok.kind && (tok.kind === 'perk' ? e.kind === 2 : e.kind === 1 && e.extra === tok.kind);

  // every word must fit; `skip` leaves one word out, for a query with a word nothing answers to
  function match(toks, skip = -1) {
    const hits = [];
    const n = toks.length - (skip >= 0 ? 1 : 0);
    for (const e of entries) {
      let total = 0;
      let own = 0;
      let weakest = 999;
      let ok = true;
      for (let i = 0; i < toks.length; i++) {
        if (i === skip) continue;
        const tok = toks[i];
        const a = Math.max(fitAny(tok, e.own), isKind(tok, e) ? 88 : 0);
        let b = 0;
        for (const p of e.parents) b = Math.max(b, fitAny(tok, p));
        // a name of its own counts in full; the hero or ability it belongs to only helps to narrow down
        const s = a >= b * 0.6 ? a : b >= 34 ? b * 0.6 : 0;
        if (!s) {
          ok = false;
          break;
        }
        if (a >= b * 0.6) own++;
        weakest = Math.min(weakest, a >= b * 0.6 ? a : b);
        total += s;
      }
      if (!ok || !own) continue;
      hits.push({ e, score: total / n + [20, 7, 6, 0][e.kind] - Math.min(6, e.own.sq.length / 8), weakest, loose: weakest < 60 });
    }
    return hits;
  }
  function find(query) {
    const toks = tokens(query);
    if (!toks.length) return { hits: [], loose: false };
    let hits = match(toks);
    let partial = false;
    if (!hits.length && toks.length > 1) {
      // nothing answers to all of it: what answers to all but one word
      partial = true;
      const best = new Map();
      for (let skip = toks.length - 1; skip >= 0; skip--) for (const x of match(toks, skip)) if (!best.has(x.e) || best.get(x.e).score < x.score) best.set(x.e, x);
      hits = [...best.values()];
    }
    hits.sort((a, b) => b.score - a.score);
    const firm = hits.filter((x) => !x.loose);
    // near misses only when nothing matches outright, and then only the nearest of them
    const nearest = hits.reduce((m, x) => Math.max(m, x.weakest), 0);
    const list = firm.length ? firm : hits.filter((x) => x.score >= hits[0].score - 10 && x.weakest >= nearest - 8);
    return { hits: list.slice(0, 40), loose: list.length > 0 && (partial || !firm.length) };
  }

  // ---- the panel
  const input = h('input', { class: 'sr-i', type: 'text', placeholder: t('search'), 'aria-label': t('search'), autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' });
  const list = h('div', { class: 'sr-l', role: 'listbox' });
  const hint = h('p', { class: 'sr-h' });
  const foot = h('p', { class: 'sr-f' }, t('hintKeys'));
  const panel = h('div', { class: 'sr-p', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('search') }, h('div', { class: 'sr-top' }, input, h('kbd', {}, 'Esc')), hint, list, foot);
  const veil = h('div', { class: 'sr', hidden: true }, panel);
  document.body.append(veil);
  let shown = [];
  let cur = 0;
  const KIND = ['kHero', 'kAbility', 'kPerk', 'kStat'];
  const icons = (slug) => new Set(I.img?.ability?.[slug] ?? []);
  const hrefOf = (e) => `/${e.hero.slug}/${e.target ? `#${encodeURIComponent(e.target)}` : ''}`;

  function row({ e }, i) {
    const name = lang === 'zh' && e.own.zh ? e.own.zh : e.own.en;
    const other = lang === 'zh' ? e.own.en : e.own.zh;
    let pic;
    if (e.kind === 0) pic = I.img?.hero?.includes(e.hero.slug) ? h('img', { class: 'sr-pt', src: `/img/hero/${e.hero.slug}.webp`, alt: '', width: 44, height: 44 }) : h('span', { class: 'sr-pt' });
    else {
      const k = key((e.kind === 3 ? e.parents[1]?.en ?? '' : e.own.en).split(/\s[-–—]\s|\s*\(/)[0]);
      pic = icons(e.hero.slug).has(k) ? h('img', { class: 'sr-ic', src: `/img/ability/${e.hero.slug}/${k}.webp`, alt: '', width: 32, height: 32 }) : h('span', { class: 'sr-ic sr-ic-none' });
    }
    const path = e.kind === 0 ? `${t(e.hero.role)}` : [heroName(e.hero), e.kind === 3 && e.parents[1] ? (lang === 'zh' && e.parents[1].zh ? e.parents[1].zh : e.parents[1].en) : null].filter(Boolean).join(' › ');
    return h(
      'a',
      { class: `sr-o${i === cur ? ' on' : ''}`, href: hrefOf(e), role: 'option', 'aria-selected': String(i === cur), data: { i } },
      pic,
      h('span', { class: 'sr-n' }, h('b', {}, name), other && other !== name ? h('i', {}, other) : null),
      h('span', { class: 'sr-w' }, path),
      h('span', { class: `sr-k${e.kind === 3 && e.extra ? ' sr-v' : ''}` }, e.kind === 3 && e.extra ? (Array.isArray(e.extra) ? e.extra[lang === 'zh' ? 1 : 0] : e.extra) : e.kind && e.extra ? tKind(e.extra) : t(KIND[e.kind])),
    );
  }
  function paint() {
    const q = input.value;
    if (!q.trim()) {
      shown = [];
      list.replaceChildren();
      hint.textContent = t('tryThese');
      hint.hidden = false;
      return;
    }
    if (!entries.length) return; // still on its way: painted when it lands
    const { hits, loose } = find(q);
    shown = hits;
    cur = Math.min(cur, Math.max(0, hits.length - 1));
    hint.textContent = hits.length ? (loose ? t('closest') : '') : t('noHits');
    hint.hidden = !hint.textContent;
    list.replaceChildren(...hits.map(row));
  }
  const mark = () => {
    for (const node of list.children) {
      const on = +node.dataset.i === cur;
      node.classList.toggle('on', on);
      node.setAttribute('aria-selected', String(on));
      if (on) node.scrollIntoView({ block: 'nearest' });
    }
  };
  const close = () => {
    veil.hidden = true;
    document.documentElement.classList.remove('sr-open');
  };
  const pick = (i) => {
    const hit = shown[i];
    if (!hit) return;
    close();
    go(hrefOf(hit.e));
  };
  input.addEventListener('input', () => {
    cur = 0;
    paint();
  });
  input.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (shown.length) cur = (cur + (ev.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      mark();
      ev.preventDefault();
    } else if (ev.key === 'Enter') {
      pick(cur);
      ev.preventDefault();
    } else if (ev.key === 'Escape') close();
  });
  list.addEventListener('pointermove', (ev) => {
    const o = ev.target.closest('.sr-o');
    if (o && +o.dataset.i !== cur) {
      cur = +o.dataset.i;
      mark();
    }
  });
  list.addEventListener('click', (ev) => {
    const o = ev.target.closest('.sr-o');
    if (!o || ev.metaKey || ev.ctrlKey) return;
    ev.preventDefault();
    ev.stopPropagation();
    pick(+o.dataset.i);
  });
  veil.addEventListener('pointerdown', (ev) => ev.target === veil && close());

  return {
    open() {
      load();
      // the words follow the language of the page, which may have changed since the panel was made
      input.placeholder = t('search');
      input.setAttribute('aria-label', t('search'));
      panel.setAttribute('aria-label', t('search'));
      foot.textContent = t('hintKeys');
      veil.hidden = false;
      document.documentElement.classList.add('sr-open');
      input.value = '';
      cur = 0;
      paint();
      input.focus();
    },
    load,
    find,
  };
}
