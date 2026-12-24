#include "st_messages.h"
#include <stdio.h>
#include "pb.h"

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

static void camera(struct w *w, const struct st_camera *cam)
{
    size_t a = begin(w, 5);
    num(w, 1, cam->vendor_id);
    num(w, 2, cam->product_id);
    text(w, 3, cam->serial);
    text(w, 4, cam->manufacturer);
    text(w, 5, cam->product);
    text(w, 8, cam->unique_id);
    finish(w, a);
}
static void format(struct w *w, const struct st_format *f)
{
    size_t a = begin(w, 6);
    num(w, 1, ST_MJPG);
    num(w, 2, f->index);
    num(w, 5, f->width);
    num(w, 6, f->height);
    real(w, 7, f->fps);
    finish(w, a);
}

size_t st_camera_frame(uint8_t *out, size_t cap, const struct st_camera *cam, const struct st_stamp *t, const struct st_format *fmt,
                       const uint64_t *last_state, const uint8_t *jpeg, size_t jpeg_len)
{
    uint8_t b[256];
    struct w w = {out, cap, 0, false}, s = {b, sizeof b, 0, false};
    camera(&w, cam);
    format(&w, fmt);
    if (last_state) id(&w, 8, *last_state);

    // frames: everything but the picture
    uint8_t f[16];
    struct w g = {f, sizeof f, 0, false};
    num(&g, 1, fmt->width);
    num(&g, 2, fmt->height);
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

size_t st_camera_event(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_event *e)
{
    struct w w = {out, cap, 0, false};
    num(&w, 1, e->type);
    stamp(&w, 2, t);
    if (e->cam) camera(&w, e->cam);
    for (size_t i = 0; i < e->count; i++) format(&w, &e->formats[i]);
    text(&w, 7, e->error);
    if (e->last_state) id(&w, 8, *e->last_state);
    text(&w, 11, e->queue);
    if (e->command) bytes(&w, 20, e->command, e->command_len);
    return end(&w);
}

bool st_camera_ask(const uint8_t *body, size_t len, struct st_ask *a)
{
    memset(a, 0, sizeof *a);
    struct in c = in_of(body, len);
    while (next(&c)) {
        if (c.field == 1) {
            if (!c.is_bytes || c.n >= sizeof a->target || !utf8(c.b, c.n) || memchr(c.b, 0, c.n)) return false;
            memcpy(a->target, c.b, c.n);
            a->target[c.n] = 0;
        }
        if (c.field != 10) continue;
        if (!c.is_bytes) return false;
        a->set_format = true;
        struct in s = in_of(c.b, c.n);
        while (next(&s)) {
            if (s.field == 1) a->mode = (int)s.v;
            if (s.field == 3) a->frame_skip = (uint32_t)s.v;
            if (s.field == 4) a->resize_target = (uint32_t)s.v;
            if (s.field != 2) continue;
            if (!s.is_bytes) return false;
            a->format = true;
            struct in f = in_of(s.b, s.n);
            while (next(&f)) {
                if (f.field == 1) a->fourcc = (uint32_t)f.v;
                if (f.field == 2) a->index = (uint32_t)f.v;
                if (f.field == 5) a->width = (uint32_t)f.v;
                if (f.field == 6) a->height = (uint32_t)f.v;
                if (f.field == 7 && !f.is_bytes && f.n == 4) memcpy(&a->fps, f.b, 4);
                if (f.field == 8 && f.is_bytes) a->guid = f.n;
                if (f.field == 9) a->frame_index = (uint32_t)f.v;
            }
            if (f.bad) return false;
        }
        if (s.bad) return false;
    }
    return !c.bad;
}

size_t st_camera_taken(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *cid, size_t cid_len, const char *target, const uint8_t *body, size_t len)
{
    struct w w = {out, cap, 0, false};
    num(&w, 1, t->mono_ns);
    num(&w, 2, t->wall_ns);
    num(&w, 3, t->app_start_id);
    if (cid_len) bytes(&w, 4, cid, cid_len);
    text(&w, 5, target);
    bytes(&w, 10, body, len);
    return end(&w);
}

size_t st_connection(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_link *l)
{
    struct w w = {out, cap, 0, false};
    num(&w, 1, t->mono_ns);
    num(&w, 2, t->wall_ns);
    num(&w, 3, t->app_start_id);
    num(&w, 10, l->kind);
    if (l->id) {
        bytes(&w, 11, l->id, 16);
        num(&w, 12, l->duration_ns);
        num(&w, 13, (uint64_t)l->service);
        num(&w, 14, l->stream);
        num(&w, 15, l->port);
        size_t a = begin(&w, 16);
        num(&w, 1, (uint64_t)l->transport);
        text(&w, 2, l->remote);
        text(&w, 3, l->local);
        if (l->peer) bytes(&w, 4, l->peer, 48);
        if (l->self) bytes(&w, 5, l->self, 48);
        finish(&w, a);
        num(&w, 18, (uint64_t)l->reason);
        num(&w, 19, l->code);
        num(&w, 20, l->active);
    }
    id(&w, 21, l->start_offset);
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

size_t st_tag(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *body, size_t len)
{
    struct w w = {out, cap, 0, false};
    struct in r = in_of(body, len), at = {0}, tag = {0};
    uint64_t type = 0;
    while (next(&r)) {
        if ((r.field == 1 && (r.is_bytes || r.n)) || ((r.field == 2 || r.field == 3) && !r.is_bytes)) return 0;
        if (r.field == 1) type = r.v;
        if (r.field == 2) at = r;
        if (r.field == 3) tag = r;
    }
    if (r.bad || !utf8(tag.b, tag.n)) return 0;
    num(&w, 1, t->mono_ns);
    num(&w, 2, t->wall_ns);
    num(&w, 3, t->app_start_id);
    num(&w, 10, type == 1);                              // CT_REMOVE_TAG; all else is CT_ADD_TAG, as in the real station
    if (at.n) bytes(&w, 11, at.b, at.n);
    if (tag.n) bytes(&w, 12, tag.b, tag.n);
    return end(&w);
}

size_t st_log(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_log *l)
{
    struct w w = {out, cap, 0, false};
    num(&w, 1, t->mono_ns);
    num(&w, 2, t->wall_ns);
    num(&w, 3, t->app_start_id);
    num(&w, 10, l->signal);
    const char *s = l->lines;
    for (size_t i = 0; i < l->count; i++, s += strlen(s) + 1) bytes(&w, 11, s, strlen(s));
    num(&w, 12, l->backlog);
    num(&w, 13, l->dropped);
    return end(&w);
}

size_t st_log_line(char *out, size_t cap, const char *line, size_t len, uint32_t number, uint64_t now_us)
{
    static const char hex[] = "0123456789abcdef";
    const char *levels = "EWIDV", *l = len > 4 && line[0] ? strchr(levels, line[0]) : NULL;
    int level = 5;                                       // notice: text from outside the log
    size_t i = 3;
    uint64_t ms = 0;
    if (l && line[1] == ' ' && line[2] == '(') {
        while (i < len && i < 16 && line[i] >= '0' && line[i] <= '9') ms = ms * 10 + (uint64_t)(line[i++] - '0');
        if (i > 3 && i + 1 < len && line[i] == ')' && line[i + 1] == ' ') {
            level = "34677"[l - levels] - '0';
            now_us = ms * 1000;
            line += i + 2;
            len -= i + 2;
        }
    }
    int h = snprintf(out, cap, "%d,%lu,%llu,-;", level, (unsigned long)number, (unsigned long long)now_us);
    size_t n = (size_t)h;
    if (n >= cap) return 0;
    for (i = 0; i < len; i++) {
        uint8_t c = (uint8_t)line[i];
        bool plain = c >= 32 && c < 127 && c != '\\';
        if (n + (plain ? 1 : 4) + 2 > cap) return 0;
        if (plain) out[n++] = (char)c;
        else { out[n++] = '\\'; out[n++] = 'x'; out[n++] = hex[c >> 4]; out[n++] = hex[c & 15]; }
    }
    if (n + 2 > cap) return 0;
    out[n++] = '\n';
    out[n] = 0;
    return n;
}
