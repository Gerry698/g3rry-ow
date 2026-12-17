# ow.g3rry.com

Overwatch hero balance history: pick a hero, see the kit as it stands today, every buff and nerf on one timeline, and
the hero as it stood at any past patch. No ads, static pages.

Scope: the core 5v5 game (Competitive), Overwatch 2 launch (2022-10-04) onward. Stadium, 6v6, events and arcade modes
are left out.

## How it is put together

```
scripts/fetch.mjs       official patch notes  -> data/raw/      (cache, not committed)
scripts/fetch-wiki.mjs  Overwatch Wiki (API)  -> data/raw/      (cache, not committed)
scripts/parse.mjs       notes  -> data/parsed/patches.json      (not committed)
scripts/wiki.mjs        wiki   -> data/parsed/wiki.json         (not committed)
scripts/resolve.mjs     both   -> data/site/                    (committed: what the site reads)
scripts/images.mjs      portraits and ability icons -> assets/img/ (committed, downsized)
scripts/build.mjs       src/ + assets/ + data/site/ + data/curated/ -> dist/
scripts/check.mjs       checks dist/ before it is published
```

The Chinese of the site and the verdict on every line (buff, nerf, neither) are kept in `data/curated/` (committed):

```
scripts/fetch-cn.mjs    official Chinese hero data and patch notes -> data/raw/   (cache, not committed)
scripts/parse.mjs --site=cn      Chinese notes -> data/parsed/patches-cn.json
scripts/zh-official.mjs  pairs the two languages line by line -> data/parsed/zh-official.json
scripts/zh.mjs           (no argument) coverage report
scripts/zh.mjs todo      what still has no Chinese or no verdict -> work/zh/in/
scripts/zh.mjs check     checks a translation in work/zh/out/ (numbers kept, terms as the publisher writes them)
scripts/zh.mjs merge     -> data/curated/zh/<hero>.json and data/curated/tones.json
scripts/pinyin.mjs       -> data/curated/pinyin.json, so the search finds a name by its sound
```

Where the publisher has printed a name or a line in Chinese, the site shows that wording; the rest is translated for
the site with the publisher's terms. `data/curated/zh-names.json` settles the few ability names the two sources pair
ambiguously.

Every fetched page is cached under `data/raw/` and is never requested again unless `--refresh` is passed. Requests are
about one second apart and carry a User-Agent that states what the project is.

An ability's icon comes from the first source that has it: the patch notes, the official hero page (the kit and
today's perks), the weapon it is a second mode of, then the wiki's file for it (API). Icons are trimmed and centred;
`node scripts/images.mjs --redo` redraws them all from the cached originals without a request.

The build needs nothing but Node 24. The data scripts need `npm ci` (cheerio, sharp).

```
npm run dev      # local preview, rebuilds on change
npm run build    # dist/
npm run check    # integrity of dist/, plus a few numbers with a known past
npm run fetch    # new patch notes and wiki pages (cached)
npm run data     # parse and resolve -> data/site/
npm run images   # portraits and icons for new heroes and abilities
npm run zh       # Chinese coverage: what the new notes brought that has no Chinese or no verdict yet
```

After a new patch: `fetch`, `data`, `images`, then `node scripts/fetch-cn.mjs`, `node scripts/parse.mjs --site=cn`,
`node scripts/zh-official.mjs`, `node scripts/zh.mjs todo`; translate and judge what it lists, `zh.mjs check`,
`zh.mjs merge`, `node scripts/resolve.mjs` again (it applies the verdicts), `node scripts/pinyin.mjs` if new characters
appeared, then `build` and `check`. The check fails if any string of the site has no Chinese.

## What the numbers are

- Today's values are the facts listed on the [Overwatch Wiki](https://overwatch.fandom.com/) (CC BY-SA), read through
  its API.
- History comes from Blizzard's [official patch notes](https://overwatch.blizzard.com/en-us/news/patch-notes/). A
  change is tied to a number on the hero's card when the note and the card agree on it; the rest is listed as written.
- A value at a past patch is today's value walked back through those tied changes.
- Whether a change is a buff or a nerf is first read from its wording and direction, then every line is judged for
  what it does to the hero who has it (a longer cooldown added by a perk is a nerf, whatever the sentence says is
  "increased"). The verdicts are in `data/curated/tones.json`. A change that is neither is shown as neutral.
- A change handed to many heroes at once (a pass over every hit volume, or over knockback) is shown once, on the
  hero's shared lane, and is not counted among the hero's own buffs and nerfs.
- When a perk came and went is taken from the notes; where the notes are silent, it is inferred from the rule that a
  hero holds two minor and two major perks, and marked as inferred.

## Notice

An unofficial fan site. Overwatch and all related names, portraits and icons are trademarks or property of Blizzard
Entertainment, Inc.; they are shown here for identification and commentary. This project is not affiliated with or
endorsed by Blizzard.
