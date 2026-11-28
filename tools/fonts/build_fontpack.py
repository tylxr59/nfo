#!/usr/bin/env python3
"""Pack the TheDraw (.TDF) fonts listed in picks.txt into resources/fonts/fontpack.bin.

Only the digit glyphs 0-9 are kept. Variants in one font file usually share the same
characters and differ only in colour, so:
  * each distinct character plane and attribute plane is stored once (RLE-compressed),
  * a colour variant whose attributes are a pure remap of an earlier variant stores only
    the remap pairs.

Also writes src/pkjs/fonts.js (font list for the settings page) and src/c/fontpack.h.

Usage:
  python3 tools/fonts/build_fontpack.py [--fetch]

  --fetch  download missing .TDF files into tools/fonts/tdf/ from the collection mirror.

Pack layout (little endian, all offsets absolute):
  0   'NFO1'
  4   u16 variant_count
  6   u16 plane_count
  8   u32 remap_base
  12  variant table, 28 bytes each:
        u16 char_plane, u16 attr_plane, u16 remap_offset (0xFFFF = none, else from remap_base),
        u8 spacing, u8 reserved, then 10 x (u8 width, u8 height) for digits 0-9
  ..  plane table, 8 bytes each: u32 offset, u16 packed_len, u16 raw_len
  ..  remap area: u8 count, count x (u8 from_attr, u8 to_attr)
  ..  plane data. RLE: ctrl byte c; c & 0x80 -> repeat next byte (c & 0x7f) times,
      otherwise copy the next c bytes literally.
Cells are stored per digit, row-major, rows padded to the glyph width with spaces.
Attribute byte = fg | (bg << 4), DOS 16-colour palette indices.
"""
import json
import os
import struct
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
TDF_DIR = os.path.join(HERE, 'tdf')
PICKS = os.path.join(HERE, 'picks.txt')
OUT_PACK = os.path.join(ROOT, 'resources', 'fonts', 'fontpack.bin')
OUT_JS = os.path.join(ROOT, 'src', 'pkjs', 'fonts.js')
OUT_H = os.path.join(ROOT, 'src', 'c', 'fontpack.h')
MIRROR = 'https://thedraw.njb1966.com/THEDRAWFONTS/'
DEFAULT_VARIANT = 'CloudCitySlv'

SIGNATURE = b'TheDraw FONTS file'
MARKER = b'\x55\xaa\x00\xff'
RECORD_SIZE = 213
OUTLINE_MAP = {0x41: 0xcd, 0x42: 0xc4, 0x43: 0xb3, 0x44: 0xba, 0x45: 0xd5, 0x46: 0xbb,
               0x47: 0xd6, 0x48: 0xbf, 0x49: 0xc8, 0x4a: 0xbe, 0x4b: 0xc0, 0x4c: 0xbd,
               0x4d: 0xb5, 0x4e: 0xc7, 0x4f: 0xf7, 0x40: 0x20}
DIGITS = '0123456789'


def read_picks():
    picks = []
    for line in open(PICKS, encoding='utf-8'):
        line = line.strip()
        if not line or line.startswith('#') or line.startswith('-'):
            continue
        parts = line.split(None, 1)
        picks.append((parts[0], parts[1].strip() if len(parts) > 1 else parts[0]))
    return picks


def fetch(name):
    os.makedirs(TDF_DIR, exist_ok=True)
    path = os.path.join(TDF_DIR, name)
    if os.path.exists(path):
        return
    url = MIRROR + urllib.parse.quote(name)
    print('fetch', url)
    with urllib.request.urlopen(url, timeout=30) as r, open(path, 'wb') as f:
        f.write(r.read())


def parse_tdf(data, source):
    if data[0] != 0x13 or data[1:19] != SIGNATURE or data[19] != 0x1a:
        raise ValueError(source + ': not a TheDraw font file')
    fonts = []
    off = 20
    while off + RECORD_SIZE <= len(data) and data[off:off + 4] == MARKER:
        name = data[off + 5:off + 5 + min(data[off + 4], 12)].decode('latin-1').rstrip('\0').strip()
        ftype = data[off + 21]
        spacing = data[off + 22]
        block = struct.unpack_from('<H', data, off + 23)[0]
        start = off + RECORD_SIZE
        glyphs = {}
        for code in range(33, 127):
            g_off = struct.unpack_from('<H', data, off + 25 + (code - 33) * 2)[0]
            if g_off != 0xffff and start + g_off < len(data):
                glyphs[chr(code)] = parse_glyph(data, start + g_off, ftype)
        fonts.append({'name': name, 'type': ftype, 'spacing': spacing, 'glyphs': glyphs})
        if block <= 0:
            break
        off = start + block
    return fonts


def parse_glyph(data, off, ftype):
    width = data[off]
    rows = [[]]
    i = off + 2
    while i < len(data):
        v = data[i]
        i += 1
        if v == 0x00:
            break
        if v == 0x0d:
            rows.append([])
            continue
        ch, attr = v, 0x07
        if ftype == 2:
            a = data[i] if i < len(data) else 0x07
            i += 1
            attr = (a & 0x0f) | (((a >> 4) & 0x07) << 4)
        elif ftype == 0:
            if v == 0x26:
                continue
            ch = OUTLINE_MAP.get(v, v)
        rows[-1].append((ch, attr))
    while rows and not rows[-1]:
        rows.pop()
    w = max([width] + [len(r) for r in rows])
    return [r + [(0x20, 0x00)] * (w - len(r)) for r in rows]


def rle(b):
    out = bytearray()
    i = 0
    n = len(b)
    while i < n:
        j = i
        while j < n and b[j] == b[i] and j - i < 127:
            j += 1
        if j - i >= 3:
            out += bytes([0x80 | (j - i), b[i]])
            i = j
            continue
        k = i
        while k < n and k - i < 127 and not (k + 2 < n and b[k] == b[k + 1] == b[k + 2]):
            k += 1
        if k == i:
            k = i + 1
        out += bytes([k - i]) + bytes(b[i:k])
        i = k
    return bytes(out)


def planes_of(font):
    chars = bytearray()
    attrs = bytearray()
    dims = []
    for d in DIGITS:
        g = font['glyphs'][d]
        dims.append((len(g[0]), len(g)))
        for row in g:
            for ch, at in row:
                chars.append(ch)
                attrs.append(at)
    return bytes(chars), bytes(attrs), dims


def main():
    picks = read_picks()
    if '--fetch' in sys.argv:
        for f, _ in picks:
            fetch(f)

    planes = []          # raw bytes
    plane_index = {}
    def add_plane(b):
        if b not in plane_index:
            plane_index[b] = len(planes)
            planes.append(b)
        return plane_index[b]

    remaps = bytearray()
    variants = []        # (char_plane, attr_plane, remap_off, spacing, dims)
    families = []
    for fname, family in picks:
        path = os.path.join(TDF_DIR, fname)
        if not os.path.exists(path):
            sys.exit('missing %s (run with --fetch)' % path)
        fonts = parse_tdf(open(path, 'rb').read(), fname)
        base_attrs = {}  # char plane -> attr plane bytes of first variant using it
        entry = {'family': family, 'file': fname, 'variants': []}
        for font in fonts:
            if not all(d in font['glyphs'] for d in DIGITS):
                continue
            chars, attrs, dims = planes_of(font)
            cp = add_plane(chars)
            remap_off = 0xffff
            if chars in base_attrs:
                base = base_attrs[chars]
                m = {}
                ok = True
                for a, b in zip(base, attrs):
                    if m.setdefault(a, b) != b:
                        ok = False
                        break
                if ok:
                    pairs = [(a, b) for a, b in sorted(m.items()) if a != b]
                    remap_off = len(remaps)
                    remaps.append(len(pairs))
                    for a, b in pairs:
                        remaps += bytes([a, b])
                    ap = add_plane(base)
                else:
                    ap = add_plane(attrs)
            else:
                base_attrs[chars] = attrs
                ap = add_plane(attrs)
            vid = len(variants)
            variants.append((cp, ap, remap_off, font['spacing'], dims))
            entry['variants'].append({'name': font['name'], 'id': vid})
        if entry['variants']:
            families.append(entry)
        else:
            print('warning: %s has no digits, skipped' % fname)

    packed = [rle(p) for p in planes]
    header = 12
    vt = header
    pt = vt + 28 * len(variants)
    remap_base = pt + 8 * len(planes)
    data_off = remap_base + len(remaps)
    out = bytearray(b'NFO1')
    out += struct.pack('<HHI', len(variants), len(planes), remap_base)
    for cp, ap, ro, sp, dims in variants:
        out += struct.pack('<HHHBB', cp, ap, ro, sp, 0)
        for w, h in dims:
            out += bytes([w, h])
    o = data_off
    for p, raw in zip(packed, planes):
        out += struct.pack('<IHH', o, len(p), len(raw))
        o += len(p)
    out += remaps
    for p in packed:
        out += p
    os.makedirs(os.path.dirname(OUT_PACK), exist_ok=True)
    open(OUT_PACK, 'wb').write(out)

    default_id = 0
    for fam in families:
        for v in fam['variants']:
            if v['name'] == DEFAULT_VARIANT:
                default_id = v['id']
    js = ('// Generated by tools/fonts/build_fontpack.py. Do not edit by hand.\n'
          'module.exports = {\n  defaultId: %d,\n  families: %s\n};\n'
          % (default_id, json.dumps([{'family': f['family'], 'variants': f['variants']} for f in families])))
    open(OUT_JS, 'w', encoding='utf-8').write(js)
    open(OUT_H, 'w', encoding='utf-8').write(
        '// Generated by tools/fonts/build_fontpack.py. Do not edit by hand.\n#pragma once\n'
        '#define FONTPACK_DEFAULT_ID %d  // %s\n#define FONTPACK_VARIANTS %d\n' % (default_id, DEFAULT_VARIANT, len(variants)))
    print('%d fonts, %d variants, %d planes, %d bytes -> %s'
          % (len(families), len(variants), len(planes), len(out), os.path.relpath(OUT_PACK, ROOT)))


if __name__ == '__main__':
    main()
