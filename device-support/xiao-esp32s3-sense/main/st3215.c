#include "st3215.h"
#include <stdio.h>
#include "nl_disk.h"
#include "pb.h"

enum { PING = 1, READ, WRITE, REG_WRITE, ACTION, RESET, SYNC_WRITE = 0x83, BROADCAST = 0xFE, NOBODY = 0xFD };
enum { ID = 5, OFFSET = 0x1F, MODE = 0x21, TORQUE_ENABLE = 0x28, ACC = 0x29, LOCK = 0x37, POSITION = 0x38, STATUS = 0x41, RAM_END = 0x47 };
#define RAM (RAM_END - TORQUE_ENABLE)
#define QUICK 20                         // timeouts in ms
#define SLOW 60
enum signal { BUS_CONNECT = 1, BUS_DISCONNECT, DRIVE_CONNECT, DRIVE_DISCONNECT, DRIVE_STATE = 6, COMMAND, SUCCESS, FAULT, REJECTED = 11, FAILED };
enum fail { FINE = -1, IO, BAD_CHECKSUM = 2, SERVO, WRONG_MOTOR, BAD_DATA, TIMEOUT };       // the numbers of ST3215ErrorKind
enum field { F_WRITE = 10, F_REG_WRITE, F_ACTION, F_RESET, F_RESET_RANGES, F_FREEZE, F_SYNC, F_CALIBRATE, F_STOP };

static void lock(struct st3215 *d) { if (d->lock) d->lock(d->lock_arg); }
static void unlock(struct st3215 *d) { if (d->unlock) d->unlock(d->lock_arg); }
static uint64_t ms(const struct st3215 *d) { return d->clock->mono_ns() / 1000000; }

// ---- one request and its answer

struct talk {
    enum fail fail;
    uint8_t request[260], reply[260];
    uint16_t request_len, reply_len, data_len;           // the data begins at reply + 5
    uint8_t bits;                                        // the motor's error bits
    uint8_t got;                                         // WRONG_MOTOR: who answered
};

static uint8_t checksum(const uint8_t *p, size_t n) { uint8_t c = 0; while (n--) c += *p++; return (uint8_t)~c; }

// want: bytes of data in a good answer, -1: nobody answers
static bool talk(struct st_bus *b, struct talk *t, uint8_t id, uint8_t what, const uint8_t *p, size_t n, int want, uint32_t wait)
{
    *t = (struct talk){.fail = BAD_DATA, .request = {0xFF, 0xFF, id, (uint8_t)(n + 2), what}, .request_len = (uint16_t)(n + 6)};
    if (n > 250) return false;
    if (n) memcpy(t->request + 5, p, n);
    t->request[n + 5] = checksum(t->request + 2, n + 3);
    b->port.drop(b->port.arg);
    b->port.send(b->port.arg, t->request, t->request_len);
    b->reads++;
    if (b->echo) b->port.receive(b->port.arg, t->reply, t->request_len, wait);
    t->fail = FINE;
    if (want < 0) return true;
    uint8_t *r = t->reply;
    memset(r, 0, sizeof t->reply);
    uint64_t until = ms(b->d) + wait;
    r[0] = 0;
    for (bool first = false;;) {                         // two FF, wherever they are
        uint64_t now = ms(b->d);
        uint8_t c;
        if (now >= until || b->port.receive(b->port.arg, &c, 1, (uint32_t)(until - now)) != 1) { t->fail = TIMEOUT; b->timeouts++; return false; }
        if (first && c == 0xFF) break;
        first = c == 0xFF;
    }
    r[0] = r[1] = 0xFF;
    t->reply_len = 5;
    if (b->port.receive(b->port.arg, r + 2, 3, wait) != 3) { t->fail = TIMEOUT; b->timeouts++; return false; }
    size_t rest = r[3] >= 2 ? r[3] - 1u : 0;
    t->reply_len = (uint16_t)(5 + rest);
    if (rest && b->port.receive(b->port.arg, r + 5, rest, wait) != rest) { t->fail = TIMEOUT; b->timeouts++; return false; }
    b->errors++;                                         // taken back below
    if (t->reply_len < 6) { t->fail = IO; return false; }
    t->data_len = (uint16_t)(rest - 1);
    t->got = r[2];
    t->bits = r[4];
    if (r[2] != id && id != BROADCAST) t->fail = WRONG_MOTOR;
    else if (checksum(r + 2, t->reply_len - 3u) != r[t->reply_len - 1]) t->fail = BAD_CHECKSUM;
    else if (r[4]) t->fail = SERVO;
    else if (t->data_len != want) t->fail = BAD_DATA;
    else { b->errors--; return true; }
    return false;
}

bool st_talk(struct st_bus *b, uint8_t id, uint8_t what, const uint8_t *p, size_t len, uint8_t *out, size_t n)
{
    struct talk t;
    if (!talk(b, &t, id, what, p, len, id == BROADCAST ? -1 : (int)n, QUICK)) return false;
    if (n) memcpy(out, t.reply + 5, n);
    return true;
}

static void drain(struct st_bus *b)
{
    uint8_t x[64];
    for (int i = 0; i < 100 && b->port.receive(b->port.arg, x, sizeof x, 5) > 0; i++) {}
}

static const char *const servoName[] = {"Voltage", "AngleLimit", "Overheat", "Range", "Checksum", "Overload", "Instruction"};       // bit 0 first

// The message ST3215Error, with the words of the real driver
static size_t error_message(const struct talk *t, int want, uint8_t *out, size_t cap)
{
    static const uint8_t number[] = {6, 5, 4, 3, 2, 1, 0};
    struct w w = {out, cap, 0, false};
    char s[160] = "Response timeout";
    uint8_t kinds[7];
    size_t n = 0, k = 0;
    if (t->fail == IO) snprintf(s, sizeof s, "Invalid packet length: expected at least 6 bytes, got %u", t->reply_len);
    if (t->fail == BAD_CHECKSUM) snprintf(s, sizeof s, "Checksum error");
    if (t->fail == WRONG_MOTOR) snprintf(s, sizeof s, "Motor ID mismatch: expected %u, got %u", t->request[2], t->got);
    if (t->fail == BAD_DATA && want > 0) snprintf(s, sizeof s, "Invalid data: Invalid data length for Read response: expected %d, got %u", want, t->data_len);
    else if (t->fail == BAD_DATA) snprintf(s, sizeof s, "Invalid data: Invalid data length for status response");
    if (t->fail == SERVO) {
        n = (size_t)snprintf(s, sizeof s, "Servo errors: [");
        for (int i = 0; i < 7; i++) {
            if (!(t->bits >> i & 1)) continue;
            n += (size_t)snprintf(s + n, sizeof s - n, "%s%s", k ? ", " : "", servoName[i]);
            kinds[k++] = number[i];
        }
        snprintf(s + n, sizeof s - n, "]");
    }
    num(&w, 1, (uint64_t)t->fail);
    if (t->request_len) bytes(&w, 2, t->request, t->request_len);
    const uint8_t *r = t->fail == SERVO ? t->reply + 5 : t->reply;
    size_t len = t->fail == SERVO ? t->data_len : t->fail == IO ? 0 : t->reply_len;
    if (len) bytes(&w, 3, r, len);
    text(&w, 5, s);
    if (k) bytes(&w, 10, kinds, k);
    return end(&w);
}

// ---- commands

struct command { const uint8_t *id, *serial; size_t id_len, serial_len; uint32_t has; struct { const uint8_t *p; size_t n; } part[9]; };
static bool has(const struct command *c, enum field f) { return c->has >> (f - F_WRITE) & 1; }

static bool parse(const uint8_t *p, size_t n, struct command *c)         // a TxEnvelope
{
    struct in r = in_of(p, n), s;
    *c = (struct command){0};
    while (next(&r)) {
        if (!r.is_bytes) continue;
        if (r.field == 3) { c->serial = r.b; c->serial_len = r.n; }
        if (r.field == 4) { c->id = r.b; c->id_len = r.n; }
        if (r.field < F_WRITE || r.field > F_STOP) continue;
        c->has |= 1u << (r.field - F_WRITE);
        c->part[r.field - F_WRITE].p = r.b;
        c->part[r.field - F_WRITE].n = r.n;
        for (s = in_of(r.b, r.n); next(&s);) {}
        if (s.bad) return false;
    }
    return !r.bad;
}
static uint32_t number(const struct command *c, enum field f, uint32_t field)
{
    uint32_t v = 0;
    for (struct in r = in_of(c->part[f - F_WRITE].p, c->part[f - F_WRITE].n); next(&r);) if (r.field == field && !r.is_bytes) v = (uint32_t)r.v;
    return v;
}
static size_t value(const struct command *c, enum field f, const uint8_t **p)            // field 3 of a write
{
    size_t n = 0;
    for (struct in r = in_of(c->part[f - F_WRITE].p, c->part[f - F_WRITE].n); next(&r);) if (r.field == 3 && r.is_bytes) { *p = r.b; n = r.n; }
    return n;
}
static uint32_t motor_of(const struct command *c)
{
    static const enum field order[] = {F_WRITE, F_REG_WRITE, F_ACTION, F_RESET};
    for (int i = 0; i < 4; i++) if (has(c, order[i])) return number(c, order[i], order[i] == F_RESET ? 2 : 1);
    return has(c, F_SYNC) ? BROADCAST : 0;
}

// ---- the state of all buses

static struct st_motor *motor(struct st_bus *b, uint32_t id, bool add)
{
    for (int i = 0; i < b->motors; i++) if (b->motor[i].id == id) return &b->motor[i];
    if (!add || b->motors == ST_MOTORS) return NULL;
    struct st_motor *m = &b->motor[b->motors++];
    *m = (struct st_motor){.id = id};
    return m;
}

static void put_info(struct w *w, uint32_t field, const struct st_bus_info *i)
{
    size_t m = begin(w, field);
    text(w, 1, i->port_name);
    num(w, 2, i->vid);
    num(w, 3, i->pid);
    text(w, 4, i->serial);
    text(w, 5, i->manufacturer);
    text(w, 6, i->product);
    num(w, 7, 1000000);
    finish(w, m);
}

// Writes the whole state to st3215/inference. With the lock held.
static void publish(struct st3215 *d)
{
    struct w o = {d->out, sizeof d->out, 0, false}, *w = &o;
    uint64_t last;
    if (d->last_state && d->last_state(&last)) id(w, 1, last);
    for (int i = 0; i < d->buses; i++) {
        const struct st_bus *b = &d->bus[i];
        if (!b->shown) continue;
        size_t bus = begin(w, 10);
        put_info(w, 1, &b->info);
        num(w, 2, b->mono);
        num(w, 3, b->wall);
        num(w, 4, d->app_start_id);
        for (int k = 0; k < b->motors; k++) {
            const struct st_motor *m = &b->motor[k];
            size_t one = begin(w, 10);
            num(w, 1, m->id);
            id(w, 2, m->rx_id);
            num(w, 3, m->mono);
            num(w, 4, m->wall);
            if (m->data_len) bytes(w, 5, m->data, m->data_len);
            if (m->has_error) bytes(w, 6, m->error, m->error_len);
            num(w, 7, d->app_start_id);
            num(w, 10, m->low);
            num(w, 11, m->high);
            if (m->cmd_len) {
                size_t c = begin(w, 12);
                bytes(w, 1, m->cmd, m->cmd_len);
                num(w, 2, m->result);
                finish(w, c);
            }
            num(w, 14, m->frozen);
            finish(w, one);
        }
        if (b->cal.shown) {
            size_t c = begin(w, 20);
            num(w, 1, (uint64_t)b->cal.status);
            num(w, 2, b->cal.step);
            num(w, 3, b->cal.steps);
            text(w, 4, b->cal.phase);
            text(w, 5, b->cal.error);
            finish(w, c);
        }
        finish(w, bus);
    }
    struct nl_record r = {d->out, (uint32_t)end(w)};
    if (!o.full) nl_append(d->store, d->inference, &r, 1, &last);
    d->version++;
}

static void told(struct st3215 *d) { if (d->published) d->published(); }

// ---- ranges: which positions a motor has been to

struct st_arc st_arc_of(const uint8_t point[512])
{
    int low = -1, last = -1, widest = 0, second = 0, from = 0, to = 0;
    for (int i = 0; i < 4096; i++) {
        if (i % 8 == 0 && point[i / 8] == 0) { i += 7; continue; }
        if (!(point[i / 8] >> (i % 8) & 1)) continue;
        if (low < 0) low = i;
        else if (i - last > widest) { second = widest; widest = i - last; from = last; to = i; }
        else if (i - last > second) second = i - last;
        last = i;
    }
    if (low < 0) return (struct st_arc){0, 0};
    int around = 4096 - last + low;
    if (around < widest) {                               // the widest gap is inside: the motor goes over 4095 to 0
        if (around > second) second = around;
        if (widest > second * 3) return (struct st_arc){(uint32_t)to, (uint32_t)from};
    }
    return (struct st_arc){(uint32_t)low, (uint32_t)last};
}

uint16_t st_position(uint16_t raw) { return raw & 0x8000 ? (uint16_t)((4096 - (raw & 4095)) & 4095) : raw & 4095; }

static void watch(struct st_bus *b, uint32_t m, const uint8_t *data, size_t n)           // a state came: one more position
{
    if (b->frozen || m == 0 || m > ST_SCAN_IDS || n < RAM_END || data[MODE] != 0 || (data[STATUS] & 0x7E)) return;       // bit 0, the voltage, does not matter
    int offset = (int16_t)(data[OFFSET] | data[OFFSET + 1] << 8);
    int at = (st_position((uint16_t)(data[POSITION] | data[POSITION + 1] << 8)) + offset + 4096) % 4096;
    if (at < 0 || (b->point[m][at / 8] >> (at % 8) & 1)) return;
    b->point[m][at / 8] |= (uint8_t)(1 << (at % 8));
    struct st_arc a = st_arc_of(b->point[m]);
    b->range[m] = (struct st_range){a.low, a.high, true, false};
}

static struct st_arc centred(uint32_t low, uint32_t high)
{
    int half = (int)((high >= low ? high - low : 4096 - low + high) / 2);
    return (struct st_arc){(uint32_t)((2048 - half + 4096) % 4096), (uint32_t)((2048 + half) % 4096)};
}

static void ranges_changed(struct st_bus *b, const struct command *c, uint64_t rx_id)   // a reset or a freeze has worked: note it in st3215/meta
{
    struct st3215 *d = b->d;
    struct w o = {d->work, sizeof d->work, 0, false}, *w = &o;
    bool freeze = !has(c, F_RESET_RANGES);
    num(w, 4, freeze ? 2 : 1);
    id(w, 5, rx_id);
    text(w, 6, b->info.serial);
    if (!freeze) {
        b->cal_stop = true;
        memset(b->range, 0, sizeof b->range);
    } else {
        struct { uint32_t id; struct st_arc a; } arc[ST_IDS];
        int n = 0;
        for (struct in r = in_of(c->part[F_FREEZE - F_WRITE].p, c->part[F_FREEZE - F_WRITE].n); next(&r);) {
            if (r.field != 2 || !r.is_bytes || n == ST_IDS) continue;
            uint32_t v[5] = {0};
            for (struct in s = in_of(r.b, r.n); next(&s);) if (s.field < 5 && !s.is_bytes) v[s.field] = (uint32_t)s.v & 0xffff;
            arc[n].id = v[1];
            arc[n++].a = centred(v[2], v[3]);
        }
        if (n == 0) {
            for (uint32_t m = 1; m <= ST_SCAN_IDS; m++) {
                bool any = false;
                for (int i = 0; i < 512; i++) any |= b->point[m][i] != 0;
                if (!any) continue;
                arc[n].id = m;
                // The real driver takes equal ends for a full circle here, and only here
                arc[n++].a = b->range[m].low == b->range[m].high ? centred(0, 4096) : centred(b->range[m].low, b->range[m].high);
            }
        }
        for (int i = 0; i < n; i++) {
            if (arc[i].id < ST_IDS) b->range[arc[i].id] = (struct st_range){arc[i].a.low, arc[i].a.high, true, true};
            size_t m = begin(w, 10);
            num(w, 2, arc[i].id);
            num(w, 3, arc[i].a.low);
            num(w, 4, arc[i].a.high);
            num(w, 5, 1);
            finish(w, m);
        }
    }
    b->frozen = freeze;
    memset(b->point, 0, sizeof b->point);
    b->cal.shown = false;
    struct nl_record r = {d->work, (uint32_t)end(w)};
    uint64_t at;
    if (r.len) nl_append(d->store, d->meta, &r, 1, &at);
}

// ---- records in st3215/rx

static void rx(struct st_bus *b, enum signal what, uint32_t m, const uint8_t *data, size_t n, bool with_cmd, const struct talk *bad, int want)
{
    struct st3215 *d = b->d;
    lock(d);
    struct w o = {d->work, sizeof d->work, 0, false}, *w = &o;
    uint8_t error[720];
    size_t error_len = bad ? error_message(bad, want, error, sizeof error) : 0;
    uint64_t mono = d->clock->mono_ns(), wall = d->clock->wall_ns(), at;
    num(w, 1, mono);
    num(w, 2, wall);
    num(w, 3, d->app_start_id);
    num(w, 10, what);
    put_info(w, 11, &b->info);
    num(w, 12, m);
    if (n) bytes(w, 20, data, n);
    if (with_cmd) bytes(w, 30, b->cmd, b->cmd_len);
    if (bad) bytes(w, 50, error, error_len);
    struct nl_record r = {d->work, (uint32_t)end(w)};
    if (o.full || !nl_append(d->store, d->rx, &r, 1, &at)) { unlock(d); return; }

    if (what == BUS_CONNECT) { b->shown = true; b->mono = mono; b->wall = wall; }
    struct st_motor *s = NULL;
    if (what == DRIVE_DISCONNECT && (s = motor(b, m, false))) {
        int i = (int)(s - b->motor);
        memmove(s, s + 1, (size_t)(--b->motors - i) * sizeof *s);
    }
    if (what == DRIVE_STATE || what == FAULT) {
        b->mono = mono;
        b->wall = wall;
        if (m && (s = motor(b, m, true))) {
            s->mono = mono;
            s->wall = wall;
            s->rx_id = at;
            s->data_len = (uint8_t)n;
            if (n) memcpy(s->data, data, n);
            s->has_error = bad != NULL;
            s->error_len = (uint16_t)error_len;
            memcpy(s->error, error, error_len);
            struct st_range g = m < ST_IDS ? b->range[m] : (struct st_range){0};
            s->low = g.low;
            s->high = g.high;
            s->frozen = g.frozen;
        }
        if (what == DRIVE_STATE) watch(b, m, data, n);
    }
    if (with_cmd && m) {
        struct command c;
        parse(b->cmd, b->cmd_len, &c);
        struct in r2 = in_of(c.part[F_SYNC - F_WRITE].p, c.part[F_SYNC - F_WRITE].n);
        bool all = m == BROADCAST && has(&c, F_SYNC);
        for (uint32_t one = m; !all || next(&r2);) {
            if (all) {
                if (r2.field != 2 || !r2.is_bytes) continue;
                one = 0;
                for (struct in g = in_of(r2.b, r2.n); next(&g);) if (g.field == 1 && !g.is_bytes) one = (uint32_t)g.v;
            }
            if ((s = motor(b, one, false))) {
                memcpy(s->cmd, b->cmd, s->cmd_len = b->cmd_len);
                s->result = what == COMMAND ? 0 : what == SUCCESS ? 1 : what == REJECTED ? 2 : 3;
            }
            if (!all) break;
        }
    }
    // States come many at a time and one record of the whole follows after the round; everything else is told at once.
    bool now = what != DRIVE_STATE && what != FAULT;
    if (now) publish(d);
    if (what == SUCCESS) {
        struct command c;
        parse(b->cmd, b->cmd_len, &c);
        if (has(&c, F_RESET_RANGES) || has(&c, F_FREEZE)) { ranges_changed(b, &c, at); publish(d); }
        else if (has(&c, F_STOP)) b->cal_stop = true;
    }
    unlock(d);
    if (now) told(d);
}

static void fault(struct st_bus *b, uint32_t m, const struct talk *t, int want)
{
    rx(b, FAULT, m, t->reply + 5, t->fail == SERVO ? t->data_len : 0, false, t, want);
}

// ---- doing what a command says

// Writes, triggers and reads back, up to 5 times
static bool set(struct st_bus *b, uint8_t id, uint8_t how, uint8_t address, const uint8_t *v, uint8_t n)
{
    struct talk t;
    uint8_t p[8] = {address}, ask[2] = {address, n};
    memcpy(p + 1, v, n);
    for (int i = 0; i < 5; i++) {
        if (!talk(b, &t, id, how, p, n + 1u, 0, QUICK) || !talk(b, &t, id, ACTION, NULL, 0, 0, SLOW)) { drain(b); continue; }
        if (!talk(b, &t, id, READ, ask, 2, n, QUICK)) { drain(b); continue; }
        if (memcmp(t.reply + 5, v, n) == 0) return true;
    }
    return false;
}

static bool reset_ranges(struct st_bus *b, uint8_t id)
{
    struct talk t;
    static const uint8_t open[2] = {LOCK, 0}, shut[2] = {LOCK, 1}, zero[2] = {0, 0};
    if (!talk(b, &t, id, WRITE, open, 2, 0, QUICK) || !talk(b, &t, id, ACTION, NULL, 0, 0, SLOW) || !talk(b, &t, id, RESET, NULL, 0, 0, SLOW) ||
        !talk(b, &t, id, ACTION, NULL, 0, 0, SLOW)) return false;
    bool ok = set(b, id, REG_WRITE, OFFSET, zero, 2);
    return talk(b, &t, id, WRITE, shut, 2, 0, QUICK) && talk(b, &t, id, ACTION, NULL, 0, 0, SLOW) && ok;
}

static bool freeze(struct st_bus *b, uint8_t id, uint32_t middle, uint8_t count)
{
    struct talk t;
    struct st_range g = b->range[id];
    if (middle == 0) {
        if (!g.known) return true;                       // never moved: nothing to keep
        middle = g.high >= g.low ? g.low + (g.high - g.low) / 2 : (g.low + (4096 - g.low + g.high) / 2) & 4095;
    }
    int c = (int16_t)middle - 2048;
    if (c > 2047) c -= 4096; else if (c < -2047) c += 4096;
    if (c > 2047) c = 2047; else if (c < -2047) c = -2047;
    const uint8_t offset[2] = {(uint8_t)c, (uint8_t)(c >> 8)};
    // mode; P, I, D for an arm of 6 or of 8 motors; answer at once; torque 500; current 500; overload torque 25
    const struct { uint8_t at, n, v[2]; } regs[] = {{MODE, 1, {0}}, {0x15, 1, {16}}, {0x17, 1, {count == 6 ? 8 : 0}}, {0x16, 1, {count == 6 ? 32 : 0}},
                                                    {0x07, 1, {0}}, {0x10, 2, {0xF4, 1}}, {0x1C, 2, {0xF4, 1}}, {0x24, 1, {25}}};
    bool ok = set(b, id, WRITE, LOCK, (const uint8_t[]){0}, 1);
    for (size_t i = 0; i < sizeof regs / sizeof *regs; i++) ok &= set(b, id, REG_WRITE, regs[i].at, regs[i].v, regs[i].n);
    set(b, id, WRITE, ACC, (const uint8_t[]){254}, 1);   // some motors take another value: no reason to fail
    ok &= set(b, id, REG_WRITE, OFFSET, offset, 2);
    ok &= set(b, id, WRITE, LOCK, (const uint8_t[]){1}, 1);
    return talk(b, &t, id, ACTION, NULL, 0, 0, SLOW) && ok;
}

static bool ping(struct st_bus *b, uint8_t id, uint32_t wait) { struct talk t; return talk(b, &t, id, PING, NULL, 0, 0, wait); }

// SUCCESS, REJECTED or FAILED; then t says why
static enum signal act(struct st_bus *b, const struct command *c, struct talk *t)
{
    uint8_t p[256];
    const uint8_t *v = NULL;
    t->fail = FINE;
    if (has(c, F_WRITE) || has(c, F_REG_WRITE)) {
        enum field f = has(c, F_WRITE) ? F_WRITE : F_REG_WRITE;
        size_t n = value(c, f, &v);
        if (n > 249) { *t = (struct talk){.fail = BAD_DATA}; return FAILED; }
        p[0] = (uint8_t)number(c, f, 2);
        if (n) memcpy(p + 1, v, n);
        return talk(b, t, (uint8_t)number(c, f, 1), f == F_WRITE ? WRITE : REG_WRITE, p, n + 1, 0, f == F_WRITE ? SLOW : QUICK) ? SUCCESS : FAILED;
    }
    if (has(c, F_ACTION)) return talk(b, t, (uint8_t)number(c, F_ACTION, 1), ACTION, NULL, 0, 0, SLOW) ? SUCCESS : FAILED;
    if (has(c, F_SYNC)) {
        size_t n = 2, each = 0;
        int count = 0;
        p[0] = (uint8_t)number(c, F_SYNC, 1);
        for (struct in r = in_of(c->part[F_SYNC - F_WRITE].p, c->part[F_SYNC - F_WRITE].n); next(&r);) {
            if (r.field != 2 || !r.is_bytes) continue;
            uint32_t id = 0;
            size_t len = 0;
            for (struct in s = in_of(r.b, r.n); next(&s);) { if (s.field == 1 && !s.is_bytes) id = (uint32_t)s.v; if (s.field == 2 && s.is_bytes) { v = s.b; len = s.n; } }
            if (count++ == 0) each = len;
            if (len != each || n + 1 + len > 250) { *t = (struct talk){.fail = BAD_DATA}; return FAILED; }       // would garble the packet
            p[n++] = (uint8_t)id;
            if (len) memcpy(p + n, v, len);
            n += len;
        }
        p[1] = (uint8_t)each;
        if (count) talk(b, t, BROADCAST, SYNC_WRITE, p, n, -1, QUICK);
        return SUCCESS;
    }
    if (has(c, F_RESET)) {
        uint8_t id = (uint8_t)number(c, F_RESET, 2);
        if (!talk(b, t, id, RESET, NULL, 0, 0, SLOW)) return FAILED;
        b->d->sleep(100);                                // it starts again; the next round must not think that it is gone
        for (uint64_t until = ms(b->d) + 200; ms(b->d) < until && !ping(b, id, QUICK);) b->d->sleep(20);
        return SUCCESS;
    }
    if (has(c, F_RESET_RANGES) && number(c, F_RESET_RANGES, 1)) {
        bool ok = true;
        for (uint8_t id = 1; id <= ST_SCAN_IDS; id++) if (!reset_ranges(b, id) && id <= 6) ok = false;
        return ok ? SUCCESS : REJECTED;
    }
    if (has(c, F_FREEZE) && number(c, F_FREEZE, 1)) {
        uint32_t middle[ST_SCAN_IDS + 1] = {0};
        int arcs = 0;
        for (struct in r = in_of(c->part[F_FREEZE - F_WRITE].p, c->part[F_FREEZE - F_WRITE].n); next(&r);) {
            if (r.field != 2 || !r.is_bytes) continue;
            uint32_t id = 0, m = 0;
            for (struct in s = in_of(r.b, r.n); next(&s);) if (!s.is_bytes) { if (s.field == 1) id = (uint32_t)s.v; if (s.field == 4) m = (uint32_t)s.v; }
            if (id && id <= ST_SCAN_IDS) middle[id] = m;
            arcs++;
        }
        uint8_t count = arcs && arcs < ST_SCAN_IDS ? (uint8_t)arcs : ST_SCAN_IDS;
        bool ok = true;
        for (uint8_t id = 1; id <= count; id++) {
            talk(b, t, id, RESET, NULL, 0, 0, SLOW);
            ok &= freeze(b, id, middle[id], count);
        }
        t->fail = FINE;
        return ok ? SUCCESS : REJECTED;
    }
    if (has(c, F_CALIBRATE) && number(c, F_CALIBRATE, 1)) {
        uint32_t found = 0;
        for (uint8_t id = 1; id <= ST_SCAN_IDS; id++) if (ping(b, id, QUICK)) found |= 1u << id;
        if (found != 0x7E && found != 0x1FE) return SUCCESS;             // only the two known arms, SO101 and ElRobot; the real driver says nothing either
        b->cal_motors = found == 0x7E ? 6 : 8;
        if (b->cal_runs) b->cal_again = b->cal_stop = true;              // the old one ends first
        else if (b->d->start_calibration) {
            b->cal_stop = false;
            b->cal_runs = true;
            if (!b->d->start_calibration(b)) b->cal_runs = false;
        }
    }
    return SUCCESS;
}

static void run_command(struct st_bus *b)
{
    struct command c;
    struct talk t;
    if (!parse(b->cmd, b->cmd_len, &c)) return;
    b->command_at = ms(b->d);
    b->commands++;
    uint32_t m = motor_of(&c);
    rx(b, COMMAND, m, NULL, 0, true, NULL, 0);
    if (b->d->read_only) { rx(b, REJECTED, m, NULL, 0, true, NULL, 0); return; }
    const uint8_t *v;
    enum field f = has(&c, F_WRITE) ? F_WRITE : F_REG_WRITE;
    uint32_t address = has(&c, f) ? number(&c, f, 2) : 255, gone = f == F_WRITE && address == ID && value(&c, F_WRITE, &v) ? m : 0;
    if (has(&c, F_RESET_RANGES) || has(&c, F_FREEZE)) memset(b->have_eeprom, 0, sizeof b->have_eeprom);
    else if ((has(&c, F_RESET) || has(&c, F_ACTION) || address < TORQUE_ENABLE) && m <= ST_SCAN_IDS) b->have_eeprom[m] = false;
    enum signal s = act(b, &c, &t);
    if (s == FAILED) fault(b, m, &t, 0);
    rx(b, s, m, NULL, 0, true, s == FAILED ? &t : NULL, 0);
    if (s == FAILED) drain(b);
    if (gone && gone <= ST_SCAN_IDS) {                   // it has another id now
        rx(b, DRIVE_DISCONNECT, gone, NULL, 0, false, NULL, 0);
        b->have_eeprom[gone] = false;
    }
}

// ---- commands arrive

static bool newer(struct st3215 *d, int queue, uint64_t *next)           // is there a record *next? Skips what is not in memory any more
{
    uint64_t last, first;
    if (!nl_last_id(d->store, queue, &last) || *next > last) return false;
    if (nl_first_id(d->store, queue, &first) && first > *next) *next = first;
    return *next <= last;
}

// From "commands" to st3215/tx, as the real driver does. With the lock held.
static void take_commands(struct st3215 *d)
{
    while (newer(d, d->commands, &d->commands_next)) {
        int64_t n = nl_read_copy(d->store, d->commands, d->commands_next++, d->in, sizeof d->in);
        if (n < 0 || (size_t)n > sizeof d->in) continue;
        struct in r = in_of(d->in, (size_t)n);
        while (next(&r)) {}
        if (r.bad) continue;
        for (r = in_of(d->in, (size_t)n); next(&r);) {
            if (r.field != 10 || !r.is_bytes) continue;
            const uint8_t *cid = NULL, *body = NULL;
            size_t cid_len = 0, body_len = 0;
            uint64_t type = 0;
            struct in s = in_of(r.b, r.n);
            while (next(&s)) {
                if (s.field == 1 && s.is_bytes) { cid = s.b; cid_len = s.n; }
                if (s.field == 2 && !s.is_bytes) type = s.v;
                if (s.field == 3 && s.is_bytes) { body = s.b; body_len = s.n; }
            }
            if (s.bad || type != 0) continue;
            struct w o = {d->work, ST_CMD, 0, false}, *w = &o;
            num(w, 1, d->clock->mono_ns());
            num(w, 2, d->clock->wall_ns());
            s = in_of(body, body_len);
            while (next(&s)) if (s.field == 1 && s.is_bytes && s.n) bytes(w, 3, s.b, s.n);
            if (cid_len) bytes(w, 4, cid, cid_len);
            num(w, 5, d->app_start_id);
            bool bad = s.bad;
            for (s = in_of(body, body_len); next(&s);) if (s.field >= F_WRITE && s.field <= F_STOP) { if (s.is_bytes) bytes(w, s.field, s.b, s.n); else bad = true; }
            struct command c;
            uint64_t at;
            struct nl_record t = {d->work, (uint32_t)end(w)};
            if (!bad && t.len && parse(d->work, t.len, &c)) nl_append(d->store, d->tx, &t, 1, &at);
        }
    }
}

// Is the next command for this bus there? Then it is in b->cmd.
static bool pending(struct st_bus *b, bool take)
{
    struct st3215 *d = b->d;
    bool found = false;
    lock(d);
    take_commands(d);
    while (!found && newer(d, d->tx, &b->tx_next)) {
        int64_t n = nl_read_copy(d->store, d->tx, b->tx_next, d->in, sizeof d->in);
        struct command c;
        size_t len = strlen(b->info.serial);
        found = n > 0 && n <= ST_CMD && parse(d->in, (size_t)n, &c) && c.serial_len == len && memcmp(c.serial, b->info.serial, len) == 0;
        if (found && take) memcpy(b->cmd, d->in, b->cmd_len = (uint16_t)n);
        if (!found || take) b->tx_next++;
    }
    unlock(d);
    return found;
}

void st_send(struct st_bus *b, const uint8_t *id_, size_t id_len, uint32_t field, const uint8_t *body, size_t len)
{
    struct st3215 *d = b->d;
    uint64_t at;
    lock(d);
    struct w o = {d->work, ST_CMD, 0, false}, *w = &o;
    num(w, 1, d->clock->mono_ns());
    num(w, 2, d->clock->wall_ns());
    text(w, 3, b->info.serial);
    bytes(w, 4, id_, id_len);
    num(w, 5, d->app_start_id);
    bytes(w, field, body, len);
    struct nl_record r = {d->work, (uint32_t)end(w)};
    if (r.len) nl_append(d->store, d->tx, &r, 1, &at);
    unlock(d);
}

void st_progress(struct st_bus *b, int status, const char *phase, const char *error)
{
    struct st3215 *d = b->d;
    lock(d);
    if (b->shown) {
        b->cal.shown = true;
        b->cal.status = status;
        b->cal.phase = phase;
        snprintf(b->cal.error, sizeof b->cal.error, "%s", error ? error : "");
    }
    publish(d);
    unlock(d);
    told(d);
}

// ---- looking at the motors

static void state(struct st_bus *b, uint8_t id, const uint8_t *data, size_t n) { rx(b, DRIVE_STATE, id, data, n, false, NULL, 0); }

static void read_motor(struct st_bus *b, uint8_t id, bool answered[ST_SCAN_IDS + 1])
{
    struct talk t;
    bool known = b->have_eeprom[id];                     // it changes rarely: only the rest is read then
    uint8_t ask[2] = {known ? TORQUE_ENABLE : 0, known ? RAM : RAM_END}, all[RAM_END];
    bool ok = talk(b, &t, id, READ, ask, 2, ask[1], QUICK);
    const uint8_t *data = t.reply + 5;
    if (!ok) {
        fault(b, id, &t, ask[1]);
        if (t.fail != SERVO) return;
        answered[id] = true;                             // it has a problem, but it answers
        if (t.data_len == 0) return;
        if (t.data_len != ask[1]) { state(b, id, NULL, 0); return; }
    }
    answered[id] = true;
    if (known) {
        memcpy(all, b->eeprom[id], TORQUE_ENABLE);
        memcpy(all + TORQUE_ENABLE, data, RAM);
        data = all;
    } else if (ok) {
        memcpy(b->eeprom[id], data, TORQUE_ENABLE);
        b->have_eeprom[id] = true;
    }
    state(b, id, data, RAM_END);
}

// Some boards send our own bytes back. Nobody has this id, so whatever comes is an echo.
static void look_for_echo(struct st_bus *b)
{
    struct talk t;
    b->echo = false;
    talk(b, &t, NOBODY, PING, NULL, 0, 0, 5);
    if (t.reply_len == t.request_len && memcmp(t.reply, t.request, t.request_len) == 0) b->echo = true;
}

static void scan(struct st_bus *b)
{
    struct st3215 *d = b->d;
    uint64_t start = d->clock->mono_ns();
    bool answered[ST_SCAN_IDS + 1] = {0}, any = false, cut = false;
    for (uint8_t id = 1; id <= ST_SCAN_IDS && !cut; id++) {
        if (!b->seen[id]) continue;
        any = true;
        if (pending(b, false)) cut = true; else read_motor(b, id, answered);
    }
    uint32_t us = (uint32_t)((d->clock->mono_ns() - start) / 1000);
    if (any && us > b->lap_us) b->lap_us = us;
    uint64_t now = ms(d);
    for (uint8_t id = 1; id <= ST_SCAN_IDS && !cut; id++) {
        if (!b->seen[id]) continue;
        if (answered[id]) { b->missing[id] = 0; continue; }
        if (b->missing[id] == 0) b->missing[id] = now;
        if (now - b->missing[id] < 100) continue;        // one lost answer does not make a motor go away
        b->seen[id] = b->have_eeprom[id] = false;
        b->missing[id] = 0;
        rx(b, DRIVE_DISCONNECT, id, NULL, 0, false, NULL, 0);
    }
    if (any) {
        lock(d);
        publish(d);
        unlock(d);
        told(d);
    }
    if (cut || now - b->command_at < 500 || now - b->search_at < (any ? 100 : 500)) return;
    b->search_at = now;
    if (!any) look_for_echo(b);
    for (uint8_t id = 1; id <= ST_SCAN_IDS; id++) {
        if (b->seen[id]) continue;
        if (pending(b, false)) return;
        struct talk t;
        bool ok = talk(b, &t, id, PING, NULL, 0, 0, 10);
        bool found = ok || t.fail == SERVO;
        if (found && !b->shown) rx(b, BUS_CONNECT, 0, NULL, 0, false, NULL, 0);
        if (!ok && t.fail != TIMEOUT && b->shown) fault(b, id, &t, 0);
        if (!found) continue;
        b->seen[id] = true;
        b->missing[id] = 0;
        rx(b, DRIVE_CONNECT, id, NULL, 0, false, NULL, 0);
    }
}

void st3215_turn(struct st_bus *b)
{
    struct st3215 *d = b->d;
    if (pending(b, true)) { run_command(b); return; }
    uint64_t now = ms(d);
    if (now < b->next_scan) { d->sleep(1); return; }
    b->next_scan = now - b->next_scan < 20 ? b->next_scan + 20 : now + 20;
    scan(b);
}

// ---- start

static int64_t read_any(struct st3215 *d, int queue, uint64_t id_, uint8_t *out, size_t cap)     // from memory or from the card
{
    int64_t n = nl_read_copy(d->store, queue, id_, out, cap);
    if (n >= 0) return n;
    for (int tries = 0; tries < 20000; tries++) {
        uint32_t len;
        uint64_t avail;
        enum nl_find f = nl_disk_find(d->store, queue, id_, &len, &avail);
        if (f == NL_GONE) return -1;
        if (f == NL_BUSY_YET) { d->sleep(1); continue; }
        if (len > cap) return -1;
        enum nl_copy c = nl_disk_copy(d->store, queue, id_, out, len);
        if (c != NL_AGAIN) return c == NL_COPIED ? (int64_t)len : -1;
    }
    return -1;
}

static void old_ranges(struct st_bus *b)                 // the last freeze or reset of this bus, in the last 1024 records
{
    struct st3215 *d = b->d;
    uint64_t last;
    size_t len = strlen(b->info.serial);
    if (!nl_last_id(d->store, d->meta, &last)) return;
    for (uint64_t i = 0; i < 1024 && i <= last; i++) {
        int64_t n = read_any(d, d->meta, last - i, d->in, sizeof d->in);
        if (n < 0) continue;
        bool mine = false;
        uint64_t type = 0;
        struct in r = in_of(d->in, (size_t)n);
        while (next(&r)) {
            if (r.field == 4 && !r.is_bytes) type = r.v;
            if (r.field == 6 && r.is_bytes) mine = r.n == len && memcmp(r.b, b->info.serial, len) == 0;
        }
        if (r.bad || !mine) continue;
        if (type == 1) return;
        b->frozen = true;
        for (r = in_of(d->in, (size_t)n); next(&r);) {
            if (r.field != 10 || !r.is_bytes) continue;
            uint32_t v[5] = {0};
            for (struct in s = in_of(r.b, r.n); next(&s);) if (s.field < 5 && !s.is_bytes) v[s.field] = (uint32_t)s.v;
            if (v[2] < ST_IDS) b->range[v[2]] = (struct st_range){v[3], v[4], true, true};
        }
        return;
    }
}

static uint64_t after_last(struct st3215 *d, int queue) { uint64_t last; return nl_last_id(d->store, queue, &last) ? last + 1 : 0; }

bool st3215_init(struct st3215 *d)
{
    d->rx = nl_queue_open(d->store, "st3215/rx", 9);
    d->tx = nl_queue_open(d->store, "st3215/tx", 9);
    d->meta = nl_queue_open(d->store, "st3215/meta", 11);
    d->inference = nl_queue_open(d->store, "st3215/inference", 16);
    d->commands = nl_queue_open(d->store, "commands", 8);
    d->buses = 0;
    if (d->rx < 0 || d->tx < 0 || d->meta < 0 || d->inference < 0 || d->commands < 0) return false;
    d->commands_next = after_last(d, d->commands);       // old commands are never done again
    uint64_t last;
    if (nl_last_id(d->store, d->inference, &last)) publish(d);           // the last state is of an earlier start: maybe that arm is gone
    return true;
}

struct st_bus *st3215_add(struct st3215 *d, const struct st_bus_info *info, const struct st_port *port)
{
    if (d->buses == ST_BUSES) return NULL;
    struct st_bus *b = &d->bus[d->buses];
    memset(b, 0, sizeof *b);
    b->d = d;
    b->info = *info;
    b->port = *port;
    b->tx_next = after_last(d, d->tx);
    b->command_at = ms(d);
    old_ranges(b);
    d->buses++;
    return b;
}
