// A JavaScript port of the watch's renderer (src/c/tdf.c and the side strip in src/c/main.c),
// reading the same resources/fonts/fontpack.bin. Keep it in step with the C code so the
// gallery shows exactly what the watch draws. Works in the browser (window.NfoRender) and Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NfoRender = factory();
})(this, function () {
  'use strict';

  var W = 200, H = 228;
  var TIME_X0 = 16, TIME_X1 = 198, TIME_Y0 = 2, TIME_Y1 = 226;
  var RULE_X = 12, STRIP_X = 2, STRIP_Y0 = 4, STRIP_Y1 = 224, STRIP_MIN_GAP = 6;

  var DOS = [
    [0, 0, 0], [0, 0, 170], [0, 170, 0], [0, 170, 170],
    [170, 0, 0], [170, 0, 170], [170, 85, 0], [170, 170, 170],
    [85, 85, 85], [85, 85, 255], [85, 255, 85], [85, 255, 255],
    [255, 85, 85], [255, 85, 255], [255, 255, 85], [255, 255, 255]
  ];
  var DARK = [85, 85, 85], LIGHT = [170, 170, 170], WHITE = [255, 255, 255], BLACK = [0, 0, 0];
  var DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  var MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 16777216; }
  function idiv(a, b) { return Math.trunc(a / b); }  // C integer division

  // ------------------------------------------------------------ font pack

  function Pack(bytes) {
    if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'NFO2') {
      throw new Error('not an nfo font pack');
    }
    this.b = bytes;
    this.count = u16(bytes, 4);
    this.remapBase = u32(bytes, 8);
  }

  // LZ-decodes plane `index`; see tools/fonts/build_fontpack.py for the format.
  Pack.prototype.plane = function (index) {
    var b = this.b;
    var e = 12 + 8 * this.count + 8 * index;
    var off = u32(b, e), packedLen = u16(b, e + 4), rawLen = u16(b, e + 6);
    var out = new Uint8Array(rawLen), i = off, end = off + packedLen, o = 0;
    while (o < rawLen && i < end) {
      var flags = b[i++];
      for (var bit = 0; bit < 8 && o < rawLen; bit++) {
        if (flags & (1 << bit)) {
          var v = u16(b, i), dist = (v >> 6) + 1, n = (v & 63) + 3;
          i += 2;
          if (dist > o) throw new Error('bad plane ' + index);
          while (n-- && o < rawLen) { out[o] = out[o - dist]; o++; }
        } else {
          out[o++] = b[i++];
        }
      }
    }
    if (o !== rawLen) throw new Error('bad plane ' + index);
    return out;
  };

  Pack.prototype.variant = function (id) {
    var b = this.b, rec = 12 + 8 * id;
    var plane = this.plane(u16(b, rec));
    var glyphs = [], cells = 0, rows = 0;
    for (var d = 0; d < 10; d++) {
      var g = { w: plane[d * 2], h: plane[d * 2 + 1], offset: cells };
      cells += g.w * g.h;
      if (g.h > rows) rows = g.h;
      glyphs.push(g);
    }
    var chars = plane.subarray(20);
    var attrs = this.plane(u16(b, rec + 2));
    if (chars.length !== cells || attrs.length !== cells) throw new Error('bad variant ' + id);
    var remap = u16(b, rec + 4);
    if (remap !== 0xffff) {
      var at = this.remapBase + remap, count = Math.min(b[at], 128);
      for (var i = 0; i < cells; i++) {
        for (var p = 0; p < count; p++) {
          if (attrs[i] === b[at + 1 + 2 * p]) { attrs[i] = b[at + 2 + 2 * p]; break; }
        }
      }
    }
    return { glyphs: glyphs, chars: chars, attrs: attrs, rows: rows };
  };

  // ------------------------------------------------------------ drawing

  function Frame(vga, f8) {
    this.px = new Uint8ClampedArray(W * H * 4);
    this.vga = vga;
    this.f8 = f8;
  }
  Frame.prototype.set = function (x, y, rgb) {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    var i = (y * W + x) * 4;
    this.px[i] = rgb[0]; this.px[i + 1] = rgb[1]; this.px[i + 2] = rgb[2]; this.px[i + 3] = 255;
  };
  Frame.prototype.fill = function (rgb) {
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) this.set(x, y, rgb);
  };

  function maxWidth(font, from, to) {
    var m = 0;
    for (var d = from; d <= to; d++) if (font.glyphs[d].w > m) m = font.glyphs[d].w;
    return m;
  }

  // Digit spacing, as on the watch (TdfSpacing in src/c/tdf.h).
  var PROPORTIONAL = 0, MONO = 1, MONO_CENTRED = 2;

  function slot(font, d, mono) { return mono ? maxWidth(font, 0, 9) : font.glyphs[d].w; }

  function fit(font, maxW, maxH, mono) {
    var wide = (mono ? maxWidth(font, 0, 9) : maxWidth(font, 0, 5)) + maxWidth(font, 0, 9);
    var w = wide > 0 ? idiv(maxW, wide) : 10;
    var hMax = font.rows > 0 ? idiv(maxH, font.rows) : 2 * w;
    // As tdf_fit: fonts with room to spare grow at the 1:2 cell shape until they reach the
    // width or the height; the rest fill the width at up to 10 px a cell and squash to fit.
    var grow = Math.min(w, idiv(hMax, 2));
    w = Math.max(2, grow >= 10 ? grow : Math.min(w, 10));
    var h = Math.max(2, Math.min(2 * w, hMax));
    return { cw: w, ch: h };
  }

  function shade(q, x, y) {
    if (q === 2) return ((x + y) & 1) === 0;
    if (q === 1) return x % 2 === 0 && y % 2 === idiv(x, 2) % 2;
    return !(x % 2 === 1 && y % 2 === idiv(x, 2) % 2);
  }

  function cell(fr, ox, oy, cw, ch, c, attr) {
    var fg = attr & 0x0f, bg = (attr >> 4) & 0x07;
    var blank = c === 0x20 || c === 0x00 || c === 0xff;
    if (blank && bg === 0) return;
    for (var py = 0; py < ch; py++) {
      for (var px = 0; px < cw; px++) {
        var x = ox + px, y = oy + py, on;
        switch (c) {
          case 0xdb: on = true; break;
          case 0xdf: on = py < idiv(ch, 2); break;
          case 0xdc: on = py >= idiv(ch, 2); break;
          case 0xdd: on = px < idiv(cw, 2); break;
          case 0xde: on = px >= idiv(cw, 2); break;
          case 0xb0: on = shade(1, x, y); break;
          case 0xb1: on = shade(2, x, y); break;
          case 0xb2: on = shade(3, x, y); break;
          case 0x20: case 0x00: case 0xff: on = false; break;
          default: on = (fr.vga[c * 16 + idiv(py * 16, ch)] & (0x80 >> idiv(px * 8, cw))) !== 0;
        }
        var col = on ? fg : bg;
        if (col) fr.set(x, y, DOS[col]);
      }
    }
  }

  function drawDigits(fr, font, x, y, digits, cw, ch, mono) {
    for (var i = 0; i < digits.length; i++) {
      var d = +digits[i], g = font.glyphs[d];
      var s = slot(font, d, mono) * cw;
      var gx = x + idiv(s - g.w * cw, 2);
      for (var r = 0; r < g.h; r++) {
        for (var c = 0; c < g.w; c++) {
          var k = g.offset + r * g.w + c;
          cell(fr, gx + c * cw, y + r * ch, cw, ch, font.chars[k], font.attrs[k]);
        }
      }
      x += s;
    }
  }

  function inkBox(fr, font, list, cw, ch, mono) {
    var ink = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    var probe = {
      vga: fr.vga,
      set: function (x, y) {
        if (x < ink.x0) ink.x0 = x;
        if (x > ink.x1) ink.x1 = x;
        if (y < ink.y0) ink.y0 = y;
        if (y > ink.y1) ink.y1 = y;
      }
    };
    list.forEach(function (digits) { drawDigits(probe, font, 0, 0, digits, cw, ch, mono); });
    return ink;
  }

  // Centres a field in its half: on the pixels it lights, or, for MONO, on the pixels any two
  // digits could light, so the time never moves.
  function drawField(fr, font, digits, top, size, spacing) {
    var half = idiv(TIME_Y1 - TIME_Y0, 2), mono = spacing !== PROPORTIONAL, ink;
    if (spacing === MONO) {
      ink = inkBox(fr, font, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], size.cw, size.ch, true);
      ink.x1 += maxWidth(font, 0, 9) * size.cw;
    } else {
      ink = inkBox(fr, font, [digits], size.cw, size.ch, mono);
    }
    if (ink.x1 < ink.x0) return;
    var x = TIME_X0 + idiv(TIME_X1 - TIME_X0 - (ink.x1 - ink.x0 + 1), 2) - ink.x0;
    var y = top + idiv(half - (ink.y1 - ink.y0 + 1), 2) - ink.y0;
    drawDigits(fr, font, x, y, digits, size.cw, size.ch, mono);
  }

  function textUp(fr, x, y, s, rgb) {
    for (var i = 0; i < s.length; i++) {
      var code = s.charCodeAt(i);
      for (var r = 0; r < 8; r++) {
        var bits = fr.f8[code * 8 + r];
        for (var c = 0; c < 8; c++) if (bits & (0x80 >> c)) fr.set(x + r, y - c, rgb);
      }
      y -= 8;
    }
    return y;
  }

  function drawStrip(fr, stats) {
    var groups = [
      [[stats.day + ' ', LIGHT, false], [stats.date + ' ', WHITE, false], [stats.month, LIGHT, false]],
      [['BAT ', DARK, true], [stats.battery, WHITE, false]],
      [['WX ', DARK, true], [stats.temp, WHITE, false]]
    ];
    var lens = [], gap = 0, labels = true;
    for (var pass = 0; pass < 2; pass++) {
      var total = 0;
      lens = groups.map(function (g) {
        return g.reduce(function (n, s) { return n + (labels || !s[2] ? s[0].length * 8 : 0); }, 0);
      });
      lens.forEach(function (n) { total += n; });
      gap = idiv(STRIP_Y1 - STRIP_Y0 - total, groups.length - 1);
      if (gap >= STRIP_MIN_GAP) break;
      labels = false;
    }
    var y = STRIP_Y1 - 1;
    groups.forEach(function (g, gi) {
      var gy = y;
      g.forEach(function (s) { if (labels || !s[2]) gy = textUp(fr, STRIP_X, gy, s[0], s[1]); });
      y -= lens[gi] + gap;
    });
  }

  // Renders one watch face. opts: { hh: '08', mm: '32', spacing: 0, stats: {...} }
  // Returns RGBA pixels, 200 x 228.
  function renderFace(font, vga, f8, opts) {
    var fr = new Frame(vga, f8);
    fr.fill(BLACK);
    var half = idiv(TIME_Y1 - TIME_Y0, 2);
    var spacing = opts.spacing || PROPORTIONAL;
    var size = fit(font, TIME_X1 - TIME_X0, half - 2, spacing !== PROPORTIONAL);
    drawField(fr, font, opts.hh, TIME_Y0, size, spacing);
    drawField(fr, font, opts.mm, TIME_Y0 + half, size, spacing);
    for (var y = STRIP_Y0; y < STRIP_Y1; y += 2) fr.set(RULE_X, y, DARK);
    drawStrip(fr, opts.stats);
    return fr.px;
  }

  function statsFor(date, battery, temp) {
    return {
      day: DAYS[date.getDay()],
      date: ('0' + date.getDate()).slice(-2),
      month: MONTHS[date.getMonth()],
      battery: battery,
      temp: temp
    };
  }

  return { W: W, H: H, Pack: Pack, renderFace: renderFace, statsFor: statsFor };
});
