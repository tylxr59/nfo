var Clay = require('@rebble/clay');
var clayConfig = require('./config');
var fonts = require('./fonts');

var clay = new Clay(clayConfig, null, { autoHandleEvents: false });

var WEATHER_TIMEOUT_MS = 20000;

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
    WeatherEnabled: bool(s.WeatherEnabled, true) ? 1 : 0
  };
}

function send(dict, label) {
  Pebble.sendAppMessage(dict, function() {}, function(e) {
    console.log('nfo: send ' + label + ' failed: ' + JSON.stringify(e && e.error));
  });
}

function fetchWeather() {
  var s = loadSettings();
  if (!bool(s.WeatherEnabled, true)) return;
  var fahrenheit = int(s.TempUnit, 0) === 1;

  navigator.geolocation.getCurrentPosition(function(pos) {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + pos.coords.latitude.toFixed(2) +
      '&longitude=' + pos.coords.longitude.toFixed(2) +
      '&current=temperature_2m' + (fahrenheit ? '&temperature_unit=fahrenheit' : '');
    var req = new XMLHttpRequest();
    var done = false;
    var timer = setTimeout(function() {
      if (done) return;
      done = true;
      try { req.abort(); } catch (e) {}
      console.log('nfo: weather timeout');
    }, WEATHER_TIMEOUT_MS);
    req.onload = function() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (req.status < 200 || req.status >= 300) {
        console.log('nfo: weather HTTP ' + req.status);
        return;
      }
      try {
        var t = JSON.parse(req.responseText).current.temperature_2m;
        send({ Temp: Math.round(t) }, 'weather');
      } catch (e) {
        console.log('nfo: weather parse error ' + e);
      }
    };
    req.onerror = function() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      console.log('nfo: weather network error');
    };
    req.open('GET', url, true);
    req.send();
  }, function(err) {
    console.log('nfo: location error ' + (err && err.message));
  }, { timeout: 15000, maximumAge: 10 * 60 * 1000 });
}

Pebble.addEventListener('ready', function() {
  migrateSettings();
  send(settingsMessage(loadSettings()), 'settings');
  setTimeout(fetchWeather, 1500);
});

Pebble.addEventListener('appmessage', function(e) {
  var p = (e && e.payload) || {};
  if (p.WeatherReq !== undefined || p[String(require('message_keys').WeatherReq)] !== undefined) {
    fetchWeather();
  }
});

Pebble.addEventListener('showConfiguration', function() {
  migrateSettings();
  Pebble.openURL(clay.generateUrl());
});

Pebble.addEventListener('webviewclosed', function(e) {
  if (!e || !e.response) return;
  clay.getSettings(e.response, false);  // stores flattened values in localStorage 'clay-settings'
  send(settingsMessage(loadSettings()), 'settings');
  setTimeout(fetchWeather, 1500);
});
