#include "config.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

const char config_default[] =
    "# Read once at the start. What is not in this file is off.\n"
    "drivers:\n"
    "  st3215:\n"
    "    enabled: true\n"
    "  system-info: true\n"
    "  dmesg:\n"
    "    enabled: true\n"
    "  usb-video:\n"
    "    enabled: true\n"
    "    formats:                # the first one that the camera has: 640x480 or 320x240\n"
    "    - format: \"640x480@maxfps,mjpeg\"\n"
    "    resize_target: 0        # this board cannot resize\n"
    "    frame-skip: 0           # Drop N frames after each kept frame; 0 records every frame\n"
    "    codec: jpeg             # this board has no vp8\n"
    "    jpeg-quality: 12        # only on this board: 4 (fine, large files) to 63 (rough, small files)\n"
    "mesh:                       # access from outside for paired peers\n"
    "  listen: 0.0.0.0:7443\n"
    "  relays:\n"
    "  - mesh.normacore.dev:443\n"
    "# allow-peers:              # only these: a list of mesh ids. Without it every paired peer\n"
    "# cloud-offload:            # S3, instead of the settings on the page /s3\n"
    "#   bucket: \"\"\n"
    "#   region: \"\"\n"
    "#   access_key_id: \"\"\n"
    "#   secret_access_key: \"\"\n"
    "#   endpoint: https://...\n";

// The part of YAML that such files use: maps and lists by indentation, comments, plain and quoted values. Values in [ ] or { } are taken as text.
#define DEEP 12
struct level { int indent; char key[40]; bool item; };

static bool number(const char *v, unsigned max, unsigned *out)
{
    char *end;
    if (*v < '0' || *v > '9') return false;
    unsigned long x = strtoul(v, &end, 10);
    if (*end || x > max) return false;
    *out = (unsigned)x;
    return true;
}
static bool yes_no(const char *v, bool *out)
{
    *out = !strcmp(v, "true");
    return *out || !strcmp(v, "false");
}
// "640x480@30fps,mjpeg", as parse_format_preference in the real station. Formats other than JPEG are right, but this camera has none of them.
static bool format(const char *v, struct config *c)
{
    static const char *const other[] = {"yuy2", "yuyv", "420v", "nv12", "nv21", "i420", "yv12", "rgb", "rgb3", "bgr", "bgr3", "rgba", "bgra", "argb", "abgr"};
    struct config_format f = {0};
    char s[64], *at, *comma, *end;
    if (strlen(v) >= sizeof s) return false;
    strcpy(s, v);
    if (!(at = strchr(s, '@')) || !(comma = strchr(at, ',')) || strchr(at + 1, '@') || strchr(comma + 1, ',')) return false;
    *at++ = *comma++ = 0;
    if (strcasecmp(s, "max")) {
        char *x = strpbrk(s, "xX");
        unsigned w, h;
        if (!x) return false;
        *x = 0;
        if (!number(s, 65535, &w) || !number(x + 1, 65535, &h) || !w || !h) return false;
        f.w = (int)w; f.h = (int)h;
    }
    if (!strcasecmp(at, "min") || !strcasecmp(at, "minfps")) f.fps = -1;
    else if (strcasecmp(at, "max") && strcasecmp(at, "maxfps")) {
        f.fps = strtof(at, &end);
        if (end == at || strcasecmp(end, "fps") || !isfinite(f.fps) || f.fps <= 0) return false;
    }
    while (*comma == ' ') comma++;
    if (strcasecmp(comma, "mjpg") && strcasecmp(comma, "mjpeg") && strcasecmp(comma, "jpeg") && strcasecmp(comma, "jpg")) {
        for (size_t i = 0; i < sizeof other / sizeof *other; i++) if (!strcasecmp(comma, other[i])) { f.w = f.h = -1; }
        if (f.w != -1) return false;
    }
    if (c->format_count == CONFIG_FORMATS) return false;
    c->formats[c->format_count++] = f;
    return true;
}

// One value of drivers/usb-video. NULL: fine, else what was expected
static const char *video_value(const char *key, const char *v, struct config *c, unsigned *seen)
{
    unsigned n;
    bool b;
    if (!strcmp(key, "enabled")) { if (!yes_no(v, &b)) return "true or false"; c->video = b; *seen |= 4; return NULL; }
    if (!strcmp(key, "frame-skip")) return number(v, 1000000, &c->frame_skip) ? NULL : "a number";
    if (!strcmp(key, "resize_target") || !strcmp(key, "resize-target")) return number(v, 65535, &c->resize_target) ? NULL : "a number";
    if (!strcmp(key, "jpeg-quality")) { if (!number(v, 63, &n) || n < 4) return "a number from 4 to 63"; c->jpeg_quality = (int)n; return NULL; }
    if (!strcmp(key, "codec")) { if (strcmp(v, "vp8") && strcmp(v, "jpeg")) return "vp8 or jpeg"; c->vp8 = *v == 'v'; return NULL; }
    if (!strcmp(key, "formats")) return !*v || !strcmp(v, "[]") ? NULL : "a list, one \"- format:\" per line";
    return NULL;                                         // the real station ignores what it does not know, too
}

// host:port
static bool address(const char *v, char *host, size_t cap, uint16_t *port)
{
    const char *c = strrchr(v, ':');
    unsigned n;
    if (!c || c == v || (size_t)(c - v) >= cap || !number(c + 1, 65535, &n) || strcspn(v, " /@?#") != strlen(v)) return false;
    memcpy(host, v, (size_t)(c - v));
    host[c - v] = 0;
    *port = (uint16_t)n;
    return true;
}

// A mesh id: 96 hex digits, or 64 characters of base64url
static bool mesh_id_of(const char *v, uint8_t id[48])
{
    size_t n = strlen(v);
    uint8_t any = 0;
    if (n == 96 && strspn(v, "0123456789abcdefABCDEF") == n) {
        for (int i = 0; i < 48; i++) { char b[3] = {v[2 * i], v[2 * i + 1], 0}; id[i] = (uint8_t)strtoul(b, NULL, 16); }
    } else if (n == 64) {
        static const char abc[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        for (int i = 0; i < 16; i++) {
            uint32_t x = 0;
            for (int k = 0; k < 4; k++) { const char *p = strchr(abc, v[4 * i + k]); if (!p) return false; x = x << 6 | (uint32_t)(p - abc); }
            id[3 * i] = (uint8_t)(x >> 16); id[3 * i + 1] = (uint8_t)(x >> 8); id[3 * i + 2] = (uint8_t)x;
        }
    } else return false;
    for (int i = 0; i < 48; i++) any |= id[i];
    return any != 0;
}

// queue_rules in the real station: the first that fits a queue decides, and only these can be left out of the upload
static const char *const queues[] = {"*/usbvideo/tx", "*/usbvideo/rx", "*/hikmicro-thermal/device-info/*", "*video/*", "*/hikmicro-thermal/*", "*dmesg/*", "*/inference-states", "*/inference/*",
    "*/*/inference", "*/system/rx", "*/st3215/meta", "*/kinematics/models", "*/st3215/rx", "*/st3215/tx", "*/vesc-trampa/rx", "*/vesc-trampa/tx", "*/yahboom-dogzilla-lite/rx",
    "*/yahboom-dogzilla-lite/tx", "*/pwm-output/rx", "*/pwm-output/tx", "*/commands", "*/kinematics/results", "*/arduino-nicla-sense-env/rx", "*/ina226/*/rx", "*/airgradient-open-air-o-1pst/*/rx",
    "*/victron-smartsolar-mppt/*/rx", "*/main", "*/startups", "*/inference-tags/rx", "*/motors_mirroring/modes", "*/wifi-lamp/*/rx", "*/wifi-lamp/tx"};
#define QUEUES (sizeof queues / sizeof *queues)
_Static_assert(QUEUES <= 64, "one bit each");

static bool fits(const char *p, const char *s)           // * is any text, also with a /
{
    const char *star = NULL, *from = s;
    while (*s) {
        if (*p == '*') { star = p++; from = s; }
        else if (*p == *s) { p++; s++; }
        else if (star) { p = star + 1; s = ++from; }
        else return false;
    }
    while (*p == '*') p++;
    return !*p;
}
bool config_excluded(uint64_t exclude, const char *queue)
{
    for (size_t i = 0; exclude && i < QUEUES; i++) if (fits(queues[i], queue)) return exclude >> i & 1;
    return false;
}

static bool copy(char *to, size_t cap, const char *v) { if (strlen(v) >= cap) return false; strcpy(to, v); return true; }

static const char *mesh_value(const char *key, const char *v, struct config_mesh *m)
{
    char host[80];
    uint16_t port;
    if (!strcmp(key, "listen")) {
        if (!address(v, host, sizeof host, &port)) return "0.0.0.0:<port>";
        m->on = true;
        m->port = port ? port : 7443;
        return NULL;
    }
    if (!strcmp(key, "self-relay")) { m->self_relay = *v && strcmp(v, "null") && strcmp(v, "~"); return NULL; }
    if (!strcmp(key, "allow-peers")) m->only = strcmp(v, "null") && strcmp(v, "~");
    else if (strcmp(key, "relays") && strcmp(key, "tcp-relays")) return "one of listen, relays, tcp-relays, self-relay, allow-peers";
    return !*v || !strcmp(v, "[]") || (!m->only && *key == 'a') ? NULL : "a list, one \"- ...\" per line";
}
static const char *mesh_item(const char *key, const char *v, struct config_mesh *m, bool *all)
{
    char host[80];
    uint16_t port;
    if (!strcmp(key, "allow-peers")) {
        if ((!strcmp(v, "*") && m->allowed_count) || (*all && strcmp(v, "*"))) return "either \"*\" or ids, not both";
        if (!strcmp(v, "*")) { *all = true; return NULL; }
        if (m->allowed_count == CONFIG_ALLOWED) return "at most 16 ids";
        return mesh_id_of(v, m->allowed[m->allowed_count]) ? m->allowed_count++, NULL : "\"*\" or a mesh id";
    }
    bool udp = !strcmp(key, "relays");
    if (!udp && strcmp(key, "tcp-relays")) return NULL;
    if (!address(v, host, sizeof host, &port) || !port) return "<host>:<port>";
    if (udp && m->relays == 0) { strcpy(m->relay, host); m->relay_port = port; }
    if (udp) m->relays++; else m->tcp_relays++;
    return NULL;
}

// The words here never repeat a value: it may be a key
static const char *s3_value(const char *key, const char *v, struct config_s3 *s, unsigned *have)
{
    if (!strcmp(key, "exclude")) return !*v || !strcmp(v, "[]") ? NULL : "a list, one \"- ...\" per line";
    static const char *const names[] = {"bucket", "region", "access_key_id", "secret_access_key", "endpoint"};
    char *const to[] = {s->bucket, s->region, s->access, s->secret, s->endpoint};
    const size_t cap[] = {sizeof s->bucket, sizeof s->region, sizeof s->access, sizeof s->secret, sizeof s->endpoint};
    for (int i = 0; i < 5; i++) {
        if (strcmp(key, names[i])) continue;
        if (!copy(to[i], cap[i], v)) return "a shorter text";
        *have |= 1u << i;
        size_t n = strlen(v);
        if (i == 4 && n) {
            if (strncmp(v, "https://", 8) || n < 9) return "https://<host>";
            if (v[n - 1] == '/') s->endpoint[--n] = 0;
            if (n < 9 || strpbrk(s->endpoint + 8, "/@?# ")) return "https://<host>, without a folder";
        }
        return NULL;
    }
    return "one of bucket, region, access_key_id, secret_access_key, endpoint, exclude";
}

// Cuts the comment and the spaces behind a value, and the quotes around it
static bool value(char *v)
{
    if (*v == '"' || *v == '\'') {
        char *e = strchr(v + 1, *v);
        if (!e) return false;
        const char *rest = e + 1 + strspn(e + 1, " ");
        if (*rest && *rest != '#') return false;
        *e = 0;
        memmove(v, v + 1, strlen(v + 1) + 1);
        return true;
    }
    for (char *p = v; *p; p++) if (*p == '#' && (p == v || p[-1] == ' ')) { *p = 0; break; }
    size_t n = strlen(v);
    while (n && v[n - 1] == ' ') v[--n] = 0;
    return true;
}

bool config_parse(const char *text, size_t n, struct config *c, char *why, size_t cap)
{
    struct level at[DEEP];
    int deep = 0, line = 0;
    unsigned seen = 0;                                   // 1 drivers, 2 system-info, 4 usb-video/enabled, 8 usb-video, 16 st3215, 32 dmesg, 64 mesh, 128 cloud-offload, 256 cloud
    unsigned have = 0;                                   // of cloud-offload
    bool all = false;                                    // allow-peers: "*"
    const char *end = text + n;
    memset(c, 0, sizeof *c);
    c->jpeg_quality = 12;
    c->resize_target = 224;
    c->vp8 = true;                                       // these two as in the real station when the file does not say
#define WRONG(...) do { int k_ = snprintf(why, cap, "line %d: ", line); if (k_ > 0 && (size_t)k_ < cap) snprintf(why + k_, cap - (size_t)k_, __VA_ARGS__); return false; } while (0)
    if (n >= 3 && !memcmp(text, "\xef\xbb\xbf", 3)) text += 3;
    while (text < end) {
        char s[500];
        const char *nl = memchr(text, '\n', (size_t)(end - text));
        size_t len = (size_t)((nl ? nl : end) - text);
        const char *from = text;
        text += len + (nl != NULL);
        line++;
        if (len && from[len - 1] == '\r') len--;
        if (memchr(from, 0, len)) WRONG("not a text");
        size_t in = 0;
        while (in < len && from[in] == ' ') in++;
        if (in == len || from[in] == '#' || (in == 0 && len == 3 && !memcmp(from, "---", 3))) continue;
        if (from[in] == '\t') WRONG("a tab, use spaces");
        if (len - in >= sizeof s) WRONG("too long");
        memcpy(s, from + in, len - in);
        s[len - in] = 0;
        char *p = s;
        int indent = (int)in;
        bool item = *p == '-' && (p[1] == ' ' || !p[1]);
        // a list may stand as far left as its key
        while (deep && (at[deep - 1].indent > indent || (at[deep - 1].indent == indent && (!item || at[deep - 1].item)))) deep--;
        while (item) {
            if (deep == DEEP) WRONG("too deep");
            at[deep++] = (struct level){indent, "-", true};
            size_t k = 1 + strspn(p + 1, " ");
            p += k;
            indent += (int)k;
            item = *p == '-' && (p[1] == ' ' || !p[1]);
        }
        if (!*p || *p == '#') continue;
        char *colon = *p == '"' || *p == '\'' || *p == '{' || *p == '[' ? NULL : strstr(p, ": ");
        size_t l = strlen(p);
        if (!colon && l && p[l - 1] == ':' && *p != '"') colon = p + l - 1;
        bool video = deep >= 2 && !strcmp(at[0].key, "drivers") && !strcmp(at[1].key, "usb-video");
        const char *top = deep ? at[0].key : "";
        bool drivers = !strcmp(top, "drivers"), mesh = !strcmp(top, "mesh"), s3 = !strcmp(top, "cloud-offload");
        if (!colon && deep == 3 && at[2].item && (mesh || (s3 && !strcmp(at[1].key, "exclude")))) {
            if (*p == '*') WRONG("put quotes around it");
            if (!value(p)) WRONG("a quote is missing");
            if (mesh) { const char *want = mesh_item(at[1].key, p, &c->mesh, &all); if (want) WRONG("%s: expected %s", at[1].key, want); continue; }
            size_t q = 0;
            while (q < QUEUES && strcmp(queues[q], p)) q++;
            if (q == QUEUES) WRONG("exclude: not one of the station's queue patterns");
            c->s3.exclude |= 1ull << q;
            continue;
        }
        if (!colon) {
            if (video || (mesh && deep < 2) || (s3 && deep < 2) || !deep || !at[deep - 1].item) WRONG("expected \"name: value\"");
            continue;                                    // a plain item of a list that is not used here
        }
        *colon = 0;
        char *v = colon + 1;
        v += strspn(v, " ");
        if (!value(v)) WRONG("a quote is missing");
        if (strlen(p) >= sizeof at->key) WRONG("too long");
        const char *want = NULL;
        bool b;
#define PART(bit) do { if (seen & (bit)) WRONG("\"%s\" is there twice", p); if (*v && strcmp(v, "null") && strcmp(v, "~")) want = "nothing behind it"; else if (!*v) seen |= (bit); } while (0)
        if (deep == 0 && !strcmp(p, "mesh")) PART(64);
        else if (deep == 0 && !strcmp(p, "cloud-offload")) PART(128);
        else if (deep == 0 && !strcmp(p, "cloud")) { PART(256); c->cloud = !*v; }
        else if (deep == 1 && drivers && !strcmp(p, "st3215")) PART(16);
        else if (deep == 1 && drivers && !strcmp(p, "dmesg")) PART(32);
        else if (deep == 1 && mesh) { c->mesh.port = c->mesh.port ? c->mesh.port : 1; want = mesh_value(p, v, &c->mesh); }
        else if (deep == 1 && s3) { c->s3.given = true; want = s3_value(p, v, &c->s3, &have); }
        else if (deep == 2 && drivers && !strcmp(at[1].key, "st3215")) {
            if (!(seen & 512)) { seen |= 512; c->motors = true; }        // the part is there: on, unless it says no
            unsigned x;
            if (!strcmp(p, "enabled")) { if (!yes_no(v, &c->motors)) want = "true or false"; }
            else if ((!strcmp(p, "current-threshold") || !strcmp(p, "deadband")) && !number(v, 65535, &x)) want = "a number";
        }
        else if (deep == 2 && drivers && !strcmp(at[1].key, "dmesg") && !strcmp(p, "enabled")) { if (!yes_no(v, &c->dmesg)) want = "true or false"; }
        else if (deep == 0 && !strcmp(p, "drivers")) { if (seen & 1) WRONG("\"drivers\" is there twice"); seen |= 1; if (*v) want = "nothing behind it"; }
        else if (deep == 1 && !strcmp(at[0].key, "drivers") && !strcmp(p, "system-info")) { seen |= 2; if (!yes_no(v, &b)) want = "true or false"; c->system_info = b; }
        else if (deep == 1 && !strcmp(at[0].key, "drivers") && !strcmp(p, "usb-video")) { if (seen & 8) WRONG("\"usb-video\" is there twice"); if (*v && strcmp(v, "null") && strcmp(v, "~")) want = "nothing behind it"; else if (!*v) seen |= 8; }
        else if (video && deep == 2) want = video_value(p, v, c, &seen);
        else if (video && deep == 4 && !strcmp(at[2].key, "formats") && at[3].item && !strcmp(p, "format")) { if (!format(v, c)) want = "\"<width>x<height>@<fps>fps,<format>\", at most 8 of them"; }
        if (want) WRONG("%s: expected %s", p, want);
        if (deep == DEEP) WRONG("too deep");
        at[deep] = (struct level){indent, "", false};
        strcpy(at[deep++].key, p);
    }
    line = 0;
    if (!(seen & 1)) { snprintf(why, cap, "\"drivers\" is missing"); return false; }
    if (!(seen & 2)) { snprintf(why, cap, "\"drivers/system-info\" is missing"); return false; }
    if ((seen & 8) && !(seen & 4)) { snprintf(why, cap, "\"drivers/usb-video/enabled\" is missing"); return false; }
    if (c->mesh.port && !c->mesh.on) { snprintf(why, cap, "\"mesh/listen\" is missing"); return false; }
    if (all) c->mesh.only = false;
    if (c->s3.given && (have & 15) != 15) { snprintf(why, cap, "\"cloud-offload/%s\" is missing", !(have & 1) ? "bucket" : !(have & 2) ? "region" : !(have & 4) ? "access_key_id" : "secret_access_key"); return false; }
    c->s3.on = c->s3.given && c->s3.bucket[0];
    if (c->s3.on && !c->s3.endpoint[0]) { snprintf(why, cap, "\"cloud-offload/endpoint\" is missing"); return false; }
    return true;
}
