#!/usr/bin/env python3
"""Pack the TheDraw (.TDF) fonts listed in picks.txt into resources/fonts/fontpack.bin.

Only the digit glyphs 0-9 are kept. Variants in one font file usually share the same
characters and differ only in colour, so:
  * each distinct character plane and attribute plane is stored once (LZ-compressed),
  * a colour variant whose attributes are a pure remap of an earlier variant stores only
    the remap pairs,
  * a variant identical to one already in the pack is skipped.
Lines in picks.txt that share a display name are merged into one family. Variant names
must be unique because the settings page stores the name; a clash gets " 2", " 3", ...
New fonts go at the end of picks.txt so the ids of existing variants never change.

Also writes src/pkjs/fonts.js (font list for the settings page, families sorted by name)
and src/c/fontpack.h.

Usage:
  python3 tools/fonts/build_fontpack.py [--fetch]

  --fetch  download missing .TDF files into tools/fonts/tdf/ from the collection mirror.

Pack layout (little endian, all offsets absolute):
  0   'NFO2'
  4   u16 variant_count
  6   u16 plane_count
  8   u32 remap_base
  12  variant table, 8 bytes each:
        u16 char_plane, u16 attr_plane, u16 remap_offset (0xFFFF = none, else from remap_base),
        u8 spacing, u8 reserved
  ..  plane table, 8 bytes each: u32 offset, u16 packed_len, u16 raw_len
  ..  remap area: u8 count, count x (u8 from_attr, u8 to_attr)
  ..  plane data, LZ-compressed (see lz()).
A character plane starts with 10 x (u8 width, u8 height) for digits 0-9, then the cells;
an attribute plane is just the cells. Cells are stored per digit, row-major, rows padded
to the glyph width with spaces. Attribute byte = fg | (bg << 4), DOS 16-colour palette.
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


LZ_LEN_BITS = 6
LZ_MIN = 3
LZ_WINDOW = 1 << (16 - LZ_LEN_BITS)
LZ_MAX = (1 << LZ_LEN_BITS) - 1 + LZ_MIN


def lz(data):
    """LZSS with an optimal parse. A flag byte precedes each group of up to 8 tokens; bit i
    set means token i is a match, stored as u16 ((distance - 1) << 6 | (length - 3)),
    otherwise a literal byte. Matches may overlap the bytes they produce."""
    n = len(data)
    chains = {}
    longest = [(0, 0)] * n
    for i in range(n - LZ_MIN + 1):
        key = data[i:i + LZ_MIN]
        best_len = best_dist = 0
        for j in reversed(chains.get(key, ())):
            if i - j > LZ_WINDOW:
                break
            k = LZ_MIN
            while k < LZ_MAX and i + k < n and data[j + k] == data[i + k]:
                k += 1
            if k > best_len:
                best_len, best_dist = k, i - j
                if k == LZ_MAX:
                    break
        longest[i] = (best_len, best_dist)
        chains.setdefault(key, []).append(i)
    cost = [0] * (n + 1)
    choice = [None] * n
    for i in range(n - 1, -1, -1):
        c, ch = 9 + cost[i + 1], None
        best_len, best_dist = longest[i]
        for k in range(LZ_MIN, best_len + 1):
            if 17 + cost[i + k] < c:
                c, ch = 17 + cost[i + k], (best_dist, k)
        cost[i], choice[i] = c, ch
    tokens = []
    i = 0
    while i < n:
        tokens.append(choice[i] or data[i])
        i += choice[i][1] if choice[i] else 1
    out = bytearray()
    for t in range(0, len(tokens), 8):
        flags = 0
        body = bytearray()
        for bit, tok in enumerate(tokens[t:t + 8]):
            if isinstance(tok, tuple):
                flags |= 1 << bit
                body += struct.pack('<H', ((tok[0] - 1) << LZ_LEN_BITS) | (tok[1] - LZ_MIN))
            else:
                body.append(tok)
        out.append(flags)
        out += body
    return bytes(out)


def unlz(b, n):
    out = bytearray()
    i = 0
    while len(out) < n:
        flags = b[i]
        i += 1
        for bit in range(8):
            if len(out) >= n:
                break
            if flags >> bit & 1:
                v = b[i] | b[i + 1] << 8
                i += 2
                dist = (v >> LZ_LEN_BITS) + 1
                for _ in range((v & ((1 << LZ_LEN_BITS) - 1)) + LZ_MIN):
                    out.append(out[-dist])
            else:
                out.append(b[i])
                i += 1
    return bytes(out)


def planes_of(font):
    chars = bytearray()
    attrs = bytearray()
    for d in DIGITS:
        g = font['glyphs'][d]
        chars += bytes([len(g[0]), len(g)])
    for d in DIGITS:
        for row in font['glyphs'][d]:
            for ch, at in row:
                chars.append(ch)
                attrs.append(at)
    return bytes(chars), bytes(attrs)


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
    variants = []        # (char_plane, attr_plane, remap_off, spacing)
    seen = {}            # (char_plane, attr_plane, remap pairs) -> variant name
    names = set()
    families = {}        # display name -> {'family', 'variants'}, in picks order
    base_attrs = {}      # char plane -> attr plane bytes of the first variant using it
    for fname, family in picks:
        path = os.path.join(TDF_DIR, fname)
        if not os.path.exists(path):
            sys.exit('missing %s (run with --fetch)' % path)
        fonts = parse_tdf(open(path, 'rb').read(), fname)
        entry = families.setdefault(family, {'family': family, 'variants': []})
        added = 0
        for font in fonts:
            if not all(d in font['glyphs'] for d in DIGITS):
                continue
            chars, attrs = planes_of(font)
            cp = add_plane(chars)
            pairs = None
            if chars in base_attrs:
                m = {}
                base = base_attrs[chars]
                if all(m.setdefault(a, b) == b for a, b in zip(base, attrs)):
                    pairs = tuple((a, b) for a, b in sorted(m.items()) if a != b)
                    ap = add_plane(base)
                else:
                    ap = add_plane(attrs)
            else:
                base_attrs[chars] = attrs
                ap = add_plane(attrs)
            key = (cp, ap, pairs or ())
            if key in seen:
                print('skip %s %r: same as %r' % (fname, font['name'], seen[key]))
                continue
            name = font['name']
            n = 2
            while name in names:
                name = '%s %d' % (font['name'], n)
                n += 1
            names.add(name)
            seen[key] = name
            remap_off = 0xffff
            if pairs:
                remap_off = len(remaps)
                remaps.append(len(pairs))
                for a, b in pairs:
                    remaps += bytes([a, b])
            variants.append((cp, ap, remap_off, font['spacing']))
            entry['variants'].append({'name': name, 'id': len(variants) - 1})
            added += 1
        if not added:
            print('warning: %s adds no variants' % fname)
    families = [f for f in families.values() if f['variants']]

    packed = [lz(p) for p in planes]
    for p, raw in zip(packed, planes):
        assert unlz(p, len(raw)) == raw
    header = 12
    vt = header
    pt = vt + 8 * len(variants)
    remap_base = pt + 8 * len(planes)
    data_off = remap_base + len(remaps)
    out = bytearray(b'NFO2')
    out += struct.pack('<HHI', len(variants), len(planes), remap_base)
    for cp, ap, ro, sp in variants:
        out += struct.pack('<HHHBB', cp, ap, ro, sp, 0)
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
          % (default_id, json.dumps(sorted(families, key=lambda f: f['family'].lower()))))
    open(OUT_JS, 'w', encoding='utf-8').write(js)
    open(OUT_H, 'w', encoding='utf-8').write(
        '// Generated by tools/fonts/build_fontpack.py. Do not edit by hand.\n#pragma once\n'
        '#define FONTPACK_DEFAULT_ID %d  // %s\n#define FONTPACK_VARIANTS %d\n' % (default_id, DEFAULT_VARIANT, len(variants)))
    print('%d fonts, %d variants, %d planes, %d bytes -> %s'
          % (len(families), len(variants), len(planes), len(out), os.path.relpath(OUT_PACK, ROOT)))


if __name__ == '__main__':
    main()
