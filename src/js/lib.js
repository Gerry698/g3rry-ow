// Shared pieces: DOM helper, language, labels for seasons and patches, the marks of the timeline, the tooltip.

export const BOOT = window.__OW ?? { a: '', d: '/data', page: 'home' };

export function h(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'data') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) node.append(kid);
  return node;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function getJSON(path) {
  const res = await fetch(BOOT.d + path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

// ---- language -------------------------------------------------------------------------------------------------------
const STRINGS = {
  en: {
    brand: 'Balance Timeline',
    brandSub: 'Overwatch · unofficial',
    search: 'Find a hero',
    tank: 'Tank',
    damage: 'Damage',
    support: 'Support',
    latest: 'Latest patch',
    roster: 'Heroes',
    matrix: 'Balance matrix',
    matrixSub: 'Every hero, every half season. Green on top: buffs. Red below: nerfs. Violet: a change handed to many heroes at once.',
    live: 'Live',
    launch: 'Launch',
    mid: 'Midseason',
    hotfix: 'Hotfix',
    season: (n) => `Season ${n}`,
    buffs: 'buffs',
    nerfs: 'nerfs',
    other: 'other',
    changesIn: 'In this patch',
    noChanges: (name) => `Nothing changed for ${name} in this patch.`,
    lastChanged: 'Last changed',
    notes: 'Official notes',
    asOf: 'As of',
    toLive: 'Back to live',
    prev: 'Previous patch',
    next: 'Next patch',
    table: 'Kit',
    log: 'Patch log',
    changedOnly: 'Changed only',
    hotfixes: 'Hotfixes',
    all: 'All',
    perksEra: 'Perks',
    general: 'General',
    globalRow: 'All heroes · role',
    changes: 'Behaviour',
    perks: 'Perks',
    minor: 'Minor',
    major: 'Major',
    retired: 'Retired',
    retiredPerks: 'Former perks',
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
    global: 'Handed to many heroes at once',
    history: 'History',
    noHistory: 'No recorded change since Overwatch 2 launched.',
    lines: 'lines',
    notFound: 'No such page.',
    home: 'All heroes',
    footer1: 'An unofficial fan site, not affiliated with Blizzard Entertainment. Overwatch, its heroes and their art are Blizzard’s.',
    footer2: 'Changes are quoted from the official patch notes and link back to them. Today’s values are checked against the Overwatch Wiki. Core 5v5 only.',
    dataAsOf: 'Data as of',
    partOf: 'Part of',
    wikiNewer: 'The hero card is behind the notes here; the notes’ value is shown.',
    effect: 'Effect',
    arrived: 'Joined',
    key_: { 'primary fire': 'Primary', 'secondary fire': 'Secondary', 'ability 1': 'Ability 1', 'ability 2': 'Ability 2', 'ability 3': 'Ability 3', ultimate: 'Ultimate', crouch: 'Crouch', jump: 'Jump', reload: 'Reload', 'quick melee': 'Melee' },
    kind: { weapon: 'Weapon', ability: 'Ability', ultimate: 'Ultimate', passive: 'Passive', minor: 'Minor perk', major: 'Major perk', hero: 'Hero' },
    field: {
      health: 'Health', armor: 'Armor', shield: 'Shields', shields: 'Shields', damage: 'Damage', heal: 'Healing', cooldown: 'Cooldown', duration: 'Duration',
      cast_time: 'Cast time', range: 'Range', pspeed: 'Projectile speed', pradius: 'Projectile radius', radius: 'Radius', fire_rate: 'Rate of fire',
      ammo: 'Ammo', mspeed: 'Move speed', kbspeed: 'Knockback', reload_time: 'Reload', ult_req: 'Ultimate cost', mspeed_buff: 'Speed bonus',
      damage_falloff_range: 'Falloff range', spread: 'Spread', ammo_drain: 'Ammo use', pellets: 'Pellets', mspeed_pen: 'Speed penalty', overhealth: 'Overhealth',
      height: 'Height', mspeed_slow: 'Slow', damage_red: 'Damage reduction', damage_reduction: 'Damage reduction', barrier_health: 'Barrier health',
      charges: 'Charges', view_angle: 'Angle', energy: 'Energy', headshot_mod: 'Critical multiplier', damage_amp: 'Damage boost', kbmod: 'Knockback modifier',
      width: 'Width', healing_mod: 'Healing modifier', aoe: 'Area', knockback: 'Knockback',
    },
    epoch: (e) => e.en,
    epochShort: (i) => ['Overwatch 2', 'S9 overhaul', 'Perks', '2026'][i],
  },
  zh: {
    brand: '平衡时间线',
    brandSub: '守望先锋 · 非官方',
    search: '查找英雄',
    tank: '重装',
    damage: '输出',
    support: '支援',
    latest: '最新补丁',
    roster: '英雄',
    matrix: '平衡矩阵',
    matrixSub: '所有英雄 × 每半个赛季。上半绿色为增强，下半红色为削弱，紫色为同时发给多名英雄的改动。',
    live: '当前',
    launch: '赛季初',
    mid: '赛季中',
    hotfix: '热修',
    season: (n) => `第 ${n} 赛季`,
    buffs: '增强',
    nerfs: '削弱',
    other: '其他',
    changesIn: '本次补丁',
    noChanges: (name) => `这个补丁没有改动${name}。`,
    lastChanged: '最近一次改动',
    notes: '官方补丁说明',
    asOf: '截至',
    toLive: '回到当前',
    prev: '上一个补丁',
    next: '下一个补丁',
    table: '技能面板',
    log: '补丁记录',
    changedOnly: '只看改过的',
    hotfixes: '热修',
    all: '全部',
    perksEra: '威能时期',
    general: '基础',
    globalRow: '全体 · 职责改动',
    changes: '机制改动',
    perks: '威能',
    minor: '次要',
    major: '主要',
    retired: '已移除',
    retiredPerks: '历史威能',
    fromNotes: '此数值读自补丁说明，英雄面板上没有这一项。',
    liveIs: '当前',
    startGuess: '补丁说明没有宣布它的加入：按栏位空出的时间放置。',
    endGuess: '补丁说明没有宣布它的移除：按栏位被替换的时间放置。',
    removed: '移除',
    toKit: '并入基础技能',
    movedTo: (slot) => `改为${slot}威能`,
    formerly: '原名',
    since: '自',
    now: '至今',
    notYet: '尚未上线',
    gapNote: '补丁说明在这里缺了一步：旧值与上一次记录的新值对不上。',
    global: '同时发给多名英雄的改动',
    history: '历史',
    noHistory: '《守望先锋 2》上线以来没有改动记录。',
    lines: '条',
    notFound: '没有这个页面。',
    home: '全部英雄',
    footer1: '非官方玩家站点，与暴雪娱乐无关。《守望先锋》及其英雄、美术素材归暴雪所有。',
    footer2: '改动内容引自官方补丁说明，每条都可点回原文。当前数值与 Overwatch Wiki 核对。只收录 5v5 核心模式。',
    dataAsOf: '数据截至',
    partOf: '属于',
    wikiNewer: '英雄面板尚未跟上补丁说明，这里显示的是说明里的数值。',
    effect: '效果',
    arrived: '加入',
    key_: { 'primary fire': '主要攻击', 'secondary fire': '辅助攻击', 'ability 1': '技能 1', 'ability 2': '技能 2', 'ability 3': '技能 3', ultimate: '终极技能', crouch: '下蹲', jump: '跳跃', reload: '装填', 'quick melee': '近战' },
    kind: { weapon: '武器', ability: '技能', ultimate: '终极技能', passive: '被动', minor: '次要威能', major: '主要威能', hero: '英雄' },
    field: {
      health: '生命值', armor: '护甲', shield: '护盾', shields: '护盾', damage: '伤害', heal: '治疗量', cooldown: '冷却时间', duration: '持续时间',
      cast_time: '施放时间', range: '射程', pspeed: '弹道速度', pradius: '弹道半径', radius: '作用半径', fire_rate: '射速',
      ammo: '弹药', mspeed: '移动速度', kbspeed: '击退', reload_time: '装填时间', ult_req: '终极技能充能', mspeed_buff: '移速加成',
      damage_falloff_range: '伤害衰减距离', spread: '散布', ammo_drain: '弹药消耗', pellets: '弹丸数', mspeed_pen: '移速惩罚', overhealth: '额外生命值',
      height: '高度', mspeed_slow: '减速', damage_red: '伤害减免', damage_reduction: '伤害减免', barrier_health: '屏障生命值',
      charges: '充能次数', view_angle: '角度', energy: '能量', headshot_mod: '爆击倍率', damage_amp: '伤害增幅', kbmod: '击退修正',
      width: '宽度', healing_mod: '治疗修正', aoe: '范围', knockback: '击退',
    },
    epoch: (e) => e.zh,
    epochShort: (i) => ['守望先锋 2', 'S9 大改', '威能', '2026'][i],
  },
};

export let lang = (() => {
  const asked = new URLSearchParams(location.search).get('lang');
  const saved = (() => {
    try {
      return localStorage.getItem('ow.lang');
    } catch {
      return null;
    }
  })();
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
export const heroName = (hero) => (lang === 'zh' && hero.zh ? hero.zh : hero.name);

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
/** "S9 · Launch" */
export const patchShort = (I, p) => `${seasonShort(I, I.patches[p].s)} · ${kindName(I.patches[p].k)}`;

// ---- marks ----------------------------------------------------------------------------------------------------------
// Direction is carried by shape, scope by colour: a violet triangle is a buff or a nerf handed to many heroes at once.
const f = (n) => Math.round(n * 10) / 10;
export function markSvg(ev, x, y, { small = false } = {}) {
  const r = small ? 3.6 : 5;
  const cls = `mk mk-${ev.gl ? 'global' : ev.tone}${small ? ' mk-small' : ''}`;
  switch (ev.tone) {
    case 'buff':
      return `<path class="${cls}" d="M${f(x)} ${f(y - r)}L${f(x + r)} ${f(y + r * 0.82)}H${f(x - r)}Z"/>`;
    case 'nerf':
      return `<path class="${cls}" d="M${f(x)} ${f(y + r)}L${f(x + r)} ${f(y - r * 0.82)}H${f(x - r)}Z"/>`;
    case 'new':
      return `<circle class="${cls}" cx="${f(x)}" cy="${f(y)}" r="${f(r - 1)}"/>`;
    case 'removed': {
      const k = r - 1;
      return `<path class="${cls}" d="M${f(x - k)} ${f(y - k)}L${f(x + k)} ${f(y + k)}M${f(x + k)} ${f(y - k)}L${f(x - k)} ${f(y + k)}"/>`;
    }
    default: {
      const k = r - 0.5;
      return `<path class="${cls}" d="M${f(x)} ${f(y - k)}L${f(x + k)} ${f(y)}L${f(x)} ${f(y + k)}L${f(x - k)} ${f(y)}Z"/>`;
    }
  }
}
/** The same marks as text, for lists. */
export const glyph = (ev) =>
  `<svg class="gl" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${markSvg(ev, 6, 6)}</svg>`;
export const toneWord = (tone) => ({ buff: t('buffs'), nerf: t('nerfs') })[tone] ?? '';

// ---- tooltip --------------------------------------------------------------------------------------------------------
let tip;
export function showTip(html, x, y) {
  tip ??= document.body.appendChild(h('div', { class: 'tip', role: 'tooltip' }));
  tip.innerHTML = html;
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  const pad = 12;
  let left = x + 14;
  let top = y + 16;
  if (left + box.width > innerWidth - pad) left = Math.max(pad, x - box.width - 14);
  if (top + box.height > innerHeight - pad) top = Math.max(pad, y - box.height - 14);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}
export function hideTip() {
  if (tip) tip.hidden = true;
}

/** One event as a line of a tooltip or a list: glyph, the note's own words, sub-lines. */
export function eventLine(ev, { group } = {}) {
  const subs = (ev.sub ?? []).map((s) => `<li>${esc(s)}</li>`).join('');
  return (
    `<div class="evl">${glyph(ev)}<div>` +
    (group ? `<span class="evg">${esc(group)}</span> ` : '') +
    `${esc(ev.t)}${subs ? `<ul>${subs}</ul>` : ''}</div></div>`
  );
}

export function patchHead(I, p) {
  const P = I.patches[p];
  return `<div class="tip-h"><b>${esc(patchShort(I, p))}</b><span>${P.d}</span></div>`;
}

// ---- pictures -------------------------------------------------------------------------------------------------------
export function portrait(I, hero, cls = '') {
  if (I.img?.hero?.includes(hero.slug)) {
    return h('img', { class: `pt ${cls}`, src: `/img/hero/${hero.slug}.webp`, alt: '', loading: 'lazy', decoding: 'async', width: 192, height: 192 });
  }
  return h('span', { class: `pt pt-none ${cls}`, 'aria-hidden': 'true' }, hero.name.slice(0, 2));
}
