# ow.g3rry.com

Overwatch hero balance history: pick a hero, see the kit as it stands today, every buff and nerf on one timeline, and
the hero as it stood at any past patch. No ads, no tracking, static pages.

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
scripts/build.mjs       src/ + assets/ + data/site/ -> dist/
scripts/check.mjs       checks dist/ before it is published
```

Every fetched page is cached under `data/raw/` and is never requested again unless `--refresh` is passed. Requests are
about one second apart and carry a User-Agent that states what the project is.

The build needs nothing but Node 24. The data scripts need `npm ci` (cheerio, sharp).

```
npm run dev      # local preview, rebuilds on change
npm run build    # dist/
npm run check    # integrity of dist/, plus a few numbers with a known past
npm run fetch    # new patch notes and wiki pages (cached)
npm run data     # parse and resolve -> data/site/
npm run images   # portraits and icons for new heroes and abilities
```

## What the numbers are

- Today's values are the facts listed on the [Overwatch Wiki](https://overwatch.fandom.com/) (CC BY-SA), read through
  its API.
- History comes from Blizzard's [official patch notes](https://overwatch.blizzard.com/en-us/news/patch-notes/). A
  change is tied to a number on the hero's card when the note and the card agree on it; the rest is listed as written.
- A value at a past patch is today's value walked back through those tied changes.
- Whether a change is a buff or a nerf is read from its wording and direction. When that cannot be told, it is shown as
  a neutral change rather than guessed.
- When a perk came and went is taken from the notes; where the notes are silent, it is inferred from the rule that a
  hero holds two minor and two major perks, and marked as inferred.

## Notice

An unofficial fan site. Overwatch and all related names, portraits and icons are trademarks or property of Blizzard
Entertainment, Inc.; they are shown here for identification and commentary. This project is not affiliated with or
endorsed by Blizzard.
