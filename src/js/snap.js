// The state of a number at a given patch. Pure functions: the site and the build check share them.
//
// A value is a string as the hero's card shows it today ("14 seconds", "75 over 0.59 seconds"); `n` lists the numbers
// inside it that have a recorded past: { at, len, h: [{ p, from, to }] } with `h` in patch order.

/** What a number read once patch `t` was live. */
export function tokenAt(tok, t) {
  const h = tok.h;
  if (!h?.length) return null;
  let value = h[0].from;
  for (const step of h) {
    if (step.p > t) break;
    value = step.to;
  }
  return value;
}

/** Today's reading of a number: the last word of the notes (the card can lag behind them). */
export const tokenLive = (tok) => (tok.h?.length ? tok.h.at(-1).to : null);

/**
 * A value split into parts at patch `t`: plain text and numbers, each number knowing whether it differs from today.
 * @returns {{text: string, num?: boolean, past?: boolean, live?: string}[]}
 */
export function partsAt(v, t) {
  const toks = (v.n ?? []).filter((k) => k.h?.length).sort((a, b) => a.at - b.at);
  if (!toks.length) return [{ text: v.s }];
  const parts = [];
  let pos = 0;
  for (const tok of toks) {
    if (tok.at > pos) parts.push({ text: v.s.slice(pos, tok.at) });
    const now = tokenLive(tok);
    const then = tokenAt(tok, t);
    parts.push({ text: then, num: true, past: Number(then) !== Number(now), live: now });
    pos = tok.at + tok.len;
  }
  if (pos < v.s.length) parts.push({ text: v.s.slice(pos) });
  return parts;
}

export const textAt = (v, t) => partsAt(v, t).map((p) => p.text).join('');

/** Same normalisation the data pipeline uses for names (icons are filed under it). */
export const key = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
