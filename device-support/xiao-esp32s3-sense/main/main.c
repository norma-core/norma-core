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
#include "esp_vfs_fat.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "mbedtls/sha256.h"
#include "mesh.h"
#include "nl_net.h"
#include "nvs_flash.h"
#include "secrets.h"
#include "servo_bus.h"
#include "st_messages.h"
#include "state.h"
#include "sysinfo.h"

static const char *TAG = "station";
#define ARENA (2816 * 1024)              // the video, the queues of this firmware, and room for 5 more small ones

// Memory and card space per queue. A record can be about as large as a page. At a start the last file is read through: 0.6 s per MB.
// Whatever these say: when the card has less than 256 MB left, the largest queue (the video) loses its oldest file.
#define MB (1024 * 1024)
static const struct nl_rule rules[] = {
    {"usbvideo/", 128 * 1024, 14, 4 * MB, 32768ull * MB, false},      // memory: 3-5 s of pictures. Card: NormFS's own limit. Pictures do not get smaller
    {"inference-states", 32 * 1024, 4, 2 * MB, 512 * MB, true},      // a file takes about 0.1 MB when packed
    {"st3215/rx", 32 * 1024, 4, 2 * MB, 1024 * MB, true},             // every read of every motor
    {"st3215/inference", 32 * 1024, 4, 2 * MB, 512 * MB, true},      // all motors together, once per round
    {"system/", 32 * 1024, 2, 2 * MB, 128 * MB, true},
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

static void on_event(void *a, esp_event_base_t base, int32_t id, void *data)
{
    if (base == WIFI_EVENT && (id == WIFI_EVENT_STA_START || id == WIFI_EVENT_STA_DISCONNECTED)) esp_wifi_connect();
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP)
        ESP_LOGI(TAG, "open http://" IPSTR ":8889", IP2STR(&((ip_event_got_ip_t *)data)->ip_info.ip));
}

static void wifi_start(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_set_hostname(esp_netif_create_default_wifi_sta(), "station-lite");
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL);
    esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL);
    wifi_config_t w = {.sta = {.ssid = WIFI_STA_SSID, .password = WIFI_STA_PASS}};
    esp_wifi_set_mode(WIFI_MODE_STA);
    esp_wifi_set_config(WIFI_IF_STA, &w);
    ESP_ERROR_CHECK(esp_wifi_start());
    esp_wifi_set_ps(WIFI_PS_NONE);
    esp_sntp_config_t sntp = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    esp_netif_sntp_init(&sntp);
}

static void net_task(void *a) { for (;;) nl_net_poll(net, 5); }

void app_main(void)
{
    esp_err_t e = nvs_flash_init();
    if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) { nvs_flash_erase(); nvs_flash_init(); }
    crc32c_soft_init();
    storeLock = xSemaphoreCreateMutex();

    uint8_t mac[6], id[32];
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    char serial[13], seed[32];
    snprintf(serial, sizeof serial, "%02x%02x%02x%02x%02x%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    // NormFS takes the instance id from its signing key, which lies on the card. Without a card the id comes from the MAC address.
    int n = snprintf(seed, sizeof seed, "station-lite %s", serial);
    mbedtls_sha256((const uint8_t *)seed, (size_t)n, id, 0);

    const esp_vfs_fat_mount_config_t mc = {.max_files = 6};
    e = esp_vfs_fat_spiflash_mount_ro("/web", "viewer", &mc);
    if (e != ESP_OK) ESP_LOGE(TAG, "no viewer pages: %s", esp_err_to_name(e));

    static const struct nl_net_config cfg = {.tcp_port = 8888, .web_port = 8889, .rx_cap = 64 * 1024, .tx_cap = 128 * 1024 + 64,
                                             .web_root = "/web", .clock = &clock_};
    store = heap_caps_calloc(1, sizeof *store, MALLOC_CAP_SPIRAM);
    uint8_t *arena = heap_caps_malloc(ARENA, MALLOC_CAP_SPIRAM);
    void *netMem = heap_caps_aligned_alloc(16, nl_net_size(&cfg), MALLOC_CAP_SPIRAM);
    if (!store || !arena || !netMem) { ESP_LOGE(TAG, "not enough PSRAM"); return; }
    card_open(id);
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

    net = nl_net_start(netMem, &cfg, store);
    if (!net || xTaskCreatePinnedToCore(net_task, "net", 10240, NULL, 5, NULL, 1) != pdPASS) { ESP_LOGE(TAG, "no network service"); return; }
    sysinfo_start(store, net, serial);
    camera_start(store, serial);
    if (!servo_start(store, serial)) ESP_LOGE(TAG, "no servo bus");
    if (!mesh_start(7443, cfg.tcp_port, cfg.web_port)) ESP_LOGE(TAG, "no mesh");
    ESP_LOGI(TAG, "queues opened in %u ms", (unsigned)((clock_mono_ns() - opened) / 1000000));

    size_t lowest = SIZE_MAX;
    for (;;) {
        for (int i = 0; i < 50; i++) {
            vTaskDelay(pdMS_TO_TICKS(200));
            size_t f = heap_caps_get_free_size(MALLOC_CAP_INTERNAL);       // ESP-IDF's own minimum also counts the 64 kB it sets aside at the start
            if (f < lowest) lowest = f;
            if (getchar() == 'i') mesh_print_invite();
            if (!store->mesh_id) store->mesh_id = mesh_id();
            mesh_tick();
        }
        struct camera_info c = camera_info();
        wifi_ap_record_t ap = {0};
        esp_wifi_sta_get_ap_info(&ap);
        ESP_LOGI(TAG, "%.1f fps, %u pictures, %u failed, last %u B; %d clients; %s; rssi %d; free %u kB internal (lowest %u), %u kB psram", c.fps,
                 (unsigned)c.frames, (unsigned)c.failed, (unsigned)c.last_len, nl_net_peers(net), mesh_state(), ap.rssi,
                 (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL) / 1024, (unsigned)(lowest / 1024),
                 (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM) / 1024);
        struct servo_info v = servo_info();
        if (v.motors) ESP_LOGI(TAG, "servo: %d motors%s, %u requests, %u timeouts, %u errors, %u commands, longest round %u us, stacks %u and %u B free", v.motors, v.echo ? ", echo" : "",
                               (unsigned)v.requests, (unsigned)v.timeouts, (unsigned)v.errors, (unsigned)v.commands, (unsigned)v.lap_us, (unsigned)v.stack, (unsigned)v.cal_stack);
        struct card_info d = card_info();
        if (d.ok) ESP_LOGI(TAG, "card: %llu kB written, %llu records lost, %u errors, slowest write %u ms, new file %u ms, search step %u ms, packing step %u ms; %u files packed, %llu -> %llu kB; %u old files deleted, %u of them for free space; folders: %u sectors from memory, %u from the card", d.written / 1024, d.lost, (unsigned)d.errors, (unsigned)d.slowest_ms,
                           (unsigned)d.file_ms, (unsigned)d.find_ms, (unsigned)d.pack_ms,
                           (unsigned)d.packed, d.packed_from / 1024, d.packed_to / 1024, (unsigned)d.dropped, (unsigned)d.cleared, (unsigned)d.hits, (unsigned)d.misses);
    }
}
