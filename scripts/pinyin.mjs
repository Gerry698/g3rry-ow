// The sound of every Chinese character the search may meet: data/curated/pinyin.json, { syllable: "characters" }.
//
// The search matches by sound as well as by spelling (索解恩 finds 索杰恩, "suojieen" too), so it needs a reading for
// the characters of the data and for the ones a visitor may type instead: the 3755 common characters of GB 2312 level 1
// plus whatever else the data uses. One reading per character, without tone. The table is committed, so the build
// needs no dependency; run this again only when new characters appear in the data (scripts/check.mjs says so).
//
//   node scripts/pinyin.mjs
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pinyin } from 'pinyin-pro';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const HAN = /[㐀-鿿]/g;

const chars = new Set();
const gb = new TextDecoder('gbk');
for (let hi = 0xb0; hi <= 0xd7; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) for (const c of gb.decode(Uint8Array.of(hi, lo)).match(HAN) ?? []) chars.add(c);
const common = chars.size;
const dir = join(ROOT, 'data', 'curated', 'zh');
for (const file of await readdir(dir)) for (const c of (await readFile(join(dir, file), 'utf8')).match(HAN) ?? []) chars.add(c);
for (const file of ['data/curated/heroes.json', 'src/js/lib.js', 'src/js/fields.js']) for (const c of (await readFile(join(ROOT, file), 'utf8')).match(HAN) ?? []) chars.add(c);

const table = new Map();
for (const c of chars) {
  const [reading] = pinyin(c, { toneType: 'none', type: 'array', v: true });
  if (!reading || !/^[a-z]+$/.test(reading)) continue;
  table.set(reading, (table.get(reading) ?? '') + c);
}
const out = Object.fromEntries([...table].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, [...v].sort().join('')]));
await writeFile(join(ROOT, 'data', 'curated', 'pinyin.json'), JSON.stringify(out) + '\n');
console.log(`${chars.size} characters (${common} common, ${chars.size - common} more from the data), ${table.size} syllables -> data/curated/pinyin.json`);
