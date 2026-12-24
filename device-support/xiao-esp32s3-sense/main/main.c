// A lite NormaCore station on a XIAO ESP32-S3 Sense: NormFS queues in memory and on the microSD card, the real station viewer, the camera.
#include <stdio.h>
#include <string.h>
#include <sys/time.h>
#include "camera.h"
#include "card.h"
#include "crc32c_soft.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "mbedtls/sha256.h"
#include "mesh.h"
#include "nl_net.h"
#include "nvs_flash.h"
#include "servo_bus.h"
#include "st_messages.h"
#include "state.h"
#include "sysinfo.h"
#include "cloud.h"
#include "config_file.h"
#include "journal.h"
#include "links.h"
#include "web.h"
#include "wifi.h"
#ifdef LAMP
#include "kinematics.h"
#include "lamp.h"
#include "light.h"
#endif
#include "esp_ota_ops.h"
#include "s3.h"
#include "secrets.h"
#ifndef CLOCK_TZ
#define CLOCK_TZ "UTC0"                  // POSIX: for the clock on the ring
#endif

static const char *TAG = "station";
#define ARENA (2368 * 1024)              // the video, the queues of this firmware, and room for 2 more small ones

// Memory and card space per queue. A record can be about as large as a page. At a start the last file is read through: 0.6 s per MB.
// Whatever these say: when the card has less than 256 MB left, the largest queue (the video) loses its oldest file.
#define MB (1024 * 1024)
static const struct nl_rule rules[] = {
    {"usbvideo/rx", 8 * 1024, 2, 2 * MB, 64 * MB, true},              // what the camera does, and the answers to commands: before the next line, the first one that fits counts
    {"usbvideo/tx", 8 * 1024, 2, 2 * MB, 64 * MB, true},
    {"usbvideo/", 128 * 1024, 11, 4 * MB, 4096ull * MB, false},       // memory: 3-4 s of pictures. Card: about 3 hours. Pictures do not get smaller
    {"inference-states", 32 * 1024, 4, 2 * MB, 512 * MB, true},      // a file takes about 0.1 MB when packed
    {"st3215/rx", 32 * 1024, 4, 2 * MB, 1024 * MB, true},             // every read of every motor
    {"st3215/inference", 32 * 1024, 4, 2 * MB, 512 * MB, true},      // all motors together, once per round
    {"wifi-lamp/", 32 * 1024, 2, 2 * MB, 256 * MB, true},            // about 1 kB, 2 to 10 per second
    {"system/", 32 * 1024, 2, 2 * MB, 128 * MB, true},
    {"dmesg/", 16 * 1024, 2, 2 * MB, 64 * MB, true},                  // this board's log: about 100 B per second
    {"inference-tags/", 8 * 1024, 2, 2 * MB, 64 * MB, true},
    {"normfs/", 8 * 1024, 2, 2 * MB, 64 * MB, true},                  // clients that come and go, 0.3 kB each
    {"startups", 8 * 1024, 2, 2 * MB, 64 * MB, true},
    {"kinematics/", 16 * 1024, 2, 2 * MB, 64 * MB, true},             // the model is one record of 12 kB
    {"", 32 * 1024, 2, 2 * MB, 64 * MB, true},
};
static struct nl_store *store;
static struct nl_net *net;
static SemaphoreHandle_t storeLock;
uint64_t app_start_id;

uint64_t clock_mono_ns(void) { return (uint64_t)esp_timer_get_time() * 1000; }
uint64_t clock_wall_ns(void)
{
    struct timeval t;
    gettimeofday(&t, NULL);
    return (uint64_t)t.tv_sec * 1000000000u + (uint64_t)t.tv_usec * 1000u;
}
static const struct nl_clock clock_ = {clock_wall_ns, clock_mono_ns};

static void take(void *a) { xSemaphoreTake(storeLock, portMAX_DELAY); }
static void give(void *a) { xSemaphoreGive(storeLock); }

static void net_task(void *a) { for (;;) nl_net_poll(net, 5); }

void app_main(void)
{
    journal_keep_log();
    esp_err_t e = nvs_flash_init();
    if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) { nvs_flash_erase(); nvs_flash_init(); }
#ifdef LAMP
    setenv("TZ", CLOCK_TZ, 1);
    tzset();
    if (!light_start()) ESP_LOGE(TAG, "no light");       // first: until then the LEDs show what the loose pin says
#endif
    crc32c_soft_init();
    storeLock = xSemaphoreCreateMutex();

    uint8_t mac[6], id[32];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    char serial[13], seed[32];
    snprintf(serial, sizeof serial, "%02x%02x%02x%02x%02x%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    // NormFS takes the instance id from its signing key, which lies on the card. Without a card the id comes from the MAC address.
    int n = snprintf(seed, sizeof seed, "station-lite %s", serial);
    mbedtls_sha256((const uint8_t *)seed, (size_t)n, id, 0);

    static const struct nl_net_config cfg = {.tcp_port = 8888, .web_port = 8889, .files_port = 8890, .local_is_mesh = true, .rx_cap = 64 * 1024, .tx_cap = 128 * 1024 + 64,
                                             .web_root = "/sd/viewer", .page = web_page, .api = &cloud_api, .clock = &clock_, .link = links_net};
    store = heap_caps_calloc(1, sizeof *store, MALLOC_CAP_SPIRAM);
    uint8_t *arena = heap_caps_malloc(ARENA, MALLOC_CAP_SPIRAM);
    void *netMem = heap_caps_aligned_alloc(16, nl_net_size(&cfg), MALLOC_CAP_SPIRAM);
    if (!store || !arena || !netMem) { ESP_LOGE(TAG, "not enough PSRAM"); return; }
    card_open(id);
    config_load();                                       // before the camera, and only here
    const struct config *y = config_now();
    nl_store_init(store, arena, ARENA, rules, sizeof rules / sizeof *rules, id);
    store->lock = take;
    store->unlock = give;
    card_start(store);

    wifi_start();
    if (clock_wall_ns() / 1000000000u < 1700000000u && esp_netif_sntp_sync_wait(pdMS_TO_TICKS(20000)) != ESP_OK) ESP_LOGW(TAG, "no time from the internet yet");
    app_start_id = clock_wall_ns() / 1000000000u;        // seconds, as in the real station

    uint64_t opened = clock_mono_ns();
    state_init(store);
    static uint8_t buf[256];
    const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
    struct nl_record r = {buf, st_startup(buf, sizeof buf, &t, id, "lite-0.1")};
    uint64_t first;
    nl_append(store, nl_queue_open(store, "startups", 8), &r, 1, &first);

    if (!links_start(store)) ESP_LOGE(TAG, "no connection log");
    net = nl_net_start(netMem, &cfg, store);
    if (!net || xTaskCreatePinnedToCore(net_task, "net", 10240, NULL, 5, NULL, 1) != pdPASS) { ESP_LOGE(TAG, "no network service"); return; }
    if (!journal_start(store, y->dmesg)) ESP_LOGE(TAG, "no log and no tags");
    sysinfo_start(store, net, serial, y->system_info);
    camera_start(store, serial, y);
#ifdef LAMP
    if (!lamp_start(store)) ESP_LOGE(TAG, "no lamp");
    if (!kinematics_start(store)) ESP_LOGE(TAG, "no arm calculation");
#endif
    if (!y->motors) ESP_LOGW(TAG, "motors: off in station.yaml");
    else if (!servo_start(store, serial)) ESP_LOGE(TAG, "no servo bus");
    s3_start(store, &y->s3);
    if (y->cloud) ESP_LOGW(TAG, "station.yaml: the cloud part has no effect here, the pairing lies in its own file");
    bool web = web_start(cfg.web_port);
    if (!web) ESP_LOGE(TAG, "nothing on port 80");
    if (!y->mesh.on) ESP_LOGW(TAG, "mesh: off in station.yaml");
    else if (!mesh_start(&y->mesh, cfg.tcp_port, cfg.web_port, cfg.files_port)) ESP_LOGE(TAG, "no mesh");
    ESP_LOGI(TAG, "queues opened in %u ms", (unsigned)((clock_mono_ns() - opened) / 1000000));

    size_t lowest = SIZE_MAX;
    bool confirmed = false;
    for (;;) {
        for (int i = 0; i < 50; i++) {
            vTaskDelay(pdMS_TO_TICKS(200));
            size_t f = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);       // ESP-IDF's own minimum also counts the 64 kB it sets aside at the start
            if (f < lowest) lowest = f;
            if (getchar() == 'i') mesh_print_invite();
            if (!store->mesh_id && (store->mesh_id = mesh_id()) != NULL) {
                const uint8_t *pk, *ek;
                mesh_keys(&pk, &ek);
                if (!cloud_start(store->mesh_id, pk, ek, mesh_sign)) ESP_LOGE(TAG, "no memory for the cloud");
            }
            mesh_tick();
            camera_save();
#ifdef LAMP
            lamp_save();
#endif
            wifi_ap_record_t on;
            if (web && !confirmed && esp_timer_get_time() > 30000000 && esp_wifi_sta_get_ap_info(&on) == ESP_OK) {       // a new firmware that came this far can be replaced over Wi-Fi
                esp_ota_mark_app_valid_cancel_rollback();
                confirmed = true;
                ESP_LOGI(TAG, "firmware %s is fine", esp_ota_get_running_partition()->label);
            }
        }
        if (!web_updating()) wifi_tick();
        struct camera_info c = camera_info();
        wifi_ap_record_t ap = {0};
        esp_wifi_sta_get_ap_info(&ap);
        ESP_LOGI(TAG, "%.1f fps, %u pictures, %u failed, last %u B; %d clients; %s; %s; rssi %d; free %u kB internal (lowest %u), %u kB psram (lowest %u)", c.fps,
                 (unsigned)c.frames, (unsigned)c.failed, (unsigned)c.last_len, nl_net_peers(net), mesh_state(), cloud_text(), ap.rssi,
                 (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL) / 1024, (unsigned)(lowest / 1024),
                 (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024, (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_SPIRAM) / 1024);
        struct servo_info v = servo_info();
        if (v.motors) ESP_LOGI(TAG, "servo: %d motors%s, %u requests, %u timeouts, %u errors, %u commands, longest round %u us, stacks %u and %u B free", v.motors, v.echo ? ", echo" : "",
                               (unsigned)v.requests, (unsigned)v.timeouts, (unsigned)v.errors, (unsigned)v.commands, (unsigned)v.lap_us, (unsigned)v.stack, (unsigned)v.cal_stack);
        struct card_info d = card_info();
        if (d.ok) ESP_LOGI(TAG, "card: %llu kB written, %llu records lost, %u errors, slowest write %u ms, new file %u ms, search step %u ms, packing step %u ms; %u files packed, %llu -> %llu kB; %u old files deleted, %u of them for free space; folders: %u sectors from memory, %u from the card", d.written / 1024, d.lost, (unsigned)d.errors, (unsigned)d.slowest_ms,
                           (unsigned)d.file_ms, (unsigned)d.find_ms, (unsigned)d.pack_ms,
                           (unsigned)d.packed, d.packed_from / 1024, d.packed_to / 1024, (unsigned)d.dropped, (unsigned)d.cleared, (unsigned)d.hits, (unsigned)d.misses);
    }
}
