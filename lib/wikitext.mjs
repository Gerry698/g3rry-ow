// Just enough of a wikitext reader for the hero pages: balanced templates, their parameters, and plain text out of
// the markup the ability tables use.

/** Every top-level occurrence of {{name ...}} in `text` (name compared loosely: case, spaces and underscores). */
export function findTemplates(text, name) {
  const want = norm(name);
  const out = [];
  let i = 0;
  while ((i = text.indexOf('{{', i)) !== -1) {
    const end = matchBraces(text, i);
    if (end === -1) break;
    const inner = text.slice(i + 2, end - 2);
    const head = inner.split(/[|\n]/, 1)[0];
    if (norm(head) === want) {
      out.push({ start: i, end, inner });
      i = end;
    } else {
      i += 2;
    }
  }
  return out;
}

const norm = (s) => s.trim().toLowerCase().replace(/[_\s]+/g, ' ');

/** Index just past the `}}` that closes the `{{` at `start`, or -1. */
export function matchBraces(text, start) {
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') {
      depth++;
      i++;
    } else if (text[i] === '}' && text[i + 1] === '}') {
      depth--;
      i++;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** Split a template's inside at top-level pipes; named parameters by name, positional ones by number. */
export function templateParams(inner) {
  const parts = [];
  let depth = 0;
  let link = 0;
  let last = 0;
  for (let i = 0; i < inner.length; i++) {
    const two = inner.slice(i, i + 2);
    if (two === '{{') depth++, i++;
    else if (two === '}}') depth--, i++;
    else if (two === '[[') link++, i++;
    else if (two === ']]') link--, i++;
    else if (inner[i] === '|' && depth === 0 && link === 0) {
      parts.push(inner.slice(last, i));
      last = i + 1;
    }
  }
  parts.push(inner.slice(last));
  const params = {};
  const positional = [];
  for (const part of parts.slice(1)) {
    const eq = topLevelEquals(part);
    if (eq === -1) positional.push(part.trim());
    else params[part.slice(0, eq).trim().toLowerCase().replace(/\s+/g, '_')] = part.slice(eq + 1).trim();
  }
  return { name: parts[0].trim(), params, positional };
}

function topLevelEquals(part) {
  let depth = 0;
  for (let i = 0; i < part.length; i++) {
    const two = part.slice(i, i + 2);
    if (two === '{{' || two === '[[') depth++, i++;
    else if (two === '}}' || two === ']]') depth--, i++;
    else if (part[i] === '=' && depth === 0) return /^[\w\s-]+$/.test(part.slice(0, i)) ? i : -1;
    else if (part[i] === '<') return -1;
  }
  return -1;
}

/**
 * Markup to plain text. `vars` carries the page's {{#vardefineecho:}} values so that {{#var:}} can repeat them.
 * Tooltips ({{tt|shown|detail}}) keep what is shown; the detail is returned through `notes` when given.
 */
export function plain(value, vars = new Map(), notes = null) {
  let s = value;
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '');
  // innermost templates first, until none are left
  for (let guard = 0; guard < 40; guard++) {
    let changed = false;
    s = s.replace(/\{\{([^{}]*)\}\}/g, (all, inner) => {
      changed = true;
      return expand(inner, vars, notes);
    });
    if (!changed) break;
  }
  s = s.replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, '');
  s = s.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1');
  s = s.replace(/\[https?:\/\/\S+\s+([^\]]*)\]/g, '$1');
  s = s.replace(/'{2,}/g, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/?(?:span|small|big|sup|sub|nowiki|u|b|i|div|center|s)[^>]*>/gi, '');
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return s
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim();
}

function expand(inner, vars, notes) {
  const bar = inner.indexOf('|');
  const head = (bar === -1 ? inner : inner.slice(0, bar)).trim();
  const rest = bar === -1 ? '' : inner.slice(bar + 1);
  const lower = head.toLowerCase();
  let m;
  if ((m = /^#vardefine(echo)?:\s*(.+)$/is.exec(head))) {
    vars.set(m[2].trim().toLowerCase(), rest.trim());
    return m[1] ? rest.trim() : '';
  }
  if ((m = /^#var:\s*(.+)$/is.exec(head))) {
    return vars.get(m[1].trim().toLowerCase()) ?? rest.trim();
  }
  const args = rest.split('|').map((a) => a.trim());
  switch (lower) {
    case 'tt':
    case 'tooltip':
      if (notes && args[1]) notes.push(args[1]);
      return args[0] ?? '';
    case 'al':
    case 'ability link':
      return args[1] || args[0] || '';
    case 'proj':
      return args[0] ?? '';
    case 'calcdps':
      return calcDps(args);
    case 'key':
      return args[0] ?? '';
    case 'clear':
      return '';
    default:
      if (/^(flag|cite|#ev|sic|main|see also)/.test(lower)) return '';
      // an unknown template: keep its first unnamed argument, which is nearly always the visible text
      return args.find((a) => a && !/^[\w\s-]+=/.test(a)) ?? '';
  }
}

/** The wiki's {{CalcDPS}}: damage per second while firing, or over a whole magazine and reload when a/r are given. */
function calcDps(args) {
  const p = Object.fromEntries(
    args.filter((a) => a.includes('=')).map((a) => a.split('=').map((x) => x.trim())),
  );
  const d = Number(p.d);
  const t = Number(p.t);
  if (!Number.isFinite(d) || !Number.isFinite(t) || t === 0) return '';
  let v = d / t;
  if (p.a !== undefined && p.r !== undefined) {
    const a = Number(p.a);
    const r = Number(p.r);
    if (Number.isFinite(a) && Number.isFinite(r) && a > 0) v = (d * a) / (a * t + r);
  }
  return String(Math.round(v * 100) / 100);
}
