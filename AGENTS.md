# AGENTS.md

## Stack

Pebble Time 2 (`emery`) watchface in C (`src/c/`) + PebbleKitJS/Clay settings (`src/pkjs/`), a compressed binary font pack built by Python tooling (`tools/fonts/`), and a static GitHub Pages font gallery (`site/`) that ports the C renderer to JS.

## Commands

```sh
npm install
npm run build          # builds build/nfo.pbw (prints resource size total)
npm run install:emery  # runs in emery emulator (--vnc)
npm run fonts          # fetches missing .TDFs and rebuilds fontpack.bin, fonts.js, fontpack.h
npm run screenshots    # redraws assets/screenshot.png and assets/gallery-preview.png
npm run site           # builds the font gallery into _site/
```

## Conventions and pitfalls

- **Only append to `tools/fonts/picks.txt`.** The watch saves the user's selected font by index. Inserting or reordering entries earlier in `picks.txt` shifts existing users onto the wrong font. Prefix a line with `-` to drop a font; identical display names merge into one family.
- **256 KB Appstore resource ceiling.** Watch the resource total printed by `npm run build`. The font pack stores digit glyphs only, deduplicates colour variants via colour remaps, and LZ-compresses the pack to stay under the Pebble Appstore's 256 KB limit.
- **Keep the web gallery renderer in sync.** `site/render.js` is a JS port of `src/c/tdf.c` and the side strip in `src/c/main.c` reading the same `fontpack.bin`. If you change watch rendering, update `site/render.js` and run `npm run screenshots` so preview assets stay accurate.
- **Side-strip bitmap fonts.** `tools/fonts/build_textfonts.py` regenerates the CP437 bitmap fonts and requires the Linux `kbd` console fonts package.
- **Third-party font licensing.** Keep the distinction clear: MIT applies to `nfo`'s code, not the historical `.TDF` font assets.

## Releases

1. Bump `version` in `package.json` and add the matching section to `CHANGELOG.md`.
2. Push a matching `v<version>` tag. `.github/workflows/release.yml` builds `nfo.pbw` and publishes a GitHub Release with that version's `CHANGELOG.md` notes.
3. To rebuild an existing tag, trigger **Actions → Release PBW → Run workflow** with that tag. `.github/workflows/pages.yml` automatically redeploys the font gallery when fonts or `site/` change.
