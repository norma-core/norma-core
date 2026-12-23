#pragma once
// The WS2812 ring of the NC lamp: the effects of its own firmware (hardware/lamp/firmware/esp32-s3, light.cpp), 30 times a second.
// LED 0 is at 12 o'clock seen from the front, clockwise.
#include <stdbool.h>
#include <stdint.h>
#ifndef LED_PIN
#define LED_PIN 3                        // XIAO D2, through 330 ohm
#endif
#ifndef LED_COUNT
#define LED_COUNT 48
#endif
#ifndef LED_START_DEG
#define LED_START_DEG 270                // where the first LED of the strip is, degrees on a clock face
#endif
#ifndef LED_DIR
#define LED_DIR 1                        // 1: the strip runs clockwise
#endif
#define LED_MAX_BRI 153                  // 60 %: 48 LEDs in full white would take 2.9 A from the 5 V converter
#define LED_ROLL_SIGN (-1)
enum light_mode { L_OFF, L_SOLID, L_BREATHE, L_RAINBOW, L_COMET, L_CHASE, L_SCANNER, L_SPARKLE, L_FIRE, L_FOLLOW, L_REACTIVE, L_CLOCK, L_EYE,
                  L_SEARCH, L_NOTHING, L_PARTS, L_AURORA, L_STARS, L_MOOD, L_UPDATE, L_MODES };
struct rgb { float r, g, b; };
struct light {
    enum light_mode mode;
    struct rgb c1, c2;
    uint8_t bri, spd, w;                 // brightness, speed 1..100, width in LEDs
    uint16_t ct;                         // white balance in Kelvin, 6500: as the strip is
    float aim, eye, progress;            // aim: degrees on a clock face. eye: 0 shut .. 1 open
};
bool light_start(void);                  // reads the settings from flash. False: no strip driver
bool light_ok(void);
struct light light_get(void);
void light_set(const struct light *l);
int light_mode_of(const char *name);     // -1: no such mode
const char *light_mode_name(int mode);
void light_motion(float motion, float dir, float roll);                  // from the arm, 50 times a second
void light_flash(struct rgb c, int times);
void light_pixels(uint8_t out[LED_COUNT * 3]);
bool light_idle_set(const char *name, bool show);                        // the look at power-on
const char *light_idle(void);
const char *light_idle_now(void);
int light_idles(void);
const char *light_idle_name(int i);
void light_save(void);                   // writes changed settings to flash. From a task whose stack is in internal RAM

// ---- the effects without the strip (light_fx.c), for the task and for the test on a PC
void fx_frame(const struct light *l, double t, float tod, uint8_t out[LED_COUNT * 3]);           // tod: seconds since midnight, < 0: unknown
void fx_motion(float motion, float dir, float roll);
extern uint32_t (*fx_random)(void);
