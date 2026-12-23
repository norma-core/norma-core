#pragma once
// Just enough of ESP-IDF to compile the lamp's own light.cpp on a PC
#include <cstdint>
#include <cstddef>
#include <cstring>
typedef int esp_err_t; typedef void *SemaphoreHandle_t, *led_strip_handle_t; typedef uint32_t TickType_t, nvs_handle_t;
#define ESP_OK 0
#define ESP_LOGI(...) (void)TAG
#define ESP_LOGE(...) (void)TAG
#define portMAX_DELAY 0
#define pdMS_TO_TICKS(x) (x)
enum { NVS_READWRITE, NVS_READONLY, LED_MODEL_WS2812, LED_STRIP_COLOR_COMPONENT_FMT_GRB, RMT_CLK_SRC_DEFAULT };
struct led_strip_config_t { int strip_gpio_num, max_leds, led_model, color_component_format; struct { bool invert_out; } flags; };
struct led_strip_rmt_config_t { int clk_src, resolution_hz, mem_block_symbols; struct { bool with_dma; } flags; };
uint32_t esp_random(); int64_t esp_timer_get_time();
static inline SemaphoreHandle_t xSemaphoreCreateMutex() { return nullptr; }
static inline void xSemaphoreTake(void *, int) {}
static inline void xSemaphoreGive(void *) {}
static inline TickType_t xTaskGetTickCount() { return 0; }
static inline void vTaskDelayUntil(TickType_t *, int) {}
static inline void xTaskCreatePinnedToCore(void (*)(void *), const char *, int, void *, int, void *, int) {}
static inline int led_strip_new_rmt_device(void *, void *, void *) { return 0; }
static inline void led_strip_set_pixel(void *, int, int, int, int) {}
static inline void led_strip_refresh(void *) {}
static inline void led_strip_clear(void *) {}
static inline const char *esp_err_to_name(int) { return ""; }
static inline int nvs_open(const char *, int, nvs_handle_t *) { return 1; }
static inline int nvs_get_u16(nvs_handle_t, const char *, uint16_t *) { return 1; }
static inline int nvs_get_str(nvs_handle_t, const char *, char *, size_t *) { return 1; }
static inline int nvs_set_str(nvs_handle_t, const char *, const char *) { return 1; }
static inline int nvs_set_u16(nvs_handle_t, const char *, uint16_t) { return 1; }
static inline int nvs_commit(nvs_handle_t) { return 0; }
static inline void nvs_close(nvs_handle_t) {}
