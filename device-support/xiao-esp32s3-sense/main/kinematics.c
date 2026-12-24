#include "kinematics.h"
#include <string.h>
#include "camera.h"
#include "esp_attr.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "kin_core.h"
#include "mbedtls/sha256.h"
#include "nvs.h"
#include "state.h"

static const char *TAG = "arm";
#define WAITING 16                                       // later ones get S_BUSY; the real station lets 32 wait
struct job { uint16_t id_len, len; uint8_t d[508]; };    // a command of the station's viewer has about 200 B
static struct nl_store *store;
static int models, results;
static QueueHandle_t jobs;
static struct job *incoming, *current;
static struct kin *kin;
static uint8_t *answer;
#define ANSWER 1024
static struct kin_info info;

struct kin_info kin_info(void) { return info; }
static struct st_stamp stamp(void) { return (struct st_stamp){clock_mono_ns(), clock_wall_ns(), app_start_id, 0}; }

void kin_accept(const uint8_t *id, size_t id_len, const uint8_t *body, size_t len)
{
    if (!jobs) return;
    const char *why = NULL;
    if (id_len + len > sizeof incoming->d) why = "the command is too long for this station";
    else {
        incoming->id_len = (uint16_t)id_len;
        incoming->len = (uint16_t)len;
        if (id_len) memcpy(incoming->d, id, id_len);
        if (len) memcpy(incoming->d + id_len, body, len);
        if (xQueueSend(jobs, incoming, 0) == pdTRUE) return;
        info.busy++;
    }
    static EXT_RAM_BSS_ATTR uint8_t out[1200];           // a command with an id longer than this gets no answer
    const struct st_stamp t = stamp();
    size_t n = kin_refuse(out, sizeof out, &t, id, id_len, body, len, why);
    if (!state_append(results, out, n)) ESP_LOGE(TAG, "an answer was not saved");
}

// The model is written once, and again when it changed or another card is in.
static void write_model(void)
{
    enum { CAP = 16 * 1024 };
    uint8_t *m = heap_caps_malloc(CAP, MALLOC_CAP_SPIRAM), now[32], before[32] = {0};
    if (!m) { ESP_LOGE(TAG, "no memory for the model"); return; }
    mbedtls_sha256_context s;
    mbedtls_sha256_init(&s);
    mbedtls_sha256_starts(&s, 0);
    mbedtls_sha256_update(&s, store->instance_id, 32);
    mbedtls_sha256_update(&s, m, kin_model(m, CAP, NULL));
    mbedtls_sha256_finish(&s, now);
    mbedtls_sha256_free(&s);
    nvs_handle_t h;
    size_t n = sizeof before;
    uint64_t last;
    if (nvs_open("arm", NVS_READONLY, &h) == ESP_OK) { nvs_get_blob(h, "model", before, &n); nvs_close(h); }
    if (!store->disk || !nl_last_id(store, models, &last) || memcmp(now, before, sizeof now) != 0) {
        const struct st_stamp t = stamp();
        if (!state_append(models, m, kin_model(m, CAP, &t))) ESP_LOGE(TAG, "the model was not saved");
        else if (store->disk && nvs_open("arm", NVS_READWRITE, &h) == ESP_OK) { nvs_set_blob(h, "model", now, sizeof now); nvs_commit(h); nvs_close(h); }
    }
    free(m);
}

static void kin_task(void *a)
{
    for (;;) {
        xQueueReceive(jobs, current, portMAX_DELAY);
        int64_t from = esp_timer_get_time();
        kin_solve(kin, current->d + current->id_len, current->len);
        info.last_ms = (uint32_t)((esp_timer_get_time() - from) / 1000);
        if (info.last_ms > info.longest_ms) info.longest_ms = info.last_ms;
        const struct st_stamp t = stamp();
        if (!state_append(results, answer, kin_result(kin, answer, ANSWER, &t, current->d, current->id_len))) ESP_LOGE(TAG, "an answer was not saved");
        info.answers++;
        info.stack = uxTaskGetStackHighWaterMark(NULL);
        vTaskDelay(pdMS_TO_TICKS(20));                   // the idle task needs a turn, also when many questions wait
    }
}

bool kinematics_start(struct nl_store *s)
{
    store = s;
    models = state_add("kinematics/models", 63);
    results = state_add("kinematics/results", 62);
    if (models < 0 || results < 0) return false;
    kin = heap_caps_malloc(kin_size(), MALLOC_CAP_SPIRAM);
    answer = heap_caps_malloc(ANSWER, MALLOC_CAP_SPIRAM);
    incoming = heap_caps_malloc(sizeof *incoming, MALLOC_CAP_SPIRAM);
    current = heap_caps_malloc(sizeof *current, MALLOC_CAP_SPIRAM);
    QueueHandle_t q = xQueueCreateWithCaps(WAITING, sizeof *current, MALLOC_CAP_SPIRAM);
    if (!kin || !answer || !incoming || !current || !q) return false;
    write_model();
    // Lowest priority: up to 2.5 s of computing, and everything else goes first.
    if (xTaskCreatePinnedToCoreWithCaps(kin_task, "arm", 10240, NULL, 1, NULL, 1, MALLOC_CAP_SPIRAM) != pdPASS) return false;
    jobs = q;
    return true;
}
