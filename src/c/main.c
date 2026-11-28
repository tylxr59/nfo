#include <pebble.h>
#include "fb.h"
#include "fontpack.h"
#include "tdf.h"
#include "text.h"

// Layout (Pebble Time 2, 200x228): stat column | dotted rule | HH over MM | tag line.
#define TIME_X0 50
#define TIME_X1 198
#define TIME_Y0 2
#define TIME_Y1 212
#define RULE_X 46
#define TAG_Y 218

#define WEATHER_REFRESH_S (30 * 60)
#define WEATHER_STALE_S (3 * 60 * 60)

enum {
  PERSIST_FONT = 1,
  PERSIST_CLOCK,
  PERSIST_LEADING_ZERO,
  PERSIST_TEMP_UNIT,
  PERSIST_WEATHER,
  PERSIST_TAG,
  PERSIST_TEMP,
  PERSIST_TEMP_TIME,
};

typedef struct {
  uint16_t font_id;
  uint8_t clock_mode;    // 0 follow watch, 1 12h, 2 24h
  bool leading_zero;
  uint8_t temp_unit;     // 0 C, 1 F (conversion is done on the phone)
  bool weather;
  char tag[34];
} Config;

static Window *s_window;
static Layer *s_canvas;
static Config s_cfg;
static int16_t s_temp;
static time_t s_temp_time;
static time_t s_weather_requested;
static BatteryChargeState s_batt;
static int s_cw, s_ch;

#define DEFAULT_FONT_ID FONTPACK_DEFAULT_ID
static const char *DEFAULT_TAG = "time.released";

// ---------------------------------------------------------------- settings

static void prv_load_config(void) {
  s_cfg.font_id = persist_exists(PERSIST_FONT) ? persist_read_int(PERSIST_FONT) : DEFAULT_FONT_ID;
  s_cfg.clock_mode = persist_exists(PERSIST_CLOCK) ? persist_read_int(PERSIST_CLOCK) : 0;
  s_cfg.leading_zero = persist_exists(PERSIST_LEADING_ZERO) ? persist_read_bool(PERSIST_LEADING_ZERO) : true;
  s_cfg.temp_unit = persist_exists(PERSIST_TEMP_UNIT) ? persist_read_int(PERSIST_TEMP_UNIT) : 0;
  s_cfg.weather = persist_exists(PERSIST_WEATHER) ? persist_read_bool(PERSIST_WEATHER) : true;
  if (persist_exists(PERSIST_TAG)) {
    persist_read_string(PERSIST_TAG, s_cfg.tag, sizeof(s_cfg.tag));
  } else {
    strncpy(s_cfg.tag, DEFAULT_TAG, sizeof(s_cfg.tag) - 1);
  }
  if (persist_exists(PERSIST_TEMP_TIME)) {
    s_temp = persist_read_int(PERSIST_TEMP);
    s_temp_time = persist_read_int(PERSIST_TEMP_TIME);
  }
}

static void prv_apply_font(void) {
  if (!tdf_load(s_cfg.font_id) && !tdf_loaded() && !tdf_load(DEFAULT_FONT_ID)) {
    tdf_load(0);
  }
  int half = (TIME_Y1 - TIME_Y0) / 2;
  tdf_fit(TIME_X1 - TIME_X0, half - 2, &s_cw, &s_ch);
}

// ---------------------------------------------------------------- drawing

static void prv_upper(char *s) {
  for (; *s; s++) {
    if (*s >= 'a' && *s <= 'z') *s -= 32;
  }
}

static void prv_draw_field(const char *digits, int top) {
  int half = (TIME_Y1 - TIME_Y0) / 2;
  int w = tdf_width(digits, s_cw);
  int h = tdf_rows() * s_ch;
  int x = TIME_X0 + (TIME_X1 - TIME_X0 - w) / 2;
  int y = top + (half - h) / 2;
  tdf_draw(x, y, digits, s_cw, s_ch);
}

typedef struct {
  const char *text;
  GColor color;
} StatLine;

static void prv_draw_stats(struct tm *t) {
  static char day[8], date[8], mon[8], batt[16], steps[16], temp[16], hr[16];
  strftime(day, sizeof(day), "%a", t);
  strftime(date, sizeof(date), "%d", t);
  strftime(mon, sizeof(mon), "%b", t);
  prv_upper(day);
  prv_upper(mon);

  snprintf(batt, sizeof(batt), "%d%%%s", s_batt.charge_percent, s_batt.is_charging ? "+" : "");

  HealthValue step_count = 0;
  time_t now = time(NULL);
  if (health_service_metric_accessible(HealthMetricStepCount, time_start_of_today(), now) & HealthServiceAccessibilityMaskAvailable) {
    step_count = health_service_sum_today(HealthMetricStepCount);
  }
  if (step_count > 99999) {
    snprintf(steps, sizeof(steps), "%dk", (int)(step_count / 1000));
  } else {
    snprintf(steps, sizeof(steps), "%d", (int)step_count);
  }

  HealthValue bpm = health_service_peek_current_value(HealthMetricHeartRateBPM);
  if (bpm > 0) {
    snprintf(hr, sizeof(hr), "%d", (int)bpm);
  } else {
    strcpy(hr, "--");
  }

  if (s_cfg.weather && s_temp_time && now - s_temp_time < WEATHER_STALE_S) {
    snprintf(temp, sizeof(temp), "%d\xF8%c", s_temp, s_cfg.temp_unit ? 'F' : 'C');
  } else {
    strcpy(temp, "--");
  }

  const GColor label = GColorDarkGray, value = GColorWhite, soft = GColorLightGray;
  const StatLine lines[] = {
    {day, soft}, {date, value}, {mon, soft}, {NULL, label},
    {"BAT", label}, {batt, value}, {NULL, label},
    {"STP", label}, {steps, value}, {NULL, label},
    {"WX", label}, {temp, value}, {NULL, label},
    {"\x03", GColorSunsetOrange}, {hr, value},
  };
  const BitFont *f = text_font_8x8();
  int y = 6;
  for (unsigned i = 0; i < ARRAY_LENGTH(lines); i++) {
    if (lines[i].text) {
      text_draw(3, y, lines[i].text, lines[i].color, f);
      y += 11;
    } else {
      y += 5;
    }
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

  for (int y = 4; y < TIME_Y1; y += 2) {
    fb_set(RULE_X, y, GColorDarkGray);
  }
  prv_draw_stats(t);

  const BitFont *f6 = text_font_6x6();
  int x = text_draw(3, TAG_Y, "nfo", GColorWhite, f6);
  x = text_draw(x, TAG_Y, " :: ", GColorDarkGray, f6);
  text_draw(x, TAG_Y, s_cfg.tag, GColorLightGray, f6);

  fb_end();
  graphics_release_frame_buffer(ctx, frame);
}

// ---------------------------------------------------------------- phone

static void prv_request_weather(void) {
  if (!s_cfg.weather || !connection_service_peek_pebble_app_connection()) {
    return;
  }
  DictionaryIterator *iter;
  if (app_message_outbox_begin(&iter) != APP_MSG_OK) {
    return;
  }
  dict_write_uint8(iter, MESSAGE_KEY_WeatherReq, 1);
  if (app_message_outbox_send() == APP_MSG_OK) {
    s_weather_requested = time(NULL);
  }
}

static void prv_inbox(DictionaryIterator *iter, void *context) {
  Tuple *t;
  if ((t = dict_find(iter, MESSAGE_KEY_FontId))) {
    uint16_t id = (uint16_t)t->value->int32;
    if (id != s_cfg.font_id || !tdf_loaded()) {
      s_cfg.font_id = id;
      persist_write_int(PERSIST_FONT, id);
      prv_apply_font();
    }
  }
  if ((t = dict_find(iter, MESSAGE_KEY_ClockMode))) {
    s_cfg.clock_mode = t->value->int32;
    persist_write_int(PERSIST_CLOCK, s_cfg.clock_mode);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_LeadingZero))) {
    s_cfg.leading_zero = t->value->int32 != 0;
    persist_write_bool(PERSIST_LEADING_ZERO, s_cfg.leading_zero);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_TempUnit))) {
    s_cfg.temp_unit = t->value->int32;
    persist_write_int(PERSIST_TEMP_UNIT, s_cfg.temp_unit);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_WeatherEnabled))) {
    s_cfg.weather = t->value->int32 != 0;
    persist_write_bool(PERSIST_WEATHER, s_cfg.weather);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_TagLine))) {
    strncpy(s_cfg.tag, t->value->cstring, sizeof(s_cfg.tag) - 1);
    s_cfg.tag[sizeof(s_cfg.tag) - 1] = '\0';
    persist_write_string(PERSIST_TAG, s_cfg.tag);
  }
  if ((t = dict_find(iter, MESSAGE_KEY_Temp))) {
    s_temp = t->value->int32;
    s_temp_time = time(NULL);
    persist_write_int(PERSIST_TEMP, s_temp);
    persist_write_int(PERSIST_TEMP_TIME, s_temp_time);
  }
  layer_mark_dirty(s_canvas);
}

// ---------------------------------------------------------------- events

static void prv_tick(struct tm *t, TimeUnits changed) {
  time_t now = time(NULL);
  if (s_cfg.weather && now - s_temp_time >= WEATHER_REFRESH_S && now - s_weather_requested >= WEATHER_REFRESH_S) {
    prv_request_weather();
  }
  layer_mark_dirty(s_canvas);
}

static void prv_battery(BatteryChargeState state) {
  s_batt = state;
  layer_mark_dirty(s_canvas);
}

static void prv_health(HealthEventType event, void *context) {
  if (event == HealthEventMovementUpdate || event == HealthEventHeartRateUpdate) {
    layer_mark_dirty(s_canvas);
  }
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
  prv_apply_font();
  s_batt = battery_state_service_peek();

  s_window = window_create();
  window_set_background_color(s_window, GColorBlack);
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = prv_window_load,
    .unload = prv_window_unload,
  });
  window_stack_push(s_window, false);

  tick_timer_service_subscribe(MINUTE_UNIT, prv_tick);
  battery_state_service_subscribe(prv_battery);
  health_service_events_subscribe(prv_health, NULL);

  app_message_register_inbox_received(prv_inbox);
  app_message_open(256, 64);
}

static void prv_deinit(void) {
  tick_timer_service_unsubscribe();
  battery_state_service_unsubscribe();
  health_service_events_unsubscribe();
  window_destroy(s_window);
  tdf_unload();
  text_deinit();
}

int main(void) {
  prv_init();
  app_event_loop();
  prv_deinit();
}
