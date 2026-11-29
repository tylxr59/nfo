var Clay = require('@rebble/clay');
var clayConfig = require('./config');
var fonts = require('./fonts');

var clay = new Clay(clayConfig, null, { autoHandleEvents: false });

var WEATHER_TIMEOUT_MS = 20000;
var WEATHER_INTERVAL_DEFAULT = 60;  // minutes; matches WEATHER_INTERVAL_DEFAULT on the watch
var WEATHER_SENT_KEY = 'nfo-weather-sent';
var WEATHER_BUSY_MS = 60000;  // longest a fetch can take: location (15 s) plus the request (20 s)
var weatherBusySince = 0;
var LOCATION_KEY = 'nfo-last-location';  // last good fix, used when the phone can't get one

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

function send(dict, label) {
  Pebble.sendAppMessage(dict, function() {}, function(e) {
    console.log('nfo: send ' + label + ' failed: ' + JSON.stringify(e && e.error));
  });
}

function weatherInterval(s) {
  var m = int(s.WeatherInterval, WEATHER_INTERVAL_DEFAULT);
  return m > 0 && m <= 180 ? m : WEATHER_INTERVAL_DEFAULT;
}

function weatherIsFresh() {
  var sent = parseInt(localStorage.getItem(WEATHER_SENT_KEY), 10);
  return !isNaN(sent) && Date.now() - sent < weatherInterval(loadSettings()) * 60 * 1000;
}

function lastLocation() {
  try {
    var l = JSON.parse(localStorage.getItem(LOCATION_KEY));
    return l && l.lat !== undefined && l.lon !== undefined ? l : null;
  } catch (e) {
    return null;
  }
}

// One fetch at a time: the watch's request and a settings save can arrive together. The busy
// flag expires on its own in case a callback never fires.
function fetchWeather() {
  var s = loadSettings();
  if (!bool(s.WeatherEnabled, true) || Date.now() - weatherBusySince < WEATHER_BUSY_MS) return;
  var fahrenheit = int(s.TempUnit, 0) === 1;
  weatherBusySince = Date.now();
  function finish() { weatherBusySince = 0; }

  function request(lat, lon) {
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat +
      '&longitude=' + lon +
      '&current=temperature_2m' + (fahrenheit ? '&temperature_unit=fahrenheit' : '');
    var req = new XMLHttpRequest();
    var done = false;
    var timer = setTimeout(function() {
      if (done) return;
      done = true;
      try { req.abort(); } catch (e) {}
      finish();
      console.log('nfo: weather timeout');
    }, WEATHER_TIMEOUT_MS);
    req.onload = function() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      finish();
      if (req.status < 200 || req.status >= 300) {
        console.log('nfo: weather HTTP ' + req.status);
        return;
      }
      try {
        var t = JSON.parse(req.responseText).current.temperature_2m;
        Pebble.sendAppMessage({ Temp: Math.round(t) }, function() {
          localStorage.setItem(WEATHER_SENT_KEY, String(Date.now()));
        }, function(e) {
          console.log('nfo: send weather failed: ' + JSON.stringify(e && e.error));
        });
      } catch (e) {
        console.log('nfo: weather parse error ' + e);
      }
    };
    req.onerror = function() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      finish();
      console.log('nfo: weather network error');
    };
    req.open('GET', url, true);
    req.send();
  }

  navigator.geolocation.getCurrentPosition(function(pos) {
    var lat = pos.coords.latitude.toFixed(2), lon = pos.coords.longitude.toFixed(2);
    localStorage.setItem(LOCATION_KEY, JSON.stringify({ lat: lat, lon: lon }));
    request(lat, lon);
  }, function(err) {
    console.log('nfo: location error ' + (err && err.message));
    var last = lastLocation();
    if (!last) {
      finish();
      return;
    }
    console.log('nfo: using last known location');
    request(last.lat, last.lon);
  }, { timeout: 15000, maximumAge: 10 * 60 * 1000 });
}

// The face restarts whenever you come back to it, so only fetch weather here if the last
// reading is old. Otherwise the watch asks for it when its reading is one refresh interval old.
Pebble.addEventListener('ready', function() {
  migrateSettings();
  send(settingsMessage(loadSettings()), 'settings');
  if (!weatherIsFresh()) setTimeout(fetchWeather, 1500);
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
