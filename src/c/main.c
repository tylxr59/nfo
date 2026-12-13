#include <pebble.h>
#include "fb.h"
#include "fontpack.h"
#include "tdf.h"
#include "text.h"

// Layout (Pebble Time 2, 200x228): vertical stat strip | dotted rule | HH over MM.
#define TIME_X0 16
#define TIME_X1 198
#define TIME_Y0 2
#define TIME_Y1 226
#define RULE_X 12
#define STRIP_X 2
#define STRIP_Y0 4
#define STRIP_Y1 224

#define WEATHER_INTERVAL_DEFAULT 60  // minutes
#define WEATHER_INTERVAL_MAX 180
#define WEATHER_STALE_MIN_S (3 * 60 * 60)

enum {
  PERSIST_FONT = 1,
  PERSIST_CLOCK,
  PERSIST_LEADING_ZERO,
  PERSIST_TEMP_UNIT,
  PERSIST_WEATHER,
  PERSIST_TAG,  // retired (tag line removed in 0.2.0); kept so later keys keep their numbers
  PERSIST_TEMP,  // retired, legacy readings have no reliable unit
  PERSIST_TEMP_TIME,
  PERSIST_MONO,     // retired after 0.3.2 (a bool); read once to migrate to PERSIST_SPACING
  PERSIST_SPACING,
  PERSIST_WEATHER_INTERVAL,
  PERSIST_TEMP_DECI_C,
};

typedef struct {
  uint16_t font_id;
  uint8_t clock_mode;    // 0 follow watch, 1 12h, 2 24h
  bool leading_zero;
  uint8_t spacing;       // TdfSpacing
  uint8_t temp_unit;     // 0 C, 1 F
  bool weather;
  uint8_t weather_interval;  // minutes between weather refreshes
} Config;

static Window *s_window;
static Layer *s_canvas;
static Config s_cfg;
static int16_t s_deci_c;
static time_t s_temp_time;
static time_t s_weather_requested;
static int s_retry_minutes;
static BatteryChargeState s_batt;
static int s_cw, s_ch;

#define DEFAULT_FONT_ID FONTPACK_DEFAULT_ID

// ---------------------------------------------------------------- settings

static void prv_load_config(void) {
  s_cfg.font_id = persist_exists(PERSIST_FONT) ? persist_read_int(PERSIST_FONT) : DEFAULT_FONT_ID;
  s_cfg.clock_mode = persist_exists(PERSIST_CLOCK) ? persist_read_int(PERSIST_CLOCK) : 0;
  s_cfg.leading_zero = persist_exists(PERSIST_LEADING_ZERO) ? persist_read_bool(PERSIST_LEADING_ZERO) : true;
  if (persist_exists(PERSIST_SPACING)) {
    s_cfg.spacing = persist_read_int(PERSIST_SPACING);
  } else {
    s_cfg.spacing = persist_exists(PERSIST_MONO) && persist_read_bool(PERSIST_MONO) ? TDF_MONO : TDF_PROPORTIONAL;
  }
  if (s_cfg.spacing > TDF_MONO_CENTRED) s_cfg.spacing = TDF_PROPORTIONAL;
  s_cfg.temp_unit = persist_exists(PERSIST_TEMP_UNIT) ? persist_read_int(PERSIST_TEMP_UNIT) : 0;
  s_cfg.weather = persist_exists(PERSIST_WEATHER) ? persist_read_bool(PERSIST_WEATHER) : true;
  s_cfg.weather_interval = persist_exists(PERSIST_WEATHER_INTERVAL)
    ? persist_read_int(PERSIST_WEATHER_INTERVAL) : WEATHER_INTERVAL_DEFAULT;
  if (s_cfg.weather_interval == 0 || s_cfg.weather_interval > WEATHER_INTERVAL_MAX) {
    s_cfg.weather_interval = WEATHER_INTERVAL_DEFAULT;
  }
  // Older versions could change the unit without changing the cached value.
  // Refresh those readings once instead of guessing the original unit.
  if (persist_exists(PERSIST_TEMP_DECI_C) && persist_exists(PERSIST_TEMP_TIME)) {
    int32_t value = persist_read_int(PERSIST_TEMP_DECI_C);
    if (value >= -1000 && value <= 1000) {
      s_deci_c = value;
      s_temp_time = persist_read_int(PERSIST_TEMP_TIME);
    }
  }
}

static void prv_fit_font(void) {
  tdf_set_spacing(s_cfg.spacing);
  int half = (TIME_Y1 - TIME_Y0) / 2;
  tdf_fit(TIME_X1 - TIME_X0, half - 2, &s_cw, &s_ch);
}

static time_t prv_weather_refresh_s(void) {
  return s_cfg.weather_interval * 60;
}

// A reading counts as stale after three missed refreshes, and never sooner than three hours.
static time_t prv_weather_stale_s(void) {
  time_t s = 3 * prv_weather_refresh_s();
  return s > WEATHER_STALE_MIN_S ? s : WEATHER_STALE_MIN_S;
}

static bool prv_recent(time_t now, time_t stamp, int seconds) {
  return stamp > 0 && stamp <= now && now - stamp < seconds;
}

static int prv_temperature(int deci_c, bool fahrenheit) {
  // Round only once, with ties away from zero in both units.
  int n = fahrenheit ? deci_c * 9 + 1600 : deci_c * 5;
  return (n < 0 ? n - 25 : n + 25) / 50;
}

// ---------------------------------------------------------------- drawing

static void prv_upper(char *s) {
  for (; *s; s++) {
    if (*s >= 'a' && *s <= 'z') *s -= 32;
  }
}

static void prv_draw_field(const char *digits, int top) {
  int half = (TIME_Y1 - TIME_Y0) / 2;
  tdf_draw_centered(TIME_X0, top, TIME_X1 - TIME_X0, half, digits, s_cw, s_ch);
}

typedef struct {
  const char *text;
  GColor color;
} Span;

#define STRIP_GROUPS 3
#define STRIP_SPANS 3
#define STRIP_MIN_GAP 6

// Day/date, battery and weather, set as one spine reading bottom to top, with the
// three groups spread evenly along the strip. If long values (100%+, -100\xF8F) would
// crowd the groups together, the BAT and WX labels are dropped.
static void prv_draw_strip(struct tm *t) {
  static char day[8], date[8], mon[8], batt[16], temp[16];
  strftime(day, sizeof(day), "%a ", t);
  strftime(date, sizeof(date), "%d ", t);
  strftime(mon, sizeof(mon), "%b", t);
  prv_upper(day);
  prv_upper(mon);

  snprintf(batt, sizeof(batt), "%d%%%s", s_batt.charge_percent, s_batt.is_charging ? "+" : "");

  time_t now = time(NULL);
  if (s_cfg.weather && prv_recent(now, s_temp_time, prv_weather_stale_s())) {
    int value = prv_temperature(s_deci_c, s_cfg.temp_unit);
    snprintf(temp, sizeof(temp), "%d\xF8%c", value, s_cfg.temp_unit ? 'F' : 'C');
  } else {
    strcpy(temp, "--");
  }

  const GColor label = GColorDarkGray, value = GColorWhite, soft = GColorLightGray;
  const Span groups[STRIP_GROUPS][STRIP_SPANS] = {
    {{day, soft}, {date, value}, {mon, soft}},
    {{"BAT ", label}, {batt, value}, {NULL, label}},
    {{"WX ", label}, {temp, value}, {NULL, label}},
  };
  const BitFont *f = text_font_8x8();

  int lens[STRIP_GROUPS], gap = 0;
  bool labels = true;
  for (int pass = 0; pass < 2; pass++) {
    int total = 0;
    for (int g = 0; g < STRIP_GROUPS; g++) {
      lens[g] = 0;
      for (int i = 0; i < STRIP_SPANS && groups[g][i].text; i++) {
        if (labels || !gcolor_equal(groups[g][i].color, label)) {
          lens[g] += text_width(groups[g][i].text, f);
        }
      }
      total += lens[g];
    }
    gap = (STRIP_Y1 - STRIP_Y0 - total) / (STRIP_GROUPS - 1);
    if (gap >= STRIP_MIN_GAP) break;
    labels = false;
  }
  int y = STRIP_Y1 - 1;
  for (int g = 0; g < STRIP_GROUPS; g++) {
    int gy = y;
    for (int i = 0; i < STRIP_SPANS && groups[g][i].text; i++) {
      if (labels || !gcolor_equal(groups[g][i].color, label)) {
        gy = text_draw_up(STRIP_X, gy, groups[g][i].text, groups[g][i].color, f);
      }
    }
    y -= lens[g] + gap;
  }
}

static void prv_canvas_update(Layer *layer, GContext *ctx) {
  GBitmap *frame = graphics_capture_frame_buffer(ctx);
  if (!frame) {
    return;
  }
  fb_begin(frame);
  fb_fill(GColorBlack);

  time_t now = time(NULL);
  struct tm *t = localtime(&now);

  bool h24 = s_cfg.clock_mode == 2 || (s_cfg.clock_mode == 0 && clock_is_24h_style());
  int hour = t->tm_hour;
  if (!h24) {
    hour %= 12;
    if (hour == 0) hour = 12;
  }
  char hh[4], mm[4];
  if (s_cfg.leading_zero || hour >= 10) {
    snprintf(hh, sizeof(hh), "%02d", hour % 100);
  } else {
    snprintf(hh, sizeof(hh), "%d", hour % 100);
  }
  snprintf(mm, sizeof(mm), "%02d", t->tm_min % 100);

  int half = (TIME_Y1 - TIME_Y0) / 2;
  prv_draw_field(hh, TIME_Y0);
  prv_draw_field(mm, TIME_Y0 + half);

  for (int y = STRIP_Y0; y < STRIP_Y1; y += 2) {
    fb_set(RULE_X, y, GColorDarkGray);
  }
  prv_draw_strip(t);

  fb_end();
  graphics_release_frame_buffer(ctx, frame);
}

// ---------------------------------------------------------------- phone

static void prv_outbox_failed(DictionaryIterator *iter, AppMessageResult reason, void *context) {
  s_weather_requested = time(NULL);
  s_retry_minutes = 5;
}

static void prv_request_weather(time_t now) {
  if (!s_cfg.weather || prv_recent(now, s_temp_time, prv_weather_refresh_s()) ||
      prv_recent(now, s_weather_requested, s_retry_minutes * 60) ||
      !connection_service_peek_pebble_app_connection()) return;

  // A successful outbox send does not mean GPS or HTTP succeeded. Retry until
  // the reading arrives, with the phone enforcing backoff across face restarts.
  s_weather_requested = now;
  s_retry_minutes = s_retry_minutes ? s_retry_minutes * 2 : 5;
  if (s_retry_minutes > s_cfg.weather_interval) s_retry_minutes = s_cfg.weather_interval;
  DictionaryIterator *iter;
  if (app_message_outbox_begin(&iter) != APP_MSG_OK) {
    s_retry_minutes = 5;
    return;
  }
  dict_write_uint8(iter, MESSAGE_KEY_WeatherReq, !s_temp_time || now < s_temp_time ? 2 : 1);
  if (app_message_outbox_send() != APP_MSG_OK) s_retry_minutes = 5;
}

// The phone resends every setting each time the face starts; only write what changed, to spare
// the flash and a redraw.
static bool prv_set_int(uint8_t *field, uint32_t key, int32_t value) {
  if (*field == value) return false;
  *field = value;
  persist_write_int(key, value);
  return true;
}

static bool prv_set_bool(bool *field, uint32_t key, bool value) {
  if (*field == value) return false;
  *field = value;
  persist_write_bool(key, value);
  return true;
}

static void prv_inbox(DictionaryIterator *iter, void *context) {
  Tuple *t;
  bool dirty = false, refit = false;
  if ((t = dict_find(iter, MESSAGE_KEY_FontId))) {
    int32_t id = t->value->int32;
    if (id >= 0 && id < FONTPACK_VARIANTS && (id != s_cfg.font_id || !tdf_loaded()) && tdf_load(id)) {
      s_cfg.font_id = id;
      persist_write_int(PERSIST_FONT, id);
      refit = true;
    }
  }
  if ((t = dict_find(iter, MESSAGE_KEY_ClockMode))) {
    dirty |= prv_set_int(&s_cfg.clock_mode, PERSIST_CLOCK, t->value->int32);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_LeadingZero))) {
    dirty |= prv_set_bool(&s_cfg.leading_zero, PERSIST_LEADING_ZERO, t->value->int32 != 0);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_DigitSpacing))) {
    uint8_t spacing = t->value->int32;
    if (spacing > TDF_MONO_CENTRED) spacing = TDF_PROPORTIONAL;
    if (prv_set_int(&s_cfg.spacing, PERSIST_SPACING, spacing)) {
      refit = true;
    }
  }
  if (refit) {
    prv_fit_font();
    dirty = true;
  }
  if ((t = dict_find(iter, MESSAGE_KEY_TempUnit))) {
    dirty |= prv_set_int(&s_cfg.temp_unit, PERSIST_TEMP_UNIT, t->value->int32);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_WeatherEnabled))) {
    if (prv_set_bool(&s_cfg.weather, PERSIST_WEATHER, t->value->int32 != 0)) {
      s_retry_minutes = 0;
      dirty = true;
    }
  }
  if ((t = dict_find(iter, MESSAGE_KEY_WeatherInterval))) {
    int32_t minutes = t->value->int32;
    if (minutes <= 0 || minutes > WEATHER_INTERVAL_MAX) minutes = WEATHER_INTERVAL_DEFAULT;
    if (prv_set_int(&s_cfg.weather_interval, PERSIST_WEATHER_INTERVAL, minutes)) {
      s_retry_minutes = 0;
      dirty = true;
    }
  }
  if (s_cfg.weather && (t = dict_find(iter, MESSAGE_KEY_TempDeciC)) &&
      t->value->int32 >= -1000 && t->value->int32 <= 1000) {
    s_deci_c = t->value->int32;
    s_temp_time = time(NULL);
    s_retry_minutes = 0;
    persist_write_int(PERSIST_TEMP_DECI_C, s_deci_c);
    persist_write_int(PERSIST_TEMP_TIME, s_temp_time);
    dirty = true;
  }
  if (dirty) {
    layer_mark_dirty(s_canvas);
  }
}

// ---------------------------------------------------------------- events

static void prv_tick(struct tm *t, TimeUnits changed) {
  prv_request_weather(time(NULL));
  layer_mark_dirty(s_canvas);
}

static void prv_battery(BatteryChargeState state) {
  if (s_batt.charge_percent == state.charge_percent && s_batt.is_charging == state.is_charging) return;
  s_batt = state;
  layer_mark_dirty(s_canvas);
}

static void prv_window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  s_canvas = layer_create(layer_get_bounds(root));
  layer_set_update_proc(s_canvas, prv_canvas_update);
  layer_add_child(root, s_canvas);
}

static void prv_window_unload(Window *window) {
  layer_destroy(s_canvas);
}

static void prv_init(void) {
  text_init();
  prv_load_config();
  if (!tdf_load(s_cfg.font_id)) {
    s_cfg.font_id = DEFAULT_FONT_ID;
    if (!tdf_load(DEFAULT_FONT_ID)) {
      s_cfg.font_id = 0;
      tdf_load(0);
    }
  }
  prv_fit_font();
  s_batt = battery_state_service_peek();

  s_window = window_create();
  window_set_background_color(s_window, GColorBlack);
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = prv_window_load,
    .unload = prv_window_unload,
  });
  window_stack_push(s_window, false);

  app_message_register_inbox_received(prv_inbox);
  app_message_register_outbox_failed(prv_outbox_failed);
  app_message_open(256, 64);

  tick_timer_service_subscribe(MINUTE_UNIT, prv_tick);
  battery_state_service_subscribe(prv_battery);
}

static void prv_deinit(void) {
  tick_timer_service_unsubscribe();
  battery_state_service_unsubscribe();
  window_destroy(s_window);
  tdf_unload();
  text_deinit();
}

int main(void) {
  prv_init();
  app_event_loop();
  prv_deinit();
  return 0;
}
