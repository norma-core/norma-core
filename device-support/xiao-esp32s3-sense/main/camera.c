#include "camera.h"
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "config.h"
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nl_disk.h"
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

static const camera_config_t pins = {.pin_pwdn = -1, .pin_reset = -1, .pin_xclk = 10, .pin_sccb_sda = 40, .pin_sccb_scl = 39,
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

// The driver's settings for the OV3660 leave almost no gap between two pictures. When there was none (in bursts, for up to a third of a second), the
// driver glued them together, and threw them away when they no longer fitted. Measured on a lamp in 133 s: 189 missing gaps, with these settings none.
static void gaps(sensor_t *s)
{
    if (s->id.PID != OV3660_PID) return;
    s->set_reg(s, 0x3824, 0xff, 5);                      // sends twice as fast (was 10)
    s->set_reg(s, 0x470a, 0xff, 4);                      // a wider pulse between two pictures (was 0x0001)
    s->set_reg(s, 0x470b, 0xff, 0);
}

// The few that are still joined: only the first one counts.
static size_t first_picture(const uint8_t *b, size_t n)
{
    const uint8_t *e = b + n - 3;
    for (const uint8_t *p = b + 2; p < e && (p = memchr(p, 0xFF, (size_t)(e - p))) != NULL; p++)
        if (p[1] == 0xD8 && p[2] == 0xFF) { info.joined++; return (size_t)(p - b); }
    return n;
}

// As in the real station: the quality stays as it is set, and pictures are left out when the card is too slow. Every second one, before the memory is full.
static bool room(int video, uint64_t index) { return (info.waiting = nl_disk_waiting(store, video)) < 75 || index % 2 == 0; }

// The first format of the list that this camera has. False: none of them
static bool choose(const struct config *c, int rate, int *w, int *h)
{
    static const int sizes[][2] = {{640, 480}, {320, 240}};
    if (!c->format_count) { *w = 640; *h = 480; return true; }
    for (int i = 0; i < c->format_count; i++) {
        const struct config_format *f = &c->formats[i];
        if (f->fps > 0 && fabsf(f->fps - (float)rate) >= 1) continue;
        for (size_t k = 0; k < sizeof sizes / sizeof *sizes; k++)
            if (f->w == 0 || (f->w == sizes[k][0] && f->h == sizes[k][1])) { *w = sizes[k][0]; *h = sizes[k][1]; return true; }
    }
    return false;
}

// Adds up the calls that took so long that somebody sees it: which one makes the video stop?
static void slow(uint32_t *sum, int64_t since) { uint32_t ms = (uint32_t)((esp_timer_get_time() - since) / 1000); if (ms > 90) *sum += ms; }

static void camera_task(void *arg)
{
    const struct st_camera cam = {.manufacturer = "Seeed", .product = "XIAO ESP32-S3 Sense", .serial = serial_, .unique_id = uniqueId};
    int video = (int)(intptr_t)arg;
    uint64_t index = 0, seen = 0, kept = 0, since = clock_mono_ns();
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
        int64_t t0 = esp_timer_get_time();
        camera_fb_t *fb = esp_camera_fb_get();
        slow(&info.wait_get, t0);
        if (!fb) { info.failed++; vTaskDelay(pdMS_TO_TICKS(100)); continue; }
        if ((int64_t)fb->timestamp.tv_sec * 1000000 + fb->timestamp.tv_usec < woken) { esp_camera_fb_return(fb); continue; }            // from before it was off
        if (fb->len > info.last_len * 3 / 2) fb->len = first_picture(fb->buf, fb->len);
        if (photo) {
            photoLen = fb->len <= photoCap ? fb->len : 0;
            memcpy(photo, fb->buf, photoLen);
            photo = NULL;
            xSemaphoreGive(got);
        }
        if (seen++ % ((uint64_t)info.frame_skip + 1) != 0) { esp_camera_fb_return(fb); continue; }
        if (!room(video, kept++)) { esp_camera_fb_return(fb); info.skipped++; continue; }
        struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, index++};
        uint64_t lastState, id;
        bool any = state_last(&lastState);
        size_t n = st_camera_frame(msg, MSG_MAX, &cam, &t, fb->width, fb->height, (uint32_t)info.rate, any ? &lastState : NULL, fb->buf, fb->len);
        info.last_len = fb->len;
        esp_camera_fb_return(fb);
        struct nl_record r = {msg, n};
        t0 = esp_timer_get_time();
        if (n == 0 || !nl_append(store, video, &r, 1, &id)) { info.failed++; continue; }
        slow(&info.wait_store, t0);
        t0 = esp_timer_get_time();
        state_write();
        slow(&info.wait_state, t0);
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

bool camera_start(struct nl_store *s, const char *serial, const struct config *c)
{
    store = s;
    if (!c->video) { ESP_LOGI(TAG, "off in station.yaml"); return false; }
    snprintf(serial_, sizeof serial_, "%s", serial);
    snprintf(uniqueId, sizeof uniqueId, "xiao-%s", serial);
    msg = heap_caps_malloc(MSG_MAX, MALLOC_CAP_SPIRAM);
    wish = xSemaphoreCreateMutex();
    got = xSemaphoreCreateBinary();
    nvs_handle_t h;
    uint8_t on = 1;
    if (nvs_open("station", NVS_READONLY, &h) == ESP_OK) { nvs_get_u8(h, "camera", &on); nvs_close(h); }
    esp_err_t e = msg && wish && got ? esp_camera_init(&pins) : ESP_ERR_NO_MEM;                 // also when it is to be off: is there one?
    if (e != ESP_OK) { ESP_LOGE(TAG, "no camera: %s", esp_err_to_name(e)); return false; }
    ESP_LOGI(TAG, "sensor 0x%04x", esp_camera_sensor_get()->id.PID);
    sensor_t *cam = esp_camera_sensor_get();
    info.rate = cam->id.PID == OV3660_PID ? 27 : 22;     // measured
    if (!choose(c, info.rate, &info.w, &info.h)) {       // the real station leaves such a camera alone, too
        ESP_LOGE(TAG, "none of the formats in station.yaml: this camera has 640x480 and 320x240, %d fps, mjpeg", info.rate);
        esp_camera_deinit();
        return false;
    }
    if (info.w == 320) cam->set_framesize(cam, FRAMESIZE_QVGA);
    cam->set_quality(cam, c->jpeg_quality);
    info.quality = c->jpeg_quality;
    info.frame_skip = (int)c->frame_skip;
    if (c->vp8) ESP_LOGW(TAG, "no vp8 here: the pictures stay jpeg");
    if (c->resize_target && c->resize_target < (unsigned)info.h) ESP_LOGW(TAG, "no resizing here: the pictures stay %dx%d", info.w, info.h);
    ESP_LOGI(TAG, "%dx%d, quality %d, frame-skip %d", info.w, info.h, info.quality, info.frame_skip);
    gaps(cam);
    view.present = view.on = true;
    view.wanted = on;
    char name[48];
    snprintf(name, sizeof name, "usbvideo/%s", uniqueId);
    int q = state_add(name, ST_TYPE_USB_VIDEO);
    return q >= 0 && xTaskCreatePinnedToCore(camera_task, "camera", 6144, (void *)(intptr_t)q, 6, NULL, 0) == pdPASS;
}
