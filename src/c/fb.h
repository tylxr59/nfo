#pragma once
#include <pebble.h>

// Direct 8-bit framebuffer access for one frame.
void fb_begin(GBitmap *frame);
void fb_end(void);
void fb_fill(GColor color);
void fb_set(int x, int y, GColor color);
void fb_rect(int x, int y, int w, int h, GColor color);
