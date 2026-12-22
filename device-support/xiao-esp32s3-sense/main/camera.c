#include "camera.h"
#include <stdio.h>
#include <string.h>
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "st_messages.h"
#include "state.h"

static const char *TAG = "camera";
#define MSG_MAX (128 * 1024)
static struct nl_store *store;
static uint8_t *msg;
static char serial_[13], uniqueId[32];
static struct camera_info info;

struct camera_info camera_info(void) { return info; }

static void camera_task(void *arg)
{
    const struct st_camera cam = {.manufacturer = "Seeed", .product = "XIAO ESP32-S3 Sense", .serial = serial_, .unique_id = uniqueId};
    int video = (int)(intptr_t)arg;
    uint64_t index = 0, since = clock_mono_ns();
    uint32_t count = 0;
    for (;;) {
        camera_fb_t *fb = esp_camera_fb_get();
        if (!fb) { info.failed++; vTaskDelay(pdMS_TO_TICKS(100)); continue; }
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

bool camera_start(struct nl_store *s, const char *serial)
{
    store = s;
    snprintf(serial_, sizeof serial_, "%s", serial);
    snprintf(uniqueId, sizeof uniqueId, "xiao-%s", serial);
    msg = heap_caps_malloc(MSG_MAX, MALLOC_CAP_SPIRAM);
    const camera_config_t c = {.pin_pwdn = -1, .pin_reset = -1, .pin_xclk = 10, .pin_sccb_sda = 40, .pin_sccb_scl = 39,
                               .pin_d7 = 48, .pin_d6 = 11, .pin_d5 = 12, .pin_d4 = 14, .pin_d3 = 16, .pin_d2 = 18, .pin_d1 = 17, .pin_d0 = 15,
                               .pin_vsync = 38, .pin_href = 47, .pin_pclk = 13, .xclk_freq_hz = 20000000, .ledc_timer = LEDC_TIMER_0,
                               .ledc_channel = LEDC_CHANNEL_0, .pixel_format = PIXFORMAT_JPEG, .frame_size = FRAMESIZE_SVGA, .jpeg_quality = 12,
                               .fb_count = 3, .fb_location = CAMERA_FB_IN_PSRAM, .grab_mode = CAMERA_GRAB_LATEST};
    esp_err_t e = msg ? esp_camera_init(&c) : ESP_ERR_NO_MEM;
    if (e != ESP_OK) { ESP_LOGE(TAG, "no camera: %s", esp_err_to_name(e)); return false; }
    ESP_LOGI(TAG, "sensor 0x%04x", esp_camera_sensor_get()->id.PID);
    char name[48];
    snprintf(name, sizeof name, "usbvideo/%s", uniqueId);
    int q = state_add(name, ST_TYPE_USB_VIDEO);
    return q >= 0 && xTaskCreatePinnedToCore(camera_task, "camera", 6144, (void *)(intptr_t)q, 6, NULL, 0) == pdPASS;
}
