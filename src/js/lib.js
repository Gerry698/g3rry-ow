// Shared pieces: DOM helper, language, labels for seasons and patches, the marks of the timeline, the tooltip.

import { FIELD } from './fields.js';

export const BOOT = window.__OW ?? { a: '', d: '/data', page: 'home' };

export function h(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'data') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') for (const [p, val] of Object.entries(v)) p.startsWith('--') ? node.style.setProperty(p, val) : (node.style[p] = val);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) node.append(kid);
  return node;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const jsonCache = new Map();
/** Data files never change under one build: each is fetched once. */
export function getJSON(path) {
  if (!jsonCache.has(path)) {
    jsonCache.set(
      path,
      fetch(BOOT.d + path).then((res) => {
        if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
        return res.json();
      }),
    );
    jsonCache.get(path).catch(() => jsonCache.delete(path));
  }
  return jsonCache.get(path);
}

// ---- language -------------------------------------------------------------------------------------------------------
const STRINGS = {
  en: {
    brand: 'Balance Timeline',
    tagline: 'Every buff and nerf of every Overwatch hero, patch by patch.',
    search: 'Search heroes, abilities, perks, stats',
    searchShort: 'Search',
    tank: 'Tank',
    damage: 'Damage',
    support: 'Support',
    latest: 'Latest patch',
    roster: 'Heroes',
    ledger: 'Balance ledger',
    live: 'Live',
    launch: 'Season start',
    mid: 'Midseason',
    hotfix: 'Hotfix',
    season: (n) => `Season ${n}`,
    buffs: 'buffs',
    nerfs: 'nerfs',
    buff: 'Buff',
    nerf: 'Nerf',
    shift: 'Change',
    new: 'New',
    removedTone: 'Removed',
    other: 'other',
    changesIn: 'In this patch',
    lastChange: 'Latest change',
    noChangesYet: (name) => `No change to ${name} on record up to this patch.`,
    notes: 'Patch notes',
    asOf: 'As of',
    toLive: 'Back to live',
    prev: 'Previous patch',
    next: 'Next patch',
    table: 'Kit',
    log: 'Change log',
    changedOnly: 'Changed only',
    hotfixes: 'Hotfixes',
    all: 'All',
    sincePerks: 'Since perks',
    lastN: (n) => `Last ${n} seasons`,
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    general: 'General',
    globalRow: 'All heroes · role',
    changes: 'Behaviour',
    perks: 'Perks',
    minor: 'Minor',
    major: 'Major',
    retired: 'Retired',
    fromNotes: 'Read from the patch notes: this number is not on the hero card.',
    liveIs: 'Live',
    startGuess: 'Arrival not announced in the notes: placed where its slot had room.',
    endGuess: 'Removal not announced in the notes: placed where its slot was refilled.',
    removed: 'Removed',
    toKit: 'Moved into the base kit',
    movedTo: (slot) => `Moved to ${slot}`,
    formerly: 'Formerly',
    since: 'since',
    now: 'now',
    notYet: 'Not in the game yet',
    gapNote: 'The notes skip a step here: the old value does not match the last one recorded.',
    global: 'Given to many heroes at once',
    noHistory: 'No recorded change since Overwatch 2 launched.',
    lines: 'changes',
    notFound: 'No such page.',
    home: 'All heroes',
    sources: 'Sources',
    blizzardNotes: 'Blizzard patch notes',
    dataAsOf: 'Through',
    rights: 'Overwatch and its art belong to Blizzard Entertainment.',
    wikiNewer: 'The hero card is behind the notes here; the notes’ value is shown.',
    unchanged: 'Never changed',
    heroesChanged: (n) => `${n} heroes changed`,
    leanBuff: 'mostly buffed',
    leanNerf: 'mostly nerfed',
    range: 'Range',
    sort: 'Sort',
    sortRole: 'By role',
    sortNet: 'Net buffs',
    sortCount: 'Most changed',
    total: 'Total',
    hero: 'Hero',
    openHero: 'Open hero page',
    loading: 'Loading',
    nothing: 'No change',
    kHero: 'Hero',
    kAbility: 'Ability',
    kPerk: 'Perk',
    kStat: 'Stat',
    noHits: 'Nothing found.',
    closest: 'No exact match. Closest results:',
    hintKeys: '↑↓ to move · Enter to open · Esc to close',
    tryThese: 'Try a hero, an ability, a perk or a stat, in English, Chinese or pinyin: “ana”, “sleep dart”, “冷却时间”, “suojieen”.',
    filterAll: 'All',
    halfStart: 'start',
    halfMid: 'mid',
    sweepOf: (what, n) => `${what}: one change across ${n} heroes`,
    hitVolumes: 'Hit volumes',
    records: 'By the numbers',
    recScope: (from, to, patches, lines) => `${from} to ${to} · ${patches} patches · ${lines} changes`,
    recNerfed: 'Most nerfed',
    recBuffed: 'Most buffed',
    recTouched: 'Most changed',
    recSpared: 'Least nerfed',
    recLaunch: 'launch roster',
    recNoBuff: 'Longest without a buff',
    recNoNerf: 'Longest without a nerf',
    recAbility: 'Most changed ability',
    recNumber: 'Most changed number',
    recPatch: 'Biggest patches',
    uLines: 'changes',
    uTimes: 'times',
    lastBuff: 'last buff',
    lastNerf: 'last nerf',
    nHeroes: (n) => `${n} heroes`,
    key_: { 'primary fire': 'Primary fire', 'secondary fire': 'Secondary fire', 'ability 1': 'Ability 1', 'ability 2': 'Ability 2', 'ability 3': 'Ability 3', ultimate: 'Ultimate', crouch: 'Crouch', jump: 'Jump', reload: 'Reload', 'quick melee': 'Melee' },
    kind: { weapon: 'Weapon', ability: 'Ability', ultimate: 'Ultimate', passive: 'Passive', minor: 'Minor perk', major: 'Major perk', hero: 'Hero' },
    variant: {},
    field: FIELD.en,
    unit: { s: 's', m: 'm', 'm/s': 'm/s', '/s': '/s', hp: 'hp' },
    epochShort: (i) => ['Overwatch 2', 'Season 9 overhaul', 'Perks', '2026'][i],
  },
  zh: {
    brand: '平衡时间线',
    tagline: '《守望先锋》每位英雄的每一次增强与削弱，逐个补丁。',
    search: '搜索英雄、技能、威能、数值',
    searchShort: '搜索',
    tank: '重装',
    damage: '输出',
    support: '支援',
    latest: '最新补丁',
    roster: '英雄',
    ledger: '平衡总览',
    live: '当前',
    launch: '赛季初',
    mid: '赛季中',
    hotfix: '热修',
    season: (n) => `第${n}赛季`,
    buffs: '增强',
    nerfs: '削弱',
    buff: '增强',
    nerf: '削弱',
    shift: '调整',
    new: '新增',
    removedTone: '移除',
    other: '其他',
    changesIn: '本次补丁',
    lastChange: '最近一次改动',
    noChangesYet: (name) => `截至这个补丁，${name}还没有改动记录。`,
    notes: '补丁说明',
    asOf: '截至',
    toLive: '回到当前',
    prev: '上一个补丁',
    next: '下一个补丁',
    table: '技能面板',
    log: '改动记录',
    changedOnly: '只看改过的',
    hotfixes: '热修',
    all: '全部',
    sincePerks: '威能以来',
    lastN: (n) => `近${n}个赛季`,
    zoomIn: '放大',
    zoomOut: '缩小',
    general: '基础',
    globalRow: '全体 · 职责改动',
    changes: '机制改动',
    perks: '威能',
    minor: '次级',
    major: '主要',
    retired: '已移除',
    fromNotes: '此数值读自补丁说明，英雄面板上没有这一项。',
    liveIs: '当前',
    startGuess: '补丁说明没有宣布它的加入：按栏位空出的时间放置。',
    endGuess: '补丁说明没有宣布它的移除：按栏位被替换的时间放置。',
    removed: '已移除',
    toKit: '并入基础技能',
    movedTo: (slot) => `改为${slot}威能`,
    formerly: '原名',
    since: '自',
    now: '至今',
    notYet: '尚未上线',
    gapNote: '补丁说明在这里缺了一步：旧值与上一次记录的新值对不上。',
    global: '同时发给多名英雄的改动',
    noHistory: '《守望先锋》“归来”上线以来没有改动记录。',
    lines: '条改动',
    notFound: '没有这个页面。',
    home: '全部英雄',
    sources: '来源',
    blizzardNotes: '暴雪官方补丁说明',
    dataAsOf: '更新至',
    rights: '《守望先锋》及其美术素材归暴雪娱乐所有。',
    wikiNewer: '英雄面板尚未跟上补丁说明，这里显示的是说明里的数值。',
    unchanged: '从未改动',
    heroesChanged: (n) => `${n} 名英雄有改动`,
    leanBuff: '偏增强',
    leanNerf: '偏削弱',
    range: '范围',
    sort: '排序',
    sortRole: '按职责',
    sortNet: '净增强',
    sortCount: '改动最多',
    total: '合计',
    hero: '英雄',
    openHero: '打开英雄页',
    loading: '加载中',
    nothing: '无改动',
    kHero: '英雄',
    kAbility: '技能',
    kPerk: '威能',
    kStat: '数值',
    noHits: '没有找到。',
    closest: '没有完全匹配，以下是最接近的结果：',
    hintKeys: '↑↓ 选择 · 回车打开 · Esc 关闭',
    tryThese: '可以搜英雄、技能、威能或数值，中文、英文、拼音都行：“安娜”“sleep dart”“冷却时间”“suojieen”。',
    filterAll: '全部',
    halfStart: '初',
    halfMid: '中',
    sweepOf: (what, n) => `${what}：一次调整 ${n} 名英雄`,
    hitVolumes: '判定体积',
    records: '数据统计',
    recScope: (from, to, patches, lines) => `${from} 至 ${to} · ${patches} 个补丁 · ${lines} 条改动`,
    recNerfed: '被削弱最多',
    recBuffed: '被增强最多',
    recTouched: '改动最多',
    recSpared: '被削弱最少',
    recLaunch: '开服英雄',
    recNoBuff: '最久没被增强',
    recNoNerf: '最久没被削弱',
    recAbility: '改动最多的技能',
    recNumber: '改得最多的一个数值',
    recPatch: '改动最大的补丁',
    uLines: '条',
    uTimes: '次',
    lastBuff: '上次增强',
    lastNerf: '上次削弱',
    nHeroes: (n) => `${n} 名英雄`,
    key_: { 'primary fire': '主要攻击模式', 'secondary fire': '辅助攻击模式', 'ability 1': '技能1', 'ability 2': '技能2', 'ability 3': '技能3', ultimate: '终极技能', crouch: '蹲伏', jump: '跳跃', reload: '装填', 'quick melee': '近身攻击' },
    kind: { weapon: '武器', ability: '技能', ultimate: '终极技能', passive: '被动技能', minor: '次级威能', major: '主要威能', hero: '英雄' },
    variant: {
      'Hip Fire': '腰射', ADS: '开镜', 'Primary Fire': '主要攻击模式', 'Secondary Fire': '辅助攻击模式', 'Recon Form': '侦察模式', 'Assault Form': '强攻模式',
      'Sentry Form': '哨卫模式', Mech: '机甲', Pilot: '驾驶员', 'Omnic Form': '智械形态', 'both forms': '两种形态', 'Nemesis Form': '天罚形态',
    },
    field: FIELD.zh,
    unit: { s: '秒', m: '米', 'm/s': '米/秒', '/s': '/秒', hp: '' },
    epochShort: (i) => ['守望先锋“归来”', '第9赛季大改', '威能上线', '2026'][i],
  },
};

export let lang = (() => {
  const asked = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try {
    saved = localStorage.getItem('ow.lang');
  } catch {
    /* private mode */
  }
  const pick = asked ?? saved ?? (navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en');
  return pick === 'zh' ? 'zh' : 'en';
})();
document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';

export function setLang(next) {
  lang = next;
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  try {
    localStorage.setItem('ow.lang', next);
  } catch {
    /* private mode: the choice lasts for the page */
  }
}

export function t(id, ...args) {
  const s = STRINGS[lang][id] ?? STRINGS.en[id] ?? id;
  return typeof s === 'function' ? s(...args) : s;
}
export const tField = (f) => STRINGS[lang].field[f] ?? STRINGS.en.field[f] ?? f.replace(/_/g, ' ');
export const tKind = (k) => STRINGS[lang].kind[k] ?? k;
export const tKey = (k) => STRINGS[lang].key_[k] ?? k;
export const tVariant = (v) => STRINGS[lang].variant[v] ?? v;
export const tUnit = (u) => STRINGS[lang].unit[u] ?? u ?? '';
const SWEEP_FIELD = { ultcost: 'ult_req', psize: 'pradius', firerate: 'fire_rate', cast: 'cast_time', reload: 'reload_time', falloff: 'damage_falloff_range', barrier: 'barrier_health', angle: 'view_angle' };
/** What a change handed to many heroes at once was about: "Knockback", "判定体积". */
export const sweepName = (k) => (k === 'hv' ? t('hitVolumes') : tField(SWEEP_FIELD[k] ?? k));
export const tTone = (tone) => t(tone === 'removed' ? 'removedTone' : tone);
/** The Chinese of a data string when the page is in Chinese and the data has it; the English otherwise. */
export const L = (o, en = 'name', zh = 'zh') => (lang === 'zh' && o?.[zh] ? o[zh] : o?.[en]);
export const heroName = (hero) => L(hero);
export const subroleName = (I, s) => (lang === 'zh' ? I.subroles?.[s]?.zh ?? s : s);
/** A value of the card in the page's language, with its tracked numbers at their places in that rendering. */
export function vL(v) {
  if (lang !== 'zh' || !v?.z) return v;
  if (!v._z) v._z = { s: v.z, n: v.n && v.za ? v.n.map((tok, i) => ({ ...tok, at: v.za[i] })) : undefined };
  return v._z;
}
/** A number with its unit, the way each language writes it: "6 s", "6秒". */
export function withUnit(v, u) {
  if (!u) return String(v);
  const unit = tUnit(u);
  if (!unit) return String(v);
  return u === '%' || u === '×' || u === '°' || lang === 'zh' ? `${v}${unit}` : `${v} ${unit}`;
}

// ---- seasons and patches --------------------------------------------------------------------------------------------
export function seasonShort(I, s) {
  const S = I.seasons[s];
  return S.era === '2026' ? `2026 S${S.n}` : `S${S.n}`;
}
export function seasonLong(I, s) {
  const S = I.seasons[s];
  return (S.era === '2026' ? '2026 · ' : '') + t('season', S.n);
}
export const kindName = (k) => t(k);
/** "S9 · Midseason" */
export const patchShort = (I, p) => `${seasonShort(I, I.patches[p].s)} · ${kindName(I.patches[p].k)}`;
export const patchLong = (I, p) => `${seasonLong(I, I.patches[p].s)} · ${kindName(I.patches[p].k)}`;

// ---- marks ----------------------------------------------------------------------------------------------------------
// Direction is carried by shape, scope by colour: a violet triangle is a buff or a nerf given to many heroes at once.
const SHAPES = {
  buff: '<path d="M8 2.6 14 13H2Z"/>',
  nerf: '<path d="M8 13.4 2 3h12Z"/>',
  shift: '<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z"/>',
  new: '<circle cx="8" cy="8" r="4.6"/>',
  removed: '<path d="M3.6 3.6 12.4 12.4M12.4 3.6 3.6 12.4" fill="none" stroke-width="2.4" stroke-linecap="round"/>',
};
/** A mark as inline SVG: `ev` needs `tone`, and `gl` when the change was given to many heroes. */
export const glyph = (ev, size = 14) =>
  `<svg class="gl gl-${ev.gl ? 'global' : ev.tone}" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">${SHAPES[ev.tone] ?? SHAPES.shift}</svg>`;
/** "▲3 ▼1" as markup; nothing for zeros. */
export const tally = (b, n, o = 0) =>
  (b ? `<span class="ty ty-b">${glyph({ tone: 'buff' }, 12)}${b}</span>` : '') +
  (n ? `<span class="ty ty-n">${glyph({ tone: 'nerf' }, 12)}${n}</span>` : '') +
  (o && !b && !n ? `<span class="ty ty-o">${glyph({ tone: 'shift' }, 12)}${o}</span>` : '');

// ---- tooltip --------------------------------------------------------------------------------------------------------
let tip;
const PAD = 12;
function fillTip(html) {
  tip ??= h('div', { class: 'tip', role: 'tooltip' });
  if (!tip.isConnected) document.body.append(tip);
  tip.innerHTML = html;
  tip.hidden = false;
  tip.style.left = tip.style.top = '0px'; // measured at its natural width, not squeezed against an edge
  return tip.getBoundingClientRect();
}
function placeTip(left, top) {
  // on a very wide screen the page is drawn larger (CSS zoom): positions are in screen pixels, the style in page pixels
  const z = Number(getComputedStyle(document.documentElement).zoom) || 1;
  tip.style.left = `${left / z}px`;
  tip.style.top = `${top / z}px`;
}
export function showTip(html, x, y) {
  const box = fillTip(html);
  let left = x + 16;
  let top = y + 18;
  if (left + box.width > innerWidth - PAD) left = Math.max(PAD, x - box.width - 16);
  if (top + box.height > innerHeight - PAD) top = Math.max(PAD, y - box.height - 16);
  placeTip(left, top);
}
/**
 * The tooltip beside a box rather than at the pointer. A thing in a column gets it to its right (else to its left);
 * a thing in a row gets it underneath (else above), so that it does not lie on the neighbours the pointer is going to.
 */
export function showTipBy(html, r, under = false) {
  const box = fillTip(html);
  const gap = 10;
  const fitY = (top) => Math.max(PAD, Math.min(top, innerHeight - PAD - box.height));
  if (!under && r.right + gap + box.width <= innerWidth - PAD) return placeTip(r.right + gap, fitY(r.top));
  if (!under && r.left - gap - box.width >= PAD) return placeTip(r.left - gap - box.width, fitY(r.top));
  const left = Math.max(PAD, Math.min(r.left, innerWidth - PAD - box.width));
  placeTip(left, r.bottom + gap + box.height <= innerHeight - PAD || r.top - gap - box.height < PAD ? r.bottom + gap : r.top - gap - box.height);
}
export function hideTip() {
  if (tip) tip.hidden = true;
}

/** One line of the notes: mark, the note's own words in the page's language, nested lines. */
export function eventLine(ev, { group } = {}) {
  const subs = (lang === 'zh' && ev.zs ? ev.zs : ev.sub ?? []).map((s) => `<li>${esc(s)}</li>`).join('');
  return (
    `<div class="evl evl-${ev.gl ? 'global' : ev.tone}">${glyph(ev)}<div>` +
    (group ? `<span class="evg">${esc(group)}</span>` : '') +
    `${esc(L(ev, 't', 'z'))}${subs ? `<ul>${subs}</ul>` : ''}</div></div>`
  );
}

export function patchHead(I, p) {
  const P = I.patches[p];
  return `<div class="tip-h"><b>${esc(patchLong(I, p))}</b><time>${P.d}</time></div>`;
}

// ---- pictures -------------------------------------------------------------------------------------------------------
export function portrait(I, hero, cls = '') {
  if (I.img?.hero?.includes(hero.slug)) {
    return h('img', { class: `pt ${cls}`, src: `/img/hero/${hero.slug}.webp`, alt: '', decoding: 'async', width: 256, height: 256 });
  }
  return h('span', { class: `pt pt-none ${cls}`, 'aria-hidden': 'true' }, hero.name.slice(0, 2));
}
const ROLE_ICON = {
  tank: '<path d="M8 1.5 14 3.6v4.6c0 3.3-2.5 5.6-6 6.6-3.5-1-6-3.3-6-6.6V3.6Z"/>',
  damage: '<path d="M2.6 14.6V7.2c0-2.4.7-4.4 1.5-5.8.8 1.4 1.5 3.4 1.5 5.8v7.400ZM6.500 14.600V7.200c0-2.400.700-4.400 1.500-5.800.800 1.400 1.500 3.400 1.500 5.800v7.400ZM10.400 14.600V7.200c0-2.400.700-4.400 1.500-5.800.800 1.400 1.500 3.400 1.500 5.800v7.400Z"/>',
  support: '<path d="M6 1.8h4V6h4.200v4H10v4.200H6V10H1.800V6H6Z"/>',
};
export const roleIcon = (role, size = 16) => `<svg class="ri" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">${ROLE_ICON[role] ?? ''}</svg>`;

/** Run a DOM change as a view transition where the browser has them; plainly otherwise. */
export function transition(change) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(change());
  const vt = document.startViewTransition(change);
  vt.ready.catch(() => {}); // a newer change took over: nothing to report
  return vt.finished.catch(() => {});
}
