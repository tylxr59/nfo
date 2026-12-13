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

  // Pack RGBA bytes in native order so the Uint32 view works on either endian.
  function color(rgb) {
    return new Uint32Array(new Uint8Array([rgb[0], rgb[1], rgb[2], 255]).buffer)[0];
  }
  var DOS = [
    [0, 0, 0], [0, 0, 170], [0, 170, 0], [0, 170, 170],
    [170, 0, 0], [170, 0, 170], [170, 85, 0], [170, 170, 170],
    [85, 85, 85], [85, 85, 255], [85, 255, 85], [85, 255, 255],
    [255, 85, 85], [255, 85, 255], [255, 255, 85], [255, 255, 255]
  ].map(color);
  var DARK = DOS[8], LIGHT = DOS[7], WHITE = DOS[15], BLACK = DOS[0];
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
    this.planes = u16(bytes, 6);
    this.remapBase = u32(bytes, 8);
    this.data = u32(bytes, 12 + 8 * this.count);
    if (!this.planes || this.remapBase !== 12 + 8 * (this.count + this.planes) ||
        this.remapBase > bytes.length || this.data < this.remapBase || this.data >= bytes.length) {
      throw new Error('bad font pack tables');
    }
  }

  // LZ-decodes plane `index`; see tools/fonts/build_fontpack.py for the format.
  Pack.prototype.plane = function (index) {
    var b = this.b;
    var e = 12 + 8 * this.count + 8 * index;
    var off = u32(b, e), packedLen = u16(b, e + 4), rawLen = u16(b, e + 6);
    if (index >= this.planes || !packedLen || !rawLen || off < this.data || off + packedLen > b.length) {
      throw new Error('bad plane ' + index);
    }
    var out = new Uint8Array(rawLen), i = off, end = off + packedLen, o = 0;
    while (o < rawLen && i < end) {
      var flags = b[i++];
      for (var bit = 0; bit < 8 && o < rawLen; bit++) {
        if (flags & (1 << bit)) {
          if (i + 1 >= end) throw new Error('short match');
          var v = u16(b, i), dist = (v >> 6) + 1, n = (v & 63) + 3;
          i += 2;
          if (dist > o || o + n > rawLen) throw new Error('bad plane ' + index);
          while (n-- && o < rawLen) { out[o] = out[o - dist]; o++; }
        } else {
          if (i >= end) throw new Error('short literal');
          out[o++] = b[i++];
        }
      }
    }
    if (o !== rawLen || i !== end) throw new Error('bad plane ' + index);
    return out;
  };

  Pack.prototype.variant = function (id) {
    if (!Number.isInteger(id) || id < 0 || id >= this.count) throw new Error('bad variant ' + id);
    var b = this.b, rec = 12 + 8 * id;
    var plane = this.plane(u16(b, rec));
    var glyphs = [], cells = 0, rows = 0;
    for (var d = 0; d < 10; d++) {
      var g = { w: plane[d * 2], h: plane[d * 2 + 1], offset: cells };
      if (!g.w || !g.h) throw new Error('bad glyph ' + id);
      cells += g.w * g.h;
      if (g.h > rows) rows = g.h;
      glyphs.push(g);
    }
    var chars = plane.subarray(20);
    var attrs = this.plane(u16(b, rec + 2));
    if (chars.length !== cells || attrs.length !== cells) throw new Error('bad variant ' + id);
    var remap = u16(b, rec + 4);
    if (remap !== 0xffff) {
      var at = this.remapBase + remap, count = b[at++];
      if (!count || count > 128 || at + 2 * count > this.data) throw new Error('bad remap');
      var map = new Uint8Array(128);
      for (var i = 0; i < 128; i++) map[i] = i;
      for (var p = 0; p < count; p++) {
        var from = b[at++], to = b[at++];
        if (from >= 128 || to >= 128 || map[from] !== from) throw new Error('bad remap pair');
        map[from] = to;
      }
      for (i = 0; i < cells; i++) {
        if (attrs[i] >= 128) throw new Error('bad attribute');
        attrs[i] = map[attrs[i]];
      }
    }
    return { glyphs: glyphs, chars: chars, attrs: attrs, rows: rows };
  };

  // ------------------------------------------------------------ drawing

  function Frame(vga, f8, output) {
    this.px = output || new Uint8ClampedArray(W * H * 4);
    this.words = new Uint32Array(this.px.buffer, this.px.byteOffset, W * H);
    this.words.fill(BLACK);
    this.vga = vga;
    this.f8 = f8;
  }
  Frame.prototype.set = function (x, y, rgba) {
    if (x >= 0 && x < W && y >= 0 && y < H) this.words[y * W + x] = rgba;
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
    if ((!fg || blank) && !bg) return;
    // Solid and half blocks are rectangles. Measure their corners or fill
    // contiguous runs. Shade patterns still need absolute pixel coordinates.
    if (blank || (c >= 0xdb && c <= 0xdf)) {
      var mx = idiv(cw, 2), my = idiv(ch, 2);
      if (blank) rect(fr, ox, oy, cw, ch, bg);
      else if (c === 0xdb) rect(fr, ox, oy, cw, ch, fg);
      else if (c === 0xdf || c === 0xdc) {
        rect(fr, ox, oy, cw, my, c === 0xdf ? fg : bg);
        rect(fr, ox, oy + my, cw, ch - my, c === 0xdf ? bg : fg);
      } else {
        rect(fr, ox, oy, mx, ch, c === 0xdd ? fg : bg);
        rect(fr, ox + mx, oy, cw - mx, ch, c === 0xdd ? bg : fg);
      }
      return;
    }
    var shaded = c >= 0xb0 && c <= 0xb2;
    for (var py = 0; py < ch; py++) {
      var bits = shaded ? 0 : fr.vga[c * 16 + idiv(py * 16, ch)];
      for (var px = 0; px < cw; px++) {
        var x = ox + px, y = oy + py;
        var on = shaded ? shade(c - 0xaf, x, y) : (bits & (0x80 >> idiv(px * 8, cw)));
        var col = on ? fg : bg;
        if (col) fr.set(x, y, DOS[col]);
      }
    }
  }

  function rect(fr, x, y, w, h, col) {
    if (!col) return;
    if (!fr.words) {
      fr.set(x, y);
      fr.set(x + w - 1, y + h - 1);
      return;
    }
    var left = Math.max(0, x), right = Math.min(W, x + w);
    if (right <= left) return;
    for (var r = Math.max(y, 0); r < Math.min(H, y + h); r++) {
      fr.words.fill(DOS[col], r * W + left, r * W + right);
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
    // One layout per decoded font. Keep only a few recent values, even when
    // the user cycles through every minute in a thousand previews.
    var cache = font.layout;
    if (!cache || cache.spacing !== spacing || cache.vga !== fr.vga ||
        cache.cw !== size.cw || cache.ch !== size.ch) {
      cache = font.layout = { spacing: spacing, vga: fr.vga, cw: size.cw, ch: size.ch, boxes: new Map() };
    }
    var key = spacing === MONO ? '*' : digits;
    ink = cache.boxes.get(key);
    if (!ink) {
      if (spacing === MONO) {
        ink = inkBox(fr, font, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], size.cw, size.ch, true);
        ink.x1 += maxWidth(font, 0, 9) * size.cw;
      } else {
        ink = inkBox(fr, font, [digits], size.cw, size.ch, mono);
      }
      if (cache.boxes.size >= 8) cache.boxes.clear();
      cache.boxes.set(key, ink);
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
  // Returns RGBA pixels, 200 x 228. Optional output is an aligned Uint8ClampedArray.
  function renderFace(font, vga, f8, opts, output) {
    var fr = new Frame(vga, f8, output);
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
