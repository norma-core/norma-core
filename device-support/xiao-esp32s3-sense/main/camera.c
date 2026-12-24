#include "camera.h"
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "config.h"
#include "esp_attr.h"
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "mbedtls/md5.h"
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

// ---- what it is to do: station.yaml says it at the start, then commands (usbvideo.Command, as in the real station) and REST. Only REST's on and off is kept over a restart.

enum mode { AUTO, MANUAL, OFF };
#define NOT_THERE (-1)
static struct st_format offered[2] = {{0, 640, 480, 0}, {1, 320, 240, 0}};
static struct st_camera cam = {.manufacturer = "Seeed", .product = "XIAO ESP32-S3 Sense", .serial = serial_, .unique_id = uniqueId};
static const struct config *conf;
static SemaphoreHandle_t busy;           // for all below, and for one record at a time
static struct { enum mode mode; int format; uint32_t skip, revision; } ask;      // format: which of `offered` for MANUAL, or NOT_THERE
static EXT_RAM_BSS_ATTR uint8_t pending[1400], fresh[1400], record[2048];
static size_t pendingLen;                // the command that waits for its first picture, as in usbvideo/tx. 0: none
static int video = -1, events = -1, taken = -1;
static bool savedOn = true;

static void take(void) { xSemaphoreTake(busy, portMAX_DELAY); }
static void give(void) { xSemaphoreGive(busy); }

// The first format of the list in station.yaml that this camera has
static int choose(const struct config *c)
{
    if (!c->format_count) return 0;
    for (int i = 0; i < c->format_count; i++) {
        const struct config_format *f = &c->formats[i];
        if (f->fps > 0 && fabsf(f->fps - offered[0].fps) >= 1) continue;
        for (int k = 0; k < 2; k++) if (f->w == 0 || (f->w == (int)offered[k].width && f->h == (int)offered[k].height)) return k;
    }
    return NOT_THERE;
}

// ---- events, queue usbvideo/rx. With `busy` held

static bool put_event(int queue, const struct st_event *e)
{
    const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
    uint64_t last;
    struct st_event x = *e;
    if (state_last(&last)) x.last_state = &last;
    if (state_append(queue, record, st_camera_event(record, sizeof record, &t, &x))) return true;
    ESP_LOGE(TAG, "event %d was not saved", e->type);
    return false;
}
// Clients read the newest 256 events. So what the camera is doing now is told again after 64 others.
static void event(struct st_event e)
{
    static uint32_t since;
    static enum st_camera_event now;
    static struct st_format in;
    if (e.cam && !e.queue) e.queue = store->queues[video].name;
    put_event(events, &e);
    since++;
    if (e.type == ST_CAM_CONNECTED || e.type == ST_CAM_START || e.type == ST_CAM_DISABLED) since = 0;
    if (since == 0 || e.type == ST_CAM_END) now = e.type;
    if (e.type == ST_CAM_START) in = e.formats[0];
    if (since < 64 || !now) return;
    const char *q = store->queues[video].name;
    if (now != ST_CAM_DISABLED) put_event(events, &(struct st_event){.type = ST_CAM_CONNECTED, .cam = &cam, .queue = q, .formats = offered, .count = 2});
    since = 0;
    if (now == ST_CAM_DISABLED) put_event(events, &(struct st_event){.type = now, .cam = &cam, .queue = q, .formats = offered, .count = 2});
    if (now == ST_CAM_START) put_event(events, &(struct st_event){.type = now, .cam = &cam, .queue = q, .formats = &in, .count = 1});
    if (now == ST_CAM_END) { put_event(events, &(struct st_event){.type = now, .cam = &cam, .queue = q}); since = 1; }
}
static void answer(enum st_camera_event type, const struct st_format *f, size_t n, const char *error)
{
    if (pendingLen) event((struct st_event){.type = type, .cam = &cam, .formats = f, .count = n, .error = error, .command = pending, .command_len = pendingLen});
    pendingLen = 0;
}
// Both queues get the start and the end of a recording; the video queue also says that the camera is there, and that it is not any more
static void recording(bool on, const struct st_format *f, const char *error)
{
    struct st_event e = {.type = on ? ST_CAM_START : ST_CAM_END, .cam = &cam, .formats = f, .count = 1, .error = error}, there = {.type = on ? ST_CAM_CONNECTED : ST_CAM_DISCONNECTED, .cam = &cam};
    if (on) state_show(video, true);
    if (on) put_event(video, &there);
    put_event(video, &e);
    event(e);
    if (!on) put_event(video, &there);
    if (!on) state_show(video, false);
}

// With `busy` held. The camera's task sees the new revision.
static void set(enum mode mode, int format, uint32_t skip)
{
    ask.mode = mode;
    ask.format = format;
    ask.skip = skip;
    ask.revision++;
    view.wanted = mode != OFF;
}

void camera_command(const uint8_t *id, size_t id_len, const uint8_t *body, size_t len)
{
    struct st_ask a;
    char why[140] = "";
    if (events < 0) return;                              // off in station.yaml: nobody listens
    if (!st_camera_ask(body, len, &a)) { ESP_LOGW(TAG, "a command that cannot be read"); return; }
    const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
    size_t n = st_camera_taken(fresh, sizeof fresh, &t, id, id_len, a.target, body, len);
    if (!n) { ESP_LOGW(TAG, "a command that is too long"); return; }
    if (!state_append(taken, fresh, n)) ESP_LOGE(TAG, "a command was not saved");
    char *name = a.target + strspn(a.target, " \t\r\n");
    for (size_t k = strlen(name); k && strchr(" \t\r\n", name[k - 1]);) name[--k] = 0;
    if (!*name) strcpy(why, "empty target_camera_unique_id");
    else if (!a.set_format) strcpy(why, "missing set_format");
    else if (a.mode == 1 && !a.format) strcpy(why, "missing format for manual mode");
    else if (a.mode == 1 && a.fourcc != ST_MJPG) snprintf(why, sizeof why, "unsupported fourcc 0x%08x", (unsigned)a.fourcc);
    else if (!view.present || strcmp(name, uniqueId)) snprintf(why, sizeof why, "camera %s is not connected", name);
    take();
    if (*why) {
        event((struct st_event){.type = ST_CAM_REJECTED, .error = why, .command = fresh, .command_len = n});
        give();
        ESP_LOGW(TAG, "command refused: %s", why);
        return;
    }
    if (pendingLen) event((struct st_event){.type = ST_CAM_FAILED, .error = "superseded by a newer command", .command = pending, .command_len = pendingLen});
    memcpy(pending, fresh, n);
    pendingLen = n;
    int format = NOT_THERE;
    for (int k = 0; k < 2; k++) if (a.index == offered[k].index && a.width == offered[k].width && a.height == offered[k].height && fabsf(a.fps - offered[k].fps) <= 0.05f && !a.guid && !a.frame_index) format = k;
    if (a.mode == 1) set(MANUAL, format, a.frame_skip); else set(a.mode == 2 ? OFF : AUTO, 0, 0);
    give();
    if (a.mode == 1 && a.resize_target && a.resize_target < a.height) ESP_LOGW(TAG, "no resizing here");
    ESP_LOGI(TAG, "command: %s", a.mode == 1 ? "a format" : a.mode == 2 ? "off" : "automatic");
}

// Adds up the calls that took so long that somebody sees it: which one makes the video stop?
static void slow(uint32_t *sum, int64_t since) { uint32_t ms = (uint32_t)((esp_timer_get_time() - since) / 1000); if (ms > 90) *sum += ms; }

static bool same_size(const uint8_t *j, size_t n, const struct st_format *f)
{
    for (size_t i = 2; i + 9 < n && j[i] == 0xFF; i += 2 + ((size_t)j[i + 2] << 8 | j[i + 3]))
        if (j[i + 1] == 0xC0) return (uint32_t)(j[i + 5] << 8 | j[i + 6]) == f->height && (uint32_t)(j[i + 7] << 8 | j[i + 8]) == f->width;
    return false;
}

static void wake(const struct st_format *f)
{
    sensor_t *s = esp_camera_sensor_get();
    standby(false);
    framesize_t size = f->width == 320 ? FRAMESIZE_QVGA : FRAMESIZE_VGA;
    if (s->status.framesize == size) return;
    s->set_framesize(s, size);
    s->set_quality(s, info.quality);
    gaps(s);
    settings = true;                                     // the mirror bits are set anew, too
}

static void camera_task(void *arg)
{
    uint64_t index = 0, seen = 0, kept = 0, since = 0;
    uint32_t count = 0, revision = ask.revision - 1, skip = 0;
    int64_t woken = 0;
    int target = NOT_THERE;                              // the format it is to record in
    const struct st_format *in = NULL;                   // the one it records in now
    bool asleep = false, first = false;                  // first: the next picture answers a command
    take();
    event((struct st_event){.type = ST_CAM_CONNECTED, .cam = &cam, .formats = offered, .count = 2});
    give();
    for (;;) {
        float c = sysinfo_temp();
        if (c >= HOT && !view.hot) { view.hot = true; ESP_LOGW(TAG, "%.0f C: off until it is cooler", c); }
        if (c > 0 && c < COOL) view.hot = false;
        bool new = ask.revision != revision;
        if (in && (new || view.hot)) {
            standby(true);
            asleep = true;
            view.on = false;
            info.fps = 0;
            take();
            recording(false, in, view.hot && !new ? "the chip is too hot: off until it is cooler" : NULL);
            give();
            ESP_LOGI(TAG, "off");
            in = NULL;
        }
        if (new) {
            take();
            revision = ask.revision;
            target = ask.mode == OFF ? NOT_THERE : ask.mode == AUTO ? choose(conf) : ask.format;
            skip = ask.mode == AUTO ? conf->frame_skip : ask.skip;
            if (ask.mode == OFF) {
                event((struct st_event){.type = ST_CAM_DISABLED, .cam = &cam, .formats = offered, .count = 2});
                answer(ST_CAM_SUCCESS, NULL, 0, NULL);
            } else if (target == NOT_THERE) {
                const char *why = ask.mode == AUTO ? "none of the configured formats are available for this camera" : "requested format is not available for this camera";
                answer(ST_CAM_REJECTED, offered, 2, why);
                ESP_LOGE(TAG, "%s: it has 640x480 and 320x240, %d fps, mjpeg", why, info.rate);
            }
            give();
        }
        if (view.hot && pendingLen) { take(); answer(ST_CAM_FAILED, NULL, 0, "the chip is too hot: the camera is off until it is cooler"); give(); }
        if (!in && target != NOT_THERE && !view.hot) {
            wake(&offered[target]);
            asleep = false;
            woken = esp_timer_get_time();
            in = &offered[target];
            info.w = (int)in->width;
            info.h = (int)in->height;
            info.frame_skip = (int)skip;
            info.last_len = 0;
            seen = kept = 0;
            first = true;
            since = clock_mono_ns();
            count = 0;
            take();
            recording(true, in, NULL);
            give();
            view.on = true;
            ESP_LOGI(TAG, "%dx%d, quality %d, frame-skip %d", info.w, info.h, info.quality, info.frame_skip);
        }
        if (!in) {
            if (!asleep) { standby(true); asleep = true; }
            vTaskDelay(pdMS_TO_TICKS(50));
            continue;
        }
        if (settings) apply();
        int64_t t0 = esp_timer_get_time();
        camera_fb_t *fb = esp_camera_fb_get();
        slow(&info.wait_get, t0);
        if (!fb) { info.failed++; vTaskDelay(pdMS_TO_TICKS(100)); continue; }
        if ((int64_t)fb->timestamp.tv_sec * 1000000 + fb->timestamp.tv_usec < woken) { esp_camera_fb_return(fb); continue; }            // from before it was off
        if (first && !same_size(fb->buf, fb->len, in)) {  // begun before the sensor changed its size
            esp_camera_fb_return(fb);
            if (esp_timer_get_time() - woken < 5000000 || !pendingLen) continue;
            take();
            answer(ST_CAM_FAILED, NULL, 0, "capture ended without producing any frames");
            give();
            continue;
        }
        if (info.last_len && fb->len > info.last_len * 3 / 2) fb->len = first_picture(fb->buf, fb->len);
        if (photo) {
            photoLen = fb->len <= photoCap ? fb->len : 0;
            memcpy(photo, fb->buf, photoLen);
            photo = NULL;
            xSemaphoreGive(got);
        }
        if (seen++ % ((uint64_t)skip + 1) != 0) { esp_camera_fb_return(fb); continue; }
        if (!room(video, kept++)) { esp_camera_fb_return(fb); info.skipped++; continue; }
        struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, index++};
        uint64_t lastState, id;
        bool any = state_last(&lastState);
        size_t n = st_camera_frame(msg, MSG_MAX, &cam, &t, in, any ? &lastState : NULL, fb->buf, fb->len);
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
        if (first) {
            first = false;
            take();
            if (ask.revision == revision) answer(ST_CAM_SUCCESS, in, 1, NULL);
            give();
        }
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
    take();
    if (on != view.wanted) {
        if (pendingLen) event((struct st_event){.type = ST_CAM_FAILED, .error = "superseded by a newer command", .command = pending, .command_len = pendingLen});
        pendingLen = 0;
        set(on ? AUTO : OFF, 0, 0);
    }
    save |= on != savedOn;
    give();
    view.hflip = hflip; view.vflip = vflip; view.ae = ae;
    settings = true;
    for (int i = 0; i < 60 && view.on != (on && !view.hot); i++) vTaskDelay(pdMS_TO_TICKS(50));
}
void camera_save(void)
{
    nvs_handle_t h;
    if (!save || nvs_open("station", NVS_READWRITE, &h) != ESP_OK) return;
    save = false;
    savedOn = view.wanted;
    nvs_set_u8(h, "camera", savedOn);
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
    conf = c;
    char name[48] = "usbvideo/", old[140], new[140];     // as in the real station: Cockpit knows a USB camera's queue by the 32 hex digits
    uint8_t md[16];
    mbedtls_md5((const uint8_t *)uniqueId, strlen(uniqueId), md);
    for (int i = 0; i < 16; i++) sprintf(name + 9 + 2 * i, "%02x", md[i]);
    snprintf(old, sizeof old, "/sd/normfs/%s/usbvideo/%s", store->instance_hex, uniqueId);         // its name in the first versions of this firmware
    snprintf(new, sizeof new, "/sd/normfs/%s/%s", store->instance_hex, name);
    if (rename(old, new) == 0) ESP_LOGI(TAG, "the recordings have moved to %s", name);
    busy = xSemaphoreCreateMutex();
    if (!busy || (video = state_add(name, ST_TYPE_USB_VIDEO)) < 0 || (taken = state_add("usbvideo/tx", 24)) < 0) return false;
    state_show(video, false);
    events = state_add("usbvideo/rx", 25);               // from here on commands are answered, also without a camera
    msg = heap_caps_malloc(MSG_MAX, MALLOC_CAP_SPIRAM);
    wish = xSemaphoreCreateMutex();
    got = xSemaphoreCreateBinary();
    nvs_handle_t h;
    uint8_t on = 1;
    if (nvs_open("station", NVS_READONLY, &h) == ESP_OK) { nvs_get_u8(h, "camera", &on); nvs_close(h); }
    esp_err_t e = msg && wish && got ? esp_camera_init(&pins) : ESP_ERR_NO_MEM;                 // also when it is to be off: is there one?
    if (e != ESP_OK) { ESP_LOGE(TAG, "no camera: %s", esp_err_to_name(e)); return false; }
    ESP_LOGI(TAG, "sensor 0x%04x", esp_camera_sensor_get()->id.PID);
    sensor_t *sensor = esp_camera_sensor_get();
    info.rate = sensor->id.PID == OV3660_PID ? 27 : 22;  // measured
    offered[0].fps = offered[1].fps = (float)info.rate;
    sensor->set_quality(sensor, c->jpeg_quality);
    info.quality = c->jpeg_quality;
    if (c->vp8) ESP_LOGW(TAG, "no vp8 here: the pictures stay jpeg");
    if (c->resize_target && c->resize_target < offered[0].height) ESP_LOGW(TAG, "no resizing here: the pictures keep their size");
    gaps(sensor);
    savedOn = on;
    set(on ? AUTO : OFF, 0, 0);
    view.present = true;
    return xTaskCreatePinnedToCore(camera_task, "camera", 6144, NULL, 6, NULL, 0) == pdPASS;
}
