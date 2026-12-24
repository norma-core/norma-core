#include "cloud.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include "cloud_core.h"
#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

static const char *TAG = "cloud";
#define FILE_ "/sd/cloud.bin"            // SECRET, like the key and the mesh peers next to it
#define STACK 32768                      // a signature needs 22 kB
#define TEXT 512

static struct cloud *cloud;
static TaskHandle_t task;
static SemaphoreHandle_t lock;           // for everything below; held only to copy
static char shown[TEXT] = "{\"error\":\"The station has no card, or its mesh has not started yet.\"}";
static struct { bool on; uint8_t id[CLOUD_ID]; uint32_t number; } viewer;
static struct { enum { EMPTY, ASKED, DONE } state; uint32_t who; int status; size_t n; char body[4097], answer[TEXT]; } *job;

static void lock_(void) { xSemaphoreTake(lock, portMAX_DELAY); }
static void unlock_(void) { xSemaphoreGive(lock); }

// ---- the port

static int post(const char *bearer, const uint8_t *body, size_t n, uint8_t *reply, size_t cap, size_t *got)
{
    int64_t from = esp_timer_get_time();
    const esp_http_client_config_t cfg = {.url = CLOUD_ORIGIN "/exec", .method = HTTP_METHOD_POST, .timeout_ms = 10000, .crt_bundle_attach = esp_crt_bundle_attach,
                                          .disable_auto_redirect = true, .buffer_size = 1024, .buffer_size_tx = 512};
    esp_http_client_handle_t h = esp_http_client_init(&cfg);
    int status = 0;
    *got = 0;
    if (!h) return 0;
    char auth[8 + CLOUD_TOKEN * 4 / 3 + 4];
    esp_http_client_set_header(h, "Content-Type", "application/protobuf");
    if (bearer) {
        snprintf(auth, sizeof auth, "Bearer %s", bearer);
        esp_http_client_set_header(h, "Authorization", auth);
        memset(auth, 0, sizeof auth);
    }
    esp_err_t e = esp_http_client_open(h, (int)n);
    if (e == ESP_OK && esp_http_client_write(h, (const char *)body, (int)n) == (int)n && esp_http_client_fetch_headers(h) >= 0) {
        int r = 0;
        while (*got < cap && (r = esp_http_client_read(h, (char *)reply + *got, (int)(cap - *got))) > 0) *got += (size_t)r;
        status = r < 0 ? 0 : esp_http_client_get_status_code(h);
        if (*got == cap) *got = 0;                       // too long
    }
    esp_http_client_cleanup(h);
    ESP_LOGI(TAG, "%u B sent, status %d, %u B back, %u ms%s%s", (unsigned)n, status, (unsigned)*got, (unsigned)((esp_timer_get_time() - from) / 1000), e ? ", " : "", e ? esp_err_to_name(e) : "");
    return status;
}

static bool save(const void *d, size_t n)
{
    if (n == 0) return unlink(FILE_) == 0 || errno == ENOENT;
    FILE *f = fopen(FILE_ ".new", "wb");
    bool ok = f && fwrite(d, 1, n, f) == n && fflush(f) == 0 && fsync(fileno(f)) == 0;
    if (f) ok = fclose(f) == 0 && ok;
    if (!ok) { unlink(FILE_ ".new"); return false; }
    unlink(FILE_);                                       // FAT does not rename over a file; `load` looks at the new one too
    return rename(FILE_ ".new", FILE_) == 0;
}
static size_t load(void *d, size_t cap)
{
    FILE *f = fopen(FILE_, "rb");
    if (!f && rename(FILE_ ".new", FILE_) == 0) f = fopen(FILE_, "rb");                      // the power went between the two steps of `save`
    size_t n = f ? fread(d, 1, cap, f) : 0;
    if (f) fclose(f);
    return n;
}
static void random_(uint8_t *d, size_t n) { esp_fill_random(d, n); }
static void pause_(uint32_t ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }

// ----

static void show(void)
{
    char t[TEXT];
    cloud_status(cloud, t, sizeof t);
    lock_();
    memcpy(shown, t, sizeof t);
    if (viewer.on != cloud->has_viewer || (viewer.on && memcmp(viewer.id, cloud->viewer, CLOUD_ID) != 0)) {
        viewer.on = cloud->has_viewer;
        memcpy(viewer.id, cloud->viewer, CLOUD_ID);
        viewer.number++;
    }
    unlock_();
}

bool cloud_is_viewer(const uint8_t id[48])
{
    if (!task) return false;
    lock_();
    bool is = viewer.on && memcmp(viewer.id, id, CLOUD_ID) == 0;
    unlock_();
    return is;
}
uint32_t cloud_link(void)
{
    if (!task) return 0;
    lock_();
    uint32_t n = viewer.number;
    unlock_();
    return n;
}

static void cloud_task(void *a)
{
    static char body[4097] EXT_RAM_BSS_ATTR;
    char answer[TEXT];
    struct cloud_port port = *(struct cloud_port *)a;
    free(a);
    cloud_init(cloud, &port);
    show();
    for (;;) {
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(1000));
        const enum cloud_state was = cloud->s.state;
        const enum cloud_registration reg = cloud->registration;
        lock_();
        bool asked = job->state == ASKED;
        uint32_t who = job->who;
        size_t n = job->n;
        if (asked) memcpy(body, job->body, n);
        unlock_();
        if (asked) {
            int status = cloud_command(cloud, body, n, answer, sizeof answer);
            show();
            lock_();
            if (job->who == who) { job->status = status; memcpy(job->answer, answer, sizeof answer); job->state = DONE; }
            unlock_();
        }
        cloud_step(cloud, (uint64_t)esp_timer_get_time() / 1000);
        show();
        if (cloud->problem) { ESP_LOGW(TAG, "%s", cloud->problem); cloud->problem = NULL; }
        if (was != cloud->s.state || reg != cloud->registration) ESP_LOGI(TAG, "%s", cloud_text());
    }
}

static size_t get(char *out, size_t cap)
{
    if (!lock) return (size_t)snprintf(out, cap, "%s", shown);
    lock_();
    size_t n = (size_t)snprintf(out, cap, "%s", shown);
    unlock_();
    return n;
}
static bool ask(uint32_t who, const char *body, size_t n)
{
    if (!task || n >= sizeof job->body) return false;
    lock_();
    bool ok = job->state != ASKED;
    if (ok) { memcpy(job->body, body, n); job->n = n; job->who = who; job->state = ASKED; }
    unlock_();
    if (ok) xTaskNotifyGive(task);
    return ok;
}
static size_t done(uint32_t who, int *status, char *out, size_t cap)
{
    size_t n = 0;
    lock_();
    if (job->state == DONE && job->who == who) { n = (size_t)snprintf(out, cap, "%s", job->answer); *status = job->status; job->state = EMPTY; }
    unlock_();
    return n;
}
const struct nl_api cloud_api = {"api/cloud-setup", get, ask, done};

bool cloud_start(const uint8_t *id, const uint8_t *pk, const uint8_t *ek, bool (*sign)(const uint8_t *, size_t, uint8_t *))
{
    struct cloud_port *p = malloc(sizeof *p);
    cloud = heap_caps_calloc(1, sizeof *cloud, MALLOC_CAP_SPIRAM);
    job = heap_caps_calloc(1, sizeof *job, MALLOC_CAP_SPIRAM);
    if (!p || !cloud || !job || !(lock = xSemaphoreCreateMutex())) return false;
    *p = (struct cloud_port){.origin = CLOUD_ORIGIN, .id = id, .pk = pk, .ek = ek, .post = post, .save = save, .load = load, .random = random_, .sign = sign, .pause = pause_};
    return xTaskCreatePinnedToCoreWithCaps(cloud_task, "cloud", STACK, p, 2, &task, 0, MALLOC_CAP_SPIRAM) == pdPASS;
}

const char *cloud_text(void)
{
    static const char *const r[] = {"registering", "registered", "will try again", "stopped"};
    if (!cloud) return "cloud off";
    return cloud->s.state == CLOUD_READY ? "not linked to the cloud" : cloud->s.state == CLOUD_PAIRING ? "waits for its cloud code to be approved" : r[cloud->registration];
}
