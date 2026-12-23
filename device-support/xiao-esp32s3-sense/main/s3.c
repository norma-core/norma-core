#include "s3.h"
#include <string.h>
#include "camera.h"
#include "config.h"
#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs.h"
#include "nl_disk.h"

static const char *TAG = "s3";
#define PIECE 16384                      // each piece waits for its turn at the card
struct saved { uint32_t version; bool on; struct nl_s3_config cfg; };

static struct nl_store *store;
static SemaphoreHandle_t lock;           // for the three below
static struct saved *now;
static struct s3_view *view;
static bool changed;
static const struct config_s3 *file;                     // station.yaml has the settings
static const char *fileProblem;
static TaskHandle_t task;

static void take(void) { xSemaphoreTake(lock, portMAX_DELAY); }
static void give(void) { xSemaphoreGive(lock); }

#ifdef S3_CA
extern const char s3_ca[] asm("_binary_s3_ca_pem_start");
#define TRUST .cert_pem = s3_ca, .skip_cert_common_name_check = true
#else
#define TRUST .crt_bundle_attach = esp_crt_bundle_attach
#endif

// ---- HTTPS. The connection stays open between files: a new one costs 1.5 s of computing

static esp_http_client_handle_t http;
static uint8_t *piece;

static void hang_up(void) { if (http) esp_http_client_cleanup(http); http = NULL; }

static int once(const char *method, const char *url, const char *host, uint32_t len, struct nl_s3_body body, uint64_t *size)
{
    if (!http) {
        const esp_http_client_config_t cfg = {.url = url, .timeout_ms = 20000, TRUST, .disable_auto_redirect = true,
                                              .buffer_size = 1024, .buffer_size_tx = 1536, .keep_alive_enable = true};
        http = esp_http_client_init(&cfg);
        if (!http) return 0;
    } else if (esp_http_client_set_url(http, url) != ESP_OK) return 0;
    esp_http_client_set_method(http, !strcmp(method, "PUT") ? HTTP_METHOD_PUT : HTTP_METHOD_HEAD);
    esp_http_client_set_header(http, "Host", host);      // as it was signed
    if (esp_http_client_open(http, (int)len) != ESP_OK) return 0;
    for (uint32_t at = 0; at < len;) {
        uint32_t n = len - at < PIECE ? len - at : PIECE;
        for (int i = 0; i < 100 && camera_info().waiting > 40; i++) vTaskDelay(pdMS_TO_TICKS(50));       // the recording goes first
        if (!body.read(body.arg, at, piece, n)) return -1;
        if (esp_http_client_write(http, (const char *)piece, (int)n) != (int)n) break;   // a refusal may be there to read
        at += n;
    }
    int64_t got = esp_http_client_fetch_headers(http);
    int status = got < 0 ? 0 : esp_http_client_get_status_code(http);
    if (status > 0 && got > 0) *size = (uint64_t)got;
    if (status > 0 && strcmp(method, "HEAD") != 0) {     // the text of the answer, or the next one would be read wrongly. (esp_http_client_flush_response never ends after a HEAD)
        for (int i = 0; i < 16 && !esp_http_client_is_complete_data_received(http); i++) if (esp_http_client_read(http, (char *)piece, PIECE) <= 0) break;
        if (!esp_http_client_is_complete_data_received(http)) hang_up();
    }
    return status > 0 ? status : 0;
}
static int request(void *a, const char *method, const char *url, const char *host, uint32_t len, struct nl_s3_body body, uint64_t *size)
{
    bool old = http != NULL;
    int r = once(method, url, host, len, body, size);
    if (r <= 0 || (r >= 400 && r != 404)) hang_up();     // 404: "not there yet", asked before every old file
    if (r == 0 && old) {                                 // the storage closes a quiet connection after a while
        r = once(method, url, host, len, body, size);
        if (r <= 0) hang_up();
    }
    return r;
}
static uint64_t wall_s(void) { return clock_wall_ns() / 1000000000u; }

// ----

static void s3_task(void *a)
{
    struct nl_s3 *u = heap_caps_calloc(1, sizeof *u, MALLOC_CAP_SPIRAM);
    piece = heap_caps_malloc(PIECE, MALLOC_CAP_SPIRAM);
    const struct nl_s3_port port = {.request = request, .wall_s = wall_s};
    char told[sizeof u->problem] = "";
    bool on = false;
    if (!u || !piece) { ESP_LOGE(TAG, "not enough memory"); vTaskSuspend(NULL); }
    for (;;) {
        take();
        bool new = changed;
        changed = false;
        if (new) { on = now->on; nl_s3_init(u, &now->cfg, &port, store); }
        give();
        if (new) { hang_up(); if (!on) nl_disk_uploads(store, false); told[0] = 0; ESP_LOGI(TAG, "%s", on ? "on" : "off"); }
        uint32_t wait = on ? nl_s3_step(u, store) : 3600000;
        take();
        if (!changed) {
            view->files = u->files; view->already = u->already; view->errors = u->errors; view->bytes = u->bytes;
            memcpy(view->problem, u->problem, sizeof view->problem);
            view->stack = uxTaskGetStackHighWaterMark(NULL);
        }
        give();
        if (strcmp(told, u->problem) != 0) {
            strcpy(told, u->problem);
            if (told[0]) ESP_LOGW(TAG, "%s", told); else ESP_LOGI(TAG, "the storage answers");
        }
        if (wait >= 60000) hang_up();
        if (wait) ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(wait));
    }
}

static bool run(void)
{
    if (task) { xTaskNotifyGive(task); return true; }
    return xTaskCreatePinnedToCoreWithCaps(s3_task, "s3", 10240, NULL, 2, &task, 0, MALLOC_CAP_SPIRAM) == pdPASS;
}

static bool excluded(const char *queue) { return config_excluded(file->exclude, queue); }
static void from_file(void)
{
    struct nl_s3_config *c = &now->cfg;
    if (!file->on) { ESP_LOGI(TAG, "station.yaml: no bucket, so nothing is sent"); return; }
    snprintf(c->endpoint, sizeof c->endpoint, "%s", file->endpoint);
    snprintf(c->region, sizeof c->region, "%s", file->region);
    snprintf(c->bucket, sizeof c->bucket, "%s", file->bucket);
    snprintf(c->access, sizeof c->access, "%s", file->access);
    snprintf(c->secret, sizeof c->secret, "%s", file->secret);
    fileProblem = store->disk ? nl_s3_wrong(c) : "there is no card, so there are no files to send";
    if (fileProblem) { ESP_LOGE(TAG, "station.yaml: %s", fileProblem); return; }
    if (file->exclude) store->disk->skip = excluded;
    now->on = true;
}

void s3_start(struct nl_store *s, const struct config_s3 *y)
{
    store = s;
    file = y->given ? y : NULL;
    lock = xSemaphoreCreateMutex();
    now = heap_caps_calloc(1, sizeof *now, MALLOC_CAP_SPIRAM);
    view = heap_caps_calloc(1, sizeof *view, MALLOC_CAP_SPIRAM);
    if (!lock || !now || !view) { now = NULL; return; }
    nvs_handle_t h;
    size_t n = sizeof *now;
    if (file) { from_file(); goto start; }
    if (nvs_open("s3", NVS_READONLY, &h) != ESP_OK) return;
    if (nvs_get_blob(h, "cfg", now, &n) != ESP_OK || n != sizeof *now || now->version != 1) memset(now, 0, sizeof *now);
    nvs_close(h);
start:
    changed = now->on;
    if (now->on && !run()) ESP_LOGE(TAG, "not enough memory");
}

void s3_look(struct s3_view *v)
{
    memset(v, 0, sizeof *v);
    if (!now) return;
    take();
    *v = *view;
    v->cfg = now->cfg;
    v->on = now->on;
    v->file = file != NULL;
    if (fileProblem) snprintf(v->problem, sizeof v->problem, "%s", fileProblem);
    give();
    memset(v->cfg.secret, 0, sizeof v->cfg.secret);
    v->left = v->on ? nl_disk_upload_left(store) : 0;
}

const char *s3_set(struct nl_s3_config *c, bool on, bool forget)
{
    if (!now) return "not enough memory";
    if (file) return "the settings are in station.yaml on the card: change them there";
    if (!store->disk) return "there is no card, so there are no files to send";
    nvs_handle_t h;
    take();
    if (!c->secret[0]) memcpy(c->secret, now->cfg.secret, sizeof c->secret);
    give();
    const char *wrong = forget || !on ? NULL : nl_s3_wrong(c);
    if (wrong) return wrong;
    struct saved *n = heap_caps_calloc(1, sizeof *n, MALLOC_CAP_SPIRAM);
    if (!n) return "not enough memory";
    n->version = 1;
    if (!forget) { n->on = on; n->cfg = *c; }
    esp_err_t e = nvs_open("s3", NVS_READWRITE, &h);
    if (e == ESP_OK) {
        e = forget ? nvs_erase_all(h) : nvs_set_blob(h, "cfg", n, sizeof *n);
        if (e == ESP_OK) e = nvs_commit(h);
        nvs_close(h);
    }
    if (e == ESP_OK) { take(); *now = *n; memset(view, 0, sizeof *view); changed = true; give(); }
    memset(n, 0, sizeof *n);
    free(n);
    if (e != ESP_OK) return "the settings could not be saved";
    return (on && !forget) || task ? run() ? NULL : "not enough memory" : NULL;
}
