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

uint16_t tdf_variant_count(void) {
  uint8_t head[HEADER_SIZE];
  ResHandle h = resource_get_handle(RESOURCE_ID_FONTPACK);
  if (resource_load_byte_range(h, 0, head, HEADER_SIZE) != HEADER_SIZE || memcmp(head, "NFO2", 4) != 0) {
    return 0;
  }
  return prv_u16(head + 4);
}

// Reads plane `index` from the pack and LZ-decodes it into a new buffer of *len bytes.
// See tools/fonts/build_fontpack.py for the format.
static uint8_t *prv_load_plane(ResHandle h, uint16_t variants, uint16_t index, uint16_t *len) {
  uint8_t entry[PLANE_SIZE];
  size_t table = HEADER_SIZE + VARIANT_SIZE * variants + PLANE_SIZE * index;
  if (resource_load_byte_range(h, table, entry, PLANE_SIZE) != PLANE_SIZE) {
    return NULL;
  }
  uint32_t offset = prv_u32(entry);
  uint16_t packed_len = prv_u16(entry + 4);
  uint16_t raw_len = prv_u16(entry + 6);
  uint8_t *packed = malloc(packed_len);
  uint8_t *out = malloc(raw_len ? raw_len : 1);
  if (!packed || !out || resource_load_byte_range(h, offset, packed, packed_len) != packed_len) {
    free(packed);
    free(out);
    return NULL;
  }
  size_t i = 0, o = 0;
  while (o < raw_len && i < packed_len) {
    uint8_t flags = packed[i++];
    for (int bit = 0; bit < 8 && o < raw_len; bit++) {
      if (flags & (1 << bit)) {
        if (i + 1 >= packed_len) break;
        uint16_t v = prv_u16(packed + i);
        i += 2;
        size_t dist = (v >> LZ_LEN_BITS) + 1;
        int n = (v & ((1 << LZ_LEN_BITS) - 1)) + LZ_MIN;
        if (dist > o) break;
        while (n-- && o < raw_len) {
          out[o] = out[o - dist];
          o++;
        }
      } else {
        if (i >= packed_len) break;
        out[o++] = packed[i++];
      }
    }
  }
  free(packed);
  if (o != raw_len) {
    free(out);
    return NULL;
  }
  *len = raw_len;
  return out;
}

void tdf_unload(void) {
  free(s_chars);
  free(s_attrs);
  s_chars = s_attrs = NULL;
  s_loaded = false;
}

bool tdf_loaded(void) { return s_loaded; }

bool tdf_load(uint16_t id) {
  ResHandle h = resource_get_handle(RESOURCE_ID_FONTPACK);
  uint8_t head[HEADER_SIZE];
  if (resource_load_byte_range(h, 0, head, HEADER_SIZE) != HEADER_SIZE || memcmp(head, "NFO2", 4) != 0) {
    return false;
  }
  if (id >= prv_u16(head + 4)) {
    return false;
  }
  uint16_t variants = prv_u16(head + 4);
  uint32_t remap_base = prv_u32(head + 8);
  uint8_t rec[VARIANT_SIZE];
  resource_load_byte_range(h, HEADER_SIZE + VARIANT_SIZE * id, rec, VARIANT_SIZE);
  uint16_t char_plane = prv_u16(rec);
  uint16_t attr_plane = prv_u16(rec + 2);
  uint16_t remap = prv_u16(rec + 4);

  uint16_t chars_len = 0, attrs_len = 0;
  uint8_t *chars = prv_load_plane(h, variants, char_plane, &chars_len);
  uint8_t *attrs = chars ? prv_load_plane(h, variants, attr_plane, &attrs_len) : NULL;
  Glyph glyphs[10];
  uint16_t cells = 0;
  int rows = 0;
  if (attrs && chars_len >= DIMS_SIZE) {
    for (int d = 0; d < 10; d++) {
      glyphs[d].w = chars[d * 2];
      glyphs[d].h = chars[d * 2 + 1];
      glyphs[d].offset = cells;
      cells += glyphs[d].w * glyphs[d].h;
      if (glyphs[d].h > rows) rows = glyphs[d].h;
    }
  }
  if (!attrs || chars_len != DIMS_SIZE + cells || attrs_len != cells) {
    free(chars);
    free(attrs);
    return false;
  }
  memmove(chars, chars + DIMS_SIZE, cells);
  if (remap != NO_REMAP) {
    uint8_t count;
    resource_load_byte_range(h, remap_base + remap, &count, 1);
    uint8_t pairs[2 * 128];
    if (count > 128) count = 128;
    resource_load_byte_range(h, remap_base + remap + 1, pairs, 2 * count);
    for (uint16_t i = 0; i < cells; i++) {
      for (int p = 0; p < count; p++) {
        if (attrs[i] == pairs[2 * p]) {
          attrs[i] = pairs[2 * p + 1];
          break;
        }
      }
    }
  }

  tdf_unload();
  memcpy(s_glyphs, glyphs, sizeof(glyphs));
  s_chars = chars;
  s_attrs = attrs;
  s_rows = rows;
  s_loaded = true;
  s_box_valid = false;
  return true;
}

int tdf_rows(void) { return s_rows; }

void tdf_set_spacing(TdfSpacing spacing) {
  s_spacing = spacing;
  s_box_valid = false;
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

static void prv_cell(int ox, int oy, int cw, int ch, uint8_t c, uint8_t attr) {
  uint8_t fg = attr & 0x0F, bg = (attr >> 4) & 0x07;
  bool blank = (c == 0x20 || c == 0x00 || c == 0xFF);
  if (blank && bg == 0) return;
  GColor fgc = prv_dos(fg), bgc = prv_dos(bg);
  const uint8_t *vga = text_vga_glyph(c);
  for (int py = 0; py < ch; py++) {
    for (int px = 0; px < cw; px++) {
      int x = ox + px, y = oy + py;
      bool on;
      switch (c) {
        case 0xDB: on = true; break;
        case 0xDF: on = py < ch / 2; break;
        case 0xDC: on = py >= ch / 2; break;
        case 0xDD: on = px < cw / 2; break;
        case 0xDE: on = px >= cw / 2; break;
        case 0xB0: on = prv_shade(1, x, y); break;
        case 0xB1: on = prv_shade(2, x, y); break;
        case 0xB2: on = prv_shade(3, x, y); break;
        case 0x20: case 0x00: case 0xFF: on = false; break;
        default: on = vga[py * 16 / ch] & (0x80 >> (px * 8 / cw)); break;
      }
      uint8_t col = on ? fg : bg;
      if (col) prv_plot(x, y, on ? fgc : bgc);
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

void tdf_draw_centered(int x, int y, int w, int h, const char *digits, int cw, int ch) {
  if (!s_loaded) return;
  int x0, y0, x1, y1;
  if (s_spacing == TDF_MONO) {
    prv_mono_box(cw, ch);
    x0 = s_box_x0, y0 = s_box_y0, x1 = s_box_x1, y1 = s_box_y1;
  } else {
    // Lay the digits out at the origin and measure the pixels they actually light, so blank
    // padding, short glyphs and narrow digits don't pull the time off centre.
    prv_measure_begin();
    prv_draw(0, 0, digits, cw, ch);
    s_measuring = false;
    x0 = s_ink_x0, y0 = s_ink_y0, x1 = s_ink_x1, y1 = s_ink_y1;
  }
  if (x1 < x0) return;  // nothing visible
  prv_draw(x + (w - (x1 - x0 + 1)) / 2 - x0, y + (h - (y1 - y0 + 1)) / 2 - y0, digits, cw, ch);
}
