#pragma once
#include <pebble.h>

// CP437 bitmap fonts: one byte per glyph row, MSB is the leftmost pixel.
typedef struct {
  const uint8_t *data;
  uint8_t height;   // rows per glyph
  uint8_t advance;  // horizontal step in pixels
} BitFont;

bool text_init(void);
void text_deinit(void);

const BitFont *text_font_8x8(void);
const uint8_t *text_vga_glyph(uint8_t code);  // 16 rows of the VGA 8x16 font

// Draws a CP437 byte string. Returns the x just past the last glyph.
int text_draw(int x, int y, const char *s, GColor color, const BitFont *font);
int text_width(const char *s, const BitFont *font);
// Draws text rotated 90 degrees anticlockwise, reading bottom to top from (x, y_bottom).
// Returns the y just past the last glyph.
int text_draw_up(int x, int y_bottom, const char *s, GColor color, const BitFont *font);
