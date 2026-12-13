// Only the SDK surface used by nfo. Run the actual watch callbacks with a fake clock.
#pragma once
#include <assert.h>
#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

typedef struct { uint8_t *bytes; size_t size; } Resource;
typedef Resource *ResHandle;
enum { RESOURCE_ID_FONTPACK, RESOURCE_ID_CP437_8X16, RESOURCE_ID_CP437_8X8 };
extern Resource resources[3];
extern size_t short_at, pack_reads;
static inline ResHandle resource_get_handle(int id) { return &resources[id]; }
static inline size_t resource_size(ResHandle h) { return h->size; }
static inline size_t resource_load_byte_range(ResHandle h, size_t off, uint8_t *buf, size_t n) {
  if (h == resources && !off) pack_reads++;
  if (off > h->size || n > h->size - off) return 0;
  if (off == short_at && n) n--;
  memcpy(buf, h->bytes + off, n);
  return n;
}
static inline size_t resource_load(ResHandle h, uint8_t *buf, size_t n) {
  return resource_load_byte_range(h, 0, buf, n);
}

typedef struct { uint8_t argb; } GColor;
#define GColorFromRGB(r,g,b) ((GColor){192 | ((r)>>6)<<4 | ((g)>>6)<<2 | ((b)>>6)})
#define GColorBlack ((GColor){192})
#define GColorDarkGray ((GColor){213})
#define GColorLightGray ((GColor){234})
#define GColorWhite ((GColor){255})
#define gcolor_equal(a,b) ((a).argb == (b).argb)
typedef struct { uint8_t pixels[228][200]; } GBitmap;
typedef GBitmap GContext;
typedef struct { struct { int w,h; } size; } GRect;
typedef struct { uint8_t *data; int min_x, max_x; } GBitmapDataRowInfo;
static inline GRect gbitmap_get_bounds(GBitmap *b) { return (GRect){{200,228}}; }
static inline GBitmapDataRowInfo gbitmap_get_data_row_info(GBitmap *b, int y) {
  return (GBitmapDataRowInfo){b->pixels[y], 0, 199};
}
#define graphics_capture_frame_buffer(ctx) (ctx)
#define graphics_release_frame_buffer(ctx,b) ((void)0)
typedef int Layer, Window, TimeUnits, AppMessageResult;
typedef struct { void (*load)(Window *); void (*unload)(Window *); } WindowHandlers;
typedef struct { int charge_percent; bool is_charging, is_plugged; } BatteryChargeState;
extern time_t now_test;
#define time(ptr) now_test
#define clock_is_24h_style() true
extern int dirty_count;
#define layer_mark_dirty(l) (dirty_count++)
#define window_create() NULL
#define window_get_root_layer(w) (w)
static inline void window_set_window_handlers(Window *w, WindowHandlers h) {}
#define window_set_background_color(w,c) ((void)0)
#define window_stack_push(w,a) ((void)0)
#define window_destroy(w) ((void)0)
#define layer_create(l) (l)
#define layer_get_bounds(l) (l)
#define layer_set_update_proc(l,p) ((void)(p))
#define layer_add_child(l,c) ((void)0)
#define layer_destroy(l) ((void)0)
#define tick_timer_service_subscribe(u,f) ((void)(f))
#define tick_timer_service_unsubscribe() ((void)0)
#define battery_state_service_peek() ((BatteryChargeState){0})
#define battery_state_service_subscribe(f) ((void)(f))
#define battery_state_service_unsubscribe() ((void)0)
#define app_event_loop() ((void)0)

extern bool exists[32];
extern int32_t saved[32];
#define persist_exists(k) exists[k]
#define persist_read_int(k) saved[k]
#define persist_read_bool(k) (saved[k] != 0)
static inline int persist_write_int(unsigned k, int32_t v) {
  exists[k] = true;
  saved[k] = v;
  return 4;
}
#define persist_write_bool persist_write_int
enum {
  MESSAGE_KEY_FontId, MESSAGE_KEY_ClockMode, MESSAGE_KEY_LeadingZero, MESSAGE_KEY_TempUnit,
  MESSAGE_KEY_WeatherEnabled, MESSAGE_KEY_Temp, MESSAGE_KEY_WeatherReq, MESSAGE_KEY_DigitSpacing,
  MESSAGE_KEY_WeatherInterval, MESSAGE_KEY_TempDeciC, KEY_COUNT
};
typedef struct { int32_t int32; } TupleValue;
typedef struct { TupleValue *value; } Tuple;
typedef struct { Tuple tuples[KEY_COUNT]; } DictionaryIterator;
static inline Tuple *dict_find(DictionaryIterator *it, int key) {
  return it->tuples[key].value ? &it->tuples[key] : NULL;
}
extern int attempts, send_result;
#define APP_MSG_OK 0
#define app_message_register_inbox_received(f) ((void)(f))
#define app_message_register_outbox_failed(f) ((void)(f))
#define app_message_open(i,o) ((void)0)
#define connection_service_peek_pebble_app_connection() true
#define app_message_outbox_begin(it) (*(it) = NULL, attempts++, APP_MSG_OK)
#define dict_write_uint8(it,k,v) ((void)(it))
#define app_message_outbox_send() send_result
