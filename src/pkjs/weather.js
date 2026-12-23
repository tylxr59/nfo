// Reads the temperature from the Pebble app's weather plugin and forwards it to
// the watch. The Pebble app owns the provider, the locations and the fetching.
// https://developer.repebble.com/guides/plugins/preview/
var MINUTE = 60000;
var HEARTBEAT = 30 * MINUTE;    // resend an unchanged reading this often
var EXPIRED = 3 * 60 * MINUTE;  // how far past its validity a reading is dropped
var active = null;

function log(message) {
  console.log('nfo: weather ' + message);
}

// Tenths of a degree Celsius, or null. The plugin uses the Pebble app's unit.
function deciCelsius(update) {
  var here = update && update.instances && update.instances[0];
  var t = here && here.properties && here.properties.temperature;
  var n = t && t.numericValue;
  if (!n || typeof n.value !== 'number' || !isFinite(n.value)) return null;
  var c;
  if (n.unit === '°C') c = n.value;
  else if (n.unit === '°F') c = (n.value - 32) * 5 / 9;
  else return null;
  if (Math.abs(c) > 100) return null;
  return (c < 0 ? -1 : 1) * Math.round(Math.abs(c) * 10);
}

function stop() {
  var job = active;
  active = null;
  if (job && job.subscription) job.subscription.unsubscribe();
}

// Subscribing delivers the current reading at once, then any updates. Restarting
// is therefore also how the watch's requests get a reading known to be current.
function start() {
  stop();
  if (typeof Pebble.subscribeToSource !== 'function') {
    return log('needs Pebble app 2.0.0 or later');
  }
  var job = active = { sent: null, sentAt: 0 };

  function onData(update) {
    if (active !== job) return;
    var now = Date.now();
    if (update && update.validUntilMs < now - EXPIRED) return log('reading expired');
    var deciC = deciCelsius(update);
    if (deciC === null) return log('has no temperature');
    var age = now - job.sentAt;
    if (deciC === job.sent && age >= 0 && age < HEARTBEAT) return;
    job.sent = deciC;
    job.sentAt = now;
    Pebble.sendAppMessage({ TempDeciC: deciC }, null, function() {
      log('delivery failed');
      // Let the next update try again, unless a newer reading has gone out.
      if (job.sentAt === now) job.sent = null;
    });
  }

  // An error does not end the subscription, and the watch asks again if no
  // reading arrives.
  function onError(err) {
    if (active === job) log('unavailable: ' + (err && err.code));
  }

  job.subscription = Pebble.subscribeToSource({
    category: 'weather',
    item: 'location',
    properties: ['temperature'],
    limit: 1,
    onData: onData,
    onError: onError
  });
}

module.exports = { start: start, stop: stop };
