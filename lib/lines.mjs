// Read one line of a patch note: is it a number moving from A to B, which way, and is that good for the hero?

const NUM = String.raw`-?(?:\d+(?:[.,]\d+)*|\.\d+)`;
const UNIT = String.raw`(?:%|x\b|°|\s?(?:seconds?|secs?|s|meters?|metres?|m\/s|m|degrees?|hp|health|points?|shots?(?:\/s| per second)?|rounds?|ammo|per second|\/s)\b(?:\s+per\s+(?:second|target|shot|hit|tick|enemy|stack|pellet|projectile))?)`;
const VERB = String.raw`(?:increased|decreased|reduced|lowered|raised|changed|adjusted|rescaled|shortened|lengthened|extended|sped up|slowed|improved|buffed|nerfed|updated|shrunk|shrunken|grown|expanded|narrowed|widened)`;

const RE_FROM_TO = new RegExp(
  String.raw`^(.*?)(?:\s+(?:has been|have been|was|were|is|are|now))?\s*(${VERB})?\s*from\s+(${NUM})\s*(${UNIT})?(\s*[-–]\s*${NUM}\s*${UNIT}?)?\s+to\s+(${NUM})\s*(${UNIT})?(\s*[-–]\s*${NUM}\s*${UNIT}?)?(.*)$`,
  'i',
);
const RE_TO_PAREN = new RegExp(
  String.raw`^(.*?)(${NUM})\s*(${UNIT})?([^()]*)\((?:(up|down|was|previously|formerly|increased|decreased|reduced)\s*(?:from\s*)?)(${NUM})\s*(${UNIT})?[^)]*\)(.*)$`,
  'i',
);
const RE_BY = new RegExp(String.raw`^(.*?)\s*(increased|decreased|reduced|lowered|raised)\s+by\s+(${NUM})\s*(${UNIT})?(.*)$`, 'i');

const RE_VERB_FIRST = new RegExp(String.raw`^(?:now\s+)?(?:also\s+)?(increases|decreases|reduces|lowers|raises)\s+(.+?)\s+by\s+(${NUM})\s*(${UNIT})?`, 'i');

const toNumber = (s) => Number(s.replace(/,(\d{3})/g, '$1').replace(',', '.'));

const DOWN = /decreas|reduc|lower|shorten|slowed|nerf|shrunk|narrow/i;

/**
 * @returns {{kind:'num', attr:string, from:number, to:number, unit:string, dir:1|-1|0, fromS:string, toS:string, note?:string}
 *          | {kind:'rel', attr:string, by:number, unit:string, dir:1|-1}
 *          | {kind:'text', lean?:{attr:string, dir:1|-1}}}   (`lean`: a direction the words give without a from and a to)
 */
export function readLine(text) {
  const t = text.replace(/\s+/g, ' ').trim().replace(/[.;]+$/, '');
  let m = RE_FROM_TO.exec(t);
  if (m) {
    const from = toNumber(m[3]);
    const to = toNumber(m[6]);
    if (Number.isFinite(from) && Number.isFinite(to)) {
      const unit = normUnit(m[7] || m[4] || '');
      const rangeFrom = m[5]?.trim() ?? '';
      const rangeTo = m[8]?.trim() ?? '';
      return {
        kind: 'num',
        attr: cleanAttr(m[1]),
        from,
        to,
        unit,
        dir: Math.sign(to - from),
        fromS: m[3] + (rangeFrom ? ' ' + rangeFrom.replace(/\s+/g, '') : ''),
        toS: m[6] + (rangeTo ? ' ' + rangeTo.replace(/\s+/g, '') : ''),
        ...(m[9]?.trim() ? { note: m[9].trim().replace(/^[,.]\s*/, '') } : {}),
      };
    }
  }
  m = RE_TO_PAREN.exec(t);
  if (m) {
    const to = toNumber(m[2]);
    const from = toNumber(m[6]);
    if (Number.isFinite(from) && Number.isFinite(to)) {
      return {
        kind: 'num',
        attr: cleanAttr(m[1] + ' ' + (m[4] ?? '')),
        from,
        to,
        unit: normUnit(m[3] || m[7] || ''),
        dir: Math.sign(to - from),
        fromS: m[6],
        toS: m[2],
      };
    }
  }
  m = RE_BY.exec(t);
  if (m) {
    const by = toNumber(m[3]);
    if (Number.isFinite(by)) {
      return { kind: 'rel', attr: cleanAttr(m[1]), by, unit: normUnit(m[4] || ''), dir: DOWN.test(m[2]) ? -1 : 1 };
    }
  }
  // the verb first, as a perk is described: "Now also increases Power Slide cooldown by 2 seconds."
  m = RE_VERB_FIRST.exec(t);
  if (m) {
    const by = toNumber(m[3]);
    if (Number.isFinite(by)) return { kind: 'text', lean: { attr: cleanAttr(m[2]), dir: DOWN.test(m[1]) ? -1 : 1 } };
  }
  // no number at all, but a direction: "Ultimate cost increased."
  m = /^(.{3,60}?)\s+(?:has been |was |is |slightly |significantly )*(increased|decreased|reduced|lowered|raised)\.?$/i.exec(t);
  if (m) return { kind: 'text', lean: { attr: cleanAttr(m[1]), dir: DOWN.test(m[2]) ? -1 : 1 } };
  return { kind: 'text' };
}

function normUnit(u) {
  const s = u.trim().toLowerCase();
  if (!s) return '';
  if (s === '%') return '%';
  if (s === 'x') return '×';
  if (s === '°' || s.startsWith('degree')) return '°';
  if (/^(seconds?|secs?|s)$/.test(s)) return 's';
  if (/^(meters?|metres?|m)$/.test(s)) return 'm';
  if (s === 'm/s') return 'm/s';
  if (/per second|\/s/.test(s)) return '/s';
  if (/^(hp|health)$/.test(s)) return 'hp';
  return '';
}

function cleanAttr(s) {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^(?:the|now|also)\s+/i, '')
    .replace(/^(?:increased|decreased|reduced|lowered|raised|changed|adjusted)\s+(?:the\s+)?/i, '')
    .replace(/^(?:deals?|grants?|lasts?|heals?|restores?)\s+/i, '')
    .replace(/\s+(?:has been|have been|was|were|is|are|now|to|deals?|grants?|lasts?)$/i, '')
    .replace(/[:,\-–]+$/, '')
    .trim();
}

// ---- is a move up good or bad? -----------------------------------------------------------------------------------
// +1: more is better for the hero; -1: less is better; 0: cannot tell from the words (drawn as neutral, never guessed).
// Order matters: "cooldown reduction" and "damage reduction" are bonuses, though "cooldown" and "damage taken" are not.
const POLARITY = [
  [/hit volume|hitbox|hurtbox/, -1],
  // "over time" and "per second" are amounts, not times; the longer a meter waits before it drains, the better
  [/(?:damage|heal\w*|burn\w*|bleed\w*|wound\w*)[- ](?:dealt )?over[- ]time(?! duration)|(?:damage|healing|health) per second|heal-over-time/, 1],
  [/(?:shots?|projectiles|rounds)\b.*(?:before|until|to reach|to) max(?:imum)? (?:spread|recoil)|(?:before|until|to reach) max(?:imum)? (?:spread|recoil)/, 1],
  [/(?:before|until)\b.*(?:drain|degenerat|decay|degrad)|spread recovery rate|cooldown (?:speed|rate|recovery)|recovery rate/, 1],
  [/penalt|\blost\b|\bloss\b/, -1],
  [/required|needed|to trigger|to ignite|hits to\b|shots to\b/, -1],
  [/shots[- ]per[- ]second|linger|grace period|flight time|acceleration|weaken/, 1],
  [/\btimer\b|\buntil\b|\bcosts\b/, -1],
  [/\b(?:reduction|refund|bonus|gain|gained|restor|resist|lifesteal|life steal|regenerat|regen\b|generation|generated)/, 1],
  [
    /cooldown|cast time|casting time|recovery|reload|spread|\bcost\b|delay|wind-?up|charge time|time to|start-?up|recoil|damage taken|self[- ]damage|lockout|animation time|activation time|deploy(?:ment)? time|arm(?:ing)? time|time between|detonat\w* time|ammo (?:consum|cost|drain|per)|interval|\bheat\b|falloff penalty|time until|wake-?up|equip time|swap time|buildup|decay rate|drain rate|degenerat|\btime\b|timeout/,
    -1,
  ],
  [
    /damage|heal|health|armor|shield|barrier|range|radius|speed|velocity|duration|ammo|ammunition|magazine|clip|rate|size|width|height|angle|multiplier|knockback|knock-back|charges?|capacity|amount|maximum|minimum|overhealth|slow|stun|uptime|lifetime|distance|area|pellets?|projectiles? per|rockets?|jump|boost|amplif|efficien|strength|power|energy|resource|ultimate charge|accuracy|impulse|pull|threshold/,
    1,
  ],
];

export function polarityOf(attr, context = '') {
  const a = `${attr} ${context}`.toLowerCase();
  for (const [re, sign] of POLARITY) if (re.test(a)) return sign;
  return 0;
}

/** buff | nerf | shift (a change whose direction for the hero the words do not settle) */
export function toneOf(dir, attr, context = '') {
  if (!dir) return 'shift';
  const p = polarityOf(attr, context);
  if (!p) return 'shift';
  return dir * p > 0 ? 'buff' : 'nerf';
}

/** What family of number an attribute phrase talks about: used to line it up with a wiki field and with its own past. */
const FAMILY = [
  ['ultcost', /ultimate cost|ult cost|ultimate charge (?:cost|required)/],
  ['cooldown', /cooldown/],
  ['reload', /reload/],
  ['ammo', /\bammo|ammunition|magazine|clip size/],
  ['spread', /spread/],
  ['pspeed', /projectile speed|projectile velocity/],
  ['psize', /projectile (?:size|radius)|hitscan radius|projectile width/],
  ['falloff', /falloff/],
  ['firerate', /fire rate|rate of fire|attack speed|shots per second|recovery|time between shots|attack rate/],
  ['cast', /cast time|casting time|wind-?up|animation|start-?up|activation time|deploy time|charge time|arm time|equip time/],
  ['duration', /duration|lifetime|lasts/],
  ['heal', /\bheal(?:ing|s|ed)?\b|\bhps\b/],
  ['damage', /damage|dps/],
  ['overhealth', /overhealth|over-health|temporary health/],
  ['armor', /armor/],
  ['shield', /shield/],
  ['barrier', /barrier/],
  ['health', /health|\bhp\b/],
  ['range', /range|distance|reach|length/],
  ['radius', /radius|area of effect|\baoe\b|size/],
  ['mspeed', /move(?:ment)? speed|speed/],
  ['knockback', /knockback|knock-back|impulse/],
  ['charges', /charges?/],
  ['angle', /angle|degrees|cone/],
];

export function familyOf(attr) {
  const a = attr.toLowerCase();
  for (const [name, re] of FAMILY) if (re.test(a)) return name;
  return null;
}
