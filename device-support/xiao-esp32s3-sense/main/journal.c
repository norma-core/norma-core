#include "journal.h"
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include "camera.h"
#include "esp_attr.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_rom_sys.h"
#include "freertos/FreeRTOS.h"
#include "freertos/idf_additions.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#ifdef LAMP
#include "kinematics.h"
#endif
#include "links.h"
#include "pb.h"
#include "st_messages.h"
#include "state.h"

static const char *TAG = "journal";

// ---- the log text, also that of the camera driver, which goes round esp_log. Passwords, keys and the mesh invite are never logged:
// this text goes to the card, to the viewer and to the S3 bucket.

#define RING 16384                       // holds the start of the board until the queue is there
static EXT_RAM_BSS_ATTR char ring[RING], whole[512];
static uint32_t at;
static portMUX_TYPE ringLock = portMUX_INITIALIZER_UNLOCKED;
static SemaphoreHandle_t wholeFree;

static void put(char c) { ring[__atomic_fetch_add(&at, 1, __ATOMIC_RELAXED) % RING] = c; }
static void keep(char *t, size_t cap, const char *f, va_list a)
{
    int n = vsnprintf(t, cap, f, a);
    if (n >= (int)cap) { n = (int)cap - 1; t[n - 1] = '\n'; }           // cut, but still a line
    portENTER_CRITICAL(&ringLock);
    for (int i = 0; i < n; i++) put(t[i]);
    portEXIT_CRITICAL(&ringLock);
}
static int log_line(const char *f, va_list a)
{
    va_list b;
    va_copy(b, a);
    if (!xPortInIsrContext() && xSemaphoreTake(wholeFree, 0)) {
        keep(whole, sizeof whole, f, b);
        xSemaphoreGive(wholeFree);
    } else { char t[160]; keep(t, sizeof t, f, b); }
    va_end(b);
    return vprintf(f, a);
}
void journal_keep_log(void)
{
    static StaticSemaphore_t m;
    wholeFree = xSemaphoreCreateMutexStatic(&m);
    esp_log_set_vprintf(log_line);
    esp_rom_install_channel_putc(2, put);
}

static uint32_t written(void) { return __atomic_load_n(&at, __ATOMIC_RELAXED); }
size_t journal_last(char *out, size_t cap)
{
    uint32_t to = written(), n = to < cap ? to : (uint32_t)cap;
    if (n > RING) n = RING;
    for (uint32_t i = 0; i < n; i++) out[i] = ring[(to - n + i) % RING];
    return n;
}

// ---- the log queue

static struct nl_store *store;
static int logs, tags, commands;                         // logs -1: off in station.yaml
static uint64_t commandsNext;
static uint32_t from, sequence, lost;
static EXT_RAM_BSS_ATTR uint8_t msg[8 * 1024], in[8 * 1024];             // for this task only: a record to write; lines, or a command that came

static bool send_log(const struct st_log *l)
{
    const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
    struct nl_record r = {msg, (uint32_t)st_log(msg, sizeof msg, &t, l)};
    uint64_t id;
    return r.len && nl_append(store, logs, &r, 1, &id);
}

// One record with the finished lines since the last one. False: nothing more to do now.
static bool send_lines(bool backlog)
{
    char *lines = (char *)in;
    enum { LINES = 5000 };
    static EXT_RAM_BSS_ATTR char line[600];
    enum { MOST = 40 };                                  // lines per round, five rounds a second: 200 per second, as in the real driver
    uint32_t to = written(), p = from;
    if (to - from > RING) {                              // overwritten before it was read
        if (!send_log(&(struct st_log){.signal = ST_LOG_GAP})) return false;
        from = to - RING / 2;
        while (from != to && ring[from++ % RING] != '\n') {}
        return true;
    }
    size_t used = 0, count = 0, n = 0;
    uint32_t next = sequence, done = from, skipped = 0;
    while (p != to) {
        char c = ring[p++ % RING];
        if (c != '\n' && n < sizeof line) { if (c != '\r') line[n++] = c; continue; }
        if (n > 0) {
            size_t l = count < MOST ? st_log_line(lines + used, LINES - used, line, n, next, clock_mono_ns() / 1000) : 0;
            if (l == 0 && (count < MOST || backlog)) break;              // full: the rest goes into the next one
            if (l) { used += l + 1; count++; } else skipped++;
            next++;
        }
        n = 0;
        done = p;
        if (c != '\n') { line[n++] = c; done = p - 1; }  // a very long line goes in parts
    }
    if (done == from) return false;
    if ((count || skipped || lost) && !send_log(&(struct st_log){.signal = ST_LOG_LINES, .lines = lines, .count = count, .backlog = backlog, .dropped = lost + skipped})) return false;
    lost = 0;                                            // when there was no room, the same lines are tried again
    from = done;
    sequence = next;
    return count > 0;
}

// ---- tags, and questions for the arm calculation

static void take_commands(void)
{
    uint64_t last, first;
    while (nl_last_id(store, commands, &last) && commandsNext <= last) {
        if (nl_first_id(store, commands, &first) && first > commandsNext) commandsNext = first;
        int64_t n = nl_read_copy(store, commands, commandsNext++, in, sizeof in);
        if (n > (int64_t)sizeof in) ESP_LOGW(TAG, "%u B of commands at once: tags, camera commands and arm calculations in it are left out", (unsigned)n);
        if (n < 0 || n > (int64_t)sizeof in) continue;
        struct in r = in_of(in, (size_t)n);
        while (next(&r)) {}
        if (r.bad) continue;
        for (r = in_of(in, (size_t)n); next(&r);) {
            if (r.field != 10 || !r.is_bytes) continue;
            struct in cid = {0}, body = {0}, s = in_of(r.b, r.n);
            uint64_t type = 0;
            while (next(&s)) { if (s.field == 1 && s.is_bytes) cid = s; if (s.field == 2 && !s.is_bytes) type = s.v; if (s.field == 3 && s.is_bytes) body = s; }
            if (!s.bad && type == 7) camera_command(cid.b, cid.n, body.b, body.n);        // STC_USB_VIDEO_COMMAND
#ifdef LAMP
            if (!s.bad && type == 9) kin_accept(cid.b, cid.n, body.b, body.n);           // STC_KINEMATICS_COMMAND
#endif
            if (s.bad || type != 2) continue;            // STC_INFERENCE_TAG_COMMAND
            const struct st_stamp t = {clock_mono_ns(), clock_wall_ns(), app_start_id, 0};
            size_t l = st_tag(msg, sizeof msg, &t, body.b, body.n);
            if (!l) ESP_LOGW(TAG, "a tag that cannot be read");
            else if (!state_append(tags, msg, l)) ESP_LOGE(TAG, "a tag was not saved");
        }
    }
}

static void journal_task(void *a)
{
    if (logs >= 0) send_log(&(struct st_log){.signal = ST_LOG_STARTED});
    for (int i = 0; logs >= 0 && i < 100 && (int32_t)(written() - from) > 0; i++) if (!send_lines(true)) { if (i > 20) break; vTaskDelay(pdMS_TO_TICKS(50)); }
    if (logs >= 0) send_log(&(struct st_log){.signal = ST_LOG_UP_TO_DATE});
    for (int i = 0;; i++) {
        take_commands();
        links_write();
        if (i % 4 == 0 && logs >= 0) send_lines(false);
        vTaskDelay(pdMS_TO_TICKS(50));
    }
}

bool journal_start(struct nl_store *s, bool log)
{
    store = s;
    logs = log ? state_add("dmesg/rx", 57) : -1;
    tags = state_add("inference-tags/rx", 3);
    commands = state_add("commands", 1);
    if ((log && logs < 0) || tags < 0 || commands < 0) return false;
    uint64_t last;
    commandsNext = nl_last_id(store, commands, &last) ? last + 1 : 0;        // old commands are never done again
    return xTaskCreatePinnedToCoreWithCaps(journal_task, "journal", 5120, NULL, 2, NULL, 0, MALLOC_CAP_SPIRAM) == pdPASS;
}
