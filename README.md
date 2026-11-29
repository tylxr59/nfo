<p align="center">
  <img src="assets/logo.png" alt="nfo logo" width="112" height="112">
</p>

<h1 align="center">nfo</h1>

<p align="center">
  <b>The time, in ANSI.</b> A Pebble Time 2 watchface that looks like a warez-scene <code>.nfo</code> file, with the time set in real ANSI fonts.
</p>

<p align="center">
  <a href="https://apps.repebble.com/699a87eb6ebb487b866bd243"><img alt="Pebble Appstore" src="https://img.shields.io/badge/Pebble_Appstore-nfo-ff5555"></a>
  <a href="https://github.com/tylxr59/nfo/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/tylxr59/nfo?display_name=tag&sort=semver"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-97ca00"></a>
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-usage">Usage</a> ·
  <a href="https://tylxr59.github.io/nfo/">Font gallery</a> ·
  <a href="#-troubleshooting">Troubleshooting</a>
</p>

---

The hours and minutes sit stacked on the right in a big block-art logo font, like the group names at the top of an old release `.nfo`. Day and date, battery and weather run up the left edge like the spine of a book, leaving the rest of the screen to the time. The default font is CloudCity, and 243 more ANSI fonts are bundled, each in its original colour variants.

<p align="center">
  <a href="https://tylxr59.github.io/nfo/"><img src="assets/gallery-preview.png" alt="nfo at 08:32 in eight of its fonts: CloudCity, Hawk, DeathRow, Font 37 Drip, Party, GroundZero, Bong and Greed" width="880"></a>
</p>

<p align="center">
  <b>🎨 <a href="https://tylxr59.github.io/nfo/">Browse all 244 fonts in the font gallery</a></b><br>
  <sub>Every font drawn exactly as the watch draws it. Type any time, change the digit spacing, click a font to copy its name.</sub>
</p>

> [!NOTE]
> nfo only targets the Pebble Time 2 (`emery`). Two more faces in the same style, a `file_id.diz` card and a cracktro, are planned as separate watchfaces.

## 🎯 Features

| Feature                 | What it does                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------- |
| 🔤 **ANSI fonts**       | Draws HH over MM from the original glyph data, in the DOS 16-colour palette.        |
| 🎨 **1,021 variants**   | Bundles 244 fonts in all their colour variants, picked from the settings page.      |
| 📊 **Side strip**       | Shows day, date, battery and temperature as vertical text up the left edge.         |
| 🕗 **12/24 hour**       | Follows the watch's clock setting, or forces either one, with an optional leading zero. |

## 📋 Requirements

- Pebble Time 2 (`emery`).
- The Pebble app on your phone, for settings and weather.
- Location access on the phone for weather. Weather comes from [Open-Meteo](https://open-meteo.com/) and needs no account.

## 🚀 Quick start

Install nfo from the [Pebble Appstore](https://apps.repebble.com/699a87eb6ebb487b866bd243), or download `nfo.pbw` from the [latest release](https://github.com/tylxr59/nfo/releases/latest) on your phone and open it with the Pebble app.

## 🧭 Usage

Open the watchface settings in the Pebble app:

- **Font**: pick a font and colour variant. Fonts are grouped by family. Browse them all in the [font gallery](https://tylxr59.github.io/nfo/), which draws each one exactly as the watch does, at any time you type in.
- **Clock**: follow the watch setting, or force 12 or 24 hour.
- **Leading zero on the hour**: show `08` or `8`.
- **Digit spacing**: how the digits share the space.
  - **Proportional** (default): each digit keeps its own width and the time is centred, so it shifts as the digits change.
  - **Monospaced**: every digit takes the width of the font's widest digit, so the time never moves.
  - **Monospaced, centred**: the same spacing, recentred on the digits shown, so it shifts a little when a narrow digit like `1` comes or goes.
- **Weather**, **Weather refresh** and **Temperature**: turn weather on or off, choose how often it updates (every 30 minutes, hour, 2 hours or 3 hours; hourly by default) and choose Celsius or Fahrenheit.

If the phone can't get a location fix, weather uses the last place it found you. Weather shows `--` if it is off, or once it has missed three refreshes (never sooner than three hours). Battery shows a `+` while charging.

## 🩺 Troubleshooting

| Symptom                              | Fix                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Weather shows `--`                   | Check that weather is on in settings, that the Pebble app has location permission, and that the phone is connected. |
| Settings don't apply                 | Reopen the settings page and press Save while the watch is connected.                                               |

## 👋 Development

```sh
npm install
npm run build          # build/nfo.pbw
npm run install:emery  # run in the emery emulator
```

The bundled fonts are listed in [`tools/fonts/picks.txt`](tools/fonts/picks.txt), one `FILE.TDF  Display Name` per line. Lines with the same display name are merged into one family. Prefix a line with `-` to drop a font. Add new fonts at the end of the list: the watch saves the chosen font by its position, so inserting one earlier would change other people's font. To rebuild the pack after changing the list:

```sh
npm run fonts   # downloads missing .TDF files, writes resources/fonts/fontpack.bin,
                # src/pkjs/fonts.js and src/c/fontpack.h
```

`npm run screenshots` redraws `assets/screenshot.png` and `assets/gallery-preview.png` with the gallery's renderer; run it after changing how the time is drawn.

The pack keeps only the digit glyphs. Colour variants that share their characters are stored once, with a colour remap for each variant, and everything is LZ-compressed. The build prints the resource total; the Pebble Appstore allows 256 KB. `tools/fonts/build_textfonts.py` regenerates the small CP437 bitmap fonts used for the side strip; it needs the Linux `kbd` console fonts.

Project layout:

- `src/c/`: watchface (`main.c`), TheDraw font renderer (`tdf.c`), bitmap text (`text.c`), framebuffer helpers (`fb.c`).
- `src/pkjs/`: settings page (`config.js`), phone-side settings and weather (`index.js`), generated font list (`fonts.js`).
- `resources/fonts/`: generated font pack and CP437 bitmap fonts.
- `tools/fonts/`: font list and pack builders.
- `pebble-appstore.md`: proposed Pebble Appstore listing.

The [font gallery](https://tylxr59.github.io/nfo/) lives in `site/`. `site/render.js` is a JavaScript port of the watch renderer that reads the same font pack, so keep it in step with `src/c/tdf.c` and the side strip in `src/c/main.c`. `npm run site` builds it into `_site/`, which you can open straight from disk. The [gallery workflow](.github/workflows/pages.yml) redeploys it when the fonts or the page change.

Bug reports and contributions are welcome through [GitHub Issues](https://github.com/tylxr59/nfo/issues).

## 📦 Releases

Push a `v<version>` tag that matches `package.json`. The [release workflow](.github/workflows/release.yml) builds the PBW and publishes a [GitHub Release](https://github.com/tylxr59/nfo/releases) with that version's notes from [`CHANGELOG.md`](CHANGELOG.md).

To rebuild an existing release, run **Actions → Release PBW → Run workflow** and enter the existing tag. The workflow checks out that exact tag. New code needs a new version and tag.

## 🤝 Acknowledgements

- The fonts come from the RoySAC font collection and belong to their original authors. Thanks to [TheDraw Font Preview](https://thedraw.njb1966.com/) for keeping the archive online.
- Thanks to [patorjk's Text to ASCII Art Generator (TAAG)](https://patorjk.com/software/taag/), where the fonts in nfo were picked out.
- The CP437 bitmap fonts are converted from the Linux `kbd` console fonts.
- Weather data comes from [Open-Meteo](https://open-meteo.com/).
- Layout ideas come from the BRUTAL, Jealous and Naive watchfaces.

## 📃 License

nfo's code is available under the [MIT License](LICENSE).

The bundled fonts are historical third-party assets that belong to their original authors, and are not covered by that license.
