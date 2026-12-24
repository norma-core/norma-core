#pragma once
// How the NC lamp's arm of 5 ST3215 servos moves: poses, gestures, limits, torque, the hold test. The numbers and the rules are those of the
// lamp's own firmware (hardware/lamp/firmware/esp32-s3, servo.cpp). Plain C without ESP-IDF: test/lamp runs it on a PC.
// Everything here runs with the caller's lock held; lm_tick is the only one that talks to the motors.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define LM_JOINTS 5
enum { LM_YAW, LM_SHOULDER, LM_ELBOW, LM_WRIST, LM_ROLL };
#define LM_FLOOR_MM 15.0f                // no pose brings the rim of the shade lower than this
#define LM_HOLD_FLOOR_MM 40.0f
#define LM_HOLD_MAX_MS 15000
#define LM_HOLD_MAX_DEG 4.0f
#define LM_HOLD_MAX_LOAD 50              // the shoulder's gearbox holds up to about 48 without power

struct lm_reading { bool online, ok; int16_t ticks, speed, load, current; uint8_t volt10, temp; };      // online: the motor is on the bus. ok: it answered the last time
struct lm_bus {                          // the wire. Called from lm_tick only
    void *arg;
    bool (*read)(void *arg, int joint, struct lm_reading *r);               // a fresh look
    bool (*torque)(void *arg, int joint, bool on);
    bool (*hold_here)(void *arg, int joint, int16_t ticks);                 // the goal, before torque goes on
    void (*move)(void *arg, const uint8_t *joints, int n, uint8_t acc, const uint16_t *ticks, const uint16_t *speed);       // all in one packet
};

// What a gesture does to the light. mode: a name of light.h, NULL: nothing
struct lm_cue { const char *mode; uint8_t r, g, b, spd, w; float eye, aim; };
struct lm_joint { const char *name; uint8_t id; int8_t sign; float centre, lo, hi; };
extern const struct lm_joint lm_joint[LM_JOINTS];

enum lm_hold_result { LM_NONE, LM_RUNNING, LM_HELD, LM_MOVED, LM_CANCELLED };
struct lm_hold { enum lm_hold_result result; int joint; float drift[LM_JOINTS], max_deg; uint32_t ms, want_ms; };
struct lm_action;
struct lamp_motion {
    struct lm_bus bus;
    void (*cue)(const struct lm_cue *c);                 // a gesture sets the light
    void (*light)(bool save);                            // true: keep the light as it is, a gesture begins. false: bring that back
    struct lm_reading now[LM_JOINTS];                    // the newest reading; the owner fills it in before lm_tick
    float target[LM_JOINTS], sent[LM_JOINTS];
    bool torque;                                         // as the motors are
    bool holds[LM_JOINTS];                               // this motor was read and holds its place: only such motors are moved
    bool started, floor_blocked;
    uint16_t speed;
    uint8_t acc;
    struct lm_hold hold;
    // inside
    int want_torque;                                     // -1: nothing to do, else for the next tick
    bool off_pending, light_kept, hold_start;
    const struct lm_action *act;
    int key;
    uint64_t key_at, hold_at;
    uint32_t key_ms;
    float base[LM_JOINTS];
    int16_t hold_from[LM_JOINTS];
};

void lm_init(struct lamp_motion *m);                     // set bus, cue and light after it
// The first look at the arm: targets are where it stands, nothing moves. want_on: the switch as it was before the last power off
void lm_start(struct lamp_motion *m, bool torque_found, bool want_on);
void lm_tick(struct lamp_motion *m, uint64_t ms);        // every 20 ms

float lm_deg(int joint, int ticks);
int16_t lm_ticks(int joint, float deg);
float lm_floor_mm(const float q[LM_JOINTS]);             // the height of the shade's rim over the desk
bool lm_pose(struct lamp_motion *m, const float q[LM_JOINTS], const bool has[LM_JOINTS]);                // false: the shade would hit the desk, nothing moves
bool lm_play(struct lamp_motion *m, const char *name);   // "" or NULL: stop. False: no such action
const char *lm_playing(const struct lamp_motion *m);     // "": nothing
void lm_torque(struct lamp_motion *m, bool on);          // off: at once in a safe pose, else after a move to "desk"
bool lm_safe(const struct lamp_motion *m);               // stands in a pose that holds without power
void lm_speed(struct lamp_motion *m, int speed, int acc);                                                // -1: stays
bool lm_hold_test(struct lamp_motion *m, float max_deg, uint32_t ms, char *why, size_t cap);             // false: why not
bool lm_near(const struct lamp_motion *m, float *motion, float *dir, float *roll);                       // for the "reactive" light

int lm_actions(void);
const char *lm_action_name(int i);
bool lm_action_safe(int i);
const float *lm_action_pose(int i);                      // of the first key: NAN where a joint stays
