#include "web.h"
#include <errno.h>
#include <fcntl.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>
#include "cJSON.h"
#include "camera.h"
#include "links.h"
#include "config_file.h"
#include "card.h"
#include "esp_app_desc.h"
#include "esp_camera.h"
#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_ota_ops.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "mbedtls/base64.h"
#include "journal.h"
#include "s3.h"
#include "sysinfo.h"
#ifdef LAMP
#include "kinematics.h"
#include "lamp.h"
#include "light.h"
#endif

static const char *TAG = "web";
#define IO 4096
#define POOL (64 * 1024)
#define PHOTO (48 * 1024)
#define TEXT (66 * 1024)                 // a picture in base64 fits
static uint8_t io[IO] __attribute__((aligned(4)));       // the card and the flash want internal RAM
static uint8_t *pool, *photo;
static char *out;
static size_t poolAt;
static uint16_t stationPort;
static volatile bool updating;

// cJSON takes its memory from this pool, which is empty again at the next request. Only the task of this server uses cJSON.
static void *pool_get(size_t n)
{
    n = (n + 7) & ~(size_t)7;
    if (n > POOL - poolAt) return NULL;
    void *p = pool + poolAt;
    poolAt += n;
    return p;
}
static void pool_free(void *p) {}

static void headers(httpd_req_t *r, const char *type)
{
    httpd_resp_set_hdr(r, "Access-Control-Allow-Origin", "*");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    httpd_resp_set_type(r, type);
}
static esp_err_t send_json(httpd_req_t *r, const cJSON *o)
{
    if (!o || !cJSON_PrintPreallocated((cJSON *)o, out, TEXT, false)) return httpd_resp_send_500(r);
    headers(r, "application/json");
    return httpd_resp_send(r, out, HTTPD_RESP_USE_STRLEN);
}
static bool query(httpd_req_t *r, const char *key, int *v)
{
    char all[100], s[12];
    if (httpd_req_get_url_query_str(r, all, sizeof all) != ESP_OK || httpd_query_key_value(all, key, s, sizeof s) != ESP_OK) return false;
    *v = !strcmp(s, "true") ? 1 : atoi(s);
    return true;
}
static double tenth(double v) { return round(v * 10) / 10; }

const char *web_reset_reason(void)
{
    switch (esp_reset_reason()) {
    case ESP_RST_POWERON: return "power on";
    case ESP_RST_SW: return "software restart";
    case ESP_RST_PANIC: return "PANIC";
    case ESP_RST_INT_WDT: return "INTERRUPT WATCHDOG";
    case ESP_RST_TASK_WDT: return "TASK WATCHDOG";
    case ESP_RST_WDT: return "WATCHDOG";
    case ESP_RST_BROWNOUT: return "BROWNOUT";
    case ESP_RST_USB: return "usb";
    case ESP_RST_JTAG: return "jtag";
    default: return "unknown";
    }
}
bool web_updating(void) { return updating; }

static esp_err_t h_log(httpd_req_t *r)                   // the last lines of the log
{
    size_t n = journal_last(out, 6144);
    headers(r, "text/plain");
    return httpd_resp_send(r, out, (ssize_t)n);
}

const char web_page[] =
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Station</title>"
    "<style>body{font:16px sans-serif;max-width:640px;margin:2em auto;padding:0 1em}img{width:100%}button{margin:2px;padding:6px 10px}</style>"
    "<h1>Station</h1><p>The station runs, but the viewer's pages are not on the microSD card. Put them there with <code>tools/card.py</code>."
    "<p><img id=i><div id=b></div><pre id=s></pre><script>"
    "const u='http://'+location.hostname,q=s=>document.getElementById(s);q('i').onload=q('i').onerror=()=>setTimeout(p,1000);"
    "function p(){q('i').src=u+'/jpg?'+Date.now()}p();"
    "const post=(a,b)=>fetch(u+a,{method:'POST',body:JSON.stringify(b)}).then(l);"
    "async function l(){try{q('s').textContent=JSON.stringify(await(await fetch(u+'/api/status')).json(),null,1);"
    "const r=await fetch(u+'/api/lamp');if(!r.ok)return;const j=await r.json();q('b').replaceChildren();"
    "const k=(t,f)=>{const e=document.createElement('button');e.textContent=t;e.onclick=f;q('b').append(e)};"
    "k('motors '+(j.torque?'off':'on'),()=>post('/api/torque',{on:!j.torque}));k('stop',()=>post('/api/action',{name:''}));"
    "for(const a of j.actions)k(a,()=>post('/api/action',{name:a}));for(const m of j.led.modes)k('light '+m,()=>post('/api/led',{mode:m}))}catch(e){}}l();setInterval(l,5000)</script>";

// ---- everybody's

static esp_err_t h_root(httpd_req_t *r)
{
    char host[64] = "", to[90];
    httpd_req_get_hdr_value_str(r, "Host", host, sizeof host);
    host[strcspn(host, ":")] = 0;
    snprintf(to, sizeof to, "http://%s:%u/", host, stationPort);
    httpd_resp_set_status(r, "302 Found");
    httpd_resp_set_hdr(r, "Location", to);
    return httpd_resp_send(r, NULL, 0);
}

static void wifi_json(cJSON *o)
{
    cJSON *w = cJSON_AddObjectToObject(o, "wifi");
    wifi_ap_record_t ap = {0};
    esp_wifi_sta_get_ap_info(&ap);
    esp_netif_ip_info_t ip = {0};
    esp_netif_get_ip_info(esp_netif_get_handle_from_ifkey("WIFI_STA_DEF"), &ip);
    char s[16];
    snprintf(s, sizeof s, IPSTR, IP2STR(&ip.ip));
    cJSON_AddFalseToObject(w, "ap");
    cJSON_AddStringToObject(w, "ssid", (char *)ap.ssid);
    cJSON_AddStringToObject(w, "ip", s);
    cJSON_AddNumberToObject(w, "rssi", ap.rssi);
}
static void s3_numbers(cJSON *u, const struct s3_view *v)
{
    cJSON_AddNumberToObject(u, "sent", v->files);
    cJSON_AddNumberToObject(u, "sentKB", (double)(v->bytes / 1024));
    cJSON_AddNumberToObject(u, "alreadyThere", v->already);
    cJSON_AddNumberToObject(u, "waiting", (double)v->left);
    cJSON_AddNumberToObject(u, "errors", v->errors);
    cJSON_AddNumberToObject(u, "stackFree", v->stack);
    cJSON_AddStringToObject(u, "problem", v->problem);
}
static void cam_json(cJSON *o)
{
    struct camera_view v = camera_view();
    cJSON *c = cJSON_AddObjectToObject(o, "cam");
    cJSON_AddBoolToObject(c, "present", v.present);
    cJSON_AddBoolToObject(c, "ok", v.on);
    cJSON_AddBoolToObject(c, "on", v.on);
    cJSON_AddBoolToObject(c, "hot", v.hot);
    struct camera_info i = camera_info();
    cJSON_AddNumberToObject(c, "w", i.w);
    cJSON_AddNumberToObject(c, "h", i.h);
    cJSON_AddNumberToObject(c, "frameSkip", i.frame_skip);
    cJSON_AddNumberToObject(c, "fps", tenth(i.fps));
    cJSON_AddNumberToObject(c, "quality", i.quality);
    cJSON_AddNumberToObject(c, "waiting", i.waiting);
    cJSON_AddNumberToObject(c, "skipped", i.skipped);
    cJSON_AddNumberToObject(c, "failed", i.failed);
    cJSON_AddNumberToObject(c, "waitGet", i.wait_get);       // ms in calls of more than 90 ms: the sensor, the video queue, the state queue
    cJSON_AddNumberToObject(c, "waitStore", i.wait_store);
    cJSON_AddNumberToObject(c, "waitState", i.wait_state);
    cJSON_AddNumberToObject(c, "joined", i.joined);
    sensor_t *s = esp_camera_sensor_get();
    cJSON_AddNumberToObject(c, "sensor", s ? s->id.PID : 0);
    cJSON_AddBoolToObject(c, "hflip", v.hflip);
    cJSON_AddBoolToObject(c, "vflip", v.vflip);
    cJSON_AddNumberToObject(c, "ae", v.ae);
}
static esp_err_t h_status(httpd_req_t *r)
{
    poolAt = 0;
    cJSON *o = cJSON_CreateObject();
    cJSON_AddNumberToObject(o, "up", (double)(esp_timer_get_time() / 1000000));
    cJSON_AddNumberToObject(o, "heap", heap_caps_get_free_size(MALLOC_CAP_INTERNAL));
    cJSON_AddNumberToObject(o, "heapMaxDma", heap_caps_get_largest_free_block(MALLOC_CAP_DMA));
    cJSON_AddNumberToObject(o, "psram", heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
    cJSON_AddNumberToObject(o, "psramTotal", heap_caps_get_total_size(MALLOC_CAP_SPIRAM));
    cJSON_AddNumberToObject(o, "temp", tenth(sysinfo_temp()));
    wifi_json(o);
    cam_json(o);
    cJSON *c = cJSON_AddObjectToObject(o, "card");
    struct card_info ci = card_info();
    cJSON_AddBoolToObject(c, "ok", ci.ok);
    cJSON_AddNumberToObject(c, "freeMB", (double)(ci.available >> 20));
    cJSON_AddNumberToObject(c, "lost", (double)ci.lost);
    cJSON_AddNumberToObject(c, "singles", ci.singles);
    cJSON_AddNumberToObject(c, "singleMs", (double)(ci.single_us / 1000));
    cJSON_AddNumberToObject(c, "manyKB", (double)(ci.sectors / 2));
    cJSON_AddNumberToObject(c, "manyMs", (double)(ci.many_us / 1000));
    cJSON_AddNumberToObject(c, "slowestMs", ci.slowest_ms);
    static struct s3_view sv;
    s3_look(&sv);
#ifdef LAMP
    struct kin_info ki = kin_info();
    cJSON *ka = cJSON_AddObjectToObject(o, "arm");       // questions for the arm calculation
    cJSON_AddNumberToObject(ka, "answers", ki.answers);
    cJSON_AddNumberToObject(ka, "busy", ki.busy);
    cJSON_AddNumberToObject(ka, "lastMs", ki.last_ms);
    cJSON_AddNumberToObject(ka, "longestMs", ki.longest_ms);
    cJSON_AddNumberToObject(ka, "stackFree", ki.stack);
#endif
    cJSON *u = cJSON_AddObjectToObject(o, "s3");
    cJSON_AddBoolToObject(u, "on", sv.on);
    if (sv.on || sv.problem[0]) s3_numbers(u, &sv);
    struct links_info li = links_info();
    cJSON *ln = cJSON_AddObjectToObject(o, "links");
    cJSON_AddNumberToObject(ln, "open", li.open);
    cJSON_AddNumberToObject(ln, "leftOut", li.left_out);
    cJSON_AddStringToObject(o, "config", config_problem());           // "": station.yaml was fine at the start
    cJSON *b = cJSON_AddObjectToObject(o, "boot");
    cJSON_AddStringToObject(b, "reason", web_reset_reason());
    cJSON *a = cJSON_AddObjectToObject(o, "app");
    cJSON_AddStringToObject(a, "version", esp_app_get_description()->version);
    cJSON_AddStringToObject(a, "name", esp_app_get_description()->project_name);
    cJSON_AddStringToObject(a, "slot", esp_ota_get_running_partition()->label);
    esp_ota_img_states_t st = ESP_OTA_IMG_UNDEFINED;
    esp_ota_get_state_partition(esp_ota_get_running_partition(), &st);
    cJSON_AddBoolToObject(a, "confirmed", st != ESP_OTA_IMG_PENDING_VERIFY);
    cJSON_AddBoolToObject(a, "updating", updating);
    return send_json(r, o);
}

static esp_err_t h_jpg(httpd_req_t *r)
{
    size_t n = camera_photo(photo, PHOTO);
    if (!n) return httpd_resp_send_err(r, HTTPD_500_INTERNAL_SERVER_ERROR, "no picture: the camera is off");
    headers(r, "image/jpeg");
    return httpd_resp_send(r, (char *)photo, (ssize_t)n);
}

static void cam_set(const cJSON *d)
{
    struct camera_view v = camera_view();
    const cJSON *x;
    if (cJSON_IsBool(x = cJSON_GetObjectItem(d, "hflip"))) v.hflip = cJSON_IsTrue(x);
    if (cJSON_IsBool(x = cJSON_GetObjectItem(d, "vflip"))) v.vflip = cJSON_IsTrue(x);
    if (cJSON_IsNumber(x = cJSON_GetObjectItem(d, "ae"))) v.ae = x->valueint < -2 ? -2 : x->valueint > 2 ? 2 : x->valueint;
    if (cJSON_IsBool(x = cJSON_GetObjectItem(d, "on"))) v.on = cJSON_IsTrue(x); else v.on = v.wanted;
    camera_set(v.on, v.hflip, v.vflip, v.ae);
}
static esp_err_t h_cam(httpd_req_t *r)                   // ?on=1&hflip=0&vflip=0&ae=0
{
    poolAt = 0;
    cJSON *d = cJSON_CreateObject(), *o = cJSON_CreateObject();
    int v;
    if (query(r, "on", &v)) cJSON_AddBoolToObject(d, "on", v);
    if (query(r, "hflip", &v)) cJSON_AddBoolToObject(d, "hflip", v);
    if (query(r, "vflip", &v)) cJSON_AddBoolToObject(d, "vflip", v);
    if (query(r, "ae", &v)) cJSON_AddNumberToObject(d, "ae", v);
    cam_set(d);
    cam_json(o);
    return send_json(r, cJSON_GetObjectItem(o, "cam"));
}

// PUT /files/viewer/<path>: only there, never at the recordings or the key. The old file stays until the new one is complete.
static esp_err_t h_put(httpd_req_t *r)
{
    static char path[200], part[] = "/sd/viewer/upload.part";
    const char *name = r->uri + strlen("/files");
    size_t len = strlen(name);
    bool good = len < 160 && !strncmp(name, "/viewer/", 8) && !strstr(name, "..") && !strstr(name, "//") && name[len - 1] != '/';
    for (const char *c = name; *c; c++) if (!strchr("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-/", *c)) good = false;
    if (!good || r->content_len > 32 * 1024 * 1024) return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, "PUT /files/viewer/<path>, letters, digits and ._-/ only");
    if (!card_info().ok) return httpd_resp_send_err(r, HTTPD_500_INTERNAL_SERVER_ERROR, "no card");
    snprintf(path, sizeof path, "/sd%s", name);
    for (char *p = path + 4; (p = strchr(p, '/')); p++) {
        *p = 0;
        if (mkdir(path, 0777) != 0 && errno != EEXIST) { *p = '/'; return httpd_resp_send_err(r, HTTPD_500_INTERNAL_SERVER_ERROR, "no folder"); }
        *p = '/';
    }
    int f = open(part, O_CREAT | O_TRUNC | O_WRONLY, 0666);
    bool ok = f >= 0;
    size_t got = 0;
    while (ok && got < r->content_len) {
        size_t have = 0, want = r->content_len - got < IO ? r->content_len - got : IO;           // whole sectors are quicker
        while (ok && have < want) {
            int n = httpd_req_recv(r, (char *)io + have, want - have);
            if (n <= 0) ok = false; else have += (size_t)n;
        }
        ok = ok && write(f, io, have) == (ssize_t)have;
        got += have;
    }
    if (f >= 0) ok = close(f) == 0 && ok;
    if (ok) { unlink(path); ok = rename(part, path) == 0; }
    if (!ok) { unlink(part); return httpd_resp_send_err(r, HTTPD_500_INTERNAL_SERVER_ERROR, "not written"); }
    headers(r, "application/json");
    return httpd_resp_sendstr(r, "{\"ok\":true}");
}

// PUT /station.yaml: the new settings, for the next start. A file with a mistake is refused, the old one stays. It is never given out: it may hold keys.
_Static_assert(CONFIG_MAX <= IO, "the file has to fit into io");
static esp_err_t h_config(httpd_req_t *r)
{
    char why[120] = "not written";
    if (!r->content_len || r->content_len > CONFIG_MAX) return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, "1 to 4096 bytes");
    for (size_t have = 0; have < r->content_len;) {
        int n = httpd_req_recv(r, (char *)io + have, r->content_len - have);
        if (n <= 0) return ESP_FAIL;
        have += (size_t)n;
    }
    if (!config_save((const char *)io, r->content_len, why, sizeof why)) return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, why);
    headers(r, "application/json");
    return httpd_resp_sendstr(r, "{\"ok\":true,\"used\":\"after the next start\"}");
}

// POST /update: the new firmware as the body. It has to come up with Wi-Fi once, or the old one runs again after the next reset.
static void restart(void *a) { esp_restart(); }
static void restart_soon(void)                           // when the answer has gone out
{
    const esp_timer_create_args_t a = {.callback = restart, .name = "restart"};
    esp_timer_handle_t t;
    if (esp_timer_create(&a, &t) != ESP_OK || esp_timer_start_once(t, 1500000) != ESP_OK) esp_restart();
}
// POST /restart: reads station.yaml again. No motor is moved or let go.
static esp_err_t h_restart(httpd_req_t *r)
{
    esp_ota_img_states_t st = ESP_OTA_IMG_UNDEFINED;
    esp_ota_get_state_partition(esp_ota_get_running_partition(), &st);
    if (st == ESP_OTA_IMG_PENDING_VERIFY) return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, "this firmware is new and not confirmed yet: wait a minute");
#ifdef LAMP
    lamp_play("");
#endif
    ESP_LOGI(TAG, "restart, as asked");
    headers(r, "application/json");
    httpd_resp_sendstr(r, "{\"ok\":true}");
    restart_soon();
    return ESP_OK;
}
static esp_err_t h_update(httpd_req_t *r)
{
    const esp_partition_t *to = esp_ota_get_next_update_partition(NULL);
    size_t len = r->content_len, got = 0;
    if (!to || len < 256 * 1024 || len > to->size) return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, "body is not an app image of a sensible size");
    updating = true;
#ifdef LAMP
    lamp_play("");
    const struct light old = light_get();
    struct light l = old;
    l.mode = L_UPDATE;
    l.progress = 0;
    light_set(&l);
#endif
    ESP_LOGI(TAG, "writing %u bytes to %s", (unsigned)len, to->label);
    esp_ota_handle_t h;
    const char *why = esp_ota_begin(to, OTA_WITH_SEQUENTIAL_WRITES, &h) == ESP_OK ? NULL : "the flash cannot be written";
    bool begun = !why;
    for (int quiet = 0; !why && got < len;) {
        int n = httpd_req_recv(r, (char *)io, len - got < IO ? len - got : IO);
        if (n == HTTPD_SOCK_ERR_TIMEOUT && ++quiet < 6) continue;
        if (n <= 0) { why = "upload stopped early"; break; }
        quiet = 0;
        if (esp_ota_write(h, io, (size_t)n) != ESP_OK) why = "not an app for this chip, or the flash cannot be written";
        got += (size_t)n;
#ifdef LAMP
        l.progress = (float)got / (float)len;
        light_set(&l);
#endif
    }
    if (why && begun) esp_ota_abort(h);
    if (!why && esp_ota_end(h) != ESP_OK) why = "image not valid";
    if (!why && esp_ota_set_boot_partition(to) != ESP_OK) why = "could not set the boot slot";
    if (why) {
        ESP_LOGE(TAG, "%s", why);
        updating = false;
#ifdef LAMP
        light_set(&old);
        light_flash((struct rgb){255, 0, 0}, 2);
#endif
        return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, why);
    }
    esp_app_desc_t d = {0};
    esp_ota_get_partition_description(to, &d);
    snprintf(out, 300, "{\"ok\":true,\"bytes\":%u,\"slot\":\"%s\",\"version\":\"%s\",\"reboot\":true}", (unsigned)got, to->label, d.version);
    headers(r, "application/json");
    httpd_resp_sendstr(r, out);
#ifdef LAMP
    light_flash((struct rgb){0, 255, 40}, 2);
#endif
    restart_soon();
    return ESP_OK;
}

static cJSON *body(httpd_req_t *r)                       // NULL: none, too long or not JSON
{
    poolAt = 0;
    if (r->content_len == 0 || r->content_len > 8192) return NULL;
    for (size_t got = 0; got < r->content_len;) {
        int n = httpd_req_recv(r, out + got, r->content_len - got);
        if (n <= 0) return NULL;
        got += (size_t)n;
    }
    return cJSON_ParseWithLength(out, r->content_len);
}
// ---- the bucket for the recordings
static const char s3_page[] =
    "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>S3 upload</title>"
    "<style>body{font:16px sans-serif;max-width:560px;margin:2em auto;padding:0 1em}input{width:100%;padding:6px;margin:2px 0 12px;box-sizing:border-box}button{padding:8px 14px;margin:0 6px 6px 0}</style>"
    "<h1>S3 upload</h1><p>Copies the finished recordings to a bucket: motors, commands, states and system data. The video is not sent.</p>"
    "<p><b>The files are encrypted. Keep a copy of <code>/normfs/.crypto_seed</code> from the card in a safe place: without it nobody can read them, also you.</b></p>"
    "<form id=f><label>Endpoint<input name=endpoint placeholder='https://s3.eu-central-1.amazonaws.com' required></label><label>Region<input name=region placeholder='eu-central-1' required></label>"
    "<label>Bucket<input name=bucket required></label><label>Folder in the bucket (may be empty)<input name=prefix></label>"
    "<label>Access key<input name=key autocomplete=off required></label><label>Secret key<input name=secret type=password autocomplete=new-password></label>"
    "<button>Save and switch on</button><button type=button id=o>Switch off</button><button type=button id=d>Forget the keys</button></form><pre id=s></pre><script>"
    "const q=s=>document.getElementById(s),f=q('f');let first=1;"
    "async function l(){const j=await(await fetch('/api/s3')).json();if(first){for(const k of['endpoint','region','bucket','prefix','key'])f[k].value=j[k]||'';"
    "f.secret.placeholder=j.hasSecret?'saved, leave empty to keep it':'';first=0}"
    "q('s').textContent=j.on?`On. ${j.sent} files sent (${j.sentKB} kB), ${j.waiting} waiting, ${j.errors} errors\\n${j.problem||''}`:'Off '+(j.problem||'');if(j.file)q('s').textContent+='\\nThe settings are in station.yaml on the card.'}"
    "async function p(b){const r=await fetch('/api/s3',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}),j=await r.json();f.secret.value='';if(j.error){q('s').textContent='Not saved: '+j.error;return}first=1;l()}"
    "f.onsubmit=e=>{e.preventDefault();p({...Object.fromEntries(new FormData(f)),on:true})};q('o').onclick=()=>p({...Object.fromEntries(new FormData(f)),on:false});"
    "q('d').onclick=()=>p({forget:true});l();setInterval(()=>first||l(),5000)</script>";
static esp_err_t h_s3_page(httpd_req_t *r) { httpd_resp_set_type(r, "text/html"); httpd_resp_set_hdr(r, "X-Frame-Options", "DENY"); return httpd_resp_send(r, s3_page, sizeof s3_page - 1); }

static esp_err_t send_own(httpd_req_t *r, const cJSON *o)                // for this board's own pages only, not for every page in the browser
{
    if (!cJSON_PrintPreallocated((cJSON *)o, out, TEXT, false)) return httpd_resp_send_500(r);
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_send(r, out, HTTPD_RESP_USE_STRLEN);
}
static esp_err_t h_s3(httpd_req_t *r)
{
    static struct s3_view v;
    poolAt = 0;
    s3_look(&v);
    cJSON *o = cJSON_CreateObject();
    cJSON_AddBoolToObject(o, "on", v.on);
    cJSON_AddBoolToObject(o, "file", v.file);
    cJSON_AddStringToObject(o, "endpoint", v.cfg.endpoint);
    cJSON_AddStringToObject(o, "region", v.cfg.region);
    cJSON_AddStringToObject(o, "bucket", v.cfg.bucket);
    cJSON_AddStringToObject(o, "prefix", v.cfg.prefix);
    cJSON_AddStringToObject(o, "key", v.cfg.access);
    cJSON_AddBoolToObject(o, "hasSecret", v.cfg.access[0] != 0);
    s3_numbers(o, &v);
    return send_own(r, o);
}
static bool field(const cJSON *d, const char *name, char *to, size_t cap)
{
    const cJSON *v = cJSON_GetObjectItem(d, name);
    const char *s = cJSON_IsString(v) ? v->valuestring : "";
    while (*s == ' ') s++;
    size_t n = strlen(s);
    while (n > 0 && s[n - 1] == ' ') n--;
    if (n >= cap) return false;
    memcpy(to, s, n);
    to[n] = 0;
    return true;
}
static esp_err_t h_s3_set(httpd_req_t *r)
{
    // Another web page in the same browser must not send the recordings elsewhere.
    char type[40] = "", origin[80] = "", host[64] = "";
    httpd_req_get_hdr_value_str(r, "Content-Type", type, sizeof type);
    httpd_req_get_hdr_value_str(r, "Host", host, sizeof host);
    bool has = httpd_req_get_hdr_value_len(r, "Origin") > 0;
    if (has) httpd_req_get_hdr_value_str(r, "Origin", origin, sizeof origin);
    if (strncmp(type, "application/json", 16) != 0 || (has && (strncmp(origin, "http://", 7) != 0 || strcmp(origin + 7, host) != 0))) return httpd_resp_send_err(r, HTTPD_403_FORBIDDEN, "only from this board's own page");
    static struct nl_s3_config c;
    cJSON *d = body(r);
    const char *wrong = !d ? "not JSON" : !field(d, "endpoint", c.endpoint, sizeof c.endpoint) || !field(d, "region", c.region, sizeof c.region) || !field(d, "bucket", c.bucket, sizeof c.bucket) ||
                        !field(d, "prefix", c.prefix, sizeof c.prefix - 1) || !field(d, "key", c.access, sizeof c.access) || !field(d, "secret", c.secret, sizeof c.secret) ? "one of the fields is too long" : NULL;
    size_t n = strlen(c.endpoint);
    if (!wrong && n > 0 && c.endpoint[n - 1] == '/') c.endpoint[n - 1] = 0;
    if (!wrong) wrong = s3_set(&c, cJSON_IsTrue(cJSON_GetObjectItem(d, "on")), cJSON_IsTrue(cJSON_GetObjectItem(d, "forget")));
    memset(&c, 0, sizeof c);                             // no copy of the secret stays in the buffers
    memset(out, 0, r->content_len < TEXT ? r->content_len : TEXT);
    memset(pool, 0, poolAt);
    if (!wrong) return h_s3(r);
    poolAt = 0;
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "error", wrong);
    httpd_resp_set_status(r, "400 Bad Request");
    return send_own(r, o);
}

#ifdef LAMP
// ---- the lamp's REST interface: names and numbers as in hardware/lamp/firmware/esp32-s3, web.cpp

static void add_colour(cJSON *o, const char *name, struct rgb c)
{
    char s[8];
    snprintf(s, sizeof s, "#%02x%02x%02x", (int)c.r, (int)c.g, (int)c.b);
    cJSON_AddStringToObject(o, name, s);
}
static cJSON *lamp_json(void)
{
    static struct lamp_view v;
    static const char *const results[] = {"none", "running", "held", "moved", "cancelled"};
    lamp_look(&v);
    cJSON *o = cJSON_CreateObject();
    cJSON_AddBoolToObject(o, "torque", v.torque);
    cJSON_AddNumberToObject(o, "speed", v.speed);
    cJSON_AddNumberToObject(o, "acc", v.acc);
    cJSON_AddStringToObject(o, "action", v.action);
    cJSON_AddBoolToObject(o, "floorBlocked", v.floor_blocked);
    cJSON *a = cJSON_AddArrayToObject(o, "joints");
    for (int j = 0; j < LM_JOINTS; j++) {
        const struct lm_reading *r = &v.now[j];
        cJSON *x = cJSON_CreateObject();
        cJSON_AddItemToArray(a, x);
        cJSON_AddStringToObject(x, "name", lm_joint[j].name);
        cJSON_AddNumberToObject(x, "id", lm_joint[j].id);
        cJSON_AddBoolToObject(x, "ok", r->ok);
        cJSON_AddNumberToObject(x, "target", tenth(v.target[j]));
        cJSON_AddNumberToObject(x, "deg", r->ok ? tenth(lm_deg(j, r->ticks)) : 0);
        cJSON_AddNumberToObject(x, "ticks", r->ticks);
        cJSON_AddNumberToObject(x, "load", r->load);
        cJSON_AddNumberToObject(x, "temp", r->temp);
        cJSON_AddNumberToObject(x, "v", r->volt10 / 10.0);
        cJSON_AddNumberToObject(x, "mA", (int)(r->current * 6.5f));
        cJSON_AddNumberToObject(x, "min", lm_joint[j].lo);
        cJSON_AddNumberToObject(x, "max", lm_joint[j].hi);
    }
    cJSON *h = cJSON_AddObjectToObject(o, "hold");
    cJSON_AddStringToObject(h, "result", results[v.hold.result]);
    if (v.hold.result == LM_MOVED) cJSON_AddStringToObject(h, "joint", lm_joint[v.hold.joint].name);
    cJSON_AddNumberToObject(h, "ms", v.hold.ms);
    cJSON_AddNumberToObject(h, "maxDeg", tenth(v.hold.max_deg));
    cJSON *d = cJSON_AddObjectToObject(h, "drift");
    for (int j = 0; j < LM_JOINTS; j++) cJSON_AddNumberToObject(d, lm_joint[j].name, tenth(v.hold.drift[j]));

    struct light p = light_get();
    cJSON *l = cJSON_AddObjectToObject(o, "led");
    cJSON_AddBoolToObject(l, "ok", light_ok());
    cJSON_AddStringToObject(l, "mode", light_mode_name(p.mode));
    add_colour(l, "color", p.c1);
    add_colour(l, "color2", p.c2);
    cJSON_AddNumberToObject(l, "bri", p.bri);
    cJSON_AddNumberToObject(l, "spd", p.spd);
    cJSON_AddNumberToObject(l, "w", p.w);
    cJSON_AddNumberToObject(l, "aim", (int)p.aim);
    cJSON_AddNumberToObject(l, "eye", p.eye);
    cJSON_AddNumberToObject(l, "ct", p.ct);
    cJSON_AddNumberToObject(l, "n", LED_COUNT);
    char s[LED_COUNT * 6 + 1] = "";
    time_t now = time(NULL);
    struct tm t;
    localtime_r(&now, &t);
    if (now > 1600000000) strftime(s, sizeof s, "%H:%M:%S", &t);
    cJSON_AddStringToObject(l, "clock", s);
    uint8_t px[LED_COUNT * 3];
    light_pixels(px);
    for (int i = 0; i < LED_COUNT * 3; i++) sprintf(s + i * 2, "%02x", px[i]);
    cJSON_AddStringToObject(l, "leds", s);
    a = cJSON_AddArrayToObject(l, "modes");
    for (int i = 0; i < L_MODES; i++) cJSON_AddItemToArray(a, cJSON_CreateString(light_mode_name(i)));
    d = cJSON_AddObjectToObject(l, "idle");
    cJSON_AddStringToObject(d, "set", light_idle());
    cJSON_AddStringToObject(d, "now", light_idle_now());
    a = cJSON_AddArrayToObject(d, "choices");
    for (int i = 0; i < light_idles(); i++) cJSON_AddItemToArray(a, cJSON_CreateString(light_idle_name(i)));

    a = cJSON_AddArrayToObject(o, "actions");
    for (int i = 0; i < lm_actions(); i++) cJSON_AddItemToArray(a, cJSON_CreateString(lm_action_name(i)));
    a = cJSON_AddArrayToObject(o, "safePoses");
    for (int i = 0; i < lm_actions(); i++) if (lm_action_safe(i)) {
        cJSON *x = cJSON_CreateObject();
        cJSON_AddItemToArray(a, x);
        cJSON_AddStringToObject(x, "name", lm_action_name(i));
        cJSON_AddItemToObject(x, "q", cJSON_CreateFloatArray(lm_action_pose(i), LM_JOINTS));
    }
    cJSON_AddBoolToObject(o, "inSafePose", v.safe);
    d = cJSON_AddObjectToObject(o, "search");            // this firmware has no fruit search; programs may still look here
    cJSON_AddFalseToObject(d, "on");
    cJSON_AddStringToObject(d, "state", "off");
    return o;
}

static int limit(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }
static float limitf(double v, float lo, float hi) { return v >= lo && v <= hi ? (float)v : v > hi ? hi : lo; }
static bool colour(const cJSON *v, struct rgb *c)
{
    if (!cJSON_IsString(v) || v->valuestring[0] != '#' || strlen(v->valuestring) != 7) return false;
    char *end;
    long x = strtol(v->valuestring + 1, &end, 16);
    if (*end || x < 0) return false;
    *c = (struct rgb){(float)(x >> 16 & 255), (float)(x >> 8 & 255), (float)(x & 255)};
    return true;
}
static void apply_light(const cJSON *d)                  // what is missing or of a wrong type stays
{
    struct light l = light_get();
    const cJSON *v = cJSON_GetObjectItem(d, "mode");
    int mode = cJSON_IsString(v) ? light_mode_of(v->valuestring) : -1;
    if (mode >= 0) l.mode = (enum light_mode)mode;
    colour(cJSON_GetObjectItem(d, "color"), &l.c1);
    colour(cJSON_GetObjectItem(d, "color2"), &l.c2);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "bri"))) l.bri = (uint8_t)limit(v->valueint, 0, 255);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "spd"))) l.spd = (uint8_t)limit(v->valueint, 1, 100);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "w"))) l.w = (uint8_t)limit(v->valueint, 1, 24);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "aim"))) l.aim = limitf(v->valuedouble, 0, 360);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "eye"))) l.eye = limitf(v->valuedouble, 0, 1);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "ct"))) l.ct = (uint16_t)limit(v->valueint, 1500, 12000);
    if (cJSON_IsNumber(v = cJSON_GetObjectItem(d, "progress"))) l.progress = limitf(v->valuedouble, 0, 1);
    light_set(&l);
}
static bool apply_pose(const cJSON *d, bool *any)        // false: refused
{
    float q[LM_JOINTS] = {0};
    bool has[LM_JOINTS];
    const cJSON *v, *sp = cJSON_GetObjectItem(d, "speed"), *ac = cJSON_GetObjectItem(d, "acc");
    *any = cJSON_IsNumber(sp) || cJSON_IsNumber(ac);
    for (int j = 0; j < LM_JOINTS; j++) {
        has[j] = cJSON_IsNumber(v = cJSON_GetObjectItem(d, lm_joint[j].name));
        if (has[j]) { q[j] = (float)v->valuedouble; *any = true; }
    }
    return lamp_pose(q, has, cJSON_IsNumber(sp) ? limit(sp->valueint, 0, 9999) : -1, cJSON_IsNumber(ac) ? limit(ac->valueint, 0, 255) : -1);
}
static bool hold_and_wait(double sec, double deg, char *why, size_t cap)
{
    if (!lamp_hold(limitf(deg, 0.3f, LM_HOLD_MAX_DEG), (uint32_t)(limitf(sec, 0.5f, 15) * 1000), why, cap)) return false;
    static struct lamp_view v;
    for (int i = 0; i < 330; i++) { vTaskDelay(pdMS_TO_TICKS(50)); lamp_look(&v); if (v.hold.result != LM_RUNNING) break; }
    return true;
}

static esp_err_t bad(httpd_req_t *r) { return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, "bad json"); }
static esp_err_t h_lamp(httpd_req_t *r) { poolAt = 0; return send_json(r, lamp_json()); }
static esp_err_t h_led(httpd_req_t *r) { cJSON *d = body(r); if (!d) return bad(r); apply_light(d); return send_json(r, lamp_json()); }
static esp_err_t h_pose(httpd_req_t *r) { cJSON *d = body(r); bool any; if (!d) return bad(r); apply_pose(d, &any); return send_json(r, lamp_json()); }
static esp_err_t h_action(httpd_req_t *r)                // {"name":"wake"}, "" stops
{
    cJSON *d = body(r), *n = cJSON_GetObjectItem(d, "name");
    if (!d) return bad(r);
    if (!lamp_play(cJSON_IsString(n) ? n->valuestring : "")) return httpd_resp_send_err(r, HTTPD_404_NOT_FOUND, "no such action");
    return send_json(r, lamp_json());
}
static esp_err_t h_torque(httpd_req_t *r)
{
    cJSON *d = body(r), *v = cJSON_GetObjectItem(d, "on");
    if (!d) return bad(r);
    if (cJSON_IsBool(v)) lamp_torque(cJSON_IsTrue(v));
    return send_json(r, lamp_json());
}
static esp_err_t h_idle(httpd_req_t *r)
{
    cJSON *d = body(r), *v = cJSON_GetObjectItem(d, "mode");
    if (!d || (cJSON_IsString(v) && !light_idle_set(v->valuestring, true))) return bad(r);
    return send_json(r, lamp_json());
}
static esp_err_t h_hold(httpd_req_t *r)                  // {"s":5,"maxDeg":2}: answers when the test is over
{
    cJSON *d = body(r), *s = cJSON_GetObjectItem(d, "s"), *m = cJSON_GetObjectItem(d, "maxDeg");
    char why[200] = "hold test refused: ";
    if (!d) return bad(r);
    if (!hold_and_wait(cJSON_IsNumber(s) ? s->valuedouble : 5, cJSON_IsNumber(m) ? m->valuedouble : 2, why + 19, sizeof why - 19)) return httpd_resp_send_err(r, HTTPD_400_BAD_REQUEST, why);
    return send_json(r, lamp_json());
}

// ---- MCP: one JSON-RPC message per POST, the answer is plain JSON. No sessions.

static cJSON *add_tool(cJSON *tools, const char *name, const char *text)
{
    cJSON *t = cJSON_CreateObject();
    cJSON_AddItemToArray(tools, t);
    cJSON_AddStringToObject(t, "name", name);
    cJSON_AddStringToObject(t, "description", text);
    cJSON *s = cJSON_AddObjectToObject(t, "inputSchema");
    cJSON_AddStringToObject(s, "type", "object");
    cJSON_AddObjectToObject(s, "properties");
    return s;
}
static cJSON *add_prop(cJSON *s, const char *name, const char *type, const char *text)
{
    cJSON *p = cJSON_AddObjectToObject(cJSON_GetObjectItem(s, "properties"), name);
    cJSON_AddStringToObject(p, "type", type);
    cJSON_AddStringToObject(p, "description", text);
    return p;
}
static void add_number(cJSON *s, const char *name, const char *type, const char *text, double lo, double hi)
{
    cJSON *p = add_prop(s, name, type, text);
    cJSON_AddNumberToObject(p, "minimum", lo);
    cJSON_AddNumberToObject(p, "maximum", hi);
}
static void required(cJSON *s, const char *name) { cJSON_AddItemToArray(cJSON_AddArrayToObject(s, "required"), cJSON_CreateString(name)); }

static void list_tools(cJSON *result)
{
    cJSON *tools = cJSON_AddArrayToObject(result, "tools"), *s, *e;
    add_tool(tools, "lamp_status", "Read the lamp: joint angles (deg, target and measured), load, temperature, voltage, torque on/off, the running gesture, the light, "
                                   "the camera, Wi-Fi, firmware version.");
    s = add_tool(tools, "lamp_pose",
        "Move the lamp to a pose. Angles in degrees, URDF convention: yaw 0 = straight ahead (+ = left), shoulder 90 = arm vertical "
        "(smaller = leaning forward over the desk, larger = folded back), elbow 0 = straight (- = folded back), wrist + = head tilted down "
        "towards the desk, roll 0 = head level. Joints left out keep their angle. The move is refused if the shade rim would come below "
        "15 mm from the desk. Pointing up = all 0 and shoulder 90. Default pose (desk) = shoulder 110, elbow -40, wrist -30; folded rest pose = 133, -78, -15.");
    static const char *const joints[] = {"base turn, + = left", "arm pitch, 90 = vertical, 35 = far forward, 133 = folded back (rest)", "forearm, - = folded back",
                                         "head pitch, + = down towards the desk", "head roll"};
    for (int j = 0; j < LM_JOINTS; j++) add_number(s, lm_joint[j].name, "number", joints[j], lm_joint[j].lo, lm_joint[j].hi);
    add_number(s, "speed", "integer", "servo speed in ticks/s (4096 ticks = 360 deg), default 900, kept for the next moves", 50, 3400);
    add_number(s, "acc", "integer", "ramp, x100 ticks/s^2, default 40, kept for the next moves", 1, 254);
    s = add_tool(tools, "lamp_action",
        "Play a gesture with its own light: up (point up, warm light), lookdown (light on the desk), reach (reading light), wake, scan, spin, "
        "bounce, no (head shake, red), yes (nod, green), peek, warning (rears up, shakes, amber flashes: for attention), resolved (the all-clear: "
        "sigh, green nod), stop (end the running gesture). Every gesture ends in the default pose desk. "
        "Safe poses, measured to stand by themselves with the motors off (they keep the light as it is and stay): desk (the default: work light, "
        "head over the base at 404 mm, 50 deg down, spot 400 mm out), rest (folded back on itself), close (70 deg down, spot 245 mm), far (40 deg down, "
        "spot 560 mm), down (straight down at the base), ahead (looking level ahead), ceiling (85 deg up). lamp_torque off in one of them "
        "switches the motors off where the arm is. Gestures take 1 to 10 s and return at once; lamp_status shows action \"\" when they are done.");
    e = cJSON_AddArrayToObject(add_prop(s, "name", "string", "the gesture"), "enum");
    for (int i = 0; i < lm_actions(); i++) cJSON_AddItemToArray(e, cJSON_CreateString(lm_action_name(i)));
    cJSON_AddItemToArray(e, cJSON_CreateString("stop"));
    required(s, "name");
    s = add_tool(tools, "lamp_light",
        "Set the light ring in the shade. Modes: off, solid, breathe, rainbow, comet, chase, scanner, sparkle, fire, follow (a sector aimed at "
        "`aim` deg on a clock face, 180 = down on the desk), reactive (follows the motion), clock (a clock face with hands), eye (an eye with "
        "lids, `eye` 0 shut .. 1 open), aurora, stars, mood (the idle looks). Fields left out keep their value. Warm work light: mode solid, "
        "color #ffb15c. `idle` sets the look at power-on (kept in flash; random = one of them at each boot).");
    e = cJSON_AddArrayToObject(add_prop(s, "mode", "string", "light effect"), "enum");
    for (int i = 0; i < L_MODES; i++) if (i != L_SEARCH && i != L_NOTHING && i != L_PARTS && i != L_UPDATE) cJSON_AddItemToArray(e, cJSON_CreateString(light_mode_name(i)));
    add_prop(s, "color", "string", "main colour, #rrggbb");
    add_prop(s, "color2", "string", "second colour, #rrggbb (chase, comet background)");
    add_number(s, "bri", "integer", "brightness 0..255", 0, 255);
    add_number(s, "spd", "integer", "effect speed 1..100", 1, 100);
    add_number(s, "w", "integer", "width in LEDs for comet, chase, scanner, follow (1..24)", 1, 24);
    add_number(s, "aim", "number", "follow mode: clock angle of the lit sector, 0 = top, 90 = right, 180 = bottom (desk)", 0, 360);
    add_number(s, "eye", "number", "eye mode: how far the lids are open, 0..1", 0, 1);
    add_number(s, "ct", "integer", "white balance in Kelvin, 6500 = none, lower = warmer (kept in flash)", 1500, 12000);
    e = cJSON_AddArrayToObject(add_prop(s, "idle", "string", "the look at power-on, kept in flash"), "enum");
    for (int i = 0; i < light_idles(); i++) cJSON_AddItemToArray(e, cJSON_CreateString(light_idle_name(i)));
    s = add_tool(tools, "lamp_torque",
        "Switch the motors on (hold the pose the arm is in; needed before any pose or gesture moves) or off (in one of the safe poses of "
        "lamp_action the motors go off where the arm is; anywhere else the arm goes to the default pose desk first, then goes limp and can be "
        "posed by hand). lamp_status inSafePose says which it will be. Kept in flash.");
    add_prop(s, "on", "boolean", "true = hold, false = rest and release");
    required(s, "on");
    s = add_tool(tools, "lamp_hold_test",
        "Does the pose the arm is in stand by itself without power? The motors switch off where the arm is, every joint is watched at 50 Hz, "
        "and they switch back on (holding where the arm is then) as soon as one joint drifts more than maxDeg or when the seconds are up. "
        "The answer comes when the test is over: hold.result \"held\" = a safe pose; \"moved\" = hold.joint gave way (hold.drift per joint, deg). "
        "Refused with the motors off, during a gesture, with the shade closer than 40 mm to the desk, or when the shoulder works at a load above 50.");
    add_number(s, "seconds", "number", "how long the motors stay off, default 5", 0.5, 15);
    add_number(s, "maxDeg", "number", "drift that ends the test and brings the motors back, default 2, at most 4", 0.3, 4);
    if (!camera_view().present) return;
    s = add_tool(tools, "lamp_camera", "Camera settings (the camera looks out of the shade along the head axis, 640x480; the station records it): on/off, mirror, flip, exposure. "
                                       "Switching it off keeps the head cooler.");
    add_prop(s, "on", "boolean", "camera on or off");
    add_prop(s, "hflip", "boolean", "mirror");
    add_prop(s, "vflip", "boolean", "upside down");
    add_number(s, "ae", "integer", "exposure target, -2 dark .. 2 bright", -2, 2);
    add_tool(tools, "lamp_photo", "Take one picture with the lamp's camera (JPEG 640x480). The camera must be on (lamp_camera). "
                                  "A bright ring washes the picture out: set lamp_light bri 50 or less (or mode off) first.");
}

static void text_result(cJSON *result, const char *text, bool error)
{
    cJSON *c = cJSON_CreateObject();
    cJSON_AddItemToArray(cJSON_AddArrayToObject(result, "content"), c);
    cJSON_AddStringToObject(c, "type", "text");
    cJSON_AddStringToObject(c, "text", text);
    if (error) cJSON_AddTrueToObject(result, "isError");
}
static void status_result(cJSON *result, const char *note, bool error)
{
    cJSON *o = lamp_json();
    cJSON_AddStringToObject(o, "version", esp_app_get_description()->version);
    wifi_json(o);
    cam_json(o);
    if (*note) cJSON_AddStringToObject(o, "note", note);
    if (!cJSON_PrintPreallocated(o, out, TEXT, false)) strcpy(out, "{\"error\":\"no memory\"}");
    text_result(result, out, error);
}

static bool call_tool(const char *name, const cJSON *args, cJSON *result)                // false: no such tool
{
    static struct lamp_view v;
    const cJSON *a = cJSON_GetObjectItem(args, "on"), *n = cJSON_GetObjectItem(args, "name");
    lamp_look(&v);
    if (!strcmp(name, "lamp_status")) status_result(result, "", false);
    else if (!strcmp(name, "lamp_pose")) {
        bool any, ok = apply_pose(args, &any);
        if (!any) text_result(result, "{\"error\":\"no joint given\"}", true);
        else if (!ok) status_result(result, "pose refused: the shade rim would come below 15 mm from the desk; nothing moved", true);
        else status_result(result, v.torque ? "" : "motors are off: nothing moves. lamp_torque on holds the arm where it is (the target is dropped), so send the pose again after it", false);
    } else if (!strcmp(name, "lamp_action")) {
        const char *w = cJSON_IsString(n) ? n->valuestring : "?";
        bool stop = !strcmp(w, "stop");
        if (!*w || !lamp_play(stop ? "" : w)) text_result(result, "{\"error\":\"unknown gesture\"}", true);
        else status_result(result, stop ? "gesture stopped" : v.torque ? "gesture started" : "gesture started, but the motors are off: only the light plays until lamp_torque on", false);
    } else if (!strcmp(name, "lamp_light")) {
        const cJSON *i = cJSON_GetObjectItem(args, "idle");
        apply_light(args);
        bool ok = !cJSON_IsString(i) || light_idle_set(i->valuestring, !cJSON_HasObjectItem(args, "mode"));
        status_result(result, ok ? "" : "unknown idle look", !ok);
    } else if (!strcmp(name, "lamp_torque")) {
        if (!cJSON_IsBool(a)) { text_result(result, "{\"error\":\"on must be true or false\"}", true); return true; }
        lamp_torque(cJSON_IsTrue(a));
        status_result(result, cJSON_IsTrue(a) ? "" : v.safe || !v.torque ? "the motors are off where the arm is" : "going to the default pose desk, the motors switch off when it is reached", false);
    } else if (!strcmp(name, "lamp_hold_test")) {
        const cJSON *s = cJSON_GetObjectItem(args, "seconds"), *d = cJSON_GetObjectItem(args, "maxDeg");
        char why[200] = "hold test refused: ";
        if (!hold_and_wait(cJSON_IsNumber(s) ? s->valuedouble : 5, cJSON_IsNumber(d) ? d->valuedouble : 2, why + 19, sizeof why - 19)) { status_result(result, why, true); return true; }
        lamp_look(&v);
        status_result(result, v.hold.result == LM_HELD ? "held: the arm stood still with the motors off, they are on again"
                              : v.hold.result == LM_MOVED ? "moved: a joint gave way, the motors caught it and are on again where the arm is now" : "cancelled by a torque switch", false);
    } else if (!strcmp(name, "lamp_camera")) {
        cam_set(args);
        status_result(result, camera_view().on ? "" : "camera off", false);
    } else return false;
    return true;
}

static cJSON *envelope(const cJSON *id)
{
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "jsonrpc", "2.0");
    cJSON_AddItemToObject(o, "id", id ? cJSON_Duplicate(id, true) : cJSON_CreateNull());
    return o;
}
static void mcp_headers(httpd_req_t *r)
{
    httpd_resp_set_hdr(r, "Access-Control-Allow-Methods", "POST, OPTIONS");
    httpd_resp_set_hdr(r, "Access-Control-Allow-Headers", "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Authorization");
}
static esp_err_t rpc_error(httpd_req_t *r, const cJSON *id, int code, const char *text, const char *status)
{
    cJSON *o = envelope(id), *e = cJSON_AddObjectToObject(o, "error");
    cJSON_AddNumberToObject(e, "code", code);
    cJSON_AddStringToObject(e, "message", text);
    httpd_resp_set_status(r, status);
    return send_json(r, o);
}
static esp_err_t send_photo(httpd_req_t *r, const cJSON *id)
{
    size_t n = camera_photo(photo, PHOTO), at, len = 0;
    if (!n) {
        cJSON *o = envelope(id);
        text_result(cJSON_AddObjectToObject(o, "result"), "{\"error\":\"camera switched off: call lamp_camera with on=true first\"}", true);
        return send_json(r, o);
    }
    strcpy(out, "{\"jsonrpc\":\"2.0\",\"id\":");
    if (!cJSON_PrintPreallocated((cJSON *)id, out + strlen(out), 200, false)) return httpd_resp_send_500(r);
    strcat(out, ",\"result\":{\"content\":[{\"type\":\"image\",\"mimeType\":\"image/jpeg\",\"data\":\"");
    at = strlen(out);
    if (mbedtls_base64_encode((unsigned char *)out + at, TEXT - at - 10, &len, photo, n) != 0) return httpd_resp_send_500(r);
    strcpy(out + at + len, "\"}]}}");
    headers(r, "application/json");
    return httpd_resp_send(r, out, HTTPD_RESP_USE_STRLEN);
}

static esp_err_t h_mcp(httpd_req_t *r)
{
    static const char *const versions[] = {"2025-06-18", "2025-03-26", "2024-11-05"};
    mcp_headers(r);
    cJSON *msg = body(r);
    if (!cJSON_IsObject(msg)) return rpc_error(r, NULL, -32700, cJSON_IsArray(msg) ? "batches are not supported" : "parse error", "400 Bad Request");
    const cJSON *id = cJSON_GetObjectItem(msg, "id"), *m = cJSON_GetObjectItem(msg, "method"), *params = cJSON_GetObjectItem(msg, "params");
    const char *method = cJSON_IsString(m) ? m->valuestring : "";
    if (!id || cJSON_IsNull(id)) {                       // a notification
        httpd_resp_set_hdr(r, "Access-Control-Allow-Origin", "*");
        httpd_resp_set_status(r, "202 Accepted");
        return httpd_resp_send(r, NULL, 0);
    }
    cJSON *o = envelope(id), *result = cJSON_AddObjectToObject(o, "result");
    if (!strcmp(method, "initialize")) {
        const cJSON *want = cJSON_GetObjectItem(params, "protocolVersion");
        const char *give = versions[0];
        for (int i = 0; i < 3; i++) if (cJSON_IsString(want) && !strcmp(want->valuestring, versions[i])) give = versions[i];
        cJSON_AddStringToObject(result, "protocolVersion", give);
        cJSON_AddObjectToObject(cJSON_AddObjectToObject(result, "capabilities"), "tools");
        cJSON *info = cJSON_AddObjectToObject(result, "serverInfo");
        cJSON_AddStringToObject(info, "name", "nc-lamp");
        cJSON_AddStringToObject(info, "title", "NC robot desk lamp");
        cJSON_AddStringToObject(info, "version", esp_app_get_description()->version);
        cJSON_AddStringToObject(result, "instructions",
            "A robot desk lamp: a 5-joint arm with a round shade, a ring of LEDs in the shade and a camera looking out of it. Read it with lamp_status, move it with "
            "lamp_pose or lamp_action, light it with lamp_light, see what it sees with lamp_photo. The motors must be on (lamp_torque) for anything to move. "
            "Gestures return at once and play for a few seconds; lamp_status shows action \"\" when they are done. "
            "The safe poses of lamp_action (desk, the default, rest, close, far, down, ahead, ceiling) stand by themselves with the motors off, and "
            "lamp_torque off in one of them leaves the arm there; lamp_hold_test tells it for any other pose. "
            "The camera looks out through the lit ring: for a good picture turn the ring down (lamp_light bri 50 or less, or mode off).");
    } else if (!strcmp(method, "tools/list")) list_tools(result);
    else if (!strcmp(method, "tools/call")) {
        const cJSON *n = cJSON_GetObjectItem(params, "name");
        const char *name = cJSON_IsString(n) ? n->valuestring : "";
        if (!strcmp(name, "lamp_photo")) return send_photo(r, id);
        if (!call_tool(name, cJSON_GetObjectItem(params, "arguments"), result)) return rpc_error(r, id, -32602, "unknown tool", "200 OK");
    } else if (strcmp(method, "ping")) return rpc_error(r, id, -32601, "method not found", "200 OK");
    return send_json(r, o);
}
static esp_err_t h_mcp_options(httpd_req_t *r)
{
    mcp_headers(r);
    httpd_resp_set_hdr(r, "Access-Control-Allow-Origin", "*");
    httpd_resp_set_status(r, "204 No Content");
    return httpd_resp_send(r, NULL, 0);
}
static esp_err_t h_mcp_other(httpd_req_t *r)
{
    mcp_headers(r);
    httpd_resp_set_hdr(r, "Allow", "POST, OPTIONS");
    httpd_resp_set_status(r, "405 Method Not Allowed");
    headers(r, "application/json");
    return httpd_resp_sendstr(r, "{\"error\":\"POST one JSON-RPC message to /mcp\"}");
}
#endif

bool web_start(uint16_t station_port)
{
    stationPort = station_port;
    pool = heap_caps_malloc(POOL, MALLOC_CAP_SPIRAM);
    photo = heap_caps_malloc(PHOTO, MALLOC_CAP_SPIRAM);
    out = heap_caps_malloc(TEXT, MALLOC_CAP_SPIRAM);
    if (!pool || !photo || !out) return false;
    cJSON_Hooks hooks = {pool_get, pool_free};
    cJSON_InitHooks(&hooks);
    httpd_handle_t s;
    httpd_config_t c = HTTPD_DEFAULT_CONFIG();
    c.stack_size = 6144;                                 // internal RAM: an update writes to the flash
    c.max_uri_handlers = 28;
    c.max_open_sockets = 5;
    c.lru_purge_enable = true;
    c.uri_match_fn = httpd_uri_match_wildcard;
    c.core_id = 0;
    if (httpd_start(&s, &c) != ESP_OK) return false;
    const httpd_uri_t u[] = {
        {"/", HTTP_GET, h_root, NULL}, {"/api/status", HTTP_GET, h_status, NULL}, {"/jpg", HTTP_GET, h_jpg, NULL}, {"/api/cam", HTTP_GET, h_cam, NULL}, {"/api/log", HTTP_GET, h_log, NULL},
        {"/s3", HTTP_GET, h_s3_page, NULL}, {"/api/s3", HTTP_GET, h_s3, NULL}, {"/api/s3", HTTP_POST, h_s3_set, NULL},
        {"/api/cam", HTTP_POST, h_cam, NULL}, {"/files/*", HTTP_PUT, h_put, NULL}, {"/station.yaml", HTTP_PUT, h_config, NULL}, {"/restart", HTTP_POST, h_restart, NULL}, {"/update", HTTP_POST, h_update, NULL},
#ifdef LAMP
        {"/api/lamp", HTTP_GET, h_lamp, NULL}, {"/api/led", HTTP_POST, h_led, NULL}, {"/api/pose", HTTP_POST, h_pose, NULL}, {"/api/action", HTTP_POST, h_action, NULL},
        {"/api/torque", HTTP_POST, h_torque, NULL}, {"/api/hold", HTTP_POST, h_hold, NULL}, {"/api/idle", HTTP_POST, h_idle, NULL}, {"/mcp", HTTP_POST, h_mcp, NULL},
        {"/mcp", HTTP_OPTIONS, h_mcp_options, NULL}, {"/mcp", HTTP_GET, h_mcp_other, NULL}, {"/mcp", HTTP_DELETE, h_mcp_other, NULL},
#endif
    };
    for (size_t i = 0; i < sizeof u / sizeof *u; i++) if (httpd_register_uri_handler(s, &u[i]) != ESP_OK) return false;
    ESP_LOGI(TAG, "port 80 is open");
    return true;
}
