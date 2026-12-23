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
    OK(c.system_info && c.motors && c.dmesg && c.mesh.on && c.mesh.port == 7443 && !strcmp(c.mesh.relay, "mesh.normacore.dev") && c.mesh.relay_port == 443 && !c.mesh.only && !c.s3.given && !c.cloud, "default: everything on, no S3");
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
    good(V "    formats: []\n    new-thing: {a: 1}\n  wifi-lamp:\n    enabled: true\n    lamps:\n      - ip: 192.0.2.1\n        x: 1\nmesh:\n  listen: 0.0.0.0:7443\n  relays:\n  - a.example:1\n  - \"c:2\"\n"); OK(!c.format_count && c.mesh.relays == 2 && !strcmp(c.mesh.relay, "a.example"), "none");
    good("inference:\n- queue-id: a\n  frame-skip: x\ndrivers:\n  hikmicro-thermal:\n    enabled: 5\n    frame-skip: z\n  usb-video:\n    enabled: true\n  system-info: false"); OK(c.video && !c.frame_skip, "others do not count");
    wrong("", "\"drivers\" is missing"); wrong("drivers:\n  usb-video:\n    enabled: true\n", "system-info"); wrong(D "  usb-video:\n    frame-skip: 1\n", "enabled\" is missing");
    wrong(V "    enabled: yes\n", "line 5: enabled: expected true"); wrong(V "    frame-skip: -1\n", "frame-skip"); wrong(V "    frame-skip:\n", "frame-skip"); wrong(V "    codec: h264\n", "vp8 or jpeg");
    wrong(V "    jpeg-quality: 3\n", "4 to 63"); wrong(V "    jpeg-quality: 64\n", "4 to 63"); wrong(V "\tcodec: jpeg\n", "tab"); wrong(V "    codec jpeg\n", "name: value"); wrong(V V, "twice"); wrong(V "    codec: \"jpeg\n", "quote");
    const char *f[] = {"", "640x480", "640x480@30fps", "640@30fps,jpeg", "0x480@30fps,jpeg", "640x480@30,jpeg", "640x480@0fps,jpeg", "640x480@nanfps,jpeg", "640x480@30fps,h264", "640x480@30fps,jpeg,x", "a@b@c,d", "-1x5@max,jpeg"};
    for (size_t i = 0; i < sizeof f / sizeof *f; i++) { char s[300]; snprintf(s, sizeof s, V "    formats:\n    - format: \"%s\"\n", f[i]); wrong(s, "format: expected"); }
    char many[600] = V "    formats:\n"; for (int i = 0; i < 9; i++) strcat(many, "    - format: max@max,jpeg\n");
    wrong(many, "line 14");
    // the switches: what is not there is off
    good(D); OK(c.system_info && !c.motors && !c.dmesg && !c.mesh.on && !c.s3.given && !c.cloud, "nothing else is on");
    good("drivers:\n  system-info: false\n  st3215:\n    current-threshold: 100\n    deadband: 20\n  dmesg:\n    enabled: false\n"); OK(!c.system_info && c.motors && !c.dmesg, "motors are on by their part alone");
    good(D "  st3215:\n    motor-current-thresholds:\n      8: 40\n    enabled: false\n  dmesg:\n    enabled: true\n"); OK(!c.motors && c.dmesg, "motors off, log on");
    good(D "  st3215:\n  dmesg: null\nmesh:\ncloud-offload: ~\n"); OK(!c.motors && !c.dmesg && !c.mesh.on && !c.s3.given, "empty parts are off");
    wrong(D "  st3215:\n    enabled: 1\n", "enabled: expected true"); wrong(D "  st3215:\n    deadband: x\n", "a number"); wrong(D "  dmesg:\n    enabled: on\n", "true or false"); wrong(D "  dmesg: true\n", "nothing behind it"); wrong(D "  dmesg:\n    enabled: true\n  dmesg:\n    enabled: true\n", "twice");
#define M D "mesh:\n  listen: 0.0.0.0:7000\n"
#define HEX "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeFF"
#define B64 "ABEiM0RVZneImaq7zN3u_wARIjNEVWZ3iJmqu8zd7v8AESIzRFVmd4iZqrvM3e7_"
    good(M); OK(c.mesh.on && c.mesh.port == 7000 && !c.mesh.relay[0] && !c.mesh.only, "mesh at home only");
    good(D "mesh:\n  relays: []\n  listen: \"0.0.0.0:0\"\n"); OK(c.mesh.on && c.mesh.port == 7443, "any port");
    good(M "  tcp-relays:\n    - a:1\n  self-relay: 0.0.0.0:9\n  allow-peers:\n  - " HEX "\n  - \"" B64 "\"\n");
    OK(c.mesh.only && c.mesh.allowed_count == 2 && c.mesh.allowed[0][1] == 0x11 && c.mesh.allowed[0][47] == 0xff && !memcmp(c.mesh.allowed[0], c.mesh.allowed[1], 48) && c.mesh.self_relay && c.mesh.tcp_relays == 1 && !c.mesh.relays, "two ids, the same one written in two ways");
    good(M "  allow-peers: []\n"); OK(c.mesh.only && !c.mesh.allowed_count, "nobody"); good(M "  allow-peers:\n  - \"*\"\n"); OK(!c.mesh.only, "everybody"); good(M "  allow-peers: null\n"); OK(!c.mesh.only, "null: everybody");
    wrong(D "mesh:\n  relays: []\n", "listen\" is missing"); wrong(D "mesh:\n  listen: 7443\n", "listen: expected"); wrong(M "  port: 1\n", "port: expected one of"); wrong(M "  allow-peers:\n  - abc\n", "mesh id"); wrong(M "  allow-peers:\n  - *\n", "quotes");
    wrong(M "  allow-peers:\n  - \"*\"\n  - " HEX "\n", "not both"); wrong(M "  allow-peers:\n  - " HEX "\n  - \"*\"\n", "not both"); wrong(M "  allow-peers: [\"*\"]\n", "a list"); wrong(M "  relays:\n  - https://a.b\n", "<host>:<port>"); wrong(M "  relays:\n  - a.b:0\n", "<host>:<port>"); wrong(M "  relays: a:1\n", "a list");
    { char z[97]; memset(z, '0', 96); z[96] = 0; char t[300]; snprintf(t, sizeof t, M "  allow-peers:\n  - %s\n", z); wrong(t, "mesh id"); }
    { static char t[3000] = M "  allow-peers:\n"; for (int i = 0; i < 17; i++) strcat(t, "  - " HEX "\n"); wrong(t, "at most 16"); }
#define S D "cloud-offload:\n  bucket: \"b-1\"\n  region: eu\n  access_key_id: AK\n  secret_access_key: \"s#1\"\n"
#define E "  endpoint: https://s3.example:9000/\n"
    good(S E "  exclude:\n  - \"*/st3215/rx\"\n  - '*video/*'\ncloud:\n  origin: x\n");
    OK(c.s3.on && !strcmp(c.s3.bucket, "b-1") && !strcmp(c.s3.secret, "s#1") && !strcmp(c.s3.access, "AK") && !strcmp(c.s3.region, "eu") && !strcmp(c.s3.endpoint, "https://s3.example:9000") && c.cloud, "S3");
    OK(config_excluded(c.s3.exclude, "/ab/st3215/rx") && !config_excluded(c.s3.exclude, "/ab/st3215/tx") && config_excluded(c.s3.exclude, "/ab/usbvideo/xiao-1") && !config_excluded(c.s3.exclude, "/ab/usbvideo/rx") && !config_excluded(c.s3.exclude, "/ab/new") && !config_excluded(0, "/ab/st3215/rx"), "the first pattern decides");
    good(D "cloud-offload:\n  bucket: \"\"\n  region: \"\"\n  access_key_id: \"\"\n  secret_access_key: \"\"\n"); OK(c.s3.given && !c.s3.on, "no bucket: off");
    wrong(S, "endpoint\" is missing"); wrong(D "cloud-offload:\n  bucket: a\n", "region\" is missing"); wrong(S "  endpoint: http://a\n", "https"); wrong(S "  endpoint: https://a/b\n", "folder"); wrong(S "  endpoint: https://u:p@a\n", "folder"); wrong(S "  endpoint: https:///\n", "folder"); wrong(S "  prefix: a\n", "prefix: expected one of"); wrong(S E "  exclude:\n  - \"*/rx\"\n", "patterns");
    { static char t[800]; snprintf(t, sizeof t, D "cloud-offload:\n  secret_access_key: TOPSECRET%0200d\n", 0); wrong(t, "shorter"); OK(!strstr(why, "TOPSECRET"), "no key in the message"); }
    // the same damage as below, for a file with all parts
    { static const char full[] = M "  relays:\n  - a:1\n  allow-peers:\n  - " B64 "\ncloud-offload:\n  bucket: b\n  region: r\n  access_key_id: a\n  secret_access_key: s\n" E "  exclude:\n  - \"*/main\"\n"; good(full); static char d[2000]; size_t q = sizeof full - 1;
      for (size_t i = 0; i <= q; i++) parse(full, i);
      for (size_t i = 0; i < q; i++) for (int k = 0; k < 256; k++) { memcpy(d, full, q); d[i] = (char)k; parse(d, q); } }
    // cut anywhere, any byte changed: an answer, and no read or write where it should not be
    size_t l = strlen(config_default); static char m[CONFIG_MAX]; srand(7);
    for (size_t i = 0; i <= l; i++) parse(config_default, i);
    for (size_t i = 0; i < l; i++) for (int k = 0; k < 256; k++) { memcpy(m, config_default, l); m[i] = (char)k; parse(m, l); }
    static const char bits[] = "  \n\n--::#\"'x1[]{}\t"; for (int i = 0; i < 100000; i++) { size_t k = (size_t)rand() % 60; memcpy(m, D, strlen(D)); for (size_t j = 0; j < k; j++) m[strlen(D) + j] = bits[(size_t)rand() % (sizeof bits - 1)]; parse(m, strlen(D) + k); }
    printf("config: %d checks, %d wrong\n", all, bad);
    return bad > 0;
}
