#include "st_messages.h"
#include <stdbool.h>
#include <string.h>
#include "nl_math.h"

struct w { uint8_t *p; size_t cap, n; bool full; };

static void raw(struct w *w, const void *d, size_t n)
{
    if (w->full || n > w->cap - w->n) { w->full = true; return; }
    memcpy(w->p + w->n, d, n);
    w->n += n;
}
static void varint(struct w *w, uint64_t v)
{
    uint8_t b[10];
    size_t n = 0;
    do { b[n] = (uint8_t)(v & 127) | (v > 127 ? 128 : 0); v >>= 7; n++; } while (v);
    raw(w, b, n);
}
static void num(struct w *w, uint32_t field, uint64_t v) { if (v) { varint(w, field << 3); varint(w, v); } }
static void bytes(struct w *w, uint32_t field, const void *d, size_t n) { varint(w, field << 3 | 2); varint(w, n); raw(w, d, n); }
static void text(struct w *w, uint32_t field, const char *s) { if (s && *s) bytes(w, field, s, strlen(s)); }
static void id(struct w *w, uint32_t field, uint64_t v) { uint8_t b[8]; nl_id_bytes(v, b); bytes(w, field, b, nl_id_size(v)); }
static size_t end(const struct w *w) { return w->full ? 0 : w->n; }

static void stamp(struct w *w, uint32_t field, const struct st_stamp *t)
{
    uint8_t b[48];
    struct w s = {b, sizeof b, 0, false};
    num(&s, 1, t->mono_ns);
    num(&s, 2, t->wall_ns);
    num(&s, 3, t->app_start_id);
    num(&s, 4, t->index);
    bytes(w, field, b, s.n);
}

size_t st_camera_frame(uint8_t *out, size_t cap, const struct st_camera *cam, const struct st_stamp *t, uint32_t width, uint32_t height,
                       float fps, const uint64_t *last_state, const uint8_t *jpeg, size_t jpeg_len)
{
    uint8_t b[256];
    struct w w = {out, cap, 0, false}, s = {b, sizeof b, 0, false};
    num(&s, 1, cam->vendor_id);
    num(&s, 2, cam->product_id);
    text(&s, 3, cam->serial);
    text(&s, 4, cam->manufacturer);
    text(&s, 5, cam->product);
    text(&s, 8, cam->unique_id);
    if (s.full) return 0;
    bytes(&w, 5, b, s.n);

    s = (struct w){b, sizeof b, 0, false};
    num(&s, 1, 0x47504A4D);                              // "MJPG"
    num(&s, 5, width);
    num(&s, 6, height);
    varint(&s, 7 << 3 | 5);
    raw(&s, &fps, 4);
    bytes(&w, 6, b, s.n);
    if (last_state) id(&w, 8, *last_state);

    s = (struct w){b, sizeof b, 0, false};               // frames: everything but the picture
    uint8_t f[16];
    struct w g = {f, sizeof f, 0, false};
    num(&g, 1, width);
    num(&g, 2, height);
    num(&g, 10, 1);                                      // FF_JPEG
    bytes(&s, 1, f, g.n);
    stamp(&s, 10, t);
    varint(&s, 12 << 3 | 2);
    varint(&s, jpeg_len);
    varint(&w, 10 << 3 | 2);
    varint(&w, s.n + jpeg_len);
    raw(&w, b, s.n);
    raw(&w, jpeg, jpeg_len);
    return end(&w);
}

size_t st_states(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_entry *e, size_t count)
{
    struct w w = {out, cap, 0, false};
    num(&w, 1, t->wall_ns);
    num(&w, 2, t->mono_ns);
    num(&w, 3, t->app_start_id);
    for (size_t i = 0; i < count; i++) {
        uint8_t b[256];
        struct w s = {b, sizeof b, 0, false};
        text(&s, 1, e[i].queue);
        id(&s, 2, e[i].last_id);
        num(&s, 3, e[i].type);
        if (s.full) return 0;
        bytes(&w, 10, b, s.n);
    }
    return end(&w);
}

size_t st_startup(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t uuid[32], const char *version)
{
    struct w w = {out, cap, 0, false};
    num(&w, 1, t->mono_ns);
    num(&w, 2, t->wall_ns);
    num(&w, 3, t->app_start_id);
    bytes(&w, 10, uuid, 32);
    text(&w, 11, version);
    return end(&w);
}

static void real(struct w *w, uint32_t field, float v)
{
    if (v == 0) return;
    varint(w, field << 3 | 5);
    raw(w, &v, 4);
}
// A message inside a message: its length is put in front when it is complete.
static size_t begin(struct w *w, uint32_t field) { varint(w, field << 3 | 2); return w->n; }
static void finish(struct w *w, size_t from)
{
    if (w->full) return;
    uint8_t b[10];
    struct w l = {b, sizeof b, 0, false};
    size_t len = w->n - from;
    varint(&l, len);
    if (l.n > w->cap - w->n) { w->full = true; return; }
    memmove(w->p + from + l.n, w->p + from, len);
    memcpy(w->p + from, b, l.n);
    w->n += l.n;
}

size_t st_sysinfo(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_system *y)
{
    struct w o = {out, cap, 0, false}, *w = &o;
    num(w, 1, t->mono_ns);
    num(w, 2, t->wall_ns);
    num(w, 3, t->app_start_id);
    size_t all = begin(w, 10), m = begin(w, 1);
    text(w, 1, y->os);
    text(w, 2, y->os_release);
    finish(w, m);
    m = begin(w, 3);
    num(w, 1, y->memory_total);
    num(w, 2, y->memory_used);
    finish(w, m);
    m = begin(w, 4);
    text(w, 1, y->board);
    text(w, 2, y->board_vendor);
    text(w, 3, y->board_version);
    finish(w, m);
    text(w, 5, y->hostname);
    text(w, 6, y->arch);
    num(w, 7, y->cpu_count);
    text(w, 8, y->name);
    text(w, 9, y->unique_id);
    for (size_t i = 0; i < y->cpu_count; i++) {
        m = begin(w, 11);
        text(w, 1, y->cpus[i].name);
        num(w, 4, y->cpus[i].mhz);
        real(w, 10, y->cpus[i].usage);
        finish(w, m);
    }
    for (size_t i = 0; i < y->disk_count; i++) {
        const struct st_disk *d = &y->disks[i];
        m = begin(w, 12);
        text(w, 1, d->kind);
        text(w, 2, d->fs);
        text(w, 3, d->name);
        text(w, 4, d->mount);
        num(w, 5, 1);                                    // removable
        num(w, 10, d->total);
        num(w, 11, d->available);
        num(w, 21, d->written);
        finish(w, m);
    }
    for (size_t i = 0; i < y->net_count; i++) {
        const struct st_net *n = &y->nets[i];
        m = begin(w, 13);
        text(w, 1, n->iface);
        text(w, 2, n->mac);
        size_t ip = begin(w, 10);
        text(w, 1, n->ip);
        finish(w, ip);
        num(w, 20, n->received);
        num(w, 21, n->sent);
        finish(w, m);
    }
    for (size_t i = 0; i < y->task_count; i++) {
        m = begin(w, 15);
        num(w, 1, y->tasks[i].pid);
        text(w, 3, y->tasks[i].name);
        text(w, 8, y->tasks[i].status);
        real(w, 20, y->tasks[i].usage);
        finish(w, m);
    }
    for (size_t i = 0; i < y->sensor_count; i++) {
        m = begin(w, 20);
        text(w, 1, y->sensors[i].id);
        text(w, 2, y->sensors[i].name);
        real(w, 3, y->sensors[i].value);
        finish(w, m);
    }
    finish(w, all);
    return end(w);
}
