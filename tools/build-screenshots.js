'use strict';

// Renders the README and Appstore images with the gallery's renderer (site/render.js), which
// draws exactly what the watch draws:
//   assets/screenshot.png       one 200 x 228 face
//   assets/gallery-preview.png  eight fonts at 2x with their names, for the README
// Usage: node tools/build-screenshots.js

var fs = require('fs');
var path = require('path');
var zlib = require('zlib');

var root = path.resolve(__dirname, '..');
var R = require(path.join(root, 'site', 'render.js'));
var fonts = require(path.join(root, 'src', 'pkjs', 'fonts.js'));

function read(rel) { return new Uint8Array(fs.readFileSync(path.join(root, rel))); }

var pack = new R.Pack(read('resources/fonts/fontpack.bin'));
var vga = read('resources/fonts/cp437_8x16.bin');
var f8 = read('resources/fonts/cp437_8x8.bin');

// A fixed date, battery and temperature so the images only change when the rendering does.
var stats = R.statsFor(new Date(2026, 10, 28), '87%', '7\xf8C');
var TIME = { hh: '08', mm: '32' };

var ids = {};
fonts.families.forEach(function (f) { f.variants.forEach(function (v) { ids[v.name] = v.id; }); });

function face(name) {
  if (!(name in ids)) throw new Error('no font named ' + name);
  return R.renderFace(pack.variant(ids[name]), vga, f8, { hh: TIME.hh, mm: TIME.mm, spacing: 0, stats: stats });
}

// ------------------------------------------------------------ PNG

var CRC = [];
for (var n = 0; n < 256; n++) {
  var c = n;
  for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c >>> 0;
}

function crc32(buf) {
  var c = 0xffffffff;
  for (var i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  var len = Buffer.alloc(4), sum = Buffer.alloc(4);
  var body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  len.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, sum]);
}

// px is RGBA; channels is 3 (RGB) or 4 (RGBA).
function png(w, h, px, channels) {
  var stride = w * channels + 1, raw = Buffer.alloc(stride * h);
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      for (var ch = 0; ch < channels; ch++) raw[y * stride + 1 + x * channels + ch] = px[(y * w + x) * 4 + ch];
    }
  }
  var head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = channels === 4 ? 6 : 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function write(rel, buf) {
  fs.writeFileSync(path.join(root, rel), buf);
  console.log(rel);
}

// ------------------------------------------------------------ images

write('assets/screenshot.png', png(R.W, R.H, face('CloudCitySlv'), 4));

var PREVIEW = ['CloudCitySlv', 'Hawk Green', 'DeathRow', 'Font 37 Drip', 'Party Red', 'GroundZeroC', 'Bong Brown', 'Greed (org)'];
var COLS = 4, SCALE = 2, BORDER = 2, MARGIN = 30;
var CARD_W = R.W * SCALE + 2 * BORDER, CARD_H = R.H * SCALE + 2 * BORDER;
var PITCH_X = CARD_W + 28, PITCH_Y = CARD_H + 68, LABEL_GAP = 15;
var BG = [12, 12, 12], LINE = [60, 60, 60], LABEL = [170, 170, 170];
var W = 2 * MARGIN + (COLS - 1) * PITCH_X + CARD_W;
var H = MARGIN + PITCH_Y + CARD_H + LABEL_GAP + 16 + 39;
var out = new Uint8Array(W * H * 4);

function set(x, y, rgb) {
  var i = (y * W + x) * 4;
  out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; out[i + 3] = 255;
}

function label(cx, y, s) {
  var x0 = cx - (s.length * 8 * SCALE) / 2;
  for (var i = 0; i < s.length; i++) {
    for (var r = 0; r < 8; r++) {
      var bits = f8[s.charCodeAt(i) * 8 + r];
      for (var c = 0; c < 8; c++) {
        if (!(bits & (0x80 >> c))) continue;
        for (var dy = 0; dy < SCALE; dy++) {
          for (var dx = 0; dx < SCALE; dx++) set(x0 + (i * 8 + c) * SCALE + dx, y + r * SCALE + dy, LABEL);
        }
      }
    }
  }
}

for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) set(x, y, BG);
PREVIEW.forEach(function (name, i) {
  var ox = MARGIN + (i % COLS) * PITCH_X, oy = MARGIN + Math.floor(i / COLS) * PITCH_Y;
  for (var y = 0; y < CARD_H; y++) for (var x = 0; x < CARD_W; x++) set(ox + x, oy + y, LINE);
  var px = face(name);
  for (var fy = 0; fy < R.H * SCALE; fy++) {
    for (var fx = 0; fx < R.W * SCALE; fx++) {
      var j = ((fy >> 1) * R.W + (fx >> 1)) * 4;
      set(ox + BORDER + fx, oy + BORDER + fy, [px[j], px[j + 1], px[j + 2]]);
    }
  }
  label(ox + CARD_W / 2, oy + CARD_H + LABEL_GAP, name);
});
write('assets/gallery-preview.png', png(W, H, out, 3));
