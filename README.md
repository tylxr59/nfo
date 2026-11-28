# nfo

A Pebble Time 2 watchface that looks like a warez-scene `.nfo` file, with the time set in real TheDraw ANSI fonts.

The hours and minutes sit stacked on the right in a big block-art logo font, like the group names at the top of an old release `.nfo`. A thin column of stats runs down the left edge: day and date, battery, steps, weather and heart rate. A tag line runs along the bottom. The default font is CloudCity, and 43 more TheDraw fonts are bundled, each in its original colour variants.

## Install

Download a tagged PBW from [GitHub Releases](https://github.com/tylxr59/nfo/releases) and open it with the Pebble app.

## Features

- Shows the time as HH over MM in TheDraw ANSI fonts, rendered from the original glyph data with the DOS 16-colour palette.
- Bundles 44 fonts and 190 colour variants, selectable from the settings page.
- Shows day, date, battery, step count, temperature and heart rate in a left-hand stat column.
- Follows the watch's 12/24-hour setting, or forces either one.
- Lets you set the tag line shown after `nfo ::` along the bottom.

## Requirements

- Pebble Time 2 (`emery`).
- The Pebble app on your phone, for settings and weather.
- Location access on the phone for weather. Weather comes from [Open-Meteo](https://open-meteo.com/) and needs no account.

## Screenshots

![nfo on a Pebble Time 2](assets/screenshot.png)

## Setup

Open the watchface settings in the Pebble app:

- **Font**: pick a font and colour variant. Fonts are grouped by family.
- **Clock**: follow the watch setting, or force 12 or 24 hour.
- **Leading zero on the hour**: show `08` or `8`.
- **Weather** and **Temperature**: turn weather on or off and choose Celsius or Fahrenheit.
- **Tag line**: up to 26 characters.

Weather refreshes every 30 minutes and shows `--` if it is off or more than three hours old. Heart rate shows `--` until the watch has a reading.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Weather shows `--` | Check that weather is on in settings, that the Pebble app has location permission, and that the phone is connected. |
| Steps or heart rate show `0` or `--` | Make sure Pebble Health is enabled on the watch. |
| Settings don't apply | Reopen the settings page and press Save while the watch is connected. |

## Development

```sh
npm install
npm run build          # build/nfo.pbw
npm run install:emery  # run in the emery emulator
```

### Fonts

The bundled fonts are listed in [`tools/fonts/picks.txt`](tools/fonts/picks.txt), one `FILE.TDF  Display Name` per line. Prefix a line with `-` to drop a font. To rebuild the pack after changing the list:

```sh
npm run fonts   # downloads missing .TDF files, writes resources/fonts/fontpack.bin,
                # src/pkjs/fonts.js and src/c/fontpack.h
```

The pack keeps only the digit glyphs. Colour variants that share their characters are stored once, with a colour remap for each variant. `tools/fonts/build_textfonts.py` regenerates the small CP437 bitmap fonts used for the stat column; it needs the Linux `kbd` console fonts.

## Releases

Push a `v<version>` tag that matches `package.json`. The [release workflow](.github/workflows/release.yml) builds the PBW and publishes a GitHub Release with that version's notes from [`CHANGELOG.md`](CHANGELOG.md).

To rebuild an existing release, run **Actions → Release PBW → Run workflow** and enter the existing tag. The workflow checks out that exact tag. New code needs a new version and tag.

## Project Layout

- `src/c/`: watchface (`main.c`), TheDraw font renderer (`tdf.c`), bitmap text (`text.c`), framebuffer helpers (`fb.c`).
- `src/pkjs/`: settings page (`config.js`), phone-side settings and weather (`index.js`), generated font list (`fonts.js`).
- `resources/fonts/`: generated font pack and CP437 bitmap fonts.
- `tools/fonts/`: font list and pack builders.
- `pebble-appstore.md`: proposed Pebble Appstore listing.

## License

The code is available under the [MIT License](LICENSE).

The TheDraw fonts come from the RoySAC TheDraw font collection, via the [TheDraw Font Preview](https://thedraw.njb1966.com/) mirror. They belong to their original authors, and their redistribution terms have not been confirmed. The CP437 bitmap fonts are converted from the Linux `kbd` console fonts.
