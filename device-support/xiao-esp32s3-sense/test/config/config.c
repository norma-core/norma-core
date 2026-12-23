#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "config.h"
static int bad, all;
static struct config c;
static char why[120];
static bool parse(const char *s, size_t n) { char *m = malloc(n ? n : 1); memcpy(m, s, n); bool ok = config_parse(m, n, &c, why, sizeof why); free(m); return ok; }      // its own memory: a read behind the end is seen
#define OK(x, ...) do { all++; if (!(x)) { bad++; printf("FAIL line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
#define D "drivers:\n  system-info: true\n"
#define V D "  usb-video:\n    enabled: true\n"
static void good(const char *s) { OK(parse(s, strlen(s)), "%s\n%s", why, s); }
static void wrong(const char *s, const char *say) { bool ok = parse(s, strlen(s)); OK(!ok && strstr(why, say), "taken or \"%s\" instead of \"%s\"\n%s", ok ? "" : why, say, s); }
int main(int n, char **v)
{
    good(config_default);
    OK(c.video && c.format_count == 1 && c.formats[0].w == 640 && c.formats[0].h == 480 && c.formats[0].fps == 0 && !c.frame_skip && !c.vp8 && !c.resize_target && c.jpeg_quality == 12, "default");
    for (int i = 1; i < n; i++) {
        static char b[CONFIG_MAX]; FILE *f = fopen(v[i], "rb"); if (!f) { printf("no %s\n", v[i]); return 1; }
        size_t l = fread(b, 1, sizeof b, f); fclose(f);
        OK(parse(b, l), "%s: %s", v[i], why); printf("%s: video %d, frame-skip %u, resize %u, vp8 %d, formats %d\n", strrchr(v[i], '/') + 1, c.video, c.frame_skip, c.resize_target, c.vp8, c.format_count);
    }
    good(D); OK(!c.video, "no usb-video: no camera");
    good(V); OK(c.video && c.vp8 && c.resize_target == 224 && !c.format_count, "the station's own defaults");
    good(D "  usb-video:\r\n    enabled: false # off\r\n"); OK(!c.video, "off");
    good(V "    formats:\n      - format: '320x240@15fps,jpeg'   # x\n      - format: \"max@minfps, mjpeg\"\n      - format: 640X480@27.5FPS,YUYV\n    frame-skip: 2\n    jpeg-quality: 25\n    codec: jpeg\n    resize-target: 0\ninference: []\n");
    OK(c.format_count == 3 && c.formats[0].w == 320 && c.formats[0].fps == 15 && c.formats[1].w == 0 && c.formats[1].fps == -1 && c.formats[2].w == -1 && c.frame_skip == 2 && c.jpeg_quality == 25 && !c.vp8 && !c.resize_target, "all");
    good(V "    formats: []\n    new-thing: {a: 1}\n  wifi-lamp:\n    enabled: true\n    lamps:\n      - ip: 192.0.2.1\n        x: 1\nmesh:\n  listen: 0.0.0.0:7443\n  relays:\n  - https://a.example/#b\n  - \"c\"\n"); OK(!c.format_count, "none");
    good("inference:\n- queue-id: a\n  frame-skip: x\ndrivers:\n  hikmicro-thermal:\n    enabled: 5\n    frame-skip: z\n  usb-video:\n    enabled: true\n  system-info: false"); OK(c.video && !c.frame_skip, "others do not count");
    wrong("", "\"drivers\" is missing"); wrong("drivers:\n  usb-video:\n    enabled: true\n", "system-info"); wrong(D "  usb-video:\n    frame-skip: 1\n", "enabled\" is missing");
    wrong(V "    enabled: yes\n", "line 5: enabled: expected true"); wrong(V "    frame-skip: -1\n", "frame-skip"); wrong(V "    frame-skip:\n", "frame-skip"); wrong(V "    codec: h264\n", "vp8 or jpeg");
    wrong(V "    jpeg-quality: 3\n", "4 to 63"); wrong(V "    jpeg-quality: 64\n", "4 to 63"); wrong(V "\tcodec: jpeg\n", "tab"); wrong(V "    codec jpeg\n", "name: value"); wrong(V V, "twice"); wrong(V "    codec: \"jpeg\n", "quote");
    const char *f[] = {"", "640x480", "640x480@30fps", "640@30fps,jpeg", "0x480@30fps,jpeg", "640x480@30,jpeg", "640x480@0fps,jpeg", "640x480@nanfps,jpeg", "640x480@30fps,h264", "640x480@30fps,jpeg,x", "a@b@c,d", "-1x5@max,jpeg"};
    for (size_t i = 0; i < sizeof f / sizeof *f; i++) { char s[300]; snprintf(s, sizeof s, V "    formats:\n    - format: \"%s\"\n", f[i]); wrong(s, "format: expected"); }
    char many[600] = V "    formats:\n"; for (int i = 0; i < 9; i++) strcat(many, "    - format: max@max,jpeg\n");
    wrong(many, "line 14");
    // cut anywhere, any byte changed: an answer, and no read or write where it should not be
    size_t l = strlen(config_default); static char m[CONFIG_MAX]; srand(7);
    for (size_t i = 0; i <= l; i++) parse(config_default, i);
    for (size_t i = 0; i < l; i++) for (int k = 0; k < 256; k++) { memcpy(m, config_default, l); m[i] = (char)k; parse(m, l); }
    static const char bits[] = "  \n\n--::#\"'x1[]{}\t"; for (int i = 0; i < 100000; i++) { size_t k = (size_t)rand() % 60; memcpy(m, D, strlen(D)); for (size_t j = 0; j < k; j++) m[strlen(D) + j] = bits[(size_t)rand() % (sizeof bits - 1)]; parse(m, strlen(D) + k); }
    printf("config: %d checks, %d wrong\n", all, bad);
    return bad > 0;
}
