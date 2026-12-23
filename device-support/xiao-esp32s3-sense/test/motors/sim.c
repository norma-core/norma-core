// Eight simulated ST3215 motors on UART2, joined to the servo pins inside the chip. Only for a test build: idf.py -DMOTOR_SIM=1 build
#include <string.h>
#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_rom_gpio.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "soc/gpio_sig_map.h"

#ifdef LAMP
#define N 5
#define QUICKER 1
#else
#define N 8
#define QUICKER 3                        // than real ones, so that a test is short
#endif
static struct { uint8_t r[0x47], wait[8], waiting; float raw, low, high, speed; int64_t t; } m[N];
#ifdef LAMP
static const float place[N][3] = {{0, 4095, 1900}, {0, 4095, 2160}, {0, 4095, 1422}, {0, 4095, 2275}, {0, 4095, 1934}};      // the arm leans somewhere
#else
static const float place[N][3] = {{700, 3400, 1800}, {900, 3000, 1000}, {1000, 3300, 1100}, {500, 2700, 2500}, {100, 3900, 2000}, {3500, 6100, 4500}, {300, 3700, 1500}, {1900, 3500, 2000}};
#endif

static int shown(int i) { int o = (int16_t)(m[i].r[0x1F] | m[i].r[0x20] << 8); return (((int)(m[i].raw + 0.5f) - o) % 4096 + 4096) % 4096; }
static void word(uint8_t *p, int v) { p[0] = (uint8_t)v; p[1] = (uint8_t)(v >> 8); }
static void look(int i)
{
    uint8_t *r = m[i].r;
    int64_t now = esp_timer_get_time();
    float dt = (float)(now - m[i].t) * 1e-6f, v = 0;
    m[i].t = now;
    int far = (r[0x2A] | r[0x2B] << 8) - shown(i);
    if (r[0x28] && far) {
        v = (float)(r[0x2E] | r[0x2F] << 8);
        if (v == 0) v = 3000;
        v *= QUICKER;
        float step = v * dt, to;
        if (step > (float)(far > 0 ? far : -far)) step = (float)(far > 0 ? far : -far);
        to = m[i].raw + (far > 0 ? step : -step);
        to = to < m[i].low ? m[i].low : to > m[i].high ? m[i].high : to;
        if (to - m[i].raw < 0.01f && m[i].raw - to < 0.01f) v = 0;
        m[i].raw = to;
    }
    word(r + 0x38, shown(i));
    word(r + 0x3A, (int)v | (far < 0 && v > 0 ? 0x8000 : 0));
}
static void put(int i, const uint8_t *p, int n)          // address, data
{
    uint8_t *r = m[i].r, on = r[0x28];
    look(i);
    if (n < 1 || p[0] + n - 1 > 0x47) return;
    memcpy(r + p[0], p + 1, (size_t)n - 1);
    if (p[0] <= 0x2A && 0x2A < p[0] + n - 1) r[0x28] = 1;
    else if (r[0x28] && !on) word(r + 0x2A, shown(i));
}

static void sim_task(void *a)
{
    static uint8_t b[300], out[100];
    for (;;) {
        if (uart_read_bytes(UART_NUM_2, b, 1, portMAX_DELAY) != 1 || b[0] != 0xFF) continue;
        if (uart_read_bytes(UART_NUM_2, b + 1, 3, 3) != 3 || b[1] != 0xFF || b[3] < 2 || uart_read_bytes(UART_NUM_2, b + 4, b[3], 5) != b[3]) continue;
        int n = b[3] - 2, len = 0;
        const uint8_t *p = b + 5;
        uint8_t c = 0;
        for (int i = 2; i < n + 6; i++) c += b[i];
        if (c != 0xFF) continue;
        if (b[4] == 0x83) { for (int k = 2; k + p[1] < n; k += p[1] + 1) if (p[k] && p[k] <= N) { uint8_t w[64] = {p[0]}; memcpy(w + 1, p + k + 1, p[1]); put(p[k] - 1, w, p[1] + 1); } continue; }
        if (b[2] == 0 || b[2] > N) continue;
        int i = b[2] - 1;
        look(i);
        if (b[4] == 2 && p[0] + p[1] <= 0x47) memcpy(out + 5, m[i].r + p[0], (size_t)(len = p[1]));
        if (b[4] == 3) put(i, p, n);
        if (b[4] == 4 && n <= 8) { memcpy(m[i].wait, p, (size_t)n); m[i].waiting = (uint8_t)n; }
        if (b[4] == 5 && m[i].waiting) { put(i, m[i].wait, m[i].waiting); m[i].waiting = 0; }
        if (b[4] == 6) memset(m[i].r + 0x28, 0, 0x10);
        out[0] = out[1] = 0xFF; out[2] = b[2]; out[3] = (uint8_t)(len + 2); out[4] = 0;
        c = 0;
        for (int k = 2; k < 5 + len; k++) c += out[k];
        out[5 + len] = (uint8_t)~c;
        uart_write_bytes(UART_NUM_2, out, (size_t)len + 6);
    }
}

static bool is_free(int pin)                             // follows weak resistors both ways: nothing drives it
{
    gpio_set_direction(pin, GPIO_MODE_INPUT);
    gpio_set_pull_mode(pin, GPIO_PULLUP_ONLY);
    vTaskDelay(2);
    bool up = gpio_get_level(pin);
    gpio_set_pull_mode(pin, GPIO_PULLDOWN_ONLY);
    vTaskDelay(2);
    bool down = !gpio_get_level(pin);
    gpio_set_pull_mode(pin, GPIO_PULLUP_ONLY);
    return up && down;
}

bool motor_sim_start(int tx, int rx)
{
    if (!is_free(tx)) return false;                      // the only pin that the simulation drives
    for (int i = 0; i < N; i++) {
        m[i].low = place[i][0]; m[i].high = place[i][1]; m[i].raw = place[i][2];
        m[i].r[0] = 9; m[i].r[3] = 9; m[i].r[5] = (uint8_t)(i + 1); m[i].r[0x3E] = 50; m[i].r[0x3F] = 31;
    }
    const uart_config_t u = {.baud_rate = 1000000, .data_bits = UART_DATA_8_BITS, .stop_bits = UART_STOP_BITS_1, .source_clk = UART_SCLK_DEFAULT};
    if (uart_driver_install(UART_NUM_2, 512, 512, 0, NULL, 0) != ESP_OK || uart_param_config(UART_NUM_2, &u) != ESP_OK) return false;
    uart_set_rx_timeout(UART_NUM_2, 2);
    gpio_set_direction(tx, GPIO_MODE_INPUT_OUTPUT);
    gpio_set_direction(rx, GPIO_MODE_INPUT_OUTPUT);
    esp_rom_gpio_connect_out_signal(rx, U1TXD_OUT_IDX, false, false);
    esp_rom_gpio_connect_in_signal(rx, U2RXD_IN_IDX, false);
    esp_rom_gpio_connect_out_signal(tx, U2TXD_OUT_IDX, false, false);
    esp_rom_gpio_connect_in_signal(tx, U1RXD_IN_IDX, false);
    return xTaskCreatePinnedToCore(sim_task, "sim", 4096, NULL, 7, NULL, 0) == pdPASS;
}
