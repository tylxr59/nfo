var Clay = require('@rebble/clay');
var clayConfig = require('./config');
var fonts = require('./fonts');

var clay = new Clay(clayConfig, null, { autoHandleEvents: false });

var weather = require('./weather');
var WEATHER_INTERVAL_DEFAULT = 60;
var syncing = true;  // defer requests until ready has sent the initial settings
var missingReading = false;
var refreshPending = false;

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem('clay-settings')) || {};
  } catch (e) {
    return {};
  }
}

function fontIdFor(name) {
  for (var i = 0; i < fonts.families.length; i++) {
    var vs = fonts.families[i].variants;
    for (var j = 0; j < vs.length; j++) {
      if (vs[j].name === name) return vs[j].id;
    }
  }
  return fonts.defaultId;
}

function bool(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  return v === true || v === 1 || v === '1' || v === 'true';
}

function int(v, fallback) {
  var n = parseInt(v, 10);
  return isNaN(n) ? fallback : n;
}

// Up to 0.3.2, digit spacing was a 'Monospace' toggle; carry it over so the settings page
// shows the right choice.
function migrateSettings() {
  var s = loadSettings();
  if (s.DigitSpacing !== undefined || s.Monospace === undefined) return;
  s.DigitSpacing = bool(s.Monospace, false) ? '1' : '0';
  delete s.Monospace;
  localStorage.setItem('clay-settings', JSON.stringify(s));
}

function settingsMessage(s) {
  return {
    FontId: fontIdFor(s.FontName),
    ClockMode: int(s.ClockMode, 0),
    LeadingZero: bool(s.LeadingZero, true) ? 1 : 0,
    DigitSpacing: int(s.DigitSpacing, 0),
    TempUnit: int(s.TempUnit, 0),
    WeatherEnabled: bool(s.WeatherEnabled, true) ? 1 : 0,
    WeatherInterval: weatherInterval(s)
  };
}

function weatherInterval(s) {
  var m = int(s.WeatherInterval, WEATHER_INTERVAL_DEFAULT);
  return m > 0 && m <= 180 ? m : WEATHER_INTERVAL_DEFAULT;
}

function refreshWeather() {
  if (syncing || !refreshPending) return;
  refreshPending = false;
  var s = loadSettings();
  if (bool(s.WeatherEnabled, true)) weather.refresh(weatherInterval(s), missingReading);
  missingReading = false;
}

function syncSettings(previous) {
  var settings = settingsMessage(loadSettings());
  if (!settings.WeatherEnabled) {
    weather.reset();
    refreshPending = missingReading = false;
  } else if (!previous || !bool(previous.WeatherEnabled, true) ||
             weatherInterval(previous) !== settings.WeatherInterval) {
    refreshPending = true;
  }
  // Only the most recent save can start a fetch. Coalesce watch requests during sync.
  syncing = settings;
  function complete() {
    if (syncing !== settings) return;
    syncing = false;
    refreshWeather();
  }
  Pebble.sendAppMessage(settings, complete, function() {
    console.log('nfo: settings delivery failed');
    if (syncing === settings) syncing = false;
  });
}

Pebble.addEventListener('ready', function() {
  migrateSettings();
  syncSettings();
});

Pebble.addEventListener('appmessage', function(e) {
  var p = (e && e.payload) || {};
  var request = p.WeatherReq;
  if (request === undefined) request = p[require('message_keys').WeatherReq];
  if (request !== undefined) {
    refreshPending = true;
    missingReading = missingReading || request === 2;
    refreshWeather();
  }
});

Pebble.addEventListener('showConfiguration', function() {
  migrateSettings();
  Pebble.openURL(clay.generateUrl());
});

Pebble.addEventListener('webviewclosed', function(e) {
  if (!e || !e.response) return;
  var previous = loadSettings();
  clay.getSettings(e.response, false);  // stores flattened values in localStorage 'clay-settings'
  syncSettings(previous);
});
