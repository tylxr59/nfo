#pragma once
#include <pebble.h>

// TheDraw digit fonts from resources/fonts/fontpack.bin (see tools/fonts/build_fontpack.py).

uint16_t tdf_variant_count(void);
bool tdf_load(uint16_t variant_id);   // replaces the loaded variant; false on bad id or no memory
void tdf_unload(void);
bool tdf_loaded(void);

// Monospaced: every digit takes the width of the widest digit, centred in that slot.
void tdf_set_mono(bool mono);

int tdf_rows(void);                   // tallest digit, in character rows
// Largest cell size (cw x ch) at which any two-digit field fits max_w x max_h.
void tdf_fit(int max_w, int max_h, int *cw, int *ch);
int tdf_width(const char *digits, int cw);
// Draws a string of digits '0'-'9' with no gap between glyphs.
void tdf_draw(int x, int y, const char *digits, int cw, int ch);
