#include "lamp.h"
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "camera.h"
#include "esp_app_desc.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_ota_ops.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "light.h"
#include "nvs.h"
#include "pb.h"
#include "state.h"
#include "sysinfo.h"
#include "web.h"

static const char *TAG = "lamp";
static struct nl_store *store;
static struct lamp_motion m;
static SemaphoreHandle_t busy;                           // guards m
static struct light before;                              // the light before a gesture
static int rxq, txq, commands;
static uint64_t commandsNext;
static bool torqueWanted, saveTorque;

static void take(void) { xSemaphoreTake(busy, portMAX_DELAY); }
static void give(void) { xSemaphoreGive(busy); }

// ---- the arm, in the task of the motor bus

enum { READ = 2, WRITE = 3, SYNC_WRITE = 0x83, MODE = 0x21, TORQUE = 0x28, ACC = 0x29, GOAL = 0x2A, LOCK = 0x37, NOW = 0x38, ALL = 0x47 };
static int signed_(const uint8_t *p, int bit) { int v = p[0] | p[1] << 8; return v & 1 << bit ? -(v & ((1 << bit) - 1)) : v; }
static struct lm_reading reading(const uint8_t *r)       // r: the registers from address 56
{
    return (struct lm_reading){.online = true, .ok = true, .ticks = (int16_t)signed_(r, 15), .speed = (int16_t)signed_(r + 2, 15), .load = (int16_t)signed_(r + 4, 10),
                               .volt10 = r[6], .temp = r[7], .current = (int16_t)signed_(r + 13, 15)};
}
static bool bus_read(void *b, int j, struct lm_reading *r)
{
    uint8_t in[15];
    if (!st_talk(b, lm_joint[j].id, READ, (const uint8_t[]){NOW, sizeof in}, 2, in, sizeof in)) return false;
    *r = reading(in);
    return true;
}
static bool bus_torque(void *b, int j, bool on) { return st_talk(b, lm_joint[j].id, WRITE, (const uint8_t[]){TORQUE, on}, 2, NULL, 0); }
static bool bus_here(void *b, int j, int16_t t) { return st_talk(b, lm_joint[j].id, WRITE, (const uint8_t[]){GOAL, (uint8_t)t, (uint8_t)(t >> 8)}, 3, NULL, 0); }
static void bus_move(void *b, const uint8_t *which, int n, uint8_t acc, const uint16_t *t, const uint16_t *v)
{
    uint8_t p[2 + LM_JOINTS * 8] = {ACC, 7}, *o = p + 2;
    for (int i = 0; i < n; i++, o += 8) memcpy(o, (const uint8_t[]){lm_joint[which[i]].id, acc, (uint8_t)t[i], (uint8_t)(t[i] >> 8), 0, 0, (uint8_t)v[i], (uint8_t)(v[i] >> 8)}, 8);
    st_talk(b, 0xFE, SYNC_WRITE, p, (size_t)(o - p), NULL, 0);
}

static void on_cue(const struct lm_cue *c)
{
    struct light l = light_get();
    l.mode = (enum light_mode)light_mode_of(c->mode);
    l.c1 = (struct rgb){c->r, c->g, c->b};
    l.spd = c->spd; l.w = c->w; l.eye = c->eye; l.aim = c->aim;
    light_set(&l);
}
static void on_light(bool save)
{
    struct light l = light_get();
    if (save) { before = l; return; }
    uint8_t bri = l.bri;                                 // what was set meanwhile stays
    uint16_t ct = l.ct;
    l = before;
    l.bri = bri;
    l.ct = ct;
    light_set(&l);
}

void lamp_bus(struct st_bus *b)
{
    static uint64_t next, first;
    uint64_t now = clock_mono_ns() / 1000000;
    if (now < next) return;
    next = now + 20;
    if (!first) first = now;
    float motion, dir, roll;
    take();
    bool all = true, on = false;
    for (int j = 0; j < LM_JOINTS; j++) {
        m.now[j].online = b->seen[lm_joint[j].id];
        m.now[j].ok = false;
        for (int i = 0; i < b->motors; i++) {
            const struct st_motor *s = &b->motor[i];
            if (s->id != lm_joint[j].id || s->data_len < ALL || !m.now[j].online) continue;
            m.now[j] = reading(s->data + NOW);
            on |= s->data[TORQUE] == 1;
        }
        all &= m.now[j].ok;
    }
    if (!m.started && (all || now - first > 3000)) {
        for (int i = 0; i < b->motors; i++) {            // a motor left in wheel mode would turn for ever
            const struct st_motor *s = &b->motor[i];
            if (s->data_len < ALL || s->data[MODE] == 0 || s->id > LM_JOINTS) continue;
            uint8_t id = (uint8_t)s->id;
            st_talk(b, id, WRITE, (const uint8_t[]){LOCK, 0}, 2, NULL, 0);
            st_talk(b, id, WRITE, (const uint8_t[]){MODE, 0}, 2, NULL, 0);
            st_talk(b, id, WRITE, (const uint8_t[]){LOCK, 1}, 2, NULL, 0);
            b->have_eeprom[id] = false;
        }
        m.bus = (struct lm_bus){b, bus_read, bus_torque, bus_here, bus_move};
        lm_start(&m, on, torqueWanted);
        ESP_LOGI(TAG, "%s, torque %s as found, %s wanted", all ? "all joints answer" : "NOT all joints answer", on ? "on" : "off", torqueWanted ? "on" : "off");
    }
    lm_tick(&m, now);
    bool any = lm_near(&m, &motion, &dir, &roll);
    give();
    if (any) light_motion(motion, dir, roll);
}

// ---- what others ask for

void lamp_look(struct lamp_view *v)
{
    take();
    *v = (struct lamp_view){.torque = m.torque, .safe = lm_safe(&m), .floor_blocked = m.floor_blocked, .speed = m.speed, .acc = m.acc, .action = lm_playing(&m), .hold = m.hold};
    memcpy(v->target, m.target, sizeof v->target);
    memcpy(v->now, m.now, sizeof v->now);
    give();
}
bool lamp_pose(const float q[LM_JOINTS], const bool has[LM_JOINTS], int speed, int acc)
{
    take();
    lm_speed(&m, speed, acc);
    bool r = lm_pose(&m, q, has);
    give();
    return r;
}
bool lamp_play(const char *name) { take(); bool r = lm_play(&m, name); give(); return r; }
bool lamp_hold(float max_deg, uint32_t ms, char *why, size_t cap) { take(); bool r = lm_hold_test(&m, max_deg, ms, why, cap); give(); return r; }
void lamp_torque(bool on)
{
    take();
    lm_torque(&m, on);
    torqueWanted = on;
    saveTorque = true;
    give();
    for (int i = 0; i < 50; i++) {                       // so that a pose sent right after "on" is not lost
        take();
        bool done = m.want_torque < 0;
        give();
        if (done) return;
        vTaskDelay(pdMS_TO_TICKS(5));
    }
}
void lamp_save(void)
{
    light_save();
    nvs_handle_t h;
    if (!saveTorque || nvs_open("lamp", NVS_READWRITE, &h) != ESP_OK) return;
    saveTorque = false;
    nvs_set_u8(h, "torque", torqueWanted);
    nvs_commit(h);
    nvs_close(h);
}

// ---- records: wifi_lamp.proto

enum signal { STATE = 1, COMMAND, SUCCESS, REJECTED, FAILED };
static void snum(struct w *w, uint32_t field, int32_t v) { num(w, field, ((uint32_t)v << 1) ^ (uint32_t)(v >> 31)); }
static void colour(struct w *w, uint32_t field, struct rgb c) { char s[8]; snprintf(s, sizeof s, "#%02x%02x%02x", (int)c.r, (int)c.g, (int)c.b); text(w, field, s); }

static void put_state(struct w *w)
{
    static struct lamp_view v;
    static uint8_t px[LED_COUNT * 3];
    lamp_look(&v);
    size_t st = begin(w, 13);
    num(w, 1, v.torque); num(w, 2, (uint64_t)v.speed); num(w, 3, (uint64_t)v.acc); text(w, 4, v.action); num(w, 5, v.safe); num(w, 6, v.floor_blocked);
    for (int j = 0; j < LM_JOINTS; j++) {
        const struct lm_reading *r = &v.now[j];
        size_t o = begin(w, 7);
        text(w, 1, lm_joint[j].name); num(w, 2, lm_joint[j].id); num(w, 3, r->ok); real(w, 4, v.target[j]); real(w, 5, r->ok ? lm_deg(j, r->ticks) : 0);
        num(w, 6, r->ticks > 0 ? (uint64_t)r->ticks : 0); snum(w, 7, r->load); snum(w, 8, r->temp); real(w, 9, r->volt10 / 10.0f); snum(w, 10, (int)(r->current * 6.5f));
        real(w, 11, lm_joint[j].lo); real(w, 12, lm_joint[j].hi);
        finish(w, o);
    }
    struct light l = light_get();
    light_pixels(px);
    size_t o = begin(w, 8);
    num(w, 1, light_ok()); text(w, 2, light_mode_name(l.mode)); colour(w, 3, l.c1); colour(w, 4, l.c2); num(w, 5, l.bri); num(w, 6, l.spd); num(w, 7, l.ct);
    bytes(w, 8, px, sizeof px);
    for (int i = 0; i < L_MODES; i++) text(w, 9, light_mode_name(i));
    text(w, 10, light_idle()); text(w, 11, light_idle_now());
    finish(w, o);
    for (int i = 0; i < lm_actions(); i++) text(w, 9, lm_action_name(i));
    for (int i = 0; i < lm_actions(); i++) if (lm_action_safe(i)) {
        o = begin(w, 10);
        text(w, 1, lm_action_name(i));
        bytes(w, 2, lm_action_pose(i), LM_JOINTS * sizeof(float));
        finish(w, o);
    }
    wifi_ap_record_t ap = {0};
    esp_wifi_sta_get_ap_info(&ap);
    num(w, 20, (uint64_t)(esp_timer_get_time() / 1000000)); num(w, 21, heap_caps_get_free_size(MALLOC_CAP_INTERNAL)); real(w, 22, sysinfo_temp());
    text(w, 23, (const char *)ap.ssid); snum(w, 24, ap.rssi); text(w, 25, esp_app_get_description()->version); text(w, 26, esp_ota_get_running_partition()->label);
    text(w, 27, web_reset_reason()); num(w, 28, camera_present()); text(w, 30, "off");
    finish(w, st);
}

static void stamps(struct w *w) { num(w, 1, clock_mono_ns()); num(w, 2, clock_wall_ns()); num(w, 3, app_start_id); }
static void record(enum signal what, const uint8_t *tx, size_t tx_len, const char *error)        // from lamp_task only
{
    static EXT_RAM_BSS_ATTR uint8_t out[4096];
    struct w o = {out, sizeof out, 0, false}, *w = &o;
    stamps(w);
    num(w, 10, what);
    text(w, 11, LAMP_NAME);
    num(w, 12, 1);
    put_state(w);
    if (tx_len) bytes(w, 20, tx, tx_len);
    text(w, 50, error);
    struct nl_record r = {out, (uint32_t)end(w)};
    uint64_t id;
    if (r.len && nl_append(store, rxq, &r, 1, &id)) state_write();
}

// ---- commands from the viewer: the checks of the real driver

static bool copy(const struct in *r, char *to, size_t cap) { if (!r->is_bytes || r->n >= cap) return false; memcpy(to, r->b, r->n); to[r->n] = 0; return strlen(to) == r->n; }
static bool parse_colour(const char *s, struct rgb *c)
{
    unsigned v;
    int n = 0;
    if (strlen(s) != 7 || sscanf(s, "#%6x%n", &v, &n) != 1 || n != 7) return false;
    *c = (struct rgb){(float)(v >> 16), (float)(v >> 8 & 255), (float)(v & 255)};
    return true;
}

static const char *action_of(uint64_t n)                 // the numbers of wifi_lamp.LampAction
{
    static const struct { uint8_t n; const char *name; } a[] = {{0, ""}, {1, "desk"}, {2, "rest"}, {3, "close"}, {4, "far"}, {5, "down"}, {6, "ahead"}, {7, "ceiling"}, {20, "up"},
        {21, "lookdown"}, {22, "reach"}, {40, "wake"}, {41, "scan"}, {42, "spin"}, {43, "bounce"}, {44, "no"}, {45, "yes"}, {46, "peek"}, {47, "warning"}, {48, "resolved"}};
    for (size_t i = 0; i < sizeof a / sizeof *a; i++) if (a[i].n == n) return a[i].name;
    return NULL;
}

static enum signal do_light(struct in r, char *why, size_t cap)
{
    struct light l = light_get();
    char s[33];
    bool any = false, setBri = false;
    uint64_t bri = 0;
    while (next(&r)) {
        if (r.field == 1 && r.n) {
            int mode = copy(&r, s, sizeof s) ? light_mode_of(s) : -1;
            if (mode < 0) { snprintf(why, cap, "no such light mode"); return REJECTED; }
            l.mode = (enum light_mode)mode; any = true;
        }
        if (r.field == 2 && r.n) { if (!copy(&r, s, sizeof s) || !parse_colour(s, &l.c1)) { snprintf(why, cap, "the colour is not #rrggbb"); return REJECTED; } any = true; }
        if (r.field == 3) setBri = r.v != 0;
        if (r.field == 4) bri = r.v;
        if (r.field == 5 && r.v) { if (r.v > 255) { snprintf(why, cap, "speed %llu is above 255", r.v); return REJECTED; } l.spd = (uint8_t)(r.v > 100 ? 100 : r.v); any = true; }
    }
    if (setBri && bri > 255) { snprintf(why, cap, "brightness %llu is above 255", bri); return REJECTED; }
    if (setBri) l.bri = (uint8_t)bri;
    if (!any && !setBri) { snprintf(why, cap, "light command changes nothing"); return REJECTED; }
    light_set(&l);
    return SUCCESS;
}

static enum signal do_pose(struct in r, char *why, size_t cap)
{
    float q[LM_JOINTS] = {0};
    bool has[LM_JOINTS] = {0}, any = false;
    int speed = -1;
    while (next(&r)) {
        if (r.field == 2 && r.v) { if (r.v > 4000) { snprintf(why, cap, "pose speed %llu is above 4000", r.v); return REJECTED; } speed = (int)r.v; }
        if (r.field != 1 || !r.is_bytes) continue;
        char name[33] = "";
        float deg = 0;
        for (struct in s = in_of(r.b, r.n); next(&s);) { if (s.field == 1 && !copy(&s, name, sizeof name)) name[0] = 0; if (s.field == 2 && !s.is_bytes && s.n == 4) memcpy(&deg, s.b, 4); }
        int j = 0;
        while (j < LM_JOINTS && strcmp(lm_joint[j].name, name)) j++;
        if (j == LM_JOINTS) { snprintf(why, cap, "unknown joint '%s'", name); return REJECTED; }
        if (has[j]) { snprintf(why, cap, "joint %s is set twice", name); return REJECTED; }
        if (!isfinite(deg) || fabsf(deg) > 180) { snprintf(why, cap, "%s is outside +-180 degrees", name); return REJECTED; }
        q[j] = deg;
        any = has[j] = true;
    }
    if (!any) { snprintf(why, cap, "pose sets no joint"); return REJECTED; }
    if (!lamp_pose(q, has, speed, -1)) { snprintf(why, cap, "the lamp refused the pose: the shade would hit the desk"); return FAILED; }
    return SUCCESS;
}

static void one_command(const uint8_t *cid, size_t cid_len, const uint8_t *body, size_t len)
{
    static EXT_RAM_BSS_ATTR uint8_t tx[1200];
    char why[160] = "", target[64] = "";
    struct in r = in_of(body, len);
    struct in part = {0};
    uint32_t what = 0;
    int parts = 0;
    while (next(&r)) {
        if (r.field == 1 && !copy(&r, target, sizeof target)) strcpy(target, "?");
        if (r.field >= 10 && r.field <= 13 && r.is_bytes) { what = r.field; part = in_of(r.b, r.n); parts++; }
    }
    if (r.bad || len > 1000 || cid_len > 64) { ESP_LOGW(TAG, "a damaged command"); return; }
    struct w o = {tx, sizeof tx, 0, false}, *w = &o;
    stamps(w);
    if (cid_len) bytes(w, 4, cid, cid_len);
    text(w, 5, target[0] ? target : LAMP_NAME);
    bytes(w, 10, body, len);
    struct nl_record t = {tx, (uint32_t)end(w)};
    uint64_t id;
    if (!t.len || !nl_append(store, txq, &t, 1, &id)) return;
    if (target[0] && strcmp(target, LAMP_NAME)) { ESP_LOGW(TAG, "a command for another lamp"); return; }
    record(COMMAND, tx, t.len, NULL);
    enum signal s = SUCCESS;
    uint64_t v = 0;
    if (parts != 1) { snprintf(why, sizeof why, parts ? "command sets more than one of action, torque, light, pose" : "empty command"); s = REJECTED; }
    else if (what == 12) s = do_light(part, why, sizeof why);
    else if (what == 13) s = do_pose(part, why, sizeof why);
    else {
        while (next(&part)) if (part.field == 1) v = part.v;
        const char *name = action_of(v);
        if (what == 11) lamp_torque(v != 0);
        else if (!name) { snprintf(why, sizeof why, "unknown action %llu", v); s = REJECTED; }
        else lamp_play(name);
    }
    record(s, tx, t.len, why);
}

static void take_commands(void)
{
    static EXT_RAM_BSS_ATTR uint8_t in[16 * 1024];
    uint64_t last, first;
    while (nl_last_id(store, commands, &last) && commandsNext <= last) {
        if (nl_first_id(store, commands, &first) && first > commandsNext) commandsNext = first;
        int64_t n = nl_read_copy(store, commands, commandsNext++, in, sizeof in);
        if (n < 0 || n > (int64_t)sizeof in) continue;
        for (struct in r = in_of(in, (size_t)n); next(&r);) {
            if (r.field != 10 || !r.is_bytes) continue;
            struct in cid = {0}, body = {0}, s = in_of(r.b, r.n);
            uint64_t type = 0;
            while (next(&s)) { if (s.field == 1 && s.is_bytes) cid = s; if (s.field == 2 && !s.is_bytes) type = s.v; if (s.field == 3 && s.is_bytes) body = s; }
            if (!s.bad && type == 8) one_command(cid.b, cid.n, body.b, body.n);          // STC_WIFI_LAMP_COMMAND
        }
    }
}

static void lamp_task(void *a)
{
    for (uint64_t next = 0;;) {
        take_commands();
        uint64_t now = clock_mono_ns() / 1000000;
        if (now >= next) {
            record(STATE, NULL, 0, NULL);
            take();
            bool moving = m.act != NULL;
            for (int j = 0; j < LM_JOINTS && !moving; j++) moving = m.torque && m.now[j].ok && fabsf(lm_deg(j, m.now[j].ticks) - m.target[j]) > 1;
            give();
            next = now + (moving ? 100 : 500);
        }
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}

bool lamp_start(struct nl_store *s)
{
    store = s;
    busy = xSemaphoreCreateMutex();
    lm_init(&m);
    m.cue = on_cue;
    m.light = on_light;
    nvs_handle_t h;
    uint8_t on = 0;
    if (nvs_open("lamp", NVS_READONLY, &h) == ESP_OK) { nvs_get_u8(h, "torque", &on); nvs_close(h); }
    torqueWanted = on;
    rxq = state_add("wifi-lamp/" LAMP_NAME "/rx", 61);
    txq = state_add("wifi-lamp/tx", 60);
    commands = nl_queue_open(store, "commands", 8);
    if (!busy || rxq < 0 || txq < 0 || commands < 0) return false;
    uint64_t last;
    commandsNext = nl_last_id(store, commands, &last) ? last + 1 : 0;        // old commands are never done again
    return xTaskCreatePinnedToCoreWithCaps(lamp_task, "lamp", 6144, NULL, 4, NULL, 0, MALLOC_CAP_SPIRAM) == pdPASS;
}
