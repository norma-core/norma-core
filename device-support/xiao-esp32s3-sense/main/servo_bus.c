#include "servo_bus.h"
#include <stdio.h>
#include "camera.h"
#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "st3215.h"
#ifdef LAMP
#include "lamp.h"
#endif
#include "state.h"

#define PORT UART_NUM_1
#define PIN_TX 43                        // D6
#define PIN_RX 44                        // D7
#ifdef MOTOR_SIM
static const char *TAG = "servo";
bool motor_sim_start(int tx, int rx);    // test/motors/sim.c: motors made of software on the second UART
#endif

static struct st3215 *d;
static TaskHandle_t calTask, busTask;
static SemaphoreHandle_t busy;

static void port_send(void *a, const uint8_t *b, size_t n)
{
    uart_write_bytes(PORT, b, n);
    uart_wait_tx_done(PORT, pdMS_TO_TICKS(20));
}
static size_t port_receive(void *a, uint8_t *b, size_t n, uint32_t ms)
{
    int got = uart_read_bytes(PORT, b, n, pdMS_TO_TICKS(ms) + 1);        // + 1: the first tick is already running
    return got > 0 ? (size_t)got : 0;
}
static void port_drop(void *a) { uart_flush_input(PORT); }
static void take(void *a) { xSemaphoreTake(busy, portMAX_DELAY); }
static void give(void *a) { xSemaphoreGive(busy); }
static void sleep_ms(uint32_t ms) { vTaskDelay(pdMS_TO_TICKS(ms)); }

static void bus_task(void *b)
{
    for (;;) {
        st3215_turn(b);
#ifdef LAMP
        lamp_bus(b);
#endif
    }
}
static void cal_task(void *b) { for (;;) { ulTaskNotifyTake(pdTRUE, portMAX_DELAY); st3215_calibrate(b); } }
static bool start_calibration(struct st_bus *b) { xTaskNotifyGive(calTask); return true; }

bool servo_start(struct nl_store *store, const char *serial)
{
    static const struct nl_clock clock = {clock_wall_ns, clock_mono_ns};
    static char name[32];
    const uart_config_t u = {.baud_rate = 1000000, .data_bits = UART_DATA_8_BITS, .parity = UART_PARITY_DISABLE, .stop_bits = UART_STOP_BITS_1, .source_clk = UART_SCLK_DEFAULT};
    if (uart_driver_install(PORT, 512, 0, 0, NULL, 0) != ESP_OK || uart_param_config(PORT, &u) != ESP_OK ||
        uart_set_pin(PORT, PIN_TX, PIN_RX, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE) != ESP_OK) return false;
    gpio_pullup_en(PIN_RX);                              // quiet when no board is there
    uart_set_rx_full_threshold(PORT, 64);
    uart_set_rx_timeout(PORT, 2);                        // an answer is handed over 20 us after its last byte
    snprintf(name, sizeof name, "%s-uart1", serial);
#ifdef MOTOR_SIM
    snprintf(name, sizeof name, "simulated-motors");
    if (!motor_sim_start(PIN_RX, PIN_TX)) { ESP_LOGE(TAG, "something is wired to the servo pins: no simulation"); return false; }
#endif
    busy = xSemaphoreCreateMutex();
    d = heap_caps_calloc(1, sizeof *d, MALLOC_CAP_SPIRAM);
    if (!busy || !d) return false;
    d->store = store;
    d->clock = &clock;
    d->app_start_id = app_start_id;
    d->lock = take;
    d->unlock = give;
    d->sleep = sleep_ms;
    d->last_state = state_last;
    d->published = state_write;
    d->start_calibration = start_calibration;
#ifdef LAMP
    d->read_only = true;                                 // the lamp keeps its shade off the desk; a raw command would not
#endif
    if (!st3215_init(d)) return false;
    static const struct { const char *name; uint32_t type; } q[] = {{"st3215/rx", 11}, {"st3215/tx", 10}, {"st3215/meta", 12}, {"st3215/inference", 13}, {"commands", 1}};
    for (int i = 0; i < 5; i++) state_add(q[i].name, q[i].type);
    const struct st_bus_info info = {"uart1", name, "Espressif", "XIAO ESP32-S3 UART", 0, 0};
    const struct st_port port = {NULL, port_send, port_receive, port_drop};
    struct st_bus *b = st3215_add(d, &info, &port);
    return b && xTaskCreatePinnedToCoreWithCaps(cal_task, "calibrate", 6144, b, 4, &calTask, 1, MALLOC_CAP_SPIRAM) == pdPASS &&
           xTaskCreatePinnedToCoreWithCaps(bus_task, "servo", 6144, b, 6, &busTask, 1, MALLOC_CAP_SPIRAM) == pdPASS;
}

struct servo_info servo_info(void)
{
    if (!d || !d->buses) return (struct servo_info){0};
    struct st_bus *b = &d->bus[0];
    struct servo_info i = {b->motors, b->echo, b->reads, b->timeouts, b->errors, b->commands, b->lap_us, uxTaskGetStackHighWaterMark(busTask), uxTaskGetStackHighWaterMark(calTask)};
    b->lap_us = 0;
    return i;
}
