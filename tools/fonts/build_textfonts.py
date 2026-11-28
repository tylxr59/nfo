#!/usr/bin/env python3
"""Convert Linux console (PSF) fonts into raw CP437-ordered bitmaps used by the watch.

Outputs (one byte per glyph row, MSB = leftmost pixel, 256 glyphs in CP437 order):
  resources/fonts/cp437_8x16.bin  VGA 8x16  - renders non-block characters inside TheDraw glyphs
  resources/fonts/cp437_8x8.bin   8x8       - stat column text
  resources/fonts/cp437_8x6.bin   8x6       - tag line text (glyphs use the left 6 columns)
Needs the kbd console fonts (/usr/lib/kbd/consolefonts). The generated .bin files are
committed, so this only needs re-running to change fonts.
"""
import gzip, os, struct
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = '/usr/lib/kbd/consolefonts/'
LOW = ' ☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼'
CP437 = LOW + bytes(range(32, 256)).decode('cp437')

def load_psf(path):
    d = gzip.open(path).read()
    if d[:2] == b'\x36\x04':
        mode, h = d[2], d[3]; n = 512 if mode & 1 else 256; off = 4; tab = mode & 2; v = 1
    elif d[:4] == b'\x72\xb5\x4a\x86':
        _, off, flags, n, bpc, h, w = struct.unpack('<7I', d[4:32]); tab = flags & 1; v = 2
    else:
        raise ValueError(path)
    glyphs = [d[off + i * h: off + (i + 1) * h] for i in range(n)]
    cmap = {}
    if tab:
        t = d[off + n * h:]
        if v == 1:
            gi = 0; i = 0
            while i + 1 < len(t) and gi < n:
                u = t[i] | t[i + 1] << 8; i += 2
                if u == 0xffff: gi += 1; continue
                if u != 0xfffe: cmap.setdefault(chr(u), gi)
        else:
            gi = 0; i = 0
            while gi < n and i < len(t):
                j = t.index(b'\xff', i); s = t[i:j].split(b'\xfe')[0].decode('utf-8', 'replace'); i = j + 1
                for ch in s: cmap.setdefault(ch, gi)
                gi += 1
    else:
        cmap = {ch: i for i, ch in enumerate(CP437)}
    return h, glyphs, cmap

def convert(src, dst):
    h, glyphs, cmap = load_psf(SRC + src)
    q = cmap.get('?', 63)
    def pick(i, ch):
        if i == 0:
            return bytes(h)
        if ch in cmap:
            return glyphs[cmap[ch]]
        # CP437 control-range symbols (e.g. heart) sit at their code point in DOS fonts
        return glyphs[i] if i < 32 and len(glyphs) >= 256 else glyphs[q]
    out = b''.join(pick(i, ch) for i, ch in enumerate(CP437))
    open(os.path.join(ROOT, 'resources', 'fonts', dst), 'wb').write(out)
    print(dst, len(out))

convert('default8x16.psfu.gz', 'cp437_8x16.bin')
convert('drdos8x8.psfu.gz', 'cp437_8x8.bin')
convert('drdos8x6.psfu.gz', 'cp437_8x6.bin')
