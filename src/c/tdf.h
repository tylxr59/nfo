#pragma once
#include <pebble.h>

// TheDraw digit fonts from resources/fonts/fontpack.bin (see tools/fonts/build_fontpack.py).

uint16_t tdf_variant_count(void);
bool tdf_load(uint16_t variant_id);   // replaces the loaded variant; false on bad id or no memory
void tdf_unload(void);
bool tdf_loaded(void);

typedef enum {
  TDF_PROPORTIONAL,  // digits keep their own widths; each field is centred on the pixels it lights
  TDF_MONO,          // every digit takes the widest digit's slot; fields never move
  TDF_MONO_CENTRED,  // monospaced slots, but each field is centred on the pixels it lights
} TdfSpacing;
void tdf_set_spacing(TdfSpacing spacing);

int tdf_rows(void);                   // tallest digit, in character rows
// Largest cell size (cw x ch) at which any two-digit field fits max_w x max_h.
void tdf_fit(int max_w, int max_h, int *cw, int *ch);
// Draws a string of digits '0'-'9' with no gap between glyphs (or in monospaced slots), centred
// in the w x h box at (x, y): on the pixels it lights, or, for TDF_MONO, on the pixels any
// digits could light, so the time stays put.
void tdf_draw_centered(int x, int y, int w, int h, const char *digits, int cw, int ch);
