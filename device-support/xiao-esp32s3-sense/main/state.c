#include "state.h"
#include <stdio.h>
#include <string.h>
#include "camera.h"
#include "esp_attr.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "st_messages.h"

#define MAX 24
static struct nl_store *store;
static SemaphoreHandle_t busy;
static int states, queues[MAX], count;
static uint32_t types[MAX];
static volatile bool hidden[MAX];

void state_init(struct nl_store *s)
{
    store = s;
    busy = xSemaphoreCreateMutex();
    states = nl_queue_open(store, "inference-states", 16);
}

int state_add(const char *queue, uint32_t type)
{
    int q = nl_queue_open(store, queue, strlen(queue));
    if (q >= 0 && count < MAX) {
        queues[count] = q;
        types[count++] = type;
    }
    return q;
}

void state_show(int queue, bool on) { for (int i = 0; i < count; i++) if (queues[i] == queue) hidden[i] = !on; }

bool state_last(uint64_t *id) { return nl_last_id(store, states, id); }

void state_write(void)
{
    static EXT_RAM_BSS_ATTR uint8_t msg[3072];           // about 110 B per queue
    struct st_entry e[MAX];
    size_t n = 0;
    xSemaphoreTake(busy, portMAX_DELAY);
    for (int i = 0; i < count; i++) {
        if (hidden[i] || !nl_last_id(store, queues[i], &e[n].last_id)) continue;
        e[n].queue = store->queues[queues[i]].name;
        e[n++].type = types[i];
    }
    const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
    struct nl_record r = {msg, st_states(msg, sizeof msg, &t, e, n)};
    uint64_t id;
    if (r.len) nl_append(store, states, &r, 1, &id);
    xSemaphoreGive(busy);
}

bool state_append(int queue, const uint8_t *data, size_t len)
{
    const struct nl_record r = {data, (uint32_t)len};
    uint64_t id;
    bool ok = false;
    for (int k = 0; len > 0 && k < 20 && !(ok = nl_append(store, queue, &r, 1, &id)); k++) vTaskDelay(pdMS_TO_TICKS(50));
    if (ok) state_write();
    return ok;
}
