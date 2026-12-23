#include "card.h"
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "bootloader_random.h"
#include "camera.h"
#include "driver/gpio.h"
#include "driver/sdspi_host.h"
#include "driver/spi_master.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_rom_sys.h"
#include "esp_vfs_fat.h"
#include "esp_timer.h"
#include "ff.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "diskio_impl.h"
#include "diskio_sdmmc.h"
#include "nl_disk.h"
#include "sector_cache.h"
#include "sdmmc_cmd.h"

static const char *TAG = "card";
#define IO (16 * 1024)
#ifndef ROOT
#define ROOT "/sd/normfs"
#endif
#define SEED ROOT "/.crypto_seed"
static struct nl_disk *disk;
static struct card_info info;
static uint8_t seed[32];
static bool haveSeed;
static SemaphoreHandle_t busy;

static void take(void *a) { xSemaphoreTake(busy, portMAX_DELAY); }
static bool try_take(void *a) { return xSemaphoreTake(busy, 0); }
static void give(void *a) { xSemaphoreGive(busy); }
static uint64_t mono_ms(void) { return clock_mono_ns() / 1000000; }

// The names and sizes in a folder, straight from FAT: through stat every file would cost another way through the folder.
static int drive = -1;
static void list(const char *path, void (*seen)(void *arg, const char *name, uint64_t size), void *arg)
{
    char p[NL_NAME_MAX + 160];
    FF_DIR dir;
    FILINFO f;
    snprintf(p, sizeof p, "%d:%s", drive, path + 3);     // without "/sd"
    if (f_opendir(&dir, p) != FR_OK) return;
    while (f_readdir(&dir, &f) == FR_OK && f.fname[0]) seen(arg, f.fname, f.fsize);
    f_closedir(&dir);
}

#define KEEP_FREE (256ull << 20)                         // for the user's own files, and because a full FAT gets slow
static uint64_t space(void)
{
    uint64_t total, available;
    return esp_vfs_fat_info("/sd", &total, &available) == ESP_OK ? available : UINT64_MAX;
}

static void card_task(void *arg)
{
    for (;;) {
        // Not "until nothing is left": with motors there is always something, and nothing would ever be packed.
        bool behind = true;
        for (int i = 0; i < 8 && behind; i++) behind = nl_disk_step(arg) && disk->behind;
        int64_t since = esp_timer_get_time();
        uint32_t again;
        do again = nl_disk_pack(arg); while (again == 5 && esp_timer_get_time() - since < 60000);         // 5: more to do, and nobody reads
        vTaskDelay(pdMS_TO_TICKS(behind ? 1 : again ? again : 100));     // several pictures per write are quicker than one by one, but only when nothing waits
    }
}

// ---- FAT's small sectors in memory

#define SETS 256                                         // 512 kB: the folders of the video, 4096 files take 128 kB
static struct sector_cache cache;
static bool card_read(void *card, uint8_t *b, uint32_t s, uint32_t n) { return sdmmc_read_sectors(card, b, s, n) == ESP_OK; }
static bool card_write(void *card, const uint8_t *b, uint32_t s, uint32_t n)                   // single sectors are what a cheap card is slow at
{
    int64_t t = esp_timer_get_time();
    bool ok = sdmmc_write_sectors(card, b, s, n) == ESP_OK;
    t = esp_timer_get_time() - t;
    if (n == 1) { info.singles++; info.single_us += (uint64_t)t; } else { info.sectors += n; info.many_us += (uint64_t)t; }
    return ok;
}
static DSTATUS disk_status_(BYTE d) { return 0; }
static DRESULT disk_read_(BYTE d, BYTE *b, DWORD s, UINT n) { return sc_read(&cache, b, s, n) ? RES_OK : RES_ERROR; }
static DRESULT disk_write_(BYTE d, const BYTE *b, DWORD s, UINT n) { return sc_write(&cache, b, s, n) ? RES_OK : RES_ERROR; }
static DRESULT disk_ioctl_(BYTE d, BYTE cmd, void *b)
{
    const sdmmc_card_t *card = cache.card;
    if (cmd == CTRL_SYNC) return RES_OK;                 // every write is on the card when it returns
    if (cmd == GET_SECTOR_COUNT) { *(DWORD *)b = card->csd.capacity; return RES_OK; }
    if (cmd == GET_SECTOR_SIZE) { *(WORD *)b = card->csd.sector_size; return RES_OK; }
    return RES_ERROR;
}

// Takes the place of ESP-IDF's functions for this card. Without memory for it, those stay: only slower.
static void cache_start(sdmmc_card_t *card)
{
    BYTE at = ff_diskio_get_pdrv_card(card);
    if (at == 0xff) return;
    drive = at;
    if (card->csd.sector_size != 512) return;
    cache = (struct sector_cache){.sets = SETS, .read = card_read, .write = card_write, .card = card};
    cache.data = heap_caps_aligned_alloc(64, SETS * SC_WAYS * 512, MALLOC_CAP_SPIRAM);
    cache.line = heap_caps_calloc(SETS * SC_WAYS, sizeof *cache.line, MALLOC_CAP_SPIRAM);
    if (!cache.data || !cache.line) { ESP_LOGW(TAG, "no memory to keep folders"); free(cache.data); free(cache.line); return; }
    static const ff_diskio_impl_t io = {.init = disk_status_, .status = disk_status_, .read = disk_read_, .write = disk_write_, .ioctl = disk_ioctl_};
    ff_diskio_register(drive, &io);
}

// ---- signatures: 0.1 to 1 s each, so a task of low importance makes them

// ML-DSA-65 of mesh-lite
int nl_mldsa_keypair_internal(uint8_t *pk, uint8_t *sk, const uint8_t *seed);
int nl_mldsa_signature_extmu(uint8_t *sig, const uint8_t *mu, const uint8_t *sk);

static struct signer {
    uint8_t mu[64], sig[NL_SIG], sk[4032], pk[1952];
    enum { NOTHING, ASKED, DONE, FAILED } state;
} *signer;
static TaskHandle_t signTask;
static SemaphoreHandle_t signLock;                       // guards state

static void sign_task(void *ready)
{
    uint8_t s[32];
    nl_sign_seed(seed, s);
    signer->state = nl_mldsa_keypair_internal(signer->pk, signer->sk, s) == 0 ? NOTHING : FAILED;
    memset(s, 0, sizeof s);
    xSemaphoreGive(ready);
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
        int e = nl_mldsa_signature_extmu(signer->sig, signer->mu, signer->sk);
        xSemaphoreTake(signLock, portMAX_DELAY);
        signer->state = e == 0 ? DONE : FAILED;
        xSemaphoreGive(signLock);
    }
}

static int sign(void *arg, const uint8_t mu[64], uint8_t sig[NL_SIG])
{
    int r = 0;
    xSemaphoreTake(signLock, portMAX_DELAY);
    if (signer->state != ASKED) {
        bool mine = memcmp(mu, signer->mu, 64) == 0;     // the packer may have given up the file this one was for
        if (mine && signer->state == DONE) { memcpy(sig, signer->sig, NL_SIG); r = 1; }
        else if (mine && signer->state == FAILED) r = -1;
        if (r != 0) {
            signer->state = NOTHING;
        } else {
            memcpy(signer->mu, mu, 64);
            signer->state = ASKED;
            xTaskNotifyGive(signTask);
        }
    }
    xSemaphoreGive(signLock);
    return r;
}

static struct nl_vault *vault_start(void)
{
    static struct nl_vault v = {.sign = sign};
    SemaphoreHandle_t ready = xSemaphoreCreateBinary();
    signLock = xSemaphoreCreateMutex();
    signer = heap_caps_calloc(1, sizeof *signer, MALLOC_CAP_SPIRAM);
    v.work_cap = nl_vault_work();
    v.work = heap_caps_aligned_alloc(64, v.work_cap, MALLOC_CAP_SPIRAM);
    if (!ready || !signLock || !signer || !v.work ||
        xTaskCreatePinnedToCoreWithCaps(sign_task, "sign", 32768, ready, 1, &signTask, 0, MALLOC_CAP_SPIRAM) != pdPASS) return NULL;
    xSemaphoreTake(ready, portMAX_DELAY);
    vSemaphoreDelete(ready);
    if (signer->state == FAILED) return NULL;
    nl_vault_start(&v, seed, signer->pk, sizeof signer->pk);
    return &v;
}

struct card_info card_info(void)
{
    if (disk) {
        info.written = disk->written;
        info.lost = disk->lost;
        info.errors = disk->errors;
        info.slowest_ms = disk->slowest_ms;
        info.file_ms = disk->file_ms;
        info.find_ms = disk->find_ms;
        info.pack_ms = disk->pack_ms;
        info.packed = disk->packed;
        info.dropped = disk->dropped;
        info.cleared = disk->cleared;
        info.hits = cache.hits;
        info.misses = cache.misses;
        info.packed_from = disk->packed_from;
        info.packed_to = disk->packed_to;
        uint64_t total, available;
        if (esp_vfs_fat_info("/sd", &total, &available) == ESP_OK) { info.total = total; info.available = available; }
    }
    return info;
}

#define CS 21
#define SCK 7
#define MISO 8
#define MOSI 9

static int swap_byte(int out)
{
    int in = 0;
    for (int i = 7; i >= 0; i--) {
        gpio_set_level(MOSI, out >> i & 1);
        esp_rom_delay_us(1);
        gpio_set_level(SCK, 1);
        in = in << 1 | gpio_get_level(MISO);
        esp_rom_delay_us(1);
        gpio_set_level(SCK, 0);
    }
    return in;
}

// A reset in the middle of a write leaves the card waiting for the rest of a block, and it does not answer. This gives it the rest
// (the card throws that block away, its checksum is wrong), says "stop", and waits until the card is no longer busy.
static void finish_old_write(void)
{
    const gpio_config_t out = {.pin_bit_mask = 1ull << CS | 1ull << SCK | 1ull << MOSI, .mode = GPIO_MODE_OUTPUT};
    const gpio_config_t in = {.pin_bit_mask = 1ull << MISO, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
    gpio_set_level(CS, 1);
    gpio_config(&out);
    gpio_config(&in);
    gpio_set_level(CS, 0);
    for (int i = 0; i < 520; i++) swap_byte(0xFF);
    swap_byte(0xFD);
    swap_byte(0xFF);
    for (int i = 0; i < 20000 && swap_byte(0xFF) != 0xFF; i++) {}        // up to 0.4 s
    gpio_set_level(CS, 1);
    for (int i = 0; i < 20; i++) swap_byte(0xFF);
    gpio_reset_pin(CS);
    gpio_reset_pin(SCK);
    gpio_reset_pin(MISO);
    gpio_reset_pin(MOSI);
}

// The seed is what all keys and the instance id come from, in the file where the real NormFS has it. Whoever has the card has it too.
static bool load_seed(void)
{
    struct stat st;
    FILE *f;
    if (stat(SEED, &st) == 0) {                          // a bad one is never replaced: all store files depend on it
        f = fopen(SEED, "rb");
        bool ok = f && st.st_size == 32 && fread(seed, 1, 32, f) == 32;
        if (f) fclose(f);
        if (!ok) ESP_LOGE(TAG, "%s cannot be read: no store files", SEED);
        return ok;
    }
    if (errno != ENOENT) return false;
    bootloader_random_enable();                          // Wi-Fi is not on yet, so the random numbers need this
    esp_fill_random(seed, sizeof seed);
    bootloader_random_disable();
    f = fopen(ROOT "/seed.new", "wb");
    bool ok = f && fwrite(seed, 1, 32, f) == 32 && fflush(f) == 0 && fsync(fileno(f)) == 0;
    if (f) ok = fclose(f) == 0 && ok;
    ok = ok && rename(ROOT "/seed.new", SEED) == 0;
    if (!ok) ESP_LOGE(TAG, "%s cannot be written: no store files", SEED); else ESP_LOGI(TAG, "a new key for this card");
    return ok;
}

static void folder_of(const uint8_t id[32], char out[sizeof ROOT + 65])
{
    size_t n = (size_t)sprintf(out, ROOT "/");
    for (int i = 0; i < 32; i++) n += (size_t)sprintf(out + n, "%02x", id[i]);
}

bool card_open(uint8_t id[32])
{
    const spi_bus_config_t bus = {.mosi_io_num = MOSI, .miso_io_num = MISO, .sclk_io_num = SCK, .quadwp_io_num = -1, .quadhd_io_num = -1,
                                  .max_transfer_sz = IO};
    sdspi_device_config_t dev = SDSPI_DEVICE_CONFIG_DEFAULT();
    dev.gpio_cs = CS;
    dev.host_id = SPI2_HOST;
    sdmmc_host_t host = SDSPI_HOST_DEFAULT();
    host.slot = SPI2_HOST;
    const esp_vfs_fat_sdmmc_mount_config_t mc = {.format_if_mount_failed = false, .max_files = 32};
    sdmmc_card_t *card;
    esp_err_t e = ESP_FAIL;
    for (int i = 0; i < 5 && e != ESP_OK; i++) {
        if (i > 0) { ESP_LOGW(TAG, "no answer (%s), again", esp_err_to_name(e)); vTaskDelay(pdMS_TO_TICKS(200)); }
        finish_old_write();
        e = spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO);
        if (e != ESP_OK) continue;
        e = esp_vfs_fat_sdspi_mount("/sd", &host, &dev, &mc, &card);
        if (e != ESP_OK) spi_bus_free(SPI2_HOST);
    }
    if (e != ESP_OK) { ESP_LOGE(TAG, "no card (%s): queues live in memory only", esp_err_to_name(e)); return false; }
    cache_start(card);
    info.ok = true;
    memcpy(info.name, card->cid.name, sizeof info.name - 1);
    mkdir(ROOT, 0777);
    haveSeed = load_seed();
    if (haveSeed) {
        char old[sizeof ROOT + 65], now[sizeof ROOT + 65];
        struct stat st;
        folder_of(id, old);
        nl_instance_id(seed, id);
        folder_of(id, now);
        // Recordings from before the card had a key: log files do not know the id, so the folder only gets its new name.
        if (stat(old, &st) == 0 && stat(now, &st) != 0) ESP_LOGI(TAG, "old recordings: %s", rename(old, now) == 0 ? "taken over" : strerror(errno));
    }
    return true;
}

bool card_start(struct nl_store *store)
{
    if (!info.ok) return false;
    uint8_t *io = heap_caps_aligned_alloc(512, IO, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    disk = heap_caps_calloc(1, sizeof *disk, MALLOC_CAP_SPIRAM);
    busy = xSemaphoreCreateMutex();
    if (!io || !disk || !busy) { ESP_LOGE(TAG, "not enough memory"); disk = NULL; return false; }
    struct nl_vault *vault = haveSeed ? vault_start() : NULL;
    if (haveSeed && !vault) ESP_LOGE(TAG, "not enough memory for store files");
    const struct nl_disk_config c = {.root = ROOT, .io = io, .io_cap = IO, .step_ms = 15, .sync_ms = 600, .gather_ms = 400, .mono_ms = mono_ms, .lock = take,
                                     .try_lock = try_take, .unlock = give, .list = drive >= 0 ? list : NULL, .space = space, .keep_free = KEEP_FREE, .vault = vault};
    nl_disk_init(disk, &c, store);
    card_info();                                         // the first count of free space can take seconds: do it now
    ESP_LOGI(TAG, "%s, %llu of %llu MB free, %d kHz", info.name, info.available >> 20, info.total >> 20, ((const sdmmc_card_t *)cache.card)->real_freq_khz);
    return xTaskCreatePinnedToCore(card_task, "card", 8192, store, 4, NULL, 0) == pdPASS;
}
