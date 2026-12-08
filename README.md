<p align="center">
  <img src="assets/logo.png" alt="nfo logo" width="96" height="96">
</p>

<h1 align="center">nfo</h1>

<p align="center">
  A Pebble Time 2 watchface styled like a warez-scene <code>.nfo</code> file, with 244 classic ANSI fonts.
</p>

<p align="center">
  <a href="https://apps.repebble.com/699a87eb6ebb487b866bd243">Pebble Appstore</a> ·
  <a href="https://tylxr59.github.io/nfo/">Font gallery</a> ·
  <a href="https://github.com/tylxr59/nfo/releases/latest">Latest release</a> ·
  <a href="LICENSE">MIT License</a>
</p>

---

The hours and minutes sit stacked on the right in a big block-art logo font, like the group headers at the top of an old release `.nfo`. Day, date, battery, and weather run vertically up the left edge like the spine of a book, leaving the rest of the screen to the time. CloudCity is the default, and 243 more ANSI fonts (1,021 total colour variants) are bundled right in.

<p align="center">
  <a href="https://tylxr59.github.io/nfo/"><img src="assets/gallery-preview.png" alt="nfo in eight ANSI fonts" width="880"></a>
</p>

<p align="center">
  <a href="https://tylxr59.github.io/nfo/">Browse all 244 fonts in the interactive gallery</a>, rendered exactly as the watch draws them.
</p>

## Quick start

Requires a Pebble Time 2 (`emery`) and the Pebble phone app (with location access enabled if you want weather, fetched from [Open-Meteo](https://open-meteo.com/) with no account needed).

Install **nfo** from the [Pebble Appstore](https://apps.repebble.com/699a87eb6ebb487b866bd243), or download `nfo.pbw` from the [latest release](https://github.com/tylxr59/nfo/releases/latest) on your phone and open it with the Pebble app.

## Settings

Open the watchface settings in the Pebble app to customize:

- **Font:** Pick any of the 244 bundled fonts and their original DOS colour variants (grouped by family).
- **Clock and leading zero:** Follow the watch's 12/24-hour setting or force either, with an optional leading zero (`08` vs `8`).
- **Digit spacing:** Choose **Proportional** (each digit keeps its width, centred), **Monospaced** (fixed width so the time never shifts), or **Monospaced, centred**.
- **Weather:** Toggle weather, pick Celsius or Fahrenheit, and set the refresh interval (30 minutes to 3 hours; falls back to the last known location if GPS is unavailable and shows `--` after three missed refreshes). Battery shows `+` while charging.

## Troubleshooting

- **Weather shows `--`:** Confirm weather is enabled in settings, the Pebble app has location permission, and your phone is connected.
- **Settings didn't stick:** Reopen the settings page and tap Save while the watch is connected.

## Acknowledgements and license

Code is licensed under the [MIT License](LICENSE). The bundled ANSI fonts come from the RoySAC collection (via [TheDraw Font Preview](https://thedraw.njb1966.com/) and picked using [TAAG](https://patorjk.com/software/taag/)) and belong to their original authors. CP437 side-strip fonts come from the Linux `kbd` console fonts, weather from [Open-Meteo](https://open-meteo.com/), and layout inspiration from the BRUTAL, Jealous, and Naive watchfaces.
