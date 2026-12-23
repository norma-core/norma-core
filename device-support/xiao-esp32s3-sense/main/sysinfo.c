#include "sysinfo.h"
#include <stdio.h>
#include <string.h>
#include "camera.h"
#include "card.h"
#include "driver/temperature_sensor.h"
#include "esp_heap_caps.h"
#include "esp_idf_version.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "st_messages.h"
#include "state.h"

#define TASKS 32
static struct nl_store *store;
static const struct nl_net *net;
static char uniqueId[32];
static volatile float temp;
float sysinfo_temp(void) { return temp; }

static void sysinfo_task(void *arg)
{
    static TaskStatus_t now[TASKS];
    static struct { uint32_t number, time; } before[TASKS];
    static struct st_task tasks[TASKS];
    static uint8_t msg[4096];
    static const char *const status[] = {"Run", "Ready", "Blocked", "Suspended", "Deleted"};
    int queue = (int)(intptr_t)arg, had = 0;
    uint32_t beforeAll = 0;
    temperature_sensor_handle_t sensor = NULL;
    const temperature_sensor_config_t tc = TEMPERATURE_SENSOR_CONFIG_DEFAULT(20, 100);
    if (temperature_sensor_install(&tc, &sensor) == ESP_OK) temperature_sensor_enable(sensor);
    uint8_t mac[6];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    char macText[18];
    snprintf(macText, sizeof macText, MACSTR, MAC2STR(mac));
    TickType_t wake = xTaskGetTickCount();
    for (;;) {
        vTaskDelayUntil(&wake, pdMS_TO_TICKS(1000));
        uint32_t all;
        UBaseType_t n = uxTaskGetSystemState(now, TASKS, &all);
        float span = (float)(all - beforeAll);           // microseconds; the 32-bit counter may wrap
        struct st_cpu cpu[2] = {{"cpu0", CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ, 100}, {"cpu1", CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ, 100}};
        for (UBaseType_t i = 0; i < n; i++) {
            uint32_t was = 0;
            for (int k = 0; k < had; k++) if (before[k].number == now[i].xTaskNumber) was = before[k].time;
            float use = beforeAll ? 100.0f * (float)((uint32_t)now[i].ulRunTimeCounter - was) / span : 0;
            tasks[i] = (struct st_task){now[i].xTaskNumber, now[i].pcTaskName, status[now[i].eCurrentState < 5 ? now[i].eCurrentState : 4], use};
            for (int c = 0; c < 2; c++) if (now[i].xHandle == xTaskGetIdleTaskHandleForCore(c)) cpu[c].usage = use > 100 ? 0 : 100 - use;
        }
        for (UBaseType_t i = 0; i < n; i++) { before[i].number = now[i].xTaskNumber; before[i].time = (uint32_t)now[i].ulRunTimeCounter; }
        had = (int)n;
        bool first = beforeAll == 0;
        beforeAll = all;
        if (first) continue;                             // load needs two looks

        struct card_info c = card_info();
        const struct st_disk d = {"SD", "vfat", c.name, "/sd", c.total, c.available, c.written};
        esp_netif_ip_info_t ip = {0};
        esp_netif_get_ip_info(esp_netif_get_handle_from_ifkey("WIFI_STA_DEF"), &ip);
        char ipText[16];
        snprintf(ipText, sizeof ipText, IPSTR, IP2STR(&ip.ip));
        struct st_net w = {"wifi", macText, ipText, 0, 0};
        nl_net_bytes(net, &w.received, &w.sent);
        struct st_sensor g = {"temp_0", "chip", 0};
        if (sensor) temperature_sensor_get_celsius(sensor, &g.value);
        temp = g.value;
        if (queue < 0) continue;
        size_t total = heap_caps_get_total_size(MALLOC_CAP_INTERNAL) + heap_caps_get_total_size(MALLOC_CAP_SPIRAM);
        size_t unused = heap_caps_get_free_size(MALLOC_CAP_INTERNAL) + heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
        const struct st_system y = {.os = "ESP-IDF", .os_release = esp_get_idf_version(), .board = "XIAO ESP32-S3 Sense", .board_vendor = "Seeed",
            .hostname = "station-lite", .arch = "xtensa", .name = "FreeRTOS", .unique_id = uniqueId, .memory_total = total, .memory_used = total - unused,
            .cpus = cpu, .cpu_count = 2, .disks = &d, .disk_count = c.ok, .nets = &w, .net_count = 1, .tasks = tasks, .task_count = n,
            .sensors = &g, .sensor_count = g.value != 0};
        const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
        struct nl_record r = {msg, st_sysinfo(msg, sizeof msg, &t, &y)};
        uint64_t id;
        if (r.len && nl_append(store, queue, &r, 1, &id)) state_write();
    }
}

void sysinfo_start(struct nl_store *s, const struct nl_net *n, const char *serial, bool write)
{
    store = s;
    net = n;
    snprintf(uniqueId, sizeof uniqueId, "xiao-%s", serial);
    int q = write ? state_add("system/rx", ST_TYPE_SYSTEM) : -1;
    if (q >= 0 || !write) xTaskCreatePinnedToCore(sysinfo_task, "sysinfo", 5120, (void *)(intptr_t)q, 2, NULL, 0);
}
