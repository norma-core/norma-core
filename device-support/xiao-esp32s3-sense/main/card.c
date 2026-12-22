#include "card.h"
#include <string.h>
#include <sys/stat.h>
#include "camera.h"
#include "driver/gpio.h"
#include "driver/sdspi_host.h"
#include "driver/spi_master.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_rom_sys.h"
#include "esp_vfs_fat.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nl_disk.h"
#include "sdmmc_cmd.h"

static const char *TAG = "card";
#define IO (16 * 1024)
static struct nl_disk *disk;
static struct card_info info;
static SemaphoreHandle_t busy;

static void take(void *a) { xSemaphoreTake(busy, portMAX_DELAY); }
static bool try_take(void *a) { return xSemaphoreTake(busy, 0); }
static void give(void *a) { xSemaphoreGive(busy); }
static uint64_t mono_ms(void) { return clock_mono_ns() / 1000000; }

static void card_task(void *arg)
{
    for (;;) {
        while (nl_disk_step(arg)) {}
        vTaskDelay(pdMS_TO_TICKS(100));                  // several pictures per write are quicker than one by one
    }
}

struct card_info card_info(void)
{
    if (disk) {
        info.written = disk->written;
        info.lost = disk->lost;
        info.errors = disk->errors;
        info.slowest_ms = disk->slowest_ms;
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

bool card_start(struct nl_store *store)
{
    const spi_bus_config_t bus = {.mosi_io_num = MOSI, .miso_io_num = MISO, .sclk_io_num = SCK, .quadwp_io_num = -1, .quadhd_io_num = -1,
                                  .max_transfer_sz = IO};
    sdspi_device_config_t dev = SDSPI_DEVICE_CONFIG_DEFAULT();
    dev.gpio_cs = CS;
    dev.host_id = SPI2_HOST;
    sdmmc_host_t host = SDSPI_HOST_DEFAULT();
    host.slot = SPI2_HOST;
    const esp_vfs_fat_sdmmc_mount_config_t mc = {.format_if_mount_failed = false, .max_files = 24};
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
    uint8_t *io = heap_caps_aligned_alloc(512, IO, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
    disk = heap_caps_calloc(1, sizeof *disk, MALLOC_CAP_SPIRAM);
    busy = xSemaphoreCreateMutex();
    if (!io || !disk || !busy) { ESP_LOGE(TAG, "not enough memory"); disk = NULL; return false; }
    mkdir("/sd/normfs", 0777);
    const struct nl_disk_config c = {.root = "/sd/normfs", .io = io, .io_cap = IO, .step_ms = 15, .sync_ms = 1000, .mono_ms = mono_ms, .lock = take,
                                     .try_lock = try_take, .unlock = give};
    nl_disk_init(disk, &c, store);
    info.ok = true;
    memcpy(info.name, card->cid.name, sizeof info.name - 1);
    card_info();                                         // the first count of free space can take seconds: do it now
    ESP_LOGI(TAG, "%s, %llu of %llu MB free", info.name, info.available >> 20, info.total >> 20);
    return xTaskCreatePinnedToCore(card_task, "card", 6144, store, 4, NULL, 0) == pdPASS;
}
