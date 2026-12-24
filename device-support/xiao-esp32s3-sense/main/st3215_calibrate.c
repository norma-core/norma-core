// The arm finds its own limits: every motor moves until something stops it. Two arms are known, as in norma-core's auto_calibrate:
// SO101 with 6 motors and ElRobot with 8. All commands go through st3215/tx, so the recording shows what happened.
#include "st3215.h"
#include <stdio.h>
#include <string.h>

enum { OFFSET = 0x1F, MODE = 0x21, TORQUE_ENABLE = 0x28, ACC = 0x29, GOAL_POSITION = 0x2A, GOAL_SPEED = 0x2E, TORQUE_LIMIT = 0x30, LOCK = 0x37,
       POSITION = 0x38, SPEED = 0x3A, MAX_TORQUE = 0x10, P_COEF = 0x15, D_COEF, I_COEF, PROTECTION_CURRENT = 0x1C, OVERLOAD_TORQUE = 0x24, RETURN_DELAY = 0x07 };
#define STEP 1020
#define MARGIN 60                        // where a motor begins, away from 0 and 4095
#define WAIT_MS 5000
#define TRY(x) do { if (!(x)) return false; } while (0)

static void lock(struct st3215 *d) { if (d->lock) d->lock(d->lock_arg); }
static void unlock(struct st3215 *d) { if (d->unlock) d->unlock(d->lock_arg); }
static uint64_t ms(const struct st3215 *d) { return d->clock->mono_ns() / 1000000; }
static bool fail(struct st_bus *b, const char *why) { b->cal_error = why; return false; }

static bool changed(struct st_bus *b, uint32_t *seen, uint64_t until)    // waits for a new state
{
    while (b->d->version == *seen) { if (ms(b->d) >= until) return false; b->d->sleep(1); }
    *seen = b->d->version;
    return true;
}

struct look { bool there, error; uint64_t mono; uint8_t n, data[0x47]; };
static struct look look(struct st_bus *b, uint32_t id)
{
    struct look l = {0};
    lock(b->d);
    for (int i = 0; i < b->motors; i++) {
        const struct st_motor *m = &b->motor[i];
        if (m->id != id) continue;
        l = (struct look){.there = true, .error = m->has_error, .mono = m->mono, .n = m->data_len < 0x47 ? m->data_len : 0x47};
        memcpy(l.data, m->data, l.n);
    }
    unlock(b->d);
    return l;
}
static uint16_t word(const struct look *l, int at) { return (uint16_t)(l->data[at] | l->data[at + 1] << 8); }
static uint16_t encoder(const struct look *l) { return (uint16_t)((st_position(word(l, POSITION)) + (int16_t)word(l, OFFSET) + 4096) % 4096); }

// Sends a command and waits until a motor's state shows it
static bool send(struct st_bus *b, uint32_t field, const uint8_t *body, size_t n)
{
    uint8_t id[8], want[10] = {0x22, 8};                 // field 4 of the command, 8 bytes
    uint64_t c = ++b->cal_commands, until = ms(b->d) + WAIT_MS;
    for (int i = 0; i < 8; i++) id[i] = want[2 + i] = (uint8_t)(c >> (8 * i));
    uint32_t seen = b->d->version;
    st_send(b, id, 8, field, body, n);
    while (changed(b, &seen, until)) {
        bool found = false;
        lock(b->d);
        for (int i = 0; i < b->motors && !found; i++) {
            const struct st_motor *m = &b->motor[i];
            for (int k = 0; k + 10 <= m->cmd_len && !found; k++) found = memcmp(m->cmd + k, want, 10) == 0;
        }
        unlock(b->d);
        if (found) return true;
    }
    return fail(b, "Command timeout");
}

static bool write_(struct st_bus *b, uint32_t field, uint8_t id, uint8_t at, uint16_t v, uint8_t n)      // field 10: write, 11: a write that waits for "action"
{
    const uint8_t m[] = {8, id, 16, at, 26, n, (uint8_t)v, (uint8_t)(v >> 8)};
    return send(b, field, m, 6u + n);
}
static bool shows(struct st_bus *b, uint8_t id, uint8_t at, uint16_t v, uint8_t n)
{
    uint32_t seen = b->d->version;
    for (uint64_t until = ms(b->d) + WAIT_MS; changed(b, &seen, until);) {
        struct look l = look(b, id);
        if (l.there && l.n >= at + n && l.data[at] == (uint8_t)v && (n < 2 || l.data[at + 1] == v >> 8)) return true;
    }
    return fail(b, "EEPROM write verification timeout");
}
static bool set(struct st_bus *b, uint8_t id, uint8_t at, uint16_t v, uint8_t n) { return write_(b, 10, id, at, v, n) && shows(b, id, at, v, n); }
static bool keep_only(struct st_bus *b, uint8_t id, uint8_t at, uint16_t v, uint8_t n)
{
    const uint8_t action[] = {8, id};
    return set(b, id, LOCK, 0, 1) && write_(b, 11, id, at, v, n) && send(b, 12, action, 2) && set(b, id, LOCK, 1, 1);
}
static bool keep(struct st_bus *b, uint8_t id, uint8_t at, uint16_t v, uint8_t n) { return keep_only(b, id, at, v, n) && shows(b, id, at, v, n); }

static bool torque_off(struct st_bus *b)
{
    uint8_t m[2 + 8 * 7] = {8, TORQUE_ENABLE};
    size_t n = 2;
    for (uint8_t id = 1; id <= b->cal_motors; id++) { const uint8_t one[] = {18, 5, 8, id, 18, 1, 0}; memcpy(m + n, one, 7); n += 7; }
    return send(b, 16, m, n);
}
static bool go_on(struct st_bus *b)                      // false: somebody pressed stop
{
    if (!b->cal_stop) return true;
    torque_off(b);
    st_progress(b, CAL_STOPPED, "Stopped by user", NULL);
    return fail(b, "Calibration stopped by user");
}
static bool phase(struct st_bus *b, const char *name)
{
    TRY(go_on(b));
    b->cal.step++;
    st_progress(b, CAL_RUNS, name, NULL);
    return true;
}

static bool prepare(struct st_bus *b, uint8_t id)
{
    const uint8_t reset[] = {16, id};                    // the real one also names the port here
    bool six = b->cal_motors == 6;
    TRY(set(b, id, LOCK, 0, 1) && send(b, 13, reset, 2) && set(b, id, LOCK, 1, 1));
    b->d->sleep(100);
    TRY(keep(b, id, OFFSET, 0, 2));
    b->d->sleep(100);
    TRY(keep(b, id, MODE, 0, 1) && keep(b, id, P_COEF, 16, 1) && keep(b, id, I_COEF, six ? 8 : 0, 1) && keep(b, id, D_COEF, six ? 32 : 0, 1));
    TRY(keep(b, id, RETURN_DELAY, 0, 1) && set(b, id, TORQUE_ENABLE, 0, 1) && keep(b, id, MAX_TORQUE, 300, 2));
    return set(b, id, GOAL_SPEED, 365, 2) && set(b, id, ACC, 50, 1) && set(b, id, TORQUE_LIMIT, 300, 2);
}
static bool tidy(struct st_bus *b, uint8_t id)
{
    return keep_only(b, id, MAX_TORQUE, 500, 2) && keep_only(b, id, PROTECTION_CURRENT, 500, 2) && keep_only(b, id, OVERLOAD_TORQUE, 25, 1) &&
           keep_only(b, id, OFFSET, 0, 2) && write_(b, 10, id, GOAL_SPEED, 0, 2) && write_(b, 10, id, ACC, 254, 1) && write_(b, 10, id, TORQUE_LIMIT, 500, 2);
}

static bool read_encoder(struct st_bus *b, uint8_t id, int *at)
{
    uint32_t seen = b->d->version;
    if (!changed(b, &seen, ms(b->d) + WAIT_MS)) return fail(b, "Failed to read motor state");
    struct look l = look(b, id);
    if (!l.there) return fail(b, "Motor not found");
    if (l.n < SPEED) return fail(b, "Failed to read position");
    *at = encoder(&l);
    return true;
}

static bool wait_for_stall(struct st_bus *b, uint8_t id, int *at)
{
    uint64_t last = b->d->clock->mono_ns();
    uint32_t seen = b->d->version, fresh = 0, still = 0;
    int start = -1;
    for (;;) {
        TRY(go_on(b));
        if (!changed(b, &seen, ms(b->d) + WAIT_MS)) return fail(b, "Failed to read motor state");        // the real one would wait for ever
        struct look l = look(b, id);
        if (l.there && l.error) {                        // overloaded, for example
            set(b, id, TORQUE_ENABLE, 0, 1);
            set(b, id, TORQUE_ENABLE, 1, 1);
            continue;
        }
        if (!l.there || l.n < 0x47) continue;
        int p = st_position(word(&l, POSITION)), e = encoder(&l);
        b->cal_point[id][e / 8] |= (uint8_t)(1 << (e % 8));
        if (start < 0) start = p;
        if (l.mono <= last) continue;
        last = l.mono;
        fresh++;
        int moved = p > start ? p - start : start - p;
        if (fresh < 4) continue;
        if (moved >= 5) {
            still = word(&l, SPEED) < 10 ? still + 1 : 0;
            if (still > 3) { *at = p; return true; }
        } else if (fresh >= 100) { *at = p; return true; }               // it cannot move at all
    }
}

static bool go(struct st_bus *b, uint8_t id, int to) { return set(b, id, GOAL_SPEED, 365, 2) && set(b, id, ACC, 50, 1) && set(b, id, GOAL_POSITION, (uint16_t)to, 2); }

static int offset_for(int encoder_at, int shown)         // the offset with which the motor says that it is at `shown`
{
    int o = encoder_at - shown;
    if (o > 2047) o -= 4096; else if (o < -2047) o += 4096;
    return o > 2047 ? 2047 : o < -2047 ? -2047 : o;
}

// Where the motor is becomes one end of the scale, so that it can go the whole way without passing 0
static bool find_end(struct st_bus *b, uint8_t id, bool up, uint8_t torque_after)
{
    int e, at, target = up ? MARGIN : 4095 - MARGIN;
    TRY(go_on(b) && read_encoder(b, id, &e) && keep(b, id, OFFSET, (uint16_t)offset_for(e, target), 2));
    while (up ? target < 4095 : target > 0) {
        target = up ? (target + STEP <= 4095 ? target + STEP : 4095) : (target >= STEP ? target - STEP : 0);
        TRY(go(b, id, target) && wait_for_stall(b, id, &at));
        if (up ? at < target - 50 : at > target + 50) break;
    }
    return set(b, id, TORQUE_ENABLE, torque_after, 1);
}
static bool find_min(struct st_bus *b, uint8_t id, uint8_t torque_after) { return find_end(b, id, false, torque_after); }
static bool find_max(struct st_bus *b, uint8_t id, uint8_t torque_after) { return find_end(b, id, true, torque_after); }

static bool shift(struct st_bus *b, uint8_t id, int steps, uint8_t torque_after)
{
    int e, at, pos = steps >= 0 ? MARGIN : 4095 - MARGIN, target = pos + steps;
    target = target < 0 ? 0 : target > 4095 ? 4095 : target;
    TRY(go_on(b) && read_encoder(b, id, &e) && keep(b, id, OFFSET, (uint16_t)offset_for(e, pos), 2));
    while (steps > 0 ? pos < target : pos > target) {
        pos = steps > 0 ? (pos + STEP < target ? pos + STEP : target) : (pos - STEP > target ? pos - STEP : target);
        TRY(go(b, id, pos) && wait_for_stall(b, id, &at));
    }
    return set(b, id, TORQUE_ENABLE, torque_after, 1);
}

static bool middle(struct st_bus *b, uint8_t id, int *mid, int *range, struct st_arc *a)
{
    bool any = false;
    for (int i = 0; i < 512; i++) any |= b->cal_point[id][i] != 0;
    *a = st_arc_of(b->cal_point[id]);
    *range = (int)(a->high >= a->low ? a->high - a->low : 4096 - a->low + a->high);
    *mid = (int)(a->low + (uint32_t)*range / 2) & 4095;
    return any;
}
static bool go_to(struct st_bus *b, uint8_t id, float part, uint8_t torque_after)        // 0: the lower end of what was found, 1: the upper one
{
    int mid, range, at;
    struct st_arc a;
    TRY(go_on(b));
    if (!middle(b, id, &mid, &range, &a)) return fail(b, "No recorded positions for motor");
    int o = mid - 2048;
    TRY(keep(b, id, OFFSET, (uint16_t)(o > 2047 ? 2047 : o < -2047 ? -2047 : o), 2));
    TRY(go(b, id, (2048 + (int)((part - 0.5f) * (float)range)) & 4095) && wait_for_stall(b, id, &at));
    return set(b, id, TORQUE_ENABLE, torque_after, 1);
}

static bool save(struct st_bus *b)                       // the same command that the "freeze" button sends
{
    uint8_t m[2 + 8 * 20] = {8, 1}, id[8];
    size_t n = 2;
    for (uint8_t k = 1; k <= b->cal_motors; k++) {
        int mid, range;
        struct st_arc a;
        if (!middle(b, k, &mid, &range, &a)) continue;
        uint8_t arc[20];
        size_t len = 0;
        const uint32_t v[4] = {k, a.low, a.high, (uint32_t)mid};
        for (int f = 0; f < 4; f++) {
            if (v[f] == 0) continue;
            arc[len++] = (uint8_t)((f + 1) << 3);
            if (v[f] > 127) arc[len++] = (uint8_t)(v[f] | 128);
            arc[len++] = (uint8_t)(v[f] > 127 ? v[f] >> 7 : v[f]);
        }
        m[n++] = 18;
        m[n++] = (uint8_t)len;
        memcpy(m + n, arc, len);
        n += len;
    }
    uint64_t c = ++b->cal_commands;
    for (int i = 0; i < 8; i++) id[i] = (uint8_t)(c >> (8 * i));
    st_send(b, id, 8, 15, m, n);
    return true;
}

static bool so101(struct st_bus *b)
{
    static const uint16_t current[] = {50, 500, 500, 50, 15, 10};
    TRY(phase(b, "Preparing all motors"));
    for (uint8_t id = 1; id <= 6; id++) TRY(prepare(b, id));
    for (uint8_t id = 1; id <= 6; id++) TRY(keep(b, id, PROTECTION_CURRENT, current[id - 1], 2));
    TRY(set(b, 5, TORQUE_LIMIT, 100, 2) && set(b, 6, TORQUE_LIMIT, 100, 2));
    TRY(phase(b, "Motor 1: Find maximum") && find_max(b, 1, 0));
    TRY(phase(b, "Motor 1: Find minimum") && find_min(b, 1, 0));
    TRY(phase(b, "Motor 1: Move to center") && go_to(b, 1, 0.5f, 0));
    TRY(phase(b, "Motor 2: Find minimum") && find_min(b, 2, 0));
    TRY(phase(b, "Motor 3: Find maximum") && find_max(b, 3, 0));
    TRY(phase(b, "Motor 4: Find maximum") && find_max(b, 4, 0));
    TRY(phase(b, "Motor 4: Find minimum") && find_min(b, 4, 0));
    TRY(phase(b, "Motor 4: Move to center") && go_to(b, 4, 0.5f, 1));
    TRY(phase(b, "Motor 5: Find maximum") && find_max(b, 5, 0));
    TRY(phase(b, "Motor 5: Find minimum") && find_min(b, 5, 0));
    TRY(phase(b, "Motor 6: Find maximum") && find_max(b, 6, 0));
    TRY(phase(b, "Motor 6: Find minimum") && find_min(b, 6, 0));
    TRY(keep(b, 3, MAX_TORQUE, 300, 2) && set(b, 3, TORQUE_LIMIT, 300, 2));
    TRY(phase(b, "Motor 3: Find minimum") && find_min(b, 3, 1));
    TRY(phase(b, "Motor 3: Shifting") && shift(b, 3, 1200, 1));
    TRY(phase(b, "Motor 4: Re-find maximum") && find_max(b, 4, 0));
    TRY(phase(b, "Motor 4: Re-find minimum") && find_min(b, 4, 0));
    TRY(phase(b, "Motor 4: Move to 0.1") && go_to(b, 4, 0.1f, 1));
    TRY(phase(b, "Motor 2: Shift position") && shift(b, 2, 1216, 1));
    TRY(phase(b, "Motor 3: Move to min") && find_min(b, 3, 1));
    TRY(phase(b, "Motor 2: Find maximum") && find_max(b, 2, 1));
    TRY(phase(b, "Motor 2: Move to 0.5") && go_to(b, 2, 0.5f, 1));
    TRY(phase(b, "Motor 3: Move to 0.5") && go_to(b, 3, 0.5f, 1));
    TRY(phase(b, "Motor 2: Move to min") && find_min(b, 2, 0));
    TRY(phase(b, "Motor 3: Move to max") && find_max(b, 3, 0));
    TRY(phase(b, "Motor 4: Move to 0.7") && go_to(b, 4, 0.7f, 0));
    return phase(b, "Finalizing all motors");
}

static bool elrobot(struct st_bus *b)
{
    static const uint16_t current[] = {50, 50, 50, 50, 15, 20, 15, 10};
    TRY(phase(b, "Preparing all motors"));
    for (uint8_t id = 1; id <= 8; id++) TRY(prepare(b, id));
    for (uint8_t id = 1; id <= 8; id++) TRY(keep(b, id, PROTECTION_CURRENT, current[id - 1], 2));
    TRY(phase(b, "Motor 8: Find minimum") && find_min(b, 8, 0));
    TRY(phase(b, "Motor 8: Find maximum") && find_max(b, 8, 0));
    TRY(phase(b, "Motor 8: Move to center") && shift(b, 8, -700, 0));
    TRY(phase(b, "Motor 1: Find minimum") && find_min(b, 1, 0));
    TRY(phase(b, "Motor 1: Find maximum") && find_max(b, 1, 0));
    TRY(phase(b, "Motor 1: Move to center") && shift(b, 1, -1000, 1));
    TRY(phase(b, "Motor 6: Find temporary minimum") && find_min(b, 6, 0));
    TRY(phase(b, "Motor 6: Find temporary maximum") && find_max(b, 6, 0) && go_to(b, 6, 0.5f, 1));
    TRY(phase(b, "Motor 2: Find minimum") && find_min(b, 2, 1));
    TRY(phase(b, "Motor 4: Enable torque") && set(b, 4, TORQUE_ENABLE, 1, 1));
    TRY(phase(b, "Motor 3: Find minimum") && find_min(b, 3, 1));
    TRY(phase(b, "Motor 4: Find maximum") && find_max(b, 4, 1));
    TRY(phase(b, "Motor 6: Find minimum") && find_min(b, 6, 0));
    TRY(phase(b, "Motor 6: Find maximum") && find_max(b, 6, 0));
    TRY(phase(b, "Motor 6: Move to center") && shift(b, 6, -1130, 1));
    TRY(phase(b, "Motor 7: Find minimum") && find_min(b, 7, 0));
    TRY(phase(b, "Motor 7: Find maximum") && find_max(b, 7, 0));
    TRY(phase(b, "Motor 7: Move to center") && shift(b, 7, -1782, 0));
    TRY(phase(b, "Motor 5: Find minimum") && find_min(b, 5, 0));
    TRY(phase(b, "Motor 5: Find maximum") && find_max(b, 5, 0));
    TRY(phase(b, "Motor 5: Move to center") && shift(b, 5, -2120, 0));
    TRY(phase(b, "Motor 2: Shift by 1030") && shift(b, 2, 1030, 1));
    TRY(phase(b, "Motor 4: Find minimum") && find_min(b, 4, 1));
    TRY(phase(b, "Motor 3: Find maximum") && find_max(b, 3, 0));
    TRY(phase(b, "Motor 3: Position at min") && find_min(b, 3, 1));
    TRY(phase(b, "Motor 2: Find maximum") && find_max(b, 2, 0));
    TRY(phase(b, "Motor 2: Position at min") && shift(b, 2, -1030, 1) && find_max(b, 3, 1) && find_min(b, 2, 1));
    TRY(phase(b, "Motor 3: Move to 50%") && go_to(b, 3, 0.5f, 1));
    TRY(phase(b, "Motor 4: Move to 50%") && go_to(b, 4, 0.5f, 1));
    TRY(phase(b, "Motor 2: Move to 1%") && go_to(b, 2, 0.01f, 0));
    TRY(phase(b, "Motor 4: Move to 95%") && go_to(b, 4, 0.95f, 0));
    return phase(b, "Finalizing all motors");
}

void st3215_calibrate(struct st_bus *b)
{
    do {
        bool six = b->cal_motors == 6;
        b->cal_again = b->cal_stop = false;
        lock(b->d);
        memset(b->range, 0, sizeof b->range);
        memset(b->cal_point, 0, sizeof b->cal_point);
        b->cal.step = 0;
        b->cal.steps = six ? 27 : 32;
        unlock(b->d);
        b->cal_error = "";
        st_progress(b, CAL_RUNS, "Starting calibration", NULL);
        bool ok = six ? so101(b) : elrobot(b);
        const char *why = b->cal_error;
        if (six) for (uint8_t id = 1; id <= 6; id++) tidy(b, id);        // the real one leaves an ElRobot as it is
        if (ok) { save(b); st_progress(b, CAL_DONE, "Completed", NULL); }
        else st_progress(b, CAL_FAILED, "Failed", why);
    } while (b->cal_again);
    b->cal_runs = false;
}
