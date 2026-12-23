#include "mesh.h"
#include <stdio.h>
#include <string.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_rom_crc.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nl_mesh_net.h"
#include "lwip/netdb.h"
#include "nvs.h"
#include "camera.h"
#include "config.h"
#include "links.h"
#include "state.h"

static const char *TAG = "mesh";
static struct nl_mesh_net *net;
static volatile bool running;
static TaskHandle_t task;
#define STACK 49152                      // a signature needs 22 kB, pairing through the relay more than 32 kB in all
static uint16_t udpPort;
static const struct config_mesh *conf;

// ---- saved peers, in one file on the card. Another task writes it, so that a slow card does not stop the mesh.
// Every slot has 8 places and goes round them: a power cut during a write leaves the copy before it.
#define PEERS "/sd/mesh.bin"
#define SECTOR 4096
#define COPIES 8
struct head { uint32_t magic, generation, len, crc; };
#define MAGIC 0x314d4c4eu

static int file = -1;
static struct { uint32_t generation; int copy; } newest[NL_MESH_SLOTS];          // copy -1: none
static struct { bool write, ok; int slot; void *d; uint32_t len; } job;
static SemaphoreHandle_t jobReady, jobDone;
static uint32_t slowest;

static uint32_t at(int slot, int copy) { return (uint32_t)(slot * COPIES + copy) * SECTOR; }
static bool get(uint32_t from, void *d, size_t n) { return lseek(file, (off_t)from, SEEK_SET) == (off_t)from && read(file, d, n) == (ssize_t)n; }
static bool put(uint32_t to, const void *d, size_t n) { return lseek(file, (off_t)to, SEEK_SET) == (off_t)to && write(file, d, n) == (ssize_t)n; }

static bool open_peers(uint8_t *tmp)
{
    const off_t size = NL_MESH_SLOTS * COPIES * SECTOR;
    struct stat st;
    file = open(PEERS, O_RDWR | O_CREAT, 0666);
    if (file < 0 || fstat(file, &st) != 0) return false;
    memset(tmp, 0, NL_MESH_SLOT_CAP);                    // a new file: no old bytes of the card in it
    for (off_t at = st.st_size; at < size;) {
        size_t n = size - at < 2048 ? (size_t)(size - at) : 2048;
        if (!put((uint32_t)at, tmp, n)) return false;
        at += (off_t)n;
    }
    return fsync(file) == 0;
}

static bool read_copy(int slot, int copy, uint8_t *tmp, struct head *h)
{
    return get(at(slot, copy), h, sizeof *h) && h->magic == MAGIC && h->len <= NL_MESH_SLOT_CAP &&
           get(at(slot, copy) + sizeof *h, tmp, h->len) && esp_rom_crc32_le(h->generation, tmp, h->len) == h->crc;
}

static void find_newest(uint8_t *tmp)
{
    for (int s = 0; s < NL_MESH_SLOTS; s++) {
        newest[s].copy = -1;
        for (int c = 0; c < COPIES; c++) {
            struct head h;
            if (!get(at(s, c), &h, sizeof h) || h.magic != MAGIC) continue;
            if (newest[s].copy >= 0 && h.generation <= newest[s].generation) continue;
            if (read_copy(s, c, tmp, &h)) { newest[s].copy = c; newest[s].generation = h.generation; }
        }
    }
}

static bool write_copy(int slot, const void *d, uint32_t len, uint8_t *tmp)
{
    int c = (newest[slot].copy + 1) % COPIES;
    struct head h = {MAGIC, newest[slot].generation + 1, len, 0}, back;
    h.crc = esp_rom_crc32_le(h.generation, d, len);
    if (len > NL_MESH_SLOT_CAP || !put(at(slot, c) + sizeof h, d, len) || !put(at(slot, c), &h, sizeof h) || fsync(file) != 0 ||
        !read_copy(slot, c, tmp, &back) || back.generation != h.generation) return false;
    newest[slot].copy = c;
    newest[slot].generation = h.generation;
    return true;
}

static void keeper_task(void *a)
{
    uint8_t *tmp = a;
    find_newest(tmp);
    for (;;) {
        xSemaphoreTake(jobReady, portMAX_DELAY);
        struct head h;
        if (job.write) {
            int64_t t = esp_timer_get_time();
            job.ok = write_copy(job.slot, job.d, job.len, tmp);
            uint32_t ms = (uint32_t)((esp_timer_get_time() - t) / 1000);
            if (ms > slowest) slowest = ms;
            if (!job.ok) ESP_LOGE(TAG, "slot %d not saved", job.slot);
        } else {
            job.ok = newest[job.slot].copy >= 0 && read_copy(job.slot, newest[job.slot].copy, tmp, &h) && h.len == job.len;
            if (job.ok) memcpy(job.d, tmp, job.len);
        }
        xSemaphoreGive(jobDone);
    }
}

static bool ask(bool write, int slot, void *d, uint32_t len)
{
    job.write = write;
    job.slot = slot;
    job.d = d;
    job.len = len;
    xSemaphoreGive(jobReady);
    xSemaphoreTake(jobDone, portMAX_DELAY);
    return job.ok;
}
static bool save(void *c, int slot, const void *d, uint32_t len) { return ask(true, slot, (void *)d, len); }
static bool load(void *c, int slot, void *d, uint32_t len) { return ask(false, slot, d, len); }

// ----

static uint64_t now_ms(void) { return (uint64_t)esp_timer_get_time() / 1000; }

static void mesh_task(void *a)
{
    struct nl_mesh_net_config *c = a;
    int64_t t = esp_timer_get_time();
    bool ok = nl_mesh_net_start(net, c, now_ms());
    memset(c, 0, sizeof *c);
    if (!ok) { ESP_LOGE(TAG, "no start"); vTaskSuspend(NULL); }
    ESP_LOGI(TAG, "ready on UDP port %u after %u ms. Press i in this console for the invite", udpPort, (unsigned)((esp_timer_get_time() - t) / 1000));
    running = true;
    for (uint64_t next = 0;;) {
        nl_mesh_net_poll(net, now_ms, 10);
        if (now_ms() < next) continue;
        next = now_ms() + 100;
        links_mesh(nl_mesh_net_mesh(net));
    }
}

static bool identity(uint8_t seed[32])
{
    nvs_handle_t h;
    size_t n = 32;
    if (nvs_open("mesh", NVS_READWRITE, &h) != ESP_OK) return false;
    esp_err_t e = nvs_get_blob(h, "seed", seed, &n);
    if (e == ESP_ERR_NVS_NOT_FOUND) {
        esp_fill_random(seed, 32);
        e = nvs_set_blob(h, "seed", seed, 32);
        if (e == ESP_OK) e = nvs_commit(h);
        ESP_LOGI(TAG, "new identity");
    }
    nvs_close(h);
    return e == ESP_OK && n == 32;
}

static void opened(uint16_t local_port, uint16_t port, const uint8_t id[48], uint64_t stream) { links_stream(nl_mesh_net_mesh(net), local_port, port, id, stream); }

static bool allowed(const uint8_t id[48])                // asked before each stream
{
    links_mesh(nl_mesh_net_mesh(net));
    if (!conf->only) return true;
    for (int i = 0; i < conf->allowed_count; i++) if (!memcmp(conf->allowed[i], id, 48)) return true;
    static uint64_t next;
    if (now_ms() >= next) { next = now_ms() + 60000; ESP_LOGW(TAG, "a paired peer that is not in allow-peers was refused"); }
    return false;
}

uint16_t mesh_port(void) { return udpPort; }

bool mesh_start(const struct config_mesh *y, uint16_t normfs_port, uint16_t web_port)
{
    conf = y;
    if (y->relays > 1 || y->tcp_relays) ESP_LOGW(TAG, "only the first of the relays is used, over UDP");
    if (y->self_relay) ESP_LOGW(TAG, "no self-relay here");
    static struct nl_mesh_net_config c;
    udpPort = y->port;
    c = (struct nl_mesh_net_config){.mesh = {.port = udpPort, .save = save, .load = load, .allowed = allowed}, .opened = opened, .normfs_port = normfs_port, .web_port = web_port};
    uint64_t s = clock_wall_ns() / 1000000000u;
    if (s > 1700000000u) c.mesh.wall_s = s;
    if (!identity(c.mesh.root_seed)) { ESP_LOGE(TAG, "no identity"); return false; }
    jobReady = xSemaphoreCreateBinary();
    jobDone = xSemaphoreCreateBinary();
    net = heap_caps_aligned_alloc(16, nl_mesh_net_size(), MALLOC_CAP_SPIRAM);
    uint8_t *tmp = heap_caps_malloc(NL_MESH_SLOT_CAP, MALLOC_CAP_SPIRAM);
    if (!net || !tmp || !jobReady || !jobDone) { ESP_LOGE(TAG, "not enough memory"); return false; }
    if (!open_peers(tmp)) { ESP_LOGE(TAG, "no place for the peers on the card"); return false; }
    return xTaskCreatePinnedToCoreWithCaps(keeper_task, "keeper", 4096, tmp, 4, NULL, 0, MALLOC_CAP_SPIRAM) == pdPASS &&
           xTaskCreatePinnedToCoreWithCaps(mesh_task, "mesh", STACK, &c, 5, &task, 1, MALLOC_CAP_SPIRAM) == pdPASS;     // not on core 0: there it would stop the card task in the middle of a write
}

const uint8_t *mesh_id(void) { return running ? nl_mesh_id(nl_mesh_net_mesh(net)) : NULL; }
void mesh_keys(const uint8_t **sign, const uint8_t **contact) { nl_mesh_keys(nl_mesh_net_mesh(net), sign, contact); }
bool mesh_sign(const uint8_t *msg, size_t n, uint8_t *sig) { return nl_mesh_sign(nl_mesh_net_mesh(net), msg, (uint32_t)n, sig); }
int mesh_connected(void) { return running ? nl_mesh_connected(nl_mesh_net_mesh(net)) : 0; }

const char *mesh_state(void)
{
    static char t[80];
    const struct nl_mesh *m = net ? nl_mesh_net_mesh(net) : NULL;
    if (!running) return "mesh off";
    snprintf(t, sizeof t, "%d mesh peers (%d by relay), relay %s, stack %u B free", nl_mesh_connected(m), nl_mesh_relayed(m), nl_mesh_on_relay(m, now_ms()) ? "ok" : "no", (unsigned)uxTaskGetStackHighWaterMark(task));
    return t;
}

void mesh_tick(void)
{
    static uint32_t relay[NL_MESH_RELAYS], relays;
    static uint64_t next;
    if (!running) return;
    esp_netif_ip_info_t ip = {0};
    esp_netif_get_ip_info(esp_netif_get_handle_from_ifkey("WIFI_STA_DEF"), &ip);
    if (*conf->relay && ip.ip.addr && now_ms() >= next) {
        const struct addrinfo want = {.ai_family = AF_INET, .ai_socktype = SOCK_DGRAM};
        struct addrinfo *a = NULL;
        if (getaddrinfo(conf->relay, NULL, &want, &a) == 0 && a) {
            relays = 0;
            for (struct addrinfo *b = a; b && relays < NL_MESH_RELAYS; b = b->ai_next) relay[relays++] = ((struct sockaddr_in *)b->ai_addr)->sin_addr.s_addr;
        }
        next = now_ms() + (a ? 600000 : 30000);                  // the old address stays when there is no answer
        if (a) freeaddrinfo(a);
    }
    if (ip.ip.addr) nl_mesh_net_addresses(net, ip.ip.addr, relay, relays, conf->relay_port);
}

void mesh_print_invite(void)
{
    static char text[NL_MESH_INVITE_CAP];
    esp_netif_ip_info_t ip = {0};
    esp_netif_get_ip_info(esp_netif_get_handle_from_ifkey("WIFI_STA_DEF"), &ip);
    if (!running || !nl_mesh_invite(nl_mesh_net_mesh(net), text, sizeof text)) { printf("no mesh yet\n"); return; }
    char relay[200] = "";
    if (*conf->relay) snprintf(relay, sizeof relay, "&relay=%s:%u&tcp=%s:%u", conf->relay, conf->relay_port, conf->relay, conf->relay_port);
    printf("%s?direct=" IPSTR ":%u%s\n", text, IP2STR(&ip.ip), udpPort, relay);
    printf("Keep it secret: who has this line can open the station. Slowest save %u ms.\n", (unsigned)slowest);
    memset(text, 0, sizeof text);
}
