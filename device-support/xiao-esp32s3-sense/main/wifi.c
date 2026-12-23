#include "wifi.h"
#include <string.h>
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "secrets.h"
#ifdef LAMP
#include "lamp.h"
#include "mdns.h"
#define NAME LAMP_NAME
#else
#define NAME "station-lite"
#endif

static const char *TAG = "wifi";
#define WEAK (-70)                       // dBm. Below this it looks for something better, at most every 5 minutes: looking stops the traffic for a second
#define FIRST (-55)                      // the first look, soon after the start: one scan can miss the best access point
#define BETTER 8                         // dB
#define LOOK_EVERY (300 * 1000000ll)

// The default takes the first access point with this name, which may be the one behind two walls: 1.0 instead of 3.8 MB/s here.
static const wifi_config_t any = {.sta = {.ssid = WIFI_STA_SSID, .password = WIFI_STA_PASS, .scan_method = WIFI_ALL_CHANNEL_SCAN, .sort_method = WIFI_CONNECT_AP_BY_SIGNAL}};
static volatile int aimed;               // 2: on the way to one access point, 1: with it, 0: any

static void on_event(void *a, esp_event_base_t base, int32_t id, void *data)
{
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED && aimed && --aimed == 0) esp_wifi_set_config(WIFI_IF_STA, (wifi_config_t *)&any);
    if (base == WIFI_EVENT && (id == WIFI_EVENT_STA_START || id == WIFI_EVENT_STA_DISCONNECTED)) esp_wifi_connect();
    if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP)
        ESP_LOGI(TAG, "open http://" IPSTR ":8889", IP2STR(&((ip_event_got_ip_t *)data)->ip_info.ip));
}

void wifi_start(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_set_hostname(esp_netif_create_default_wifi_sta(), NAME);
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL);
    esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL);
    esp_wifi_set_mode(WIFI_MODE_STA);
    esp_wifi_set_config(WIFI_IF_STA, (wifi_config_t *)&any);
    ESP_ERROR_CHECK(esp_wifi_start());
    esp_wifi_set_ps(WIFI_PS_NONE);
#ifdef LAMP
    mdns_txt_item_t txt[] = {{"mcp", "/mcp"}};
    if (mdns_init() == ESP_OK) { mdns_hostname_set(NAME); mdns_instance_name_set("NC lamp"); mdns_service_add(NULL, "_http", "_tcp", 80, txt, 1); }
#endif
    esp_sntp_config_t sntp = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    esp_netif_sntp_init(&sntp);
}

void wifi_tick(void)
{
    static int64_t looked;
    static wifi_ap_record_t found[8];
    wifi_ap_record_t ap;
    int64_t now = esp_timer_get_time();
    if (esp_wifi_sta_get_ap_info(&ap) != ESP_OK || ap.rssi >= (looked ? WEAK : FIRST) || (looked && now - looked < LOOK_EVERY)) return;
    looked = now;
    const wifi_scan_config_t c = {.ssid = (uint8_t *)WIFI_STA_SSID, .scan_time.active = {40, 80}};
    uint16_t n = 8;
    if (esp_wifi_scan_start(&c, true) != ESP_OK || esp_wifi_scan_get_ap_records(&n, found) != ESP_OK) return;
    for (int i = 0; i < n; i++) {
        if (memcmp(found[i].bssid, ap.bssid, 6) == 0 || found[i].rssi < ap.rssi + BETTER) continue;
        ESP_LOGI(TAG, "from %d dBm to an access point with %d dBm", ap.rssi, found[i].rssi);
        wifi_config_t one = any;                         // straight to it, without another look at all channels
        one.sta.bssid_set = true;
        memcpy(one.sta.bssid, found[i].bssid, 6);
        one.sta.channel = found[i].primary;
        one.sta.scan_method = WIFI_FAST_SCAN;
        aimed = 2;
        esp_wifi_set_config(WIFI_IF_STA, &one);
        esp_wifi_disconnect();                           // on_event connects again
        return;
    }
}
