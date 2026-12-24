#include "cloud_core.h"
#include <stdio.h>
#include <string.h>
#include "mbedtls/sha256.h"
#include "pb.h"

#define MAGIC 0x314c434eu
#define POLL_MS 5000
#define CHECK_MS 300000                  // the full station asks every 30 s; a TLS handshake costs this chip about a second
enum { START = 1, POLL = 4, CHECK = 6 };                                   // StationPairAction
enum { PAIR_OK = 0, PAIR_INVALID = 1, PAIR_PENDING = 2, PAIR_DENIED = 4, PAIR_LIMITED = 5, PAIR_RELEASED = 7, PAIR_GONE = 9 };  // StationPairResult

static size_t base64url(const uint8_t *d, size_t n, char *out)
{
    static const char abc[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    size_t at = 0;
    for (size_t i = 0; i < n; i += 3) {
        uint32_t v = (uint32_t)d[i] << 16 | (i + 1 < n ? (uint32_t)d[i + 1] << 8 : 0) | (i + 2 < n ? d[i + 2] : 0);
        size_t k = n - i < 3 ? n - i + 1 : 4;
        for (size_t j = 0; j < k; j++) out[at++] = abc[v >> (18 - 6 * j) & 63];
    }
    out[at] = 0;
    return at;
}

static void uuid(const struct cloud *c, uint8_t u[16])
{
    c->port.random(u, 16);
    u[6] = (uint8_t)((u[6] & 15) | 0x40);
    u[8] = (uint8_t)((u[8] & 63) | 0x80);
}
static bool good_uuid(const uint8_t *u, size_t n) { return n == 16 && (u[8] & 0xC0) == 0x80 && u[6] >> 4 >= 1 && u[6] >> 4 <= 8; }

static bool fail(struct cloud *c, const char *why) { c->problem = why; return false; }

// ---- what is kept

static void check_of(const struct cloud_saved *s, uint8_t out[32]) { mbedtls_sha256((const uint8_t *)s, offsetof(struct cloud_saved, check), out, 0); }
static bool keep(struct cloud *c, const struct cloud_saved *s)
{
    struct cloud_saved n = *s;
    check_of(&n, n.check);
    bool ok = c->port.save(&n, n.state == CLOUD_READY ? 0 : sizeof n);
    if (ok) c->s = n;
    memset(&n, 0, sizeof n);
    return ok || fail(c, "The card could not be written.");
}
static bool forget(struct cloud *c)
{
    c->has_viewer = false;
    c->delay_ms = 0;
    return keep(c, &(struct cloud_saved){.magic = MAGIC, .state = CLOUD_READY});
}

void cloud_init(struct cloud *c, const struct cloud_port *port)
{
    memset(c, 0, sizeof *c);
    c->port = *port;
    uint8_t want[32];
    size_t n = c->port.load(&c->s, sizeof c->s);
    check_of(&c->s, want);
    if (n == sizeof c->s && c->s.magic == MAGIC && memcmp(want, c->s.check, 32) == 0 && memcmp(c->s.id, port->id, CLOUD_ID) == 0 && strcmp(c->s.origin, port->origin) == 0 &&
        (c->s.state == CLOUD_PAIRING || c->s.state == CLOUD_LINKED)) return;
    if (n) c->problem = "the saved link is damaged or belongs to another station or cloud: pair again";         // the file stays until then
    memset(&c->s, 0, sizeof c->s);
}

// ---- messages

// Sends c->out[0..n], up to three times: the transaction id makes a repeat harmless. The answer's `field` is in *r.
static bool exchange(struct cloud *c, size_t n, const uint8_t trx[16], const char *bearer, uint32_t field, struct in *r, bool *again)
{
    size_t got = 0;
    int status = 0;
    *again = true;
    if (n == 0) { *again = false; return fail(c, "The request is too long."); }
    for (uint32_t i = 0; i < 3 && status != 200; i++) {
        if (i) c->port.pause(200 * i);
        status = c->port.post(bearer, c->out, n, c->in, sizeof c->in, &got);
    }
    if (status != 200) return fail(c, "Cloud request could not be confirmed");
    *again = false;
    struct in m = in_of(c->in, got);
    bool same = false, found = false;
    uint64_t refused = 0;
    while (next(&m)) {
        if (m.field == 1 && m.is_bytes) same = m.n == 16 && memcmp(m.b, trx, 16) == 0;
        if (m.field == 2) refused = m.v;
        if (m.field == field && m.is_bytes) { *r = in_of(m.b, m.n); found = true; }
    }
    if (m.bad) return fail(c, "invalid Cloud response");
    if (!same) return fail(c, "Cloud response transaction mismatch");
    if (refused) return fail(c, "Cloud refused the operation");
    return found || fail(c, "missing Cloud response");
}

struct pair { uint64_t result, expires_ms; const uint8_t *pairing, *code, *secret, *id, *team; size_t pairing_n, code_n, secret_n, id_n, team_n; };
static bool pair_request(struct cloud *c, int action, const char *name, struct pair *p)
{
    struct w o = {c->out, sizeof c->out, 0, false}, *w = &o;
    uint8_t trx[16];
    uuid(c, trx);
    bytes(w, 1, trx, 16);
    size_t user = begin(w, 10), req = begin(w, 36);
    num(w, 1, (uint64_t)action);
    if (action != POLL) bytes(w, 2, c->port.id, CLOUD_ID);
    if (action == START) text(w, 3, name);
    if (action == POLL) bytes(w, 6, c->s.pairing, 16);
    if (action != START) bytes(w, 8, c->s.token, CLOUD_TOKEN);
    finish(w, req);
    finish(w, user);
    struct in u, r = {0};
    bool again, found = false;
    if (!exchange(c, end(w), trx, NULL, 10, &u, &again)) return false;
    while (next(&u)) if (u.field == 36 && u.is_bytes) { r = in_of(u.b, u.n); found = true; }
    if (!found) return fail(c, "Cloud did not return a pairing response");
    *p = (struct pair){0};
    while (next(&r)) {
        if (r.field == 1) p->result = r.v;
        if (r.field == 2) { p->pairing = r.b; p->pairing_n = r.n; }
        if (r.field == 3) { p->code = r.b; p->code_n = r.n; }
        if (r.field == 4) { p->secret = r.b; p->secret_n = r.n; }
        if (r.field == 5) { p->id = r.b; p->id_n = r.n; }
        if (r.field == 8) p->expires_ms = r.v;
        if (r.field == 9) { p->team = r.b; p->team_n = r.n; }
    }
    return !u.bad && !r.bad ? true : fail(c, "invalid Cloud response");
}

// Shows the cloud that the mesh key and the token belong together. *again: worth another try later.
static bool register_station(struct cloud *c, bool *again)
{
    static const char intro[] = "norm-cloud.station.register.v4";           // its closing zero is signed too
    uint8_t proof[sizeof intro + 1 + 16 + 32 + CLOUD_ID + 32 + 32], trx[16];
    char bearer[CLOUD_TOKEN * 4 / 3 + 4], path[80] = "/stations/";
    size_t at = sizeof intro;
    uuid(c, trx);
    memcpy(proof, intro, at);
    proof[at++] = 2;                                                         // ML-DSA-65
    memcpy(proof + at, trx, 16); at += 16;
    mbedtls_sha256(c->s.token, CLOUD_TOKEN, proof + at, 0); at += 32;
    memcpy(proof + at, c->port.id, CLOUD_ID); at += CLOUD_ID;
    mbedtls_sha256((const uint8_t *)c->s.name, strlen(c->s.name), proof + at, 0); at += 32;
    mbedtls_sha256(c->port.ek, CLOUD_EK, proof + at, 0); at += 32;
    base64url(c->s.token, CLOUD_TOKEN, bearer);
    base64url(c->port.id, CLOUD_ID, path + 10);

    struct w o = {c->out, sizeof c->out, 0, false}, *w = &o;
    bytes(w, 1, trx, 16);
    size_t station = begin(w, 11), req = begin(w, 3);
    bytes(w, 1, c->port.id, CLOUD_ID);
    text(w, 2, c->s.name);
    bytes(w, 3, c->port.pk, CLOUD_PK);
    *again = false;
    if (!c->port.sign(proof, at, c->in)) return fail(c, "The registration could not be signed.");           // `in` is free until the answer comes
    bytes(w, 4, c->in, CLOUD_SIG);
    num(w, 5, 2);
    bytes(w, 6, c->port.ek, CLOUD_EK);
    finish(w, req);
    finish(w, station);

    struct in s, e = {0};
    bool ok = exchange(c, end(w), trx, bearer, 11, &s, again);
    memset(bearer, 0, sizeof bearer);
    if (!ok) return false;
    uint64_t result = 0;
    uint8_t viewer[CLOUD_ID] = {0};
    size_t viewer_n = 0;
    bool there = false, same_id = false, same_path = false, team = false;
    while (next(&s)) {
        if (s.field == 1) result = s.v;
        if (s.field == 4 && s.is_bytes) { e = in_of(s.b, s.n); there = true; }
        if (s.field == 8 && s.is_bytes) { viewer_n = s.n; if (s.n == CLOUD_ID) memcpy(viewer, s.b, CLOUD_ID); }
    }
    while (next(&e)) {
        if (e.field == 1) same_id = e.n == CLOUD_ID && memcmp(e.b, c->port.id, CLOUD_ID) == 0;
        if (e.field == 2) team = e.is_bytes && good_uuid(e.b, e.n);
        if (e.field == 4) same_path = e.n == strlen(path) && memcmp(e.b, path, e.n) == 0;
    }
    if (result) return fail(c, result == 2 ? "Another workspace has this station already." : "Cloud rejected the registration.");
    if (s.bad || e.bad || !there || !same_id || !same_path || !team) return fail(c, "registered station identity, team or path mismatch");
    if (viewer_n) {
        static const uint8_t zero[CLOUD_ID];
        if (viewer_n != CLOUD_ID || memcmp(viewer, zero, CLOUD_ID) == 0 || (c->has_viewer && memcmp(viewer, c->viewer, CLOUD_ID) != 0))
            return fail(c, "invalid Cloud Viewer peer ID");
        memcpy(c->viewer, viewer, CLOUD_ID);
        c->has_viewer = true;
    }
    c->registration = CLOUD_REGISTERED;
    return true;
}

// ---- what is due

static uint32_t longer(uint32_t ms, uint32_t first, uint32_t most) { ms = ms ? ms * 2 : first; return ms < most ? ms : most; }

static bool poll_pairing(struct cloud *c)
{
    struct pair p;
    bool again;
    if (!pair_request(c, POLL, NULL, &p)) return false;
    if (p.result == PAIR_PENDING) return true;
    if (p.result == PAIR_INVALID || p.result == PAIR_DENIED) { c->problem = "the code was refused or is too old"; return forget(c); }
    if (p.result != PAIR_OK) return fail(c, "Cloud could not confirm the pairing status");
    if (p.id_n != CLOUD_ID || memcmp(p.id, c->port.id, CLOUD_ID) != 0 || !good_uuid(p.team, p.team_n)) return fail(c, "unexpected station pairing grant");
    if (!register_station(c, &again)) return false;                          // the code stays, the next poll tries again
    struct cloud_saved s = c->s;
    s.state = CLOUD_LINKED;
    memset(s.pairing, 0, sizeof s.pairing);
    memset(s.code, 0, sizeof s.code);
    s.expires_ms = 0;
    return keep(c, &s);
}

void cloud_step(struct cloud *c, uint64_t now_ms)
{
    if (c->s.state == CLOUD_READY || now_ms < c->next_ms) return;
    uint32_t wait = POLL_MS;
    if (c->s.state == CLOUD_PAIRING) {
        c->delay_ms = poll_pairing(c) ? 0 : longer(c->delay_ms, 10000, 60000);
        wait = c->s.state == CLOUD_LINKED ? CHECK_MS : c->delay_ms ? c->delay_ms : POLL_MS;
    } else if (c->registration == CLOUD_REGISTERING || c->registration == CLOUD_RETRYING) {
        bool again;
        if (register_station(c, &again)) { c->delay_ms = 0; wait = CHECK_MS; }
        else if (!again) { c->registration = CLOUD_STOPPED; wait = CHECK_MS; }
        else { c->registration = CLOUD_RETRYING; wait = c->delay_ms = longer(c->delay_ms, 1000, 30000); }
    } else {                                                                 // does the owner still want it?
        struct pair p;
        if (pair_request(c, CHECK, NULL, &p) && (p.result == PAIR_RELEASED || p.result == PAIR_GONE) && p.id_n == CLOUD_ID && memcmp(p.id, c->port.id, CLOUD_ID) == 0) {
            c->problem = "the link was removed in Cloud";
            forget(c);
        }
        wait = CHECK_MS;
    }
    c->next_ms = now_ms + wait;
}

// ---- the viewer's page

void cloud_status(const struct cloud *c, char *out, size_t cap)
{
    static const char *const names[] = {"registering", "registered", "retrying", "stopped"};
    char id[CLOUD_ID * 4 / 3 + 2];
    base64url(c->port.id, CLOUD_ID, id);
    if (c->s.state == CLOUD_PAIRING)
        snprintf(out, cap, "{\"mesh_enabled\":true,\"state\":\"pairing\",\"code\":\"%s\",\"verification_url\":\"%s/pair\",\"expires_at_ms\":%llu}", c->s.code, c->port.origin,
                 (unsigned long long)c->s.expires_ms);
    else if (c->s.state == CLOUD_LINKED)
        snprintf(out, cap, "{\"mesh_enabled\":true,\"state\":\"configured\",\"station_url\":\"%s/stations/%s\",\"registration\":\"%s\"}", c->port.origin, id, names[c->registration]);
    else snprintf(out, cap, "{\"mesh_enabled\":true,\"state\":\"ready\"}");
}

// One flat JSON object, as the viewer sends it. Finds a key; a text goes to out without its quotes. 0: not there or wrong, else its kind: s, t(rue), f(alse), x(other)
static bool hex4(const char *p, const char *stop, uint32_t *v)
{
    *v = 0;
    if (stop - p < 4) return false;
    for (int i = 0; i < 4; i++) {
        char h = p[i];
        int d = h >= '0' && h <= '9' ? h - '0' : (h | 32) >= 'a' && (h | 32) <= 'f' ? (h | 32) - 'a' + 10 : -1;
        if (d < 0) return false;
        *v = *v << 4 | (uint32_t)d;
    }
    return true;
}
static const char *json_text(const char *p, const char *stop, char *out, size_t cap)                        // from behind the first quote to behind the last; NULL: wrong
{
    size_t n = 0;
    while (p < stop && *p != '"') {
        uint32_t v = (uint8_t)*p++;
        char b[4];
        size_t k = 1;
        b[0] = (char)v;
        if (v < 32) return NULL;
        if (v == '\\') {
            static const char from[] = "\"\\/bfnrt", to[] = "\"\\/\b\f\n\r\t";
            if (p >= stop) return NULL;
            char e = *p++;
            const char *f = e ? strchr(from, e) : NULL;
            if (f) b[0] = to[f - from];
            else {
                uint32_t low;
                if (e != 'u' || !hex4(p, stop, &v)) return NULL;
                p += 4;
                if (v >= 0xD800 && v < 0xE000) {
                    if (v >= 0xDC00 || stop - p < 6 || p[0] != '\\' || p[1] != 'u' || !hex4(p + 2, stop, &low) || low < 0xDC00 || low > 0xDFFF) return NULL;
                    p += 6;
                    v = 0x10000 + ((v - 0xD800) << 10) + (low - 0xDC00);
                }
                if (v == 0) return NULL;
                k = v < 0x80 ? 1 : v < 0x800 ? 2 : v < 0x10000 ? 3 : 4;
                b[0] = (char)(k == 1 ? v : (0xF00u >> k & 0xFF) | v >> (6 * (k - 1)));
                for (size_t i = 1; i < k; i++) b[i] = (char)(0x80 | (v >> (6 * (k - 1 - i)) & 63));
            }
        }
        if (n + k >= cap) return NULL;
        memcpy(out + n, b, k);
        n += k;
    }
    if (p >= stop) return NULL;
    out[n] = 0;
    return p + 1;
}
static const char *blank(const char *p, const char *stop) { while (p < stop && strchr(" \t\r\n", *p) && *p) p++; return p; }
static char json_find(const char *p, size_t n, const char *key, char *out, size_t cap)
{
    const char *stop = p + n;
    char k[24], skip[1024], found = 0;
    p = blank(p, stop);
    if (p >= stop || *p++ != '{') return 0;
    for (;;) {
        p = blank(p, stop);
        if (p < stop && *p == '}') break;
        if (p >= stop || *p++ != '"' || !(p = json_text(p, stop, k, sizeof k))) return 0;
        p = blank(p, stop);
        if (p >= stop || *p++ != ':') return 0;
        p = blank(p, stop);
        bool mine = !found && strcmp(k, key) == 0;
        if (p >= stop) return 0;
        if (*p == '"') {
            if (!(p = json_text(p + 1, stop, mine ? out : skip, mine ? cap : sizeof skip))) return 0;
            if (mine) found = 's';
        } else {
            const char *from = p;
            while (p < stop && ((*p >= 'a' && *p <= 'z') || (*p >= '0' && *p <= '9') || *p == '-' || *p == '+' || *p == '.' || *p == 'E')) p++;
            if (p == from) return 0;
            if (mine) found = p - from == 4 && !memcmp(from, "true", 4) ? 't' : p - from == 5 && !memcmp(from, "false", 5) ? 'f' : 'x';
        }
        p = blank(p, stop);
        if (p < stop && *p == ',') { p++; continue; }
        if (p < stop && *p == '}') break;
        return 0;
    }
    return blank(p + 1, stop) == stop ? found : 0;
}

static bool good_name(const char *s)
{
    size_t n = strlen(s), letters = 0;
    if (n == 0 || n > CLOUD_NAME || s[0] == ' ' || s[n - 1] == ' ') return false;
    for (const uint8_t *p = (const uint8_t *)s; *p; p++) {
        if (*p < 32 || *p == 127 || (*p == 0xC2 && p[1] < 0xA0)) return false;
        letters += (*p & 0xC0) != 0x80;
    }
    return letters <= 100;
}

static const char *pair(struct cloud *c, const char *name)                   // NULL: fine
{
    struct pair p;
    if (c->s.state != CLOUD_READY) return NULL;                              // the page shows how far it is
    if (!good_name(name)) return "station name must contain 1-100 characters and at most 160 UTF-8 bytes";
    if (!pair_request(c, START, name, &p)) return c->problem;
    if (p.result == PAIR_LIMITED) return "too many pairing requests; try again later";
    bool good = p.result == PAIR_OK && good_uuid(p.pairing, p.pairing_n) && p.secret_n == CLOUD_TOKEN && p.code_n == 10 && p.expires_ms > 0;
    for (size_t i = 0; good && i < 10; i++) good = (p.code[i] >= 'A' && p.code[i] <= 'Z') || (p.code[i] >= '2' && p.code[i] <= '7');
    if (!good) return "invalid Cloud pairing response";
    struct cloud_saved s = {.magic = MAGIC, .state = CLOUD_PAIRING, .expires_ms = p.expires_ms};
    memcpy(s.id, c->port.id, CLOUD_ID);
    memcpy(s.pairing, p.pairing, 16);
    memcpy(s.token, p.secret, CLOUD_TOKEN);
    memcpy(s.code, p.code, 10);
    strcpy(s.name, name);
    snprintf(s.origin, sizeof s.origin, "%s", c->port.origin);
    c->next_ms = 0;
    c->delay_ms = 0;
    c->registration = CLOUD_REGISTERING;
    return keep(c, &s) ? NULL : c->problem;
}

int cloud_command(struct cloud *c, const char *json, size_t n, char *out, size_t cap)
{
    char action[24], name[CLOUD_NAME * 4 + 1];
    const char *wrong = NULL;
    if (json_find(json, n, "action", action, sizeof action) != 's') wrong = "Invalid setup request.";
    else if (!strcmp(action, "pair")) {
        char upload = json_find(json, n, "upload", name, sizeof name);
        if (json_find(json, n, "name", name, sizeof name) != 's' || (upload != 't' && upload != 'f')) wrong = "Invalid setup request.";
        else if (upload == 't') wrong = "This small station keeps its recordings on its own card only. Switch cloud storage off.";
        else wrong = pair(c, name);
    } else if (!strcmp(action, "cancel_pairing")) {
        if (c->s.state != CLOUD_LINKED && !forget(c)) wrong = c->problem;
    } else if (!strcmp(action, "request_code") || !strcmp(action, "authenticate") || !strcmp(action, "select"))
        wrong = "This small station has no sign-in by email. Use Cloud pairing.";
    else if (strcmp(action, "recover") && strcmp(action, "restart_expired")) wrong = "Invalid setup request.";
    if (wrong) snprintf(out, cap, "{\"error\":\"%s\"}", wrong); else cloud_status(c, out, cap);
    return wrong ? 400 : 200;
}
