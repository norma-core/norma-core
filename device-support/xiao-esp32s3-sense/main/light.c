#include "light.h"
#include <string.h>
#include <sys/time.h>
#include <time.h>
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "led_strip.h"
#include "nvs.h"

static const char *TAG = "light";
static const char *const idles[] = {"aurora", "stars", "mood", "rainbow", "random"};
#define IDLES 5
static led_strip_handle_t strip;
static SemaphoreHandle_t busy;
static struct light now = {.mode = L_AURORA, .c1 = {255, 177, 92}, .bri = 100, .spd = 40, .w = 6, .ct = 6500, .aim = 90, .eye = 1};
static float motion, dir = 1, roll;
static uint8_t pixels[LED_COUNT * 3];
static struct rgb flashColour;
static double flashUntil;
static int idle = IDLES - 1, idleNow = L_AURORA;         // idle: random
static bool ok, saveIdle;
static uint16_t savedCt;

static void take(void) { xSemaphoreTake(busy, portMAX_DELAY); }
static void give(void) { xSemaphoreGive(busy); }

static float time_of_day(void)
{
    struct timeval t;
    struct tm l;
    gettimeofday(&t, NULL);
    if (t.tv_sec < 1600000000) return -1;
    localtime_r(&t.tv_sec, &l);
    return (float)(l.tm_hour * 3600 + l.tm_min * 60 + l.tm_sec) + (float)t.tv_usec / 1e6f;
}

static void light_task(void *arg)
{
    TickType_t wake = xTaskGetTickCount();
    const int start = LED_START_DEG * LED_COUNT / 360;
    uint8_t out[LED_COUNT * 3];
    for (;;) {
        vTaskDelayUntil(&wake, pdMS_TO_TICKS(33));
        double t = (double)esp_timer_get_time() / 1e6;
        take();
        struct light l = now;
        fx_motion(motion, dir, roll);
        double left = flashUntil - t;
        struct rgb c = flashColour;
        give();
        fx_frame(&l, t, time_of_day(), out);
        if (left > 0) {
            bool on = left - 0.5 * (int)(left / 0.5) >= 0.25;
            float k = on ? (float)(l.bri < LED_MAX_BRI ? l.bri : LED_MAX_BRI) / 255 : 0;
            for (int i = 0; i < LED_COUNT; i++) { out[i * 3] = (uint8_t)(c.r * k); out[i * 3 + 1] = (uint8_t)(c.g * k); out[i * 3 + 2] = (uint8_t)(c.b * k); }
        }
        for (int i = 0; i < LED_COUNT; i++) {
            int at = ((LED_DIR > 0 ? i - start : start - i) % LED_COUNT + LED_COUNT) % LED_COUNT;
            led_strip_set_pixel(strip, (uint32_t)at, out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
        }
        led_strip_refresh(strip);
        take();
        memcpy(pixels, out, sizeof pixels);
        give();
    }
}

static int resolve(void) { return light_mode_of(idles[idle == IDLES - 1 ? (int)(esp_random() % (IDLES - 1)) : idle]); }

bool light_start(void)
{
    busy = xSemaphoreCreateMutex();
    fx_random = esp_random;
    nvs_handle_t h;
    if (nvs_open("lamp", NVS_READONLY, &h) == ESP_OK) {  // the names the lamp's own firmware uses: its settings stay
        char name[12] = "";
        size_t n = sizeof name;
        nvs_get_u16(h, "ct", &now.ct);
        if (nvs_get_str(h, "idle", name, &n) == ESP_OK) for (int i = 0; i < IDLES; i++) if (!strcmp(name, idles[i])) idle = i;
        nvs_close(h);
    }
    savedCt = now.ct;
    now.mode = (enum light_mode)(idleNow = resolve());
    const led_strip_config_t sc = {.strip_gpio_num = LED_PIN, .max_leds = LED_COUNT, .led_model = LED_MODEL_WS2812,
                                   .color_component_format = LED_STRIP_COLOR_COMPONENT_FMT_GRB};
    led_strip_rmt_config_t rc = {.clk_src = RMT_CLK_SRC_DEFAULT, .resolution_hz = 10000000, .mem_block_symbols = 1024, .flags.with_dma = true};     // DMA: no flicker when Wi-Fi interrupts
    esp_err_t e = led_strip_new_rmt_device(&sc, &rc, &strip);
    if (e != ESP_OK) {
        rc.mem_block_symbols = 64;
        rc.flags.with_dma = false;
        e = led_strip_new_rmt_device(&sc, &rc, &strip);
    }
    if (e != ESP_OK) { ESP_LOGE(TAG, "no strip: %s", esp_err_to_name(e)); return false; }
    led_strip_clear(strip);                              // the pin floats until here and the LEDs may have caught something
    ok = xTaskCreatePinnedToCoreWithCaps(light_task, "light", 4096, NULL, 3, NULL, 0, MALLOC_CAP_SPIRAM) == pdPASS;
    return ok;
}

bool light_ok(void) { return ok; }
struct light light_get(void) { take(); struct light l = now; give(); return l; }
void light_set(const struct light *l) { take(); now = *l; give(); }
void light_motion(float m, float d, float r) { take(); motion = m; dir = d; roll = r; give(); }
void light_pixels(uint8_t out[LED_COUNT * 3]) { take(); memcpy(out, pixels, sizeof pixels); give(); }
void light_flash(struct rgb c, int times) { take(); flashColour = c; flashUntil = (double)esp_timer_get_time() / 1e6 + 0.5 * times; give(); }

bool light_idle_set(const char *name, bool show)
{
    int i = 0;
    while (i < IDLES && strcmp(idles[i], name)) i++;
    if (i == IDLES) return false;
    take();
    idle = i;
    idleNow = resolve();
    if (show) now.mode = (enum light_mode)idleNow;
    saveIdle = true;
    give();
    return true;
}
const char *light_idle(void) { return idles[idle]; }
const char *light_idle_now(void) { return light_mode_name(idleNow); }
int light_idles(void) { return IDLES; }
const char *light_idle_name(int i) { return idles[i]; }

void light_save(void)
{
    if (!busy) return;
    take();
    bool idleToo = saveIdle, ct = now.ct != savedCt;
    uint16_t value = savedCt = now.ct;
    saveIdle = false;
    give();
    nvs_handle_t h;
    if ((!idleToo && !ct) || nvs_open("lamp", NVS_READWRITE, &h) != ESP_OK) return;
    if (idleToo) nvs_set_str(h, "idle", idles[idle]);
    if (ct) nvs_set_u16(h, "ct", value);
    nvs_commit(h);
    nvs_close(h);
}
