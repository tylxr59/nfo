#include "text.h"
#include "fb.h"

static uint8_t *s_vga;
static uint8_t *s_f8;
static BitFont s_font8;

static uint8_t *prv_load(uint32_t resource_id, size_t size) {
  ResHandle h = resource_get_handle(resource_id);
  if (!h || resource_size(h) != size) return NULL;
  uint8_t *buf = malloc(size);
  if (buf && resource_load(h, buf, size) != size) {
    free(buf);
    return NULL;
  }
  return buf;
}

bool text_init(void) {
  s_vga = prv_load(RESOURCE_ID_CP437_8X16, 256 * 16);
  s_f8 = prv_load(RESOURCE_ID_CP437_8X8, 256 * 8);
  s_font8 = (BitFont){ .data = s_f8, .height = 8, .advance = 8 };
  return s_vga && s_f8;
}

void text_deinit(void) {
  free(s_vga);
  free(s_f8);
  s_vga = s_f8 = NULL;
  s_font8.data = NULL;
}

const BitFont *text_font_8x8(void) { return &s_font8; }

const uint8_t *text_vga_glyph(uint8_t code) {
  static const uint8_t blank[16];
  return s_vga ? s_vga + code * 16 : blank;
}

int text_draw(int x, int y, const char *s, GColor color, const BitFont *font) {
  if (!font->data) {
    return x;
  }
  for (const uint8_t *p = (const uint8_t *)s; *p; p++) {
    const uint8_t *g = font->data + (*p) * font->height;
    for (int r = 0; r < font->height; r++) {
      uint8_t bits = g[r];
      for (int c = 0; c < 8 && bits; c++, bits <<= 1) {
        if (bits & 0x80) {
          fb_set(x + c, y + r, color);
        }
      }
    }
    x += font->advance;
  }
  return x;
}

int text_width(const char *s, const BitFont *font) {
  return (int)strlen(s) * font->advance;
}

int text_draw_up(int x, int y_bottom, const char *s, GColor color, const BitFont *font) {
  int y = y_bottom;
  if (!font->data) {
    return y;
  }
  for (const uint8_t *p = (const uint8_t *)s; *p; p++) {
    const uint8_t *g = font->data + (*p) * font->height;
    for (int r = 0; r < font->height; r++) {
      uint8_t bits = g[r];
      for (int c = 0; c < 8 && bits; c++, bits <<= 1) {
        if (bits & 0x80) {
          fb_set(x + r, y - c, color);
        }
      }
    }
    y -= font->advance;
  }
  return y;
}
