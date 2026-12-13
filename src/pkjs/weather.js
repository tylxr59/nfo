// PebbleKitJS owns GPS, network retries and delivery. The next refresh
// interval starts when the watch acknowledges a reading.
var MINUTE = 60000;
var LOCATION_KEY = 'nfo-last-location';
var RETRY_KEY = 'nfo-weather-retry';
var SENT_KEY = 'nfo-weather-sent-deci-c';
var active = null;

function stored(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch (e) { return null; }
}

function recent(ts, duration) {
  var age = Date.now() - ts;
  return typeof ts === 'number' && age >= 0 && age < duration;
}

function valid(n, limit) {
  return typeof n === 'number' && isFinite(n) && Math.abs(n) <= limit;
}

function cancel() {
  var job = active;
  active = null;
  if (!job) return;
  clearTimeout(job.timer);
  if (job.req) {
    try { job.req.abort(); } catch (e) {}
  }
}

function reset() {
  cancel();
  localStorage.removeItem(RETRY_KEY);
  localStorage.removeItem(SENT_KEY);
  localStorage.removeItem(LOCATION_KEY);
}

function refresh(interval, missing) {
  if (active) return;
  // A watch with no reading may have been reset. Still coalesce races with ready.
  if (recent(stored(SENT_KEY), (missing ? 1 : interval) * MINUTE)) return;
  var retry = stored(RETRY_KEY);
  var cap = Math.max(60, interval);
  var delay = retry && valid(retry.delay, 180) && retry.delay > 0 ? Math.min(cap, retry.delay) : 0;
  if (delay && recent(retry.at, delay * MINUTE)) return;

  // Count from the start of the attempt, as the watch does. A slow GPS
  // timeout must not cause the watch's first retry to miss the window.
  var job = active = { started: Date.now() };
  function fail(reason) {
    if (active !== job) return;
    cancel();
    localStorage.setItem(RETRY_KEY, JSON.stringify({
      at: job.started, delay: Math.min(cap, delay ? delay * 2 : 5)
    }));
    console.log('nfo: weather ' + reason);
  }

  // Guard all phases, including GPS and the AppMessage acknowledgement.
  function deadline(ms) {
    clearTimeout(job.timer);
    job.timer = setTimeout(function() { fail('timeout'); }, ms);
  }

  function request(loc) {
    if (active !== job) return;
    if (!loc || !recent(loc.ts, 24 * 60 * MINUTE) ||
        !valid(loc.lat, 90) || !valid(loc.lon, 180)) {
      localStorage.removeItem(LOCATION_KEY);
      return fail('location unavailable');
    }
    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat.toFixed(2) +
      '&longitude=' + loc.lon.toFixed(2) + '&current=temperature_2m&temperature_unit=celsius';
    deadline(20000);
    var req = job.req = new XMLHttpRequest();
    req.onload = function() {
      if (active !== job || job.req !== req) return;
      job.req = null;
      if (req.status < 200 || req.status >= 300) return fail('HTTP ' + req.status);
      var t;
      try { t = JSON.parse(req.responseText).current.temperature_2m; }
      catch (e) { return fail('invalid response'); }
      if (!valid(t, 100)) return fail('invalid temperature');
      deadline(15000);
      var deciC = (t < 0 ? -1 : 1) * Math.round(Math.abs(t) * 10);
      Pebble.sendAppMessage({ TempDeciC: deciC }, function() {
        if (active !== job) return;
        cancel();
        localStorage.removeItem(RETRY_KEY);
        localStorage.setItem(SENT_KEY, String(Date.now()));
      }, function() { fail('delivery failed'); });
    };
    req.onerror = function() { fail('network error'); };
    try {
      req.open('GET', url, true);
      req.send();
    } catch (e) { fail('request failed'); }
  }

  function located(pos) {
    if (active !== job) return;
    var coords = pos && pos.coords;
    if (!coords || !valid(coords.latitude, 90) || !valid(coords.longitude, 180)) {
      return fail('invalid coordinates');
    }
    var loc = {
      lat: +coords.latitude.toFixed(2), lon: +coords.longitude.toFixed(2),
      ts: pos.timestamp || Date.now()
    };
    localStorage.setItem(LOCATION_KEY, JSON.stringify(loc));
    request(loc);
  }

  function unavailable(err) {
    if (active !== job) return;
    if (err && (err.code === 2 || err.code === 3)) return request(stored(LOCATION_KEY));
    localStorage.removeItem(LOCATION_KEY);
    fail('location denied or unavailable');
  }

  deadline(16000);
  try {
    navigator.geolocation.getCurrentPosition(located, unavailable, {
      enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * MINUTE
    });
  } catch (e) { unavailable(e); }
}

module.exports = { refresh: refresh, reset: reset };
