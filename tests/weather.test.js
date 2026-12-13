'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const code = fs.readFileSync('src/pkjs/index.js', 'utf8');
const minute = 60000;

function phone(storage = {}, now = 1800000000000) {
  const events = {}, messages = [], fixes = [], requests = [], timers = new Map();
  const localStorage = {
    getItem: k => storage[k] ?? null,
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: k => { delete storage[k]; }
  };
  const module = {};
  const env = {
    module,
    Date: { now: () => now }, localStorage, console: { log() {} },
    require: key => ({
      './weather': module.exports,
      'message_keys': { WeatherReq: 10006 },
      './fonts': require('../src/pkjs/fonts'),
      './config': [],
      '@rebble/clay': class {
        getSettings(s) { storage['clay-settings'] = s; }
      }
    })[key],
    Pebble: {
      addEventListener: (key, fn) => { events[key] = fn; },
      sendAppMessage: (value, ok, fail) => messages.push({ value, ok, fail })
    },
    navigator: { geolocation: {
      getCurrentPosition: (ok, fail) => fixes.push({ok, fail})
    }},
    XMLHttpRequest: class {
      open(method, url) { this.url = url; }
      send() { requests.push(this); }
      abort() { this.aborted = true; }
    },
    setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
    clearTimeout(fn) { timers.delete(fn); }
  };
  vm.runInNewContext(fs.readFileSync('src/pkjs/weather.js', 'utf8'), env);
  vm.runInNewContext(code, env);
  events.ready();
  return {
    messages, fixes, requests,
    advance(ms) {
      now += ms;
      for (const [fn, time] of timers) if (time <= now) { timers.delete(fn); fn(); }
    },
    ask() { events.appmessage({payload:{10006:1}}); },
    save(settings) {
      events.webviewclosed({response:JSON.stringify(settings)});
      messages.at(-1).ok();
    },
    locate() { fixes.at(-1).ok({coords:{latitude:42.123, longitude:-75.142}}); },
    reply(t) {
      const req = requests.at(-1);
      req.status = 200;
      req.responseText = JSON.stringify({current:{temperature_2m:t}});
      req.onload();
    }
  };
}

test('settings sync, simultaneous requests and unit changes share one reading', () => {
  const p = phone({'clay-settings':'{"Monospace":true}'});
  assert.equal(p.messages[0].value.DigitSpacing, 1);
  p.ask();
  assert.equal(p.fixes.length, 0);
  p.messages[0].ok();
  p.ask();
  p.locate();
  p.save({TempUnit:'1'});
  assert.doesNotMatch(p.requests[0].url, /fahrenheit/);
  p.reply(-12.35);
  assert.equal(p.messages.at(-1).value.TempDeciC, -124);
  p.messages.at(-1).ok();
  p.save({FontName:'Greed (org)'});
  p.save({DigitSpacing:'2'});
  p.save({TempUnit:'0'});
  p.advance(2000);
  assert.equal(p.fixes.length, 1);
});

test('invalid weather never overwrites the last reading', () => {
  for (const t of [null, undefined, '18', 101, -101]) {
    const p = phone();
    p.messages[0].ok();
    p.locate();
    p.reply(t);
    assert.equal(p.messages.length, 1);
  }
});

test('only temporary location errors can reuse a recent fix', () => {
  const storage = {};
  const p = phone(storage);
  p.messages[0].ok();
  p.locate();
  p.reply(0);
  p.messages.at(-1).ok();
  const expired = phone({...storage}, 1800000000000 + 25*60*minute);
  expired.messages[0].ok();
  expired.fixes[0].fail({code:3});
  assert.equal(expired.requests.length, 0);
  p.advance(61*minute);
  p.ask();
  p.fixes.at(-1).fail({code:2});
  assert.match(p.requests[1].url, /latitude=42.12&longitude=-75.14/);
  p.requests[1].onerror();
  p.advance(6*minute);
  p.ask();
  p.fixes.at(-1).fail({code:1});
  assert.equal(p.requests.length, 2);
  assert.equal(storage['nfo-last-location'], undefined);
});

test('timeouts back off across restarts, success resets, clock rollback recovers', () => {
  const storage = {};
  let p = phone(storage);
  p.messages[0].ok();
  p.locate();
  p.advance(minute);
  assert.ok(p.requests[0].aborted);
  p.reply(42);
  assert.equal(p.messages.length, 1);
  p = phone(storage, 1800000000000 + 2*minute);
  p.messages[0].ok();
  assert.equal(p.fixes.length, 0);
  p.advance(5*minute);
  p.ask();
  p.fixes[0].fail({code:3});
  p.requests[0].onerror(); // the cached location allowed a second HTTP attempt
  p.advance(6*minute);
  p.ask();
  assert.equal(p.fixes.length, 1);
  p.advance(5*minute);
  p.ask();
  p.locate();
  p.reply(0);
  assert.equal(p.messages.at(-1).value.TempDeciC, 0);
  p.messages.at(-1).ok();
  const reset = phone(storage);
  reset.messages[0].ok();
  assert.equal(reset.fixes.length, 1);
});

test('disabling cancels late GPS and HTTP callbacks', () => {
  const p = phone();
  p.messages[0].ok();
  p.save({WeatherEnabled:false});
  p.locate();
  assert.equal(p.requests.length, 0);
  p.save({WeatherEnabled:true});
  p.locate();
  p.save({WeatherEnabled:false});
  p.reply(22);
  assert.ok(p.requests[0].aborted);
  assert.equal(p.messages.length, 4);
});

test('a failed delivery retries at five minutes even after a slow fix', () => {
  const p = phone();
  p.messages[0].ok();
  p.advance(12000);
  p.locate();
  p.reply(25);
  p.messages.at(-1).fail();
  p.advance(5 * minute - 12000);
  p.save({FontName:'CloudCitySlv'});
  assert.equal(p.fixes.length, 1);
  p.ask();
  assert.equal(p.fixes.length, 2);
});

test('changing interval checks freshness and re-enabling resets backoff', () => {
  const p = phone();
  p.messages[0].ok();
  p.locate();
  p.reply(22.3);
  p.messages.at(-1).ok();
  p.advance(35 * minute);
  p.save({WeatherInterval:'30'});
  assert.equal(p.fixes.length, 2);
  p.fixes.at(-1).fail({code:1});
  p.save({WeatherEnabled:false});
  p.save({WeatherEnabled:true});
  assert.equal(p.fixes.length, 3);
});
