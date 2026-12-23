# Changelog

## 0.7.0

- Weather now comes from the Pebble app instead of Open-Meteo, using the weather provider you chose and the first weather location you set up there. It needs Pebble app 2.0.0 or later. On older versions, weather shows `--`.
- nfo no longer looks up your location or sends it to a weather service. Updating deletes the location that earlier versions saved on your phone.
- Removed the Weather refresh setting, because the Pebble app now decides when to update the weather.
- Removed internet access to Open-Meteo. The Pebble app may ask you to allow Location again so nfo can read the weather.

## 0.6.0

- Sped up watchface redraws and font gallery previews while keeping all 1,021 variants and your saved settings.
- Fixed temperature unit changes so the current reading converts immediately. After updating, the watch fetches a fresh reading once.
- Stopped requesting your location when you change the font, clock or digit spacing. Turning weather off or denying location access clears the saved location. Temporary GPS failures can reuse a fix less than 24 hours old.
- Added retries after failed weather updates and stopped missing readings from appearing as zero degrees.

## 0.5.0

- Made short fonts like Cybernary, Closed and EMS fill more of the screen. About 300 of the 1,021 variants now draw larger.
- Added a Weather refresh setting: every 30 minutes, every hour, every 2 hours or every 3 hours. It defaults to every hour, so weather now updates half as often unless you choose 30 minutes.
- Kept the weather updating when your phone can't get a location fix, using the last place it found you.

## 0.4.1

- Stopped fetching the weather every time the watchface opens. It now updates only when the last reading is 30 minutes old, which saves phone battery and Bluetooth traffic.
- Stopped rewriting unchanged settings to the watch's storage each time the watchface opens.

## 0.4.0

- Centred the time on the pixels each font actually draws, so fonts with blank rows or columns, or digits shorter than the rest, no longer sit high or to one side.
- Replaced the monospaced digits toggle with a digit spacing setting: Proportional, Monospaced (the time never moves) and Monospaced, centred. If you had monospaced digits on, you keep Monospaced.

## 0.3.2

- Restored internet access to tylxr59.github.io. The Pebble app needs it for the font gallery link on the settings page, which stopped loading in 0.3.1.

## 0.3.1

- Dropped internet access to tylxr59.github.io. nfo now only connects to Open-Meteo, for weather.

## 0.3.0

- Added 200 more fonts, for 244 fonts in 1,021 colour variants. Your chosen font stays the same.
- Merged related fonts into one family each: Crest, Darrell, Exillian, Font 37 Drip and Madman.
- Sorted the fonts by name in the settings page and the font gallery.
- Compressed the font pack so all of them fit in the watchface.

## 0.2.1

- Declared the permissions nfo uses, so the Pebble app lists them: location for weather, and internet access to Open-Meteo and the font gallery only.

## 0.2.0

- Changed the layout so the time fills the screen: day, date, battery and weather now run up the left edge as vertical text.
- Added a monospaced digits setting, which gives every digit the same width so the time stays put as it changes.
- Added a font gallery at https://tylxr59.github.io/nfo/ that previews every font, and linked it from the settings page.
- Removed the tag line, steps and heart rate. nfo no longer asks for Pebble Health access.

## 0.1.0

- Added the first nfo watchface: the time stacked as HH over MM in TheDraw ANSI fonts, with a stat column and tag line.
- Added 44 bundled TheDraw fonts in 190 colour variants, with CloudCity as the default.
- Added day, date, battery, steps, weather and heart rate to the stat column.
- Added settings for font, 12/24-hour clock, leading zero, weather, temperature unit and tag line.
