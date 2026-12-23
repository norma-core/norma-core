#include "lamp_motion.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PER_DEG (4096.0f / 360.0f)
#define ROLL_SIGN (-1)                   // the ring turns with the head

// 2048 ticks is the middle of every servo, written into it when the lamp was assembled. Shoulder 90 points up.
const struct lm_joint lm_joint[LM_JOINTS] = {
    {"yaw",      1, -1,  0, -90,  90},
    {"shoulder", 2,  1, 90,  35, 135},
    {"elbow",    3,  1,  0, -80,  40},
    {"wrist",    4,  1,  0, -30, 100},
    {"roll",     5, -1,  0, -80,  80},
};

static float fmin_(float a, float b) { return a < b ? a : b; }
static float fmax_(float a, float b) { return a > b ? a : b; }
static float within(int j, float v) { return fmin_(fmax_(v, lm_joint[j].lo), lm_joint[j].hi); }
int16_t lm_ticks(int j, float deg)
{
    long t = 2048 + lroundf((float)lm_joint[j].sign * (deg - lm_joint[j].centre) * PER_DEG);
    return (int16_t)(t < 0 ? 0 : t > 4095 ? 4095 : t);
}
float lm_deg(int j, int ticks) { return lm_joint[j].centre + (float)(lm_joint[j].sign * (ticks - 2048)) / PER_DEG; }

// From the CAD: shoulder axis at 108 mm, two links of 130, 80.3 from the wrist to the cup, 89 to the mouth of the shade, its radius 55
float lm_floor_mm(const float q[LM_JOINTS])
{
    const float rad = 3.14159265f / 180;
    float a1 = q[LM_SHOULDER] * rad, a2 = a1 + q[LM_ELBOW] * rad, a3 = a2 + q[LM_WRIST] * rad;
    return 108.0f + 130.0f * sinf(a1) + 130.0f * sinf(a2) + 80.3f * sinf(a3) - 89.0f * cosf(a3) - 55.0f;
}

// ---- actions: keys in degrees

struct key { float q[LM_JOINTS]; uint16_t ms; bool rel; uint8_t acc; const struct lm_cue *cue; };        // rel: from where the action began
struct lm_action { const char *name; const struct key *keys; uint8_t n; bool keep, safe; };              // keep: stays there. safe: stands without power

#define WARM 255, 177, 92
#define WHITE 255, 235, 200
#define VIOLET 170, 60, 255
#define AMBER 75, 35, 0
static const struct lm_cue
    c_warm = {"solid", WARM, 40, 6, 1, 90}, c_desk = {"follow", WARM, 40, 14, 1, 180}, c_read = {"solid", WHITE, 40, 6, 1, 90},
    c_shut = {"eye", WHITE, 100, 6, 0, 90}, c_open = {"eye", WHITE, 30, 6, 1, 90}, c_awake = {"eye", WHITE, 100, 6, 1, 90},
    c_scan = {"scanner", 40, 160, 255, 60, 5, 1, 90}, c_spin = {"rainbow", WARM, 80, 6, 1, 90}, c_happy = {"sparkle", 255, 200, 40, 90, 6, 1, 90},
    c_no = {"solid", 255, 16, 0, 40, 6, 1, 90}, c_yes = {"solid", 16, 255, 40, 40, 6, 1, 90}, c_pshut = {"eye", VIOLET, 100, 6, 0, 90},
    c_phalf = {"eye", VIOLET, 40, 6, 0.35f, 90}, c_pwide = {"eye", VIOLET, 60, 6, 1, 90}, c_warn = {"solid", AMBER, 40, 6, 1, 90},
    c_warn0 = {"solid", 12, 5, 0, 40, 6, 1, 90}, c_calm = {"solid", 5, 75, 12, 40, 6, 1, 90};

#define _ NAN
#define HOLD _, _, _, _, _
static const struct key
    // Poses that stand without power, measured: all loads 0 or small. They leave the light as it is.
    k_desk[] = {{{0, 110, -40, -30, 0}, 2500, false, 0, NULL}},
    k_rest[] = {{{0, 133, -78, -15, 0}, 2500, false, 0, NULL}},
    k_close[] = {{{0, 110, -60, -30, 0}, 2000, false, 0, NULL}},
    k_far[] = {{{0, 110, -60, 0, 0}, 2000, false, 0, NULL}},
    k_down[] = {{{0, 110, -80, -30, 0}, 2000, false, 0, NULL}},
    k_ahead[] = {{{0, 80, 40, -30, 0}, 2000, false, 0, NULL}},
    k_ceiling[] = {{{0, 95, 0, 80, 0}, 2000, false, 0, NULL}},
    k_up[] = {{{0, 90, 0, 0, 0}, 1500, false, 0, &c_warm}},
    k_lookdown[] = {{{0, 80, -70, 70, 0}, 2000, false, 0, &c_desk}},
    k_reach[] = {{{0, 35, 40, -30, 0}, 2000, false, 0, &c_read}},
    k_wake[] = {{{0, 80, -70, 70, 0}, 2500, false, 0, &c_shut}, {{HOLD}, 1400, false, 0, &c_open}, {{_, _, _, _, 35}, 900, false, 0, NULL},
                {{HOLD}, 500, false, 0, NULL}, {{_, _, _, _, -35}, 1000, false, 0, NULL}, {{HOLD}, 500, false, 0, NULL},
                {{_, _, _, _, 0}, 800, false, 0, NULL}, {{HOLD}, 140, false, 0, &c_shut}, {{HOLD}, 700, false, 0, &c_awake}},
    k_scan[] = {{{-70, _, _, _, -20}, 1600, false, 0, &c_scan}, {{_, _, _, 60, _}, 500, false, 0, NULL}, {{_, _, _, 70, _}, 500, false, 0, NULL},
                {{70, _, _, _, 20}, 2200, false, 0, NULL}, {{_, _, _, 60, _}, 500, false, 0, NULL}, {{_, _, _, 70, _}, 500, false, 0, NULL},
                {{0, _, _, _, 0}, 1400, false, 0, NULL}},
    k_spin[] = {{{0, 90, 0, 0, 0}, 1500, false, 0, &c_spin}, {{80, _, _, _, -80}, 1300, false, 0, NULL}, {{-80, _, _, _, 80}, 2200, false, 0, NULL},
                {{0, _, _, _, 0}, 1300, false, 0, NULL}},
    k_bounce[] = {{{_, 100, -15, _, _}, 300, false, 0, &c_happy}, {{_, 80, 15, _, _}, 300, false, 0, NULL}, {{_, 100, -15, _, _}, 300, false, 0, NULL},
                  {{_, 80, 15, _, _}, 300, false, 0, NULL}, {{0, 90, 0, 0, 0}, 500, false, 0, NULL}},
    k_no[] = {{{-12, _, _, _, _}, 260, true, 150, &c_no}, {{12, _, _, _, _}, 300, true, 150, NULL}, {{-12, _, _, _, _}, 300, true, 150, NULL},
              {{12, _, _, _, _}, 300, true, 150, NULL}, {{0, _, _, _, _}, 260, true, 150, NULL}},
    k_yes[] = {{{_, _, _, 15, _}, 280, true, 150, &c_yes}, {{_, _, _, -8, _}, 300, true, 150, NULL}, {{_, _, _, 15, _}, 300, true, 150, NULL},
               {{_, _, _, -8, _}, 300, true, 150, NULL}, {{_, _, _, 0, _}, 280, true, 150, NULL}},
    k_peek[] = {{{0, 100, -80, 90, 0}, 1800, false, 0, &c_pshut}, {{HOLD}, 800, false, 0, &c_phalf}, {{-35, _, _, _, -30}, 700, false, 0, NULL},
                {{HOLD}, 600, false, 0, NULL}, {{35, _, _, _, 30}, 900, false, 0, NULL}, {{HOLD}, 600, false, 0, &c_pwide},
                {{0, _, _, _, 0}, 800, false, 0, NULL}, {{0, 90, 0, 0, 0}, 1200, false, 0, NULL}},
    k_warning[] = {{{0, 100, -20, 20, 0}, 600, false, 0, &c_warn}, {{15, _, _, _, _}, 200, false, 150, &c_warn0}, {{-15, _, _, _, _}, 200, false, 150, &c_warn},
                   {{15, _, _, _, _}, 200, false, 150, &c_warn0}, {{-15, _, _, _, _}, 200, false, 150, &c_warn}, {{15, _, _, _, _}, 200, false, 150, &c_warn0},
                   {{0, _, _, _, _}, 200, false, 150, &c_warn}, {{HOLD}, 300, false, 150, &c_warn0}, {{HOLD}, 300, false, 150, &c_warn},
                   {{0, 90, 0, 0, 0}, 900, false, 0, NULL}},
    k_resolved[] = {{{0, 95, -15, 15, 0}, 500, false, 0, &c_warn}, {{0, 80, -30, 30, 0}, 1200, false, 0, &c_calm}, {{HOLD}, 400, false, 0, NULL},
                    {{_, _, _, 42, _}, 350, false, 0, NULL}, {{_, _, _, 30, _}, 350, false, 0, NULL}, {{HOLD}, 300, false, 0, NULL},
                    {{0, 90, 0, 0, 0}, 1000, false, 0, NULL}};
#undef HOLD
#undef _
#define A(n, keep, safe) {#n, k_##n, sizeof k_##n / sizeof *k_##n, keep, safe}
static const struct lm_action actions[] = {A(desk, true, true), A(rest, true, true), A(close, true, true), A(far, true, true), A(down, true, true),
    A(ahead, true, true), A(ceiling, true, true), A(up, true, false), A(lookdown, true, false), A(reach, true, false), A(wake, false, false),
    A(scan, false, false), A(spin, false, false), A(bounce, false, false), A(no, false, false), A(yes, false, false), A(peek, false, false),
    A(warning, false, false), A(resolved, false, false)};
#undef A
#define ACTIONS ((int)(sizeof actions / sizeof *actions))
#define DESK (&actions[0])               // after every gesture, and before torque off in a pose that is not safe

int lm_actions(void) { return ACTIONS; }
const char *lm_action_name(int i) { return actions[i].name; }
bool lm_action_safe(int i) { return actions[i].safe; }
const float *lm_action_pose(int i) { return actions[i].keys[0].q; }
const char *lm_playing(const struct lamp_motion *m) { return m->act ? m->act->name : ""; }

// ---- to the motors, from lm_tick only

// All joints arrive together after ms (0: at the normal speed). The motors speed up by acc x 100 ticks/s^2, so the top speed is
// chosen for a ramp that ends in time. Returns how long the slowest one really takes.
static uint32_t push(struct lamp_motion *m, uint32_t ms, bool force, uint8_t acc)
{
    bool changed = force;
    for (int j = 0; j < LM_JOINTS; j++) if (fabsf(m->target[j] - m->sent[j]) > 0.05f) changed = true;
    if (!changed || !m->torque) return 0;
    uint8_t which[LM_JOINTS], a8 = acc ? acc : m->acc;
    uint16_t ticks[LM_JOINTS], speed[LM_JOINTS];
    int n = 0;
    float a = fmax_(a8, 1) * 100.0f, need = 0;
    for (int j = 0; j < LM_JOINTS; j++) {
        if (m->holds[j]) {
            float dist = fabsf(m->target[j] - m->sent[j]) * PER_DEG;
            speed[n] = m->speed;
            if (ms > 0 && dist > 0.5f) {
                float t = (float)ms / 1000.0f, disc = t * t - 4 * dist / a;
                float v = disc >= 0 ? (t - sqrtf(disc)) * a / 2 : sqrtf(dist * a);
                speed[n] = (uint16_t)fmin_(fmax_(v, 60), 2500);
                need = fmax_(need, dist / speed[n] + speed[n] / a);
            }
            ticks[n] = (uint16_t)lm_ticks(j, m->target[j]);
            which[n++] = (uint8_t)j;
        }
        m->sent[j] = m->target[j];
    }
    if (n) m->bus.move(m->bus.arg, which, n, a8, ticks, speed);
    return (uint32_t)(need * 1000);
}

// Every motor holds the place where it is now, so nothing jumps. One that does not say where it is, or was away for a moment and
// comes back without power, gets its turn in a later tick and is not moved before.
static void take_over(struct lamp_motion *m)
{
    for (int j = 0; j < LM_JOINTS; j++) {
        if (!m->now[j].online) m->holds[j] = false;
        if (!m->torque || !m->now[j].online || m->holds[j]) continue;
        struct lm_reading r;
        if (!m->bus.read(m->bus.arg, j, &r) || !m->bus.hold_here(m->bus.arg, j, r.ticks) || !m->bus.torque(m->bus.arg, j, true)) continue;
        m->now[j] = r;
        m->target[j] = m->sent[j] = lm_deg(j, r.ticks);
        m->holds[j] = true;
    }
}

static void switch_torque(struct lamp_motion *m, bool on)
{
    m->torque = on;
    memset(m->holds, 0, sizeof m->holds);
    if (on) { take_over(m); return; }
    for (int j = 0; j < LM_JOINTS; j++) for (int i = 0; i < 3 && m->now[j].online && !m->bus.torque(m->bus.arg, j, false); i++) {}
}

// ---- actions

static void end_action(struct lamp_motion *m)            // over, stopped, replaced or refused: a gesture gives the light back
{
    if (m->act && !m->act->keep && m->light_kept && m->light) m->light(false);
    m->act = NULL;
    m->light_kept = false;
}

static void apply_key(struct lamp_motion *m, uint64_t ms)
{
    const struct key *k = &m->act->keys[m->key];
    float q[LM_JOINTS];
    for (int j = 0; j < LM_JOINTS; j++) q[j] = isnan(k->q[j]) ? m->target[j] : within(j, k->rel ? m->base[j] + k->q[j] : k->q[j]);
    if (lm_floor_mm(q) < LM_FLOOR_MM) {
        m->floor_blocked = true;
        end_action(m);
        if (m->off_pending) m->want_torque = 0;          // "desk" is refused: off where it is
        m->off_pending = false;
        return;
    }
    memcpy(m->target, q, sizeof q);
    if (k->cue && m->cue) m->cue(k->cue);
    uint32_t need = push(m, k->ms, true, k->acc);
    m->key_ms = need > k->ms ? need + 60 : k->ms;
    m->key_at = ms;
}

static void begin(struct lamp_motion *m, const struct lm_action *a)
{
    end_action(m);
    m->off_pending = false;                              // a new wish; lm_torque sets it again after this
    m->floor_blocked = false;
    if (m->light) m->light(true);
    m->light_kept = true;
    m->act = a;
    m->key = -1;                                         // lm_tick does the first key
    memcpy(m->base, m->target, sizeof m->base);
}

static void tick_action(struct lamp_motion *m, uint64_t ms)
{
    if (!m->act || (m->key >= 0 && ms - m->key_at < m->key_ms)) return;
    if (m->off_pending && m->key == m->act->n - 1 && ms - m->key_at < m->key_ms + 3000)            // a loaded arm is slower than reckoned: let go when it is there
        for (int j = 0; j < LM_JOINTS; j++) if (m->now[j].online && m->now[j].ok && (abs(m->now[j].speed) > 20 || fabsf(lm_deg(j, m->now[j].ticks) - m->target[j]) > 3)) return;
    if (++m->key < m->act->n) { apply_key(m, ms); return; }
    bool gesture = !m->act->keep, off = m->act == DESK && m->off_pending;
    end_action(m);
    m->off_pending = false;
    if (off) switch_torque(m, false);
    else if (gesture) { begin(m, DESK); m->key = 0; apply_key(m, ms); }
}

// ---- hold test: the motors go off where the arm is and come back when a joint moves

static void tick_hold(struct lamp_motion *m, uint64_t ms)
{
    struct lm_hold *h = &m->hold;
    if (m->hold_start) {
        m->hold_start = false;
        for (int j = 0; j < LM_JOINTS; j++) {
            struct lm_reading r;
            if (m->now[j].online && m->bus.read(m->bus.arg, j, &r)) m->now[j] = r;
            m->hold_from[j] = m->now[j].ticks;
        }
        m->hold_at = ms;
        switch_torque(m, false);
        return;
    }
    if (h->result != LM_RUNNING) return;
    int trip = -1;
    for (int j = 0; j < LM_JOINTS; j++) {
        if (!m->now[j].online || !m->now[j].ok) continue;
        h->drift[j] = (float)(lm_joint[j].sign * (m->now[j].ticks - m->hold_from[j])) / PER_DEG;
        if (trip < 0 && fabsf(h->drift[j]) > h->max_deg) trip = j;
    }
    h->ms = (uint32_t)(ms - m->hold_at);
    if (trip < 0 && h->ms < h->want_ms) return;
    h->joint = trip;
    h->result = trip < 0 ? LM_HELD : LM_MOVED;
    switch_torque(m, true);
}

// ---- what others call

void lm_init(struct lamp_motion *m)
{
    memset(m, 0, sizeof *m);
    m->speed = 900;
    m->acc = 40;
    m->want_torque = -1;
    m->hold.joint = -1;
    for (int j = 0; j < LM_JOINTS; j++) m->target[j] = m->sent[j] = lm_joint[j].centre;
}

void lm_start(struct lamp_motion *m, bool torque_found, bool want_on)
{
    for (int j = 0; j < LM_JOINTS; j++) if (m->now[j].online && m->now[j].ok) m->target[j] = m->sent[j] = lm_deg(j, m->now[j].ticks);
    m->torque = torque_found;
    for (int j = 0; j < LM_JOINTS; j++) m->holds[j] = torque_found && m->now[j].online && m->now[j].ok;
    m->started = true;
    if (want_on && !torque_found) m->want_torque = 1;
}

void lm_tick(struct lamp_motion *m, uint64_t ms)
{
    if (!m->started) return;
    if (m->want_torque >= 0) { bool on = m->want_torque; m->want_torque = -1; switch_torque(m, on); }
    take_over(m);
    tick_hold(m, ms);
    tick_action(m, ms);
    push(m, 0, false, 0);
}

static void cancel_hold(struct lamp_motion *m)           // whoever switched decides about the motors
{
    if (m->hold.result == LM_RUNNING) m->hold.result = LM_CANCELLED;
    m->hold_start = false;
}

bool lm_safe(const struct lamp_motion *m)
{
    for (int i = 0; i < ACTIONS; i++) {
        if (!actions[i].safe) continue;
        bool same = true;
        for (int j = LM_YAW + 1; j < LM_JOINTS; j++) {   // the turn of the base does not matter
            float q = actions[i].keys[0].q[j];
            if (fabsf(m->target[j] - q) > 1) same = false;
            else if (m->now[j].online && m->now[j].ok && fabsf(lm_deg(j, m->now[j].ticks) - m->target[j]) > 2) same = false;
        }
        if (same) return true;
    }
    return false;
}

void lm_torque(struct lamp_motion *m, bool on)
{
    cancel_hold(m);
    bool any = false;
    for (int j = 0; j < LM_JOINTS; j++) any |= m->now[j].online;
    if (!on && m->torque && any && !lm_safe(m)) {
        begin(m, DESK);                                  // first where the arm stands by itself
        m->off_pending = true;
        return;
    }
    if (!on) end_action(m);
    m->off_pending = false;
    if (on != m->torque) m->want_torque = on; else m->want_torque = -1;
}

void lm_speed(struct lamp_motion *m, int speed, int acc)
{
    if (speed >= 0) m->speed = (uint16_t)(speed < 50 ? 50 : speed > 3400 ? 3400 : speed);
    if (acc >= 0) m->acc = (uint8_t)(acc < 1 ? 1 : acc > 254 ? 254 : acc);
}

bool lm_pose(struct lamp_motion *m, const float in[LM_JOINTS], const bool has[LM_JOINTS])
{
    float q[LM_JOINTS];
    bool any = false;
    for (int j = 0; j < LM_JOINTS; j++) {
        bool use = has[j] && isfinite(in[j]);
        q[j] = use ? within(j, in[j]) : m->target[j];
        any |= use;
    }
    if (!any) return true;
    end_action(m);
    m->off_pending = false;
    m->floor_blocked = lm_floor_mm(q) < LM_FLOOR_MM;
    if (!m->floor_blocked) memcpy(m->target, q, sizeof q);
    return !m->floor_blocked;
}

bool lm_play(struct lamp_motion *m, const char *name)
{
    if (!name || !*name) { end_action(m); m->off_pending = false; return true; }
    for (int i = 0; i < ACTIONS; i++) if (strcmp(actions[i].name, name) == 0) { begin(m, &actions[i]); return true; }
    return false;
}

bool lm_hold_test(struct lamp_motion *m, float max_deg, uint32_t ms, char *why, size_t cap)
{
    float q[LM_JOINTS];
    for (int j = 0; j < LM_JOINTS; j++) q[j] = m->now[j].online && m->now[j].ok ? lm_deg(j, m->now[j].ticks) : m->target[j];
    int load = m->now[LM_SHOULDER].online && m->now[LM_SHOULDER].ok ? m->now[LM_SHOULDER].load : 0;
    if (load < 0) load = -load;
    *why = 0;
    if (!m->torque) snprintf(why, cap, "the motors are off");
    else if (m->act) snprintf(why, cap, "a gesture is running");
    else if (m->hold.result == LM_RUNNING) snprintf(why, cap, "a hold test is running");
    else if (lm_floor_mm(q) < LM_HOLD_FLOOR_MM) snprintf(why, cap, "the shade is closer than 40 mm to the desk");
    else if (load > LM_HOLD_MAX_LOAD) snprintf(why, cap, "the shoulder already works at a load of %d (limit %d): this pose falls with the motors off, no need to try", load, LM_HOLD_MAX_LOAD);
    if (*why) return false;
    m->hold = (struct lm_hold){.result = LM_RUNNING, .joint = -1, .max_deg = fmin_(fmax_(max_deg, 0.3f), LM_HOLD_MAX_DEG),
                               .want_ms = ms < 500 ? 500 : ms > LM_HOLD_MAX_MS ? LM_HOLD_MAX_MS : ms};
    m->hold_start = true;
    return true;
}

bool lm_near(const struct lamp_motion *m, float *motion, float *dir, float *roll)
{
    *motion = *dir = 0;
    for (int j = 0; j < LM_JOINTS; j++) {
        if (!m->now[j].online || !m->now[j].ok) continue;
        float v = (float)(lm_joint[j].sign * m->now[j].speed) / PER_DEG;
        *motion += fabsf(v) / 60 + (m->torque ? fabsf(m->target[j] - lm_deg(j, m->now[j].ticks)) / 25 : 0);
        if (j == LM_YAW) *dir += v; else if (j == LM_ROLL) *dir += ROLL_SIGN * v;
    }
    if (*motion > 1) *motion = 1;
    const struct lm_reading *r = &m->now[LM_ROLL];
    *roll = r->online && r->ok ? lm_deg(LM_ROLL, r->ticks) : m->target[LM_ROLL];
    return m->started;
}
