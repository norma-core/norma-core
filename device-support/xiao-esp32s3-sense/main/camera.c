#include "camera.h"
#include <stdio.h>
#include <string.h>
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "st_messages.h"
#include "state.h"
#include "sysinfo.h"

static const char *TAG = "camera";
#define MSG_MAX (128 * 1024)
static struct nl_store *store;
static uint8_t *msg;
static char serial_[13], uniqueId[32];
static struct camera_info info;

struct camera_info camera_info(void) { return info; }

static const camera_config_t config = {.pin_pwdn = -1, .pin_reset = -1, .pin_xclk = 10, .pin_sccb_sda = 40, .pin_sccb_scl = 39,
                               .pin_d7 = 48, .pin_d6 = 11, .pin_d5 = 12, .pin_d4 = 14, .pin_d3 = 16, .pin_d2 = 18, .pin_d1 = 17, .pin_d0 = 15,
                               .pin_vsync = 38, .pin_href = 47, .pin_pclk = 13, .xclk_freq_hz = 20000000, .ledc_timer = LEDC_TIMER_0,
                               .ledc_channel = LEDC_CHANNEL_0, .pixel_format = PIXFORMAT_JPEG, .frame_size = FRAMESIZE_VGA, .jpeg_quality = 12,
                               .fb_count = 3, .fb_location = CAMERA_FB_IN_PSRAM, .grab_mode = CAMERA_GRAB_LATEST};
#define HOT 95                           // degrees C: the camera stops, and starts again at COOL
#define COOL 85
static struct camera_view view = {.wanted = true};
static volatile bool settings, save;
static SemaphoreHandle_t wish, got;      // a photo: wish guards it, got says that it is there
static uint8_t *volatile photo;
static size_t photoCap, photoLen;

static void apply(void)
{
    sensor_t *s = esp_camera_sensor_get();
    settings = false;
    if (!s) return;
    s->set_hmirror(s, view.hflip);
    s->set_vflip(s, view.vflip);
    s->set_ae_level(s, view.ae);
}

// Off is the sensor's own standby. The driver stays: its picture buffers would not fit again into the used memory.
static bool standby(bool off)
{
    sensor_t *s = esp_camera_sensor_get();
    if (!s) return false;
    if (s->id.PID == OV2640_PID) return s->set_reg(s, 0x109, 0x10, off ? 0x10 : 0) >= 0;          // COM2
    if (s->id.PID == OV3660_PID || s->id.PID == OV5640_PID) return s->set_reg(s, 0x3008, 0xff, off ? 0x42 : 0x02) >= 0;
    return false;
}

static void camera_task(void *arg)
{
    const struct st_camera cam = {.manufacturer = "Seeed", .product = "XIAO ESP32-S3 Sense", .serial = serial_, .unique_id = uniqueId};
    int video = (int)(intptr_t)arg;
    uint64_t index = 0, since = clock_mono_ns();
    uint32_t count = 0;
    int64_t woken = 0;
    for (;;) {
        float c = sysinfo_temp();
        if (c >= HOT && !view.hot) { view.hot = true; ESP_LOGW(TAG, "%.0f C: off until it is cooler", c); }
        if (c > 0 && c < COOL) view.hot = false;
        bool want = view.wanted && !view.hot;
        if (view.on && !want) {
            bool ok = standby(true);
            view.on = false;
            info.fps = 0;
            ESP_LOGI(TAG, "%s", ok ? "off" : "off, but this sensor has no standby");
        }
        if (!view.on && want) {
            standby(false);
            view.on = true;
            woken = esp_timer_get_time();
            ESP_LOGI(TAG, "on");
            since = clock_mono_ns();
            count = 0;
        }
        if (!view.on) { vTaskDelay(pdMS_TO_TICKS(50)); continue; }
        if (settings) apply();
        camera_fb_t *fb = esp_camera_fb_get();
        if (!fb) { info.failed++; vTaskDelay(pdMS_TO_TICKS(100)); continue; }
        if ((int64_t)fb->timestamp.tv_sec * 1000000 + fb->timestamp.tv_usec < woken) { esp_camera_fb_return(fb); continue; }            // from before it was off
        if (photo) {
            photoLen = fb->len <= photoCap ? fb->len : 0;
            memcpy(photo, fb->buf, photoLen);
            photo = NULL;
            xSemaphoreGive(got);
        }
        struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, index++};
        uint64_t lastState, id;
        bool any = state_last(&lastState);
        size_t n = st_camera_frame(msg, MSG_MAX, &cam, &t, fb->width, fb->height, 22, any ? &lastState : NULL, fb->buf, fb->len);
        info.last_len = fb->len;
        esp_camera_fb_return(fb);
        struct nl_record r = {msg, n};
        if (n == 0 || !nl_append(store, video, &r, 1, &id)) { info.failed++; continue; }
        state_write();
        info.frames++;
        if (++count == 50) {
            uint64_t now = clock_mono_ns();
            info.fps = 50e9f / (float)(now - since);
            since = now;
            count = 0;
        }
    }
}

struct camera_view camera_view(void) { return view; }
bool camera_present(void) { return view.present; }
void camera_set(bool on, bool hflip, bool vflip, int ae)
{
    if (!view.present) return;
    save |= on != view.wanted;
    view.hflip = hflip; view.vflip = vflip; view.ae = ae;
    settings = true;
    view.wanted = on;
    for (int i = 0; i < 60 && view.on != (on && !view.hot); i++) vTaskDelay(pdMS_TO_TICKS(50));
}
void camera_save(void)
{
    nvs_handle_t h;
    if (!save || nvs_open("station", NVS_READWRITE, &h) != ESP_OK) return;
    save = false;
    nvs_set_u8(h, "camera", view.wanted);
    nvs_commit(h);
    nvs_close(h);
}
size_t camera_photo(uint8_t *out, size_t cap)
{
    if (!view.on) return 0;
    xSemaphoreTake(wish, portMAX_DELAY);
    xSemaphoreTake(got, 0);                              // one that came too late
    photoCap = cap;
    photo = out;
    size_t n = xSemaphoreTake(got, pdMS_TO_TICKS(3000)) ? photoLen : 0;
    photo = NULL;
    xSemaphoreGive(wish);
    return n;
}

bool camera_start(struct nl_store *s, const char *serial)
{
    store = s;
    snprintf(serial_, sizeof serial_, "%s", serial);
    snprintf(uniqueId, sizeof uniqueId, "xiao-%s", serial);
    msg = heap_caps_malloc(MSG_MAX, MALLOC_CAP_SPIRAM);
    wish = xSemaphoreCreateMutex();
    got = xSemaphoreCreateBinary();
    nvs_handle_t h;
    uint8_t on = 1;
    if (nvs_open("station", NVS_READONLY, &h) == ESP_OK) { nvs_get_u8(h, "camera", &on); nvs_close(h); }
    esp_err_t e = msg && wish && got ? esp_camera_init(&config) : ESP_ERR_NO_MEM;                 // also when it is to be off: is there one?
    if (e != ESP_OK) { ESP_LOGE(TAG, "no camera: %s", esp_err_to_name(e)); return false; }
    ESP_LOGI(TAG, "sensor 0x%04x", esp_camera_sensor_get()->id.PID);
    view.present = view.on = true;
    view.wanted = on;
    char name[48];
    snprintf(name, sizeof name, "usbvideo/%s", uniqueId);
    int q = state_add(name, ST_TYPE_USB_VIDEO);
    return q >= 0 && xTaskCreatePinnedToCore(camera_task, "camera", 6144, (void *)(intptr_t)q, 6, NULL, 0) == pdPASS;
}
