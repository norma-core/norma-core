#include "config.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

const char config_default[] =
    "# Read once at the start. This board uses drivers/usb-video only.\n"
    "drivers:\n"
    "  system-info: true\n"
    "  usb-video:\n"
    "    enabled: true\n"
    "    formats:                # the first one that the camera has: 640x480 or 320x240\n"
    "    - format: \"640x480@maxfps,mjpeg\"\n"
    "    resize_target: 0        # this board cannot resize\n"
    "    frame-skip: 0           # Drop N frames after each kept frame; 0 records every frame\n"
    "    codec: jpeg             # this board has no vp8\n"
    "    jpeg-quality: 12        # only on this board: 4 (fine, large files) to 63 (rough, small files)\n";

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
    unsigned seen = 0;                                   // 1 drivers, 2 system-info, 4 usb-video/enabled, 8 usb-video
    const char *end = text + n;
    memset(c, 0, sizeof *c);
    c->jpeg_quality = 12;
    c->resize_target = 224;
    c->vp8 = true;                                       // these two as in the real station when the file does not say
#define WRONG(...) do { int k_ = snprintf(why, cap, "line %d: ", line); if (k_ > 0 && (size_t)k_ < cap) snprintf(why + k_, cap - (size_t)k_, __VA_ARGS__); return false; } while (0)
    if (n >= 3 && !memcmp(text, "\xef\xbb\xbf", 3)) text += 3;
    while (text < end) {
        char s[200];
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
        if (!colon) {
            if (video || !deep || !at[deep - 1].item) WRONG("expected \"name: value\"");
            continue;                                    // a plain item of a list that is not used here
        }
        *colon = 0;
        char *v = colon + 1;
        v += strspn(v, " ");
        if (!value(v)) WRONG("a quote is missing");
        if (strlen(p) >= sizeof at->key) WRONG("too long");
        const char *want = NULL;
        bool b;
        if (deep == 0 && !strcmp(p, "drivers")) { if (seen & 1) WRONG("\"drivers\" is there twice"); seen |= 1; if (*v) want = "nothing behind it"; }
        else if (deep == 1 && !strcmp(at[0].key, "drivers") && !strcmp(p, "system-info")) { seen |= 2; if (!yes_no(v, &b)) want = "true or false"; }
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
    return true;
}
