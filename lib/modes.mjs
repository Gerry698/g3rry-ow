// Which game mode a section of a patch note speaks about.
//
// The notes are flat: "Stadium Updates / Tank / Damage / Support" are four sibling sections, so a role heading
// belongs to whichever mode heading came before it. Only the core game (5v5, the one Competitive is played in) is
// charted; everything else is named here so that it is left out on purpose rather than by accident. A heading that
// no rule knows, sitting in front of hero changes, stops the build.

/** Headings that only continue the current context: role names, and sections with no title at all. */
const ROLE = /^(?:(tank|damage|support)s?)(?: hero(?:es)?)?(?: updates| changes)?$/i;

export function roleOf(title) {
  const m = ROLE.exec(title.trim());
  return m ? m[1].toLowerCase() : null;
}

// First match wins. `own` is the mode of the section's own blocks; `after` the mode role headings inherit from it.
const RULES = [
  [/stadium|armory|gadget|\bitems?\b|\bpowers?\b/, 'stadium'],
  [/6v6/, 'sixes'],
  [/\bnormal|underwatch|really balanced/, 'joke'],
  [
    /community crafted|junkenstein|hero masks|co-op|limited-time|mode specific|hacked|classic|mischief|loot hunt|hero trial|arcade|mystery heroes|4v4|hero mastery/,
    'event',
  ],
  [/hero options?|custom control|input updates|^ui updates$|accessibility/, 'settings'],
  [/bug fix|major hero bug|major bug/, 'bugfix'],
  // A hero's arrival or rework, written as its own section: core, and resolve marks it as the hero's introduction.
  [/^introducing (?!stadium|perks|\.\.\.)|^new hero\b|^hero rework\b.*–|^hero rework\b.*-/, 'core'],
  [
    /^(?:5v5 )?hero(?:es)?(?: balance)?(?: updates| changes)?$|^hero reworks?$|^hero perks$|^hero hit volumes$|^general hero updates$|^hero quality of life updates$/,
    'core',
  ],
  // Headings of a balance hotfix, or of the general part of a patch: their own text is not hero balance, but hero
  // sections that follow directly are the core game's.
  [/hotfix|^(?:hero )?balance update|^general updates|^competitive(?: play)? updates?$|^core /, 'meta', 'core'],
];

/** @returns {{own: string, after: string}} */
export function classifyHeading(title) {
  const t = title.trim().toLowerCase();
  for (const [re, own, after] of RULES) if (re.test(t)) return { own, after: after ?? own };
  return { own: 'other', after: 'unknown' };
}

/** Whole patches that are not the live core game, by their title. */
export function classifyPatchTitle(title) {
  const t = title.toLowerCase();
  if (/quick play:? hacked/.test(t)) return 'event';
  if (/hero trial/.test(t)) return 'event';
  if (/6v6 experiment/.test(t)) return 'sixes';
  if (/really balanced|totally normal/.test(t)) return 'joke';
  return null;
}
