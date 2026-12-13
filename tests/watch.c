#define main watch_main
#include "../src/c/main.c"
#undef main

Resource resources[3];
size_t short_at = SIZE_MAX, pack_reads;
int dirty_count, attempts, send_result;
bool exists[32];
int32_t saved[32];
time_t now_test = 1795824000; // Sat 28 Nov 2026 UTC
static GBitmap frame;

static void load_resource(int id, const char *path) {
  FILE *file = fopen(path, "rb");
  assert(file);
  fseek(file, 0, SEEK_END);
  Resource *r = &resources[id];
  r->size = ftell(file);
  rewind(file);
  r->bytes = malloc(r->size);
  assert(fread(r->bytes, 1, r->size, file) == r->size);
  fclose(file);
}

static uint32_t le32(const uint8_t *b) {
  return b[0] | (b[1] << 8) | (b[2] << 16) | ((uint32_t)b[3] << 24);
}

static void corrupt(size_t pos, uint8_t byte, int id) {
  uint8_t *p = resources[0].bytes + pos;
  uint8_t old = *p;
  *p = byte;
  assert(!tdf_load(id));
  *p = old;
  assert(tdf_loaded());
}

static void check_resources(void) {
  assert(text_init());
  assert(tdf_variant_count() == FONTPACK_VARIANTS);
  for (int i = 0; i < FONTPACK_VARIANTS; ++i) assert(tdf_load(i));
  // Exercise clipping and warm-cache invalidation under the sanitizers.
  fb_begin(&frame);
  fb_fill(GColorBlack);
  fb_rect(-10, -10, 12, 12, GColorWhite);
  fb_rect(199, 227, 12, 12, GColorWhite);
  assert(frame.pixels[0][0] == 255 && frame.pixels[0][2] == 192 && frame.pixels[227][199] == 255);
  for (int spacing = 0; spacing < 3; spacing++) {
    tdf_set_spacing(spacing);
    for (int size = 2; size <= 10; size += 2) {
      tdf_draw_centered(16, 2, 182, 112, "08", size, size * 2);
      tdf_draw_centered(16, 114, 182, 112, "08", size, size * 2);
    }
  }
  fb_end();
  assert(!tdf_load(FONTPACK_VARIANTS));
  assert(tdf_loaded());
  // The first variant uses planes 0 and 1. The second remaps the first.
  const uint8_t *b = resources[0].bytes;
  size_t table = 12 + 8 * FONTPACK_VARIANTS;
  size_t data = le32(b + table), remaps = le32(b + 8);
  size_t reads[] = {0, 20, table, table + 8, data, remaps, remaps + 1};
  for (int i = 0; i < sizeof(reads)/sizeof(*reads); ++i) {
    short_at = reads[i];
    assert(!tdf_load(1));
  }
  short_at = SIZE_MAX;
  corrupt(6, 0, 0);           // inconsistent table size
  corrupt(13, 255, 0);        // out-of-range character plane
  corrupt(table + 3, 255, 0); // out-of-file plane
  corrupt(data, 255, 0);      // back-reference before any literals
  corrupt(data + 1, 255, 0);  // invalid glyph dimensions
  corrupt(remaps, 129, 1);
  corrupt(remaps + 1, 255, 1);
  corrupt(25, 254, 1);        // remap points into compressed data
  text_deinit();
  resources[1].size--;
  assert(!text_init());
  assert(text_vga_glyph(255)[15] == 0);
  text_deinit();
  resources[1].size++;
  short_at = 0;
  assert(!text_init() && !text_font_8x8()->data);
  text_deinit();
  short_at = SIZE_MAX;
}

static void check_settings(void) {
  persist_write_int(PERSIST_TEMP, 20);
  persist_write_int(PERSIST_TEMP_TIME, now_test);
  persist_write_int(PERSIST_TEMP_UNIT, 1);
  persist_write_bool(PERSIST_MONO, true);
  prv_load_config();
  assert(s_cfg.spacing == TDF_MONO && !s_temp_time);
  assert(prv_temperature(200, true) == 68);
  assert(prv_temperature(-400, true) == -40);
  assert(prv_temperature(-25, false) == -3);
  assert(prv_temperature(-225, true) == -9);
  assert(!prv_recent(now_test, now_test + 1, 60));

  send_result = 1;
  prv_request_weather(now_test);
  prv_request_weather(now_test + 60);
  assert(attempts == 1);
  send_result = 0;
  prv_request_weather(now_test + 300);
  assert(attempts == 2);
  now_test += 300;
  prv_outbox_failed(NULL, 1, NULL);
  prv_request_weather(now_test + 60);
  assert(attempts == 2);
  prv_request_weather(now_test + 300);
  assert(attempts == 3);

  DictionaryIterator msg = {0};
  TupleValue value = {1001};
  msg.tuples[MESSAGE_KEY_TempDeciC].value = &value;
  prv_inbox(&msg, NULL);
  assert(!s_temp_time);
  value.int32 = -212;
  prv_inbox(&msg, NULL);
  assert(s_temp_time == now_test && !s_retry_minutes);
  s_temp_time = 0;
  s_deci_c = 0;
  prv_load_config();
  assert(s_temp_time == now_test && s_deci_c == -212);

  msg = (DictionaryIterator){0};
  msg.tuples[MESSAGE_KEY_DigitSpacing].value = &value;
  value.int32 = 2;
  pack_reads = dirty_count = 0;
  prv_inbox(&msg, NULL);
  assert(!pack_reads && dirty_count == 1);
  value.int32 = 0;
  TupleValue font = {1};
  msg.tuples[MESSAGE_KEY_FontId].value = &font;
  prv_inbox(&msg, NULL);
  assert(pack_reads == 1 && dirty_count == 2 && s_cfg.font_id == 1);
  short_at = 0;
  font.int32 = 2;
  prv_inbox(&msg, NULL);
  assert(s_cfg.font_id == 1 && saved[PERSIST_FONT] == 1);
  short_at = SIZE_MAX;
  prv_battery((BatteryChargeState){0, false, true});
  assert(dirty_count == 2);
}

// One line per frame from parity.js. Keep the previous font live to exercise caches.
static void render(void) {
  int id, spacing, hour, minute, wide, zero, last = -1;
  assert(text_init());
  while (scanf("%d%d%d%d%d%d", &id, &spacing, &hour, &minute, &wide, &zero) == 6) {
    if (id != last || spacing != s_cfg.spacing) {
      if (id != last) assert(tdf_load(id));
      last = id;
      s_cfg.spacing = spacing;
      tdf_set_spacing(spacing);
      tdf_fit(182, 110, &s_cw, &s_ch);
    }
    now_test = 1795824000 + 3600 * hour + 60 * minute;
    s_cfg.leading_zero = zero;
    s_cfg.weather = true;
    s_cfg.weather_interval = 60;
    s_temp_time = now_test;
    s_deci_c = wide ? -1000 : 70;
    s_batt = (BatteryChargeState){wide ? 100 : 87, wide, false};
    prv_canvas_update(NULL, &frame);
    assert(fwrite(frame.pixels, 1, sizeof(frame.pixels), stdout) == sizeof(frame.pixels));
  }
  text_deinit();
}

int main(int argc, char **argv) {
  load_resource(0, "resources/fonts/fontpack.bin");
  load_resource(1, "resources/fonts/cp437_8x16.bin");
  load_resource(2, "resources/fonts/cp437_8x8.bin");
  if (argc > 1) render();
  else {
    check_resources();
    check_settings();
    puts("Watch resource and settings checks passed");
  }
  tdf_unload();
  for (int i = 0; i < 3; ++i) free(resources[i].bytes);
}
