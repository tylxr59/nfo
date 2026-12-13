#include "tdf.h"
#include "fb.h"
#include "text.h"

#define HEADER_SIZE 12
#define VARIANT_SIZE 8
#define PLANE_SIZE 8
#define DIMS_SIZE 20  // 10 x (width, height) at the start of a character plane
#define LZ_LEN_BITS 6
#define LZ_MIN 3
#define NO_REMAP 0xFFFF

typedef struct {
  uint8_t w, h;
  uint16_t offset;  // first cell in s_chars / s_attrs
} Glyph;

static Glyph s_glyphs[10];
static uint8_t *s_chars;
static uint8_t *s_attrs;
static int s_rows;
static bool s_loaded;
static TdfSpacing s_spacing;
static bool s_box_valid;  // cached TDF_MONO ink box (see prv_mono_box)

// Shade pixels depend on their position. Measure whole fields at the origin,
// never individual digits. Use separate slots for "0".."9" and "00".."59".
typedef struct {
  int16_t x, y, w, h;  // w == 0 unmeasured, w < 0 empty
} InkBox;
static InkBox s_fields[70];
static int s_field_cw, s_field_ch;

static void prv_invalidate(void) {
  s_box_valid = false;
  s_field_cw = 0;
}

// DOS 16-colour palette; every entry is exact in the Pebble 64-colour space.
static const uint8_t DOS_RGB[16][3] = {
  {0, 0, 0},     {0, 0, 170},   {0, 170, 0},   {0, 170, 170},
  {170, 0, 0},   {170, 0, 170}, {170, 85, 0},  {170, 170, 170},
  {85, 85, 85},  {85, 85, 255}, {85, 255, 85}, {85, 255, 255},
  {255, 85, 85}, {255, 85, 255},{255, 255, 85},{255, 255, 255},
};

static GColor prv_dos(uint8_t i) {
  return GColorFromRGB(DOS_RGB[i & 15][0], DOS_RGB[i & 15][1], DOS_RGB[i & 15][2]);
}

static uint16_t prv_u16(const uint8_t *p) { return p[0] | (p[1] << 8); }
static uint32_t prv_u32(const uint8_t *p) { return p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24); }

typedef struct {
  ResHandle h;
  size_t size, plane_table, remaps, data;
  uint16_t variants, planes;
} Pack;

static bool prv_open(Pack *pack) {
  uint8_t head[HEADER_SIZE], offset[4];
  ResHandle h = resource_get_handle(RESOURCE_ID_FONTPACK);
  if (!h || resource_load_byte_range(h, 0, head, sizeof(head)) != sizeof(head) ||
      memcmp(head, "NFO2", 4) != 0) return false;
  pack->h = h;
  pack->size = resource_size(h);
  pack->variants = prv_u16(head + 4);
  pack->planes = prv_u16(head + 6);
  pack->plane_table = HEADER_SIZE + VARIANT_SIZE * pack->variants;
  pack->remaps = prv_u32(head + 8);
  // The first plane starts immediately after the remaps.
  if (!pack->planes || pack->remaps != pack->plane_table + PLANE_SIZE * pack->planes ||
      pack->remaps > pack->size ||
      resource_load_byte_range(h, pack->plane_table, offset, sizeof(offset)) != sizeof(offset)) return false;
  pack->data = prv_u32(offset);
  return pack->data >= pack->remaps && pack->data < pack->size;
}

uint16_t tdf_variant_count(void) {
  Pack pack;
  return prv_open(&pack) ? pack.variants : 0;
}

static bool prv_decode(const uint8_t *packed, size_t packed_len, uint8_t *out, size_t raw_len) {
  size_t i = 0, o = 0;
  while (o < raw_len && i < packed_len) {
    uint8_t flags = packed[i++];
    for (int bit = 0; bit < 8 && o < raw_len; bit++) {
      if (flags & (1 << bit)) {
        if (i + 1 >= packed_len) return false;
        uint16_t v = prv_u16(packed + i);
        i += 2;
        size_t dist = (v >> LZ_LEN_BITS) + 1;
        size_t n = (v & ((1 << LZ_LEN_BITS) - 1)) + LZ_MIN;
        if (dist > o || n > raw_len - o) return false;
        while (n--) {
          out[o] = out[o - dist];
          o++;
        }
      } else {
        if (i >= packed_len) return false;
        out[o++] = packed[i++];
      }
    }
  }
  return o == raw_len && i == packed_len;
}

static uint8_t *prv_load_plane(const Pack *pack, uint16_t index, uint16_t *len) {
  uint8_t entry[PLANE_SIZE];
  size_t table = pack->plane_table + PLANE_SIZE * index;
  if (index >= pack->planes ||
      resource_load_byte_range(pack->h, table, entry, sizeof(entry)) != sizeof(entry)) return NULL;
  uint32_t offset = prv_u32(entry);
  uint16_t packed_len = prv_u16(entry + 4);
  uint16_t raw_len = prv_u16(entry + 6);
  if (!packed_len || !raw_len || offset < pack->data || offset > pack->size ||
      packed_len > pack->size - offset) return NULL;
  uint8_t *packed = malloc(packed_len);
  uint8_t *out = malloc(raw_len);
  if (!packed || !out ||
      resource_load_byte_range(pack->h, offset, packed, packed_len) != packed_len ||
      !prv_decode(packed, packed_len, out, raw_len)) {
    free(out);
    out = NULL;
  }
  free(packed);
  *len = raw_len;
  return out;
}

static bool prv_remap(const Pack *pack, uint16_t offset, uint8_t *attrs, size_t cells) {
  if (offset == NO_REMAP) return true;
  if (offset >= pack->data - pack->remaps) return false;
  size_t at = pack->remaps + offset;
  uint8_t count, pairs[2 * 128], map[128];
  if (resource_load_byte_range(pack->h, at, &count, 1) != 1 || !count || count > 128 ||
      2u * count > pack->data - at - 1 ||
      resource_load_byte_range(pack->h, at + 1, pairs, 2 * count) != 2u * count) return false;
  for (int i = 0; i < 128; i++) map[i] = i;
  for (int i = 0; i < count; i++) {
    uint8_t from = pairs[2 * i], to = pairs[2 * i + 1];
    if (from >= 128 || to >= 128 || map[from] != from) return false;
    map[from] = to;
  }
  for (size_t i = 0; i < cells; i++) {
    if (attrs[i] >= 128) return false;
    attrs[i] = map[attrs[i]];
  }
  return true;
}

void tdf_unload(void) {
  free(s_chars);
  free(s_attrs);
  s_chars = s_attrs = NULL;
  s_loaded = false;
}

bool tdf_loaded(void) { return s_loaded; }

bool tdf_load(uint16_t id) {
  Pack pack;
  uint8_t rec[VARIANT_SIZE];
  if (!prv_open(&pack) || id >= pack.variants ||
      resource_load_byte_range(pack.h, HEADER_SIZE + VARIANT_SIZE * id, rec, sizeof(rec)) != sizeof(rec)) {
    return false;
  }
  uint16_t chars_len, attrs_len;
  uint8_t *chars = prv_load_plane(&pack, prv_u16(rec), &chars_len);
  uint8_t *attrs = NULL;
  if (!chars || chars_len < DIMS_SIZE) goto fail;
  Glyph glyphs[10];
  size_t cells = 0;
  int rows = 0;
  for (int d = 0; d < 10; d++) {
    uint8_t w = chars[2 * d], h = chars[2 * d + 1];
    if (!w || !h || DIMS_SIZE + cells + w * h > chars_len) goto fail;
    glyphs[d] = (Glyph){w, h, cells};
    cells += w * h;
    if (h > rows) rows = h;
  }
  if (chars_len != DIMS_SIZE + cells) goto fail;
  attrs = prv_load_plane(&pack, prv_u16(rec + 2), &attrs_len);
  if (!attrs || attrs_len != cells || !prv_remap(&pack, prv_u16(rec + 4), attrs, cells)) goto fail;
  memmove(chars, chars + DIMS_SIZE, cells);

  tdf_unload();
  memcpy(s_glyphs, glyphs, sizeof(glyphs));
  s_chars = chars;
  s_attrs = attrs;
  s_rows = rows;
  s_loaded = true;
  prv_invalidate();
  return true;

fail:
  free(chars);
  free(attrs);
  return false;
}

int tdf_rows(void) { return s_rows; }

void tdf_set_spacing(TdfSpacing spacing) {
  if (spacing == s_spacing) return;
  s_spacing = spacing;
  prv_invalidate();
}

static int prv_max_width(int from, int to) {
  int m = 0;
  for (int d = from; d <= to; d++) {
    if (s_glyphs[d].w > m) m = s_glyphs[d].w;
  }
  return m;
}

// Width of digit d's slot, in cells.
static bool prv_mono(void) { return s_spacing != TDF_PROPORTIONAL; }
static int prv_slot(int d) { return prv_mono() ? prv_max_width(0, 9) : s_glyphs[d].w; }

void tdf_fit(int max_w, int max_h, int *cw, int *ch) {
  // Tens digit of hours or minutes is 0-5; the ones digit can be anything.
  int chars_wide = (prv_mono() ? prv_max_width(0, 9) : prv_max_width(0, 5)) + prv_max_width(0, 9);
  int w = chars_wide > 0 ? max_w / chars_wide : 10;
  int h_max = s_rows > 0 ? max_h / s_rows : 2 * w;
  // Fonts with room to spare grow at the VGA 1:2 cell shape until they reach the width or the
  // height. The rest fill the width at up to 10 px a cell and squash the height to fit.
  int grow = w < h_max / 2 ? w : h_max / 2;
  if (grow >= 10) {
    w = grow;
  } else if (w > 10) {
    w = 10;
  }
  if (w < 2) w = 2;
  int h = 2 * w < h_max ? 2 * w : h_max;
  if (h < 2) h = 2;
  *cw = w;
  *ch = h;
}

// CP437 shade blocks: 1 = light, 2 = medium, 3 = dark. Absolute coordinates keep patterns aligned.
static bool prv_shade(int q, int x, int y) {
  if (q == 2) return ((x + y) & 1) == 0;
  if (q == 1) return (x % 2 == 0) && (y % 2 == ((x / 2) % 2));
  return !((x % 2 == 1) && (y % 2 == ((x / 2) % 2)));
}

// While measuring, drawing grows this box (inclusive pixel bounds) instead of touching the frame.
static bool s_measuring;
static int s_ink_x0, s_ink_y0, s_ink_x1, s_ink_y1;

static void prv_plot(int x, int y, GColor color) {
  if (!s_measuring) {
    fb_set(x, y, color);
    return;
  }
  if (x < s_ink_x0) s_ink_x0 = x;
  if (x > s_ink_x1) s_ink_x1 = x;
  if (y < s_ink_y0) s_ink_y0 = y;
  if (y > s_ink_y1) s_ink_y1 = y;
}

// Full and half blocks cover rectangles. Two corners suffice for the ink box.
static void prv_rect(int x, int y, int w, int h, uint8_t col) {
  if (!col) return;
  GColor color = prv_dos(col);
  if (s_measuring) {
    prv_plot(x, y, color);
    prv_plot(x + w - 1, y + h - 1, color);
  } else {
    fb_rect(x, y, w, h, color);
  }
}

static void prv_cell(int ox, int oy, int cw, int ch, uint8_t c, uint8_t attr) {
  uint8_t fg = attr & 0x0F, bg = (attr >> 4) & 0x07;
  if (!fg && !bg) return;
  switch (c) {
    case 0x20: case 0x00: case 0xFF:
      prv_rect(ox, oy, cw, ch, bg);
      return;
    case 0xDB:
      prv_rect(ox, oy, cw, ch, fg);
      return;
    case 0xDF: case 0xDC:
      prv_rect(ox, oy, cw, ch / 2, c == 0xDF ? fg : bg);
      prv_rect(ox, oy + ch / 2, cw, ch - ch / 2, c == 0xDF ? bg : fg);
      return;
    case 0xDD: case 0xDE:
      prv_rect(ox, oy, cw / 2, ch, c == 0xDD ? fg : bg);
      prv_rect(ox + cw / 2, oy, cw - cw / 2, ch, c == 0xDD ? bg : fg);
      return;
  }

  GColor fgc = prv_dos(fg), bgc = prv_dos(bg);
  const uint8_t *vga = c >= 0xB0 && c <= 0xB2 ? NULL : text_vga_glyph(c);
  for (int py = 0; py < ch; py++) {
    uint8_t bits = vga ? vga[py * 16 / ch] : 0;
    for (int px = 0; px < cw; px++) {
      int x = ox + px, y = oy + py;
      bool on = vga ? (bits & (0x80 >> (px * 8 / cw))) : prv_shade(c - 0xAF, x, y);
      if (on ? fg : bg) prv_plot(x, y, on ? fgc : bgc);
    }
  }
}

static void prv_draw(int x, int y, const char *digits, int cw, int ch) {
  for (const char *p = digits; *p; p++) {
    if (*p < '0' || *p > '9') continue;
    int d = *p - '0';
    const Glyph *g = &s_glyphs[d];
    int slot = prv_slot(d) * cw;
    int gx = x + (slot - g->w * cw) / 2;
    for (int r = 0; r < g->h; r++) {
      for (int c = 0; c < g->w; c++) {
        int i = g->offset + r * g->w + c;
        prv_cell(gx + c * cw, y + r * ch, cw, ch, s_chars[i], s_attrs[i]);
      }
    }
    x += slot;
  }
}

static void prv_measure_begin(void) {
  s_measuring = true;
  s_ink_x0 = s_ink_y0 = INT16_MAX;
  s_ink_x1 = s_ink_y1 = INT16_MIN;
}

// TDF_MONO: the box any two digits could light, relative to the field origin. Every slot is the
// same width, so it spans the union of all ten digits in the first slot to the same in the second.
static int s_box_x0, s_box_y0, s_box_x1, s_box_y1, s_box_cw, s_box_ch;

static void prv_mono_box(int cw, int ch) {
  if (s_box_valid && s_box_cw == cw && s_box_ch == ch) return;
  prv_measure_begin();
  char digit[2] = {0, 0};
  for (int d = 0; d < 10; d++) {
    digit[0] = '0' + d;
    prv_draw(0, 0, digit, cw, ch);
  }
  s_measuring = false;
  s_box_x0 = s_ink_x0;
  s_box_y0 = s_ink_y0;
  s_box_x1 = s_ink_x1 + prv_max_width(0, 9) * cw;
  s_box_y1 = s_ink_y1;
  s_box_cw = cw;
  s_box_ch = ch;
  s_box_valid = true;
}

static InkBox prv_field_box(const char *digits, int cw, int ch) {
  if (s_field_cw != cw || s_field_ch != ch) {
    memset(s_fields, 0, sizeof(s_fields));
    s_field_cw = cw;
    s_field_ch = ch;
  }
  InkBox *slot = NULL;
  int d = digits[0] - '0';
  if (d >= 0 && d <= 9) {
    if (!digits[1]) {
      slot = &s_fields[d];
    } else if (d <= 5 && digits[1] >= '0' && digits[1] <= '9' && !digits[2]) {
      slot = &s_fields[10 + 10 * d + digits[1] - '0'];
    }
  }
  if (slot && slot->w) return *slot;

  prv_measure_begin();
  prv_draw(0, 0, digits, cw, ch);
  s_measuring = false;
  InkBox box = { .w = -1 };
  if (s_ink_x1 >= s_ink_x0) {
    box = (InkBox){s_ink_x0, s_ink_y0, s_ink_x1 - s_ink_x0 + 1, s_ink_y1 - s_ink_y0 + 1};
  }
  if (slot) *slot = box;
  return box;
}

void tdf_draw_centered(int x, int y, int w, int h, const char *digits, int cw, int ch) {
  if (!s_loaded) return;
  InkBox box;
  if (s_spacing == TDF_MONO) {
    prv_mono_box(cw, ch);
    if (s_box_x1 < s_box_x0) return;
    box = (InkBox){s_box_x0, s_box_y0, s_box_x1 - s_box_x0 + 1, s_box_y1 - s_box_y0 + 1};
  } else {
    box = prv_field_box(digits, cw, ch);
    if (box.w < 0) return;
  }
  prv_draw(x + (w - box.w) / 2 - box.x, y + (h - box.h) / 2 - box.y, digits, cw, ch);
}
