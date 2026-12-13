#include "fb.h"

#define FB_MAX_ROWS 228

static uint8_t *s_rows[FB_MAX_ROWS];
static int16_t s_min_x[FB_MAX_ROWS];
static int16_t s_max_x[FB_MAX_ROWS];
static int s_height;

void fb_begin(GBitmap *frame) {
  GRect bounds = gbitmap_get_bounds(frame);
  s_height = bounds.size.h < FB_MAX_ROWS ? bounds.size.h : FB_MAX_ROWS;
  for (int y = 0; y < s_height; y++) {
    GBitmapDataRowInfo row = gbitmap_get_data_row_info(frame, y);
    s_rows[y] = row.data;
    s_min_x[y] = row.min_x;
    s_max_x[y] = row.max_x;
  }
}

void fb_end(void) {
  s_height = 0;
}

void fb_fill(GColor color) {
  for (int y = 0; y < s_height; y++) {
    memset(s_rows[y] + s_min_x[y], color.argb, s_max_x[y] - s_min_x[y] + 1);
  }
}

void fb_set(int x, int y, GColor color) {
  if (y < 0 || y >= s_height || x < s_min_x[y] || x > s_max_x[y]) {
    return;
  }
  s_rows[y][x] = color.argb;
}

void fb_rect(int x, int y, int w, int h, GColor color) {
  int end = y + h < s_height ? y + h : s_height;
  for (int r = y < 0 ? 0 : y; r < end; r++) {
    int left = x < s_min_x[r] ? s_min_x[r] : x;
    int right = x + w > s_max_x[r] ? s_max_x[r] + 1 : x + w;
    if (right > left) memset(s_rows[r] + left, color.argb, right - left);
  }
}
