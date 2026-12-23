#pragma once
// Protobuf by hand: writing into a buffer, and reading field by field. For .c files only.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include "nl_math.h"
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"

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

// ---- reading

struct in { const uint8_t *p, *end; uint32_t field; bool is_bytes, bad; uint64_t v; const uint8_t *b; size_t n; };     // v: a number, b and n: bytes
static struct in in_of(const uint8_t *p, size_t n) { return (struct in){.p = p, .end = p + n}; }
static bool in_num(struct in *r, uint64_t *v)
{
    *v = 0;
    for (int s = 0; s < 70 && r->p < r->end; s += 7) {
        uint8_t c = *r->p++;
        *v |= s < 64 ? (uint64_t)(c & 127) << s : 0;
        if (c < 128) return true;
    }
    r->bad = true;
    return false;
}
static bool next(struct in *r)                           // false: the end, or bad
{
    uint64_t t;
    if (r->bad || r->p >= r->end || !in_num(r, &t)) return false;
    r->field = (uint32_t)(t >> 3);
    r->is_bytes = false;
    r->n = 0;
    size_t left = (size_t)(r->end - r->p), skip = 0;
    if ((t & 7) == 0) return in_num(r, &r->v);
    if ((t & 7) == 2) {
        uint64_t n;
        if (!in_num(r, &n)) return false;
        left = (size_t)(r->end - r->p);
        if (n > left) { r->bad = true; return false; }
        r->is_bytes = true;
        r->b = r->p;
        r->n = skip = (size_t)n;
    } else if ((t & 7) == 5 || (t & 7) == 1) {           // a float or a double: its bytes are at b
        skip = (t & 7) == 5 ? 4 : 8;
        r->b = r->p;
        r->n = skip;
    }
    else { r->bad = true; return false; }
    if (skip > left) { r->bad = true; return false; }
    r->v = 0;
    r->p += skip;
    return true;
}
static bool utf8(const uint8_t *p, size_t n)             // readers refuse a whole message for one wrong byte in a text
{
    for (size_t i = 0; i < n;) {
        uint8_t c = p[i++];
        if (c < 128) continue;
        int more = c >= 0xC2 && c < 0xE0 ? 1 : c >= 0xE0 && c < 0xF0 ? 2 : c >= 0xF0 && c < 0xF5 ? 3 : 0;
        if (more == 0 || n - i < (size_t)more) return false;
        if ((c == 0xE0 && p[i] < 0xA0) || (c == 0xED && p[i] > 0x9F) || (c == 0xF0 && p[i] < 0x90) || (c == 0xF4 && p[i] > 0x8F)) return false;
        while (more--) if ((p[i++] & 0xC0) != 0x80) return false;
    }
    return true;
}

#pragma GCC diagnostic pop
