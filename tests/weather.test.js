'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('src/pkjs/index.js', 'utf8');
const minute = 60000;

function phone({ storage = {}, plugins = true } = {}) {
  let now = 1800000000000;
  const events = {}, messages = [], subs = [];
  const module = {};
  const Pebble = {
    addEventListener: (key, fn) => { events[key] = fn; },
    sendAppMessage: (value, ok, fail) => messages.push({ value, ok, fail })
  };
  if (plugins) Pebble.subscribeToSource = config => {
    const sub = { config, live: true };
    subs.push(sub);
    return { unsubscribe() { sub.live = false; } };
  };
  const env = {
    module, Pebble,
    Date: { now: () => now }, console: { log() {} },
    localStorage: {
      getItem: k => storage[k] ?? null,
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: k => { delete storage[k]; }
    },
    require: key => ({
      './weather': module.exports,
      'message_keys': { WeatherReq: 10006 },
      './fonts': require('../src/pkjs/fonts'),
      './config': [],
      '@rebble/clay': class {
        getSettings(s) { storage['clay-settings'] = s; }
      }
    })[key]
  };
  vm.runInNewContext(fs.readFileSync('src/pkjs/weather.js', 'utf8'), env);
  vm.runInNewContext(code, env);
  events.ready();
  return {
    messages, subs, storage,
    temps: () => messages.filter(m => 'TempDeciC' in m.value).map(m => m.value.TempDeciC),
    live: () => subs.filter(s => s.live).length,
    advance(ms) { now += ms; },
    ask() { events.appmessage({payload:{10006:1}}); },
    save(settings) {
      events.webviewclosed({response:JSON.stringify(settings)});
      messages.at(-1).ok();
    },
    update(value, unit = '°C', sub = subs.at(-1), validUntilMs = now + minute) {
      sub.config.onData({ validUntilMs, instances: [
        { instanceId: 'a', properties: { temperature: { numericValue: { value, unit } } } },
        { instanceId: 'b', properties: { temperature: { numericValue: { value: 99, unit } } } }
      ]});
    }
  };
}

test('settings sync first, then one subscription to the first weather location', () => {
  const p = phone({storage:{
    'clay-settings':'{"Monospace":true}',
    'nfo-last-location':'{}', 'nfo-weather-retry':'{}', 'nfo-weather-sent-deci-c':'1'
  }});
  assert.equal(p.messages[0].value.DigitSpacing, 1);
  assert.deepEqual(Object.keys(p.storage), ['clay-settings']);
  p.ask();
  assert.equal(p.subs.length, 0);
  p.messages[0].ok();
  assert.equal(p.subs.length, 1);
  assert.equal(p.subs[0].config.category + '/' + p.subs[0].config.item, 'weather/location');
  p.update(-12.35);
  assert.deepEqual(p.temps(), [-124]);
  p.save({FontName:'Greed (org)'});
  p.save({TempUnit:'1'});
  assert.equal(p.subs.length, 1);
});

test('both Pebble app units become Celsius', () => {
  const p = phone();
  p.messages[0].ok();
  p.update(72, '°F');
  p.update(-40, '°F');
  p.update(0);
  assert.deepEqual(p.temps(), [222, -400, 0]);
});

test('missing or invalid weather never overwrites the last reading', () => {
  const p = phone();
  p.messages[0].ok();
  for (const t of [null, undefined, '18', NaN, 101, -101]) p.update(t);
  p.update(20, 'K');
  p.update(20, undefined, undefined, 1800000000000 - 181 * minute);
  const { onData, onError } = p.subs[0].config;
  onData({instances: []});
  onData({instances: [{properties: {}}]});
  onData({instances: [{properties: {temperature: {shortText: {text: '20°'}}}}]});
  onError({code: 'PERMISSION_DENIED'});
  assert.deepEqual(p.temps(), []);
  p.update(20);
  assert.deepEqual(p.temps(), [200]);
});

test('unchanged readings are resent only as a heartbeat, on request or after a failure', () => {
  const p = phone();
  p.messages[0].ok();
  p.update(20);
  p.advance(10 * minute);
  p.update(20);
  assert.equal(p.temps().length, 1);
  p.advance(20 * minute);
  p.update(20);
  assert.equal(p.temps().length, 2);
  p.messages.at(-1).fail();
  p.update(20);
  assert.equal(p.temps().length, 3);
  p.ask();
  assert.equal(p.live(), 1);
  p.update(20);
  assert.equal(p.temps().length, 4);
  p.update(30, '°C', p.subs[0]);  // a late callback from the replaced subscription
  assert.equal(p.temps().length, 4);
});

test('turning weather off ends the subscription and ignores late updates', () => {
  const p = phone();
  p.messages[0].ok();
  p.save({WeatherEnabled:false});
  assert.equal(p.live(), 0);
  p.update(22);
  p.ask();
  assert.deepEqual(p.temps(), []);
  p.save({WeatherEnabled:true});
  assert.equal(p.live(), 1);
  p.update(22);
  assert.deepEqual(p.temps(), [220]);
});

test('older Pebble apps without plugins still get their settings', () => {
  const p = phone({plugins: false});
  p.messages[0].ok();
  p.ask();
  p.save({ClockMode:'2'});
  assert.equal(p.messages.at(-1).value.ClockMode, 2);
  assert.deepEqual(p.temps(), []);
});
