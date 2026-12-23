#include "links.h"
#include <stdio.h>
#include <string.h>
#include "camera.h"
#include "esp_attr.h"
#include "esp_log.h"
#include "esp_random.h"
#include "freertos/FreeRTOS.h"
#include "mesh.h"
#include "nl_mesh.h"
#include "st_messages.h"
#include "state.h"

static const char *TAG = "links";

enum { CLIENTS = NL_PEERS, MESH = NL_MESH_PEERS + 1, SLOTS = NL_PEERS + MESH, WAITING = 128 };          // the last mesh place is for a browser from the cloud
struct way { bool relayed; uint8_t ip[4]; uint16_t port; };
struct event {
    uint8_t what, slot, service, reason, code;           // what: as enum st_link_kind
    uint16_t remote_port, local_port;
    uint32_t remote_ip, local_ip;
    struct way way;                                      // of a mesh session
    uint8_t id[48];
    uint64_t mono, wall;
};
struct stream { bool guest; uint16_t local, port; uint8_t id[48]; uint64_t number; struct way way; };

// Filled by the network and the mesh task, which must never wait for the card
static EXT_RAM_BSS_ATTR struct event ring[WAITING];
static EXT_RAM_BSS_ATTR struct stream streams[16];
static uint32_t in, out, streamsAt, leftOut;
static bool silent[SLOTS];                               // its opening was not logged, so the rest is not, either
static portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;

// An opening leaves so much room that everything which is open can still be upgraded and closed.
static bool put(struct event *e)
{
    e->mono = clock_mono_ns();
    e->wall = clock_wall_ns();
    portENTER_CRITICAL(&lock);
    uint32_t used = in - out;
    bool opens = e->what == ST_LINK_CONNECTED;
    if (opens) silent[e->slot] = false;
    bool ok = !silent[e->slot] && used < WAITING - (opens ? 2 * SLOTS + SLOTS : e->what == ST_LINK_PATH ? 2 * SLOTS : 0);
    if (ok) ring[in++ % WAITING] = *e;
    else if (opens) { silent[e->slot] = true; leftOut++; }
    portEXIT_CRITICAL(&lock);
    return ok;
}

void links_net(const struct nl_link *l)
{
    static const uint8_t what[] = {[NL_LINK_OPEN] = ST_LINK_CONNECTED, [NL_LINK_UPGRADE] = ST_LINK_UPGRADED, [NL_LINK_CLOSE] = ST_LINK_DISCONNECTED};
    struct event e = {.what = what[l->what], .slot = (uint8_t)l->peer, .service = (uint8_t)l->service, .reason = (uint8_t)l->reason,
                      .remote_port = l->remote_port, .local_port = l->local_port, .remote_ip = l->remote_ip, .local_ip = l->local_ip};
    put(&e);
}

static struct way way_of(const struct nl_mesh_view *v) { return (struct way){v->relayed, {v->ip[0], v->ip[1], v->ip[2], v->ip[3]}, v->port}; }

void links_stream(const struct nl_mesh *m, bool guest, uint16_t local_port, uint16_t mesh_port, const uint8_t id[48], uint64_t number)
{
    struct stream s = {.guest = guest, .local = local_port, .port = mesh_port, .number = number};
    memcpy(s.id, id, sizeof s.id);
    struct nl_mesh_view v;
    for (int k = 0; nl_mesh_look(m, k, &v); k++) if (!memcmp(v.id, id, sizeof v.id)) s.way = way_of(&v);
    portENTER_CRITICAL(&lock);
    int k = 0;
    while (k < 16 && streams[k].local != local_port) k++;
    streams[k < 16 ? k : streamsAt++ % 16] = s;
    portEXIT_CRITICAL(&lock);
}

void links_mesh(const struct nl_mesh *m, bool guest)
{
    const int from = guest ? NL_MESH_PEERS : 0, to = guest ? MESH : NL_MESH_PEERS;           // two tasks come here, each has its own places
    static struct { bool on; uint32_t peer, session; struct way way; } had[MESH];
    struct nl_mesh_view v[NL_MESH_PEERS];
    int n = 0;
    while (m && n < to - from && nl_mesh_look(m, n, &v[n])) n++;
    for (int s = from; s < to; s++) {                    // gone, or a new session of the same peer?
        if (!had[s].on) continue;
        int k = 0;
        while (k < n && v[k].peer != had[s].peer) k++;
        bool same = k < n && v[k].session == had[s].session;
        if (same && v[k].connected) {
            struct way w = way_of(&v[k]);
            if (!w.port || (w.relayed == had[s].way.relayed && w.port == had[s].way.port && !memcmp(w.ip, had[s].way.ip, 4))) continue;
            struct event e = {.what = ST_LINK_PATH, .slot = (uint8_t)(CLIENTS + s), .way = w};
            if (put(&e)) had[s].way = w;                 // else later
            continue;
        }
        struct event e = {.what = ST_LINK_DISCONNECTED, .slot = (uint8_t)(CLIENTS + s), .reason = !same ? 0 : v[k].code >= 0 ? 1 : 6, .code = (uint8_t)(same && v[k].code >= 0 ? v[k].code : 0)};
        put(&e);
        had[s].on = false;
    }
    for (int k = 0; k < n; k++) {
        int s = from, empty = -1;
        for (; s < to && !(had[s].on && had[s].peer == v[k].peer); s++) if (!had[s].on) empty = s;
        if (!v[k].connected || s < to || empty < 0) continue;
        had[empty].on = true;
        had[empty].peer = v[k].peer;
        had[empty].session = v[k].session;
        had[empty].way = way_of(&v[k]);
        struct event e = {.what = ST_LINK_CONNECTED, .slot = (uint8_t)(CLIENTS + empty), .service = 1, .way = had[empty].way};
        memcpy(e.id, v[k].id, sizeof e.id);
        put(&e);
    }
}

// ---- the writer's side

struct open { bool on, mesh, guest, has_way; uint8_t service, id[16], peer[48]; uint16_t port; uint64_t number, since; struct way way; char remote[24], local[24]; };
static EXT_RAM_BSS_ATTR struct open opened[SLOTS];
static struct nl_store *store;
static int queue, openCount;
static uint64_t startOffset;

static void text_of(char *t, const void *ip, uint16_t port) { const uint8_t *b = ip; snprintf(t, 24, "%u.%u.%u.%u:%u", b[0], b[1], b[2], b[3], port); }

static bool write_one(enum st_link_kind kind, const struct open *o, int slot_reason, int code, int count, uint64_t mono, uint64_t wall)
{
    static EXT_RAM_BSS_ATTR uint8_t msg[640];
    char remote[24];
    const struct st_stamp t = {mono, wall, app_start_id, 0};
    struct st_link l = {.kind = kind, .start_offset = startOffset};
    if (o) {
        l.id = o->id; l.duration_ns = mono - o->since; l.service = o->service; l.reason = slot_reason; l.code = (uint32_t)code; l.active = (uint32_t)count;
        l.transport = 1; l.remote = o->remote; l.local = o->local;
        if (o->mesh) {
            l.stream = o->number; l.port = o->port; l.peer = o->peer; l.self = o->guest ? mesh_viewer_id() : mesh_id(); l.remote = "";
            l.transport = !o->has_way ? 0 : o->way.relayed ? 3 : 2;
            if (o->has_way) { text_of(remote, o->way.ip, o->way.port); l.remote = remote; }
        }
    }
    struct nl_record r = {msg, (uint32_t)st_connection(msg, sizeof msg, &t, &l)};
    uint64_t id;
    return r.len && nl_append(store, queue, &r, 1, &id);
}

// The stream behind a connection from this board itself. 0: not known yet, -1: none
static int stream_of(const struct event *e, struct open *o)
{
    if ((e->remote_ip & 0xff) != 127) return -1;
    struct stream s = {0};
    portENTER_CRITICAL(&lock);
    for (int k = 0; k < 16 && !s.local; k++) if (streams[k].local == e->remote_port) { s = streams[k]; streams[k].local = 0; }
    portEXIT_CRITICAL(&lock);
    if (!s.local) return clock_mono_ns() - e->mono < 500000000u ? 0 : -1;
    o->mesh = true;
    o->guest = s.guest;
    o->port = s.port;
    o->number = s.number;
    memcpy(o->peer, s.id, sizeof o->peer);
    o->way = s.way;
    o->has_way = s.way.port != 0;
    return 1;
}

void links_write(void)
{
    static int pathAt;                                   // a changed way is told for the session and each of its streams; where the card stopped us
    for (int most = 0; most < 40 && __atomic_load_n(&in, __ATOMIC_ACQUIRE) != out; most++) {
        struct event e = ring[out % WAITING];
        struct open *o = &opened[e.slot];
        if (e.what == ST_LINK_CONNECTED) {
            static EXT_RAM_BSS_ATTR struct open fresh;   // what was found stays while the card is behind
            if (!fresh.on) {
                memset(&fresh, 0, sizeof fresh);
                fresh.service = e.service;
                fresh.since = e.mono;
                esp_fill_random(fresh.id, sizeof fresh.id);
                if (e.slot >= CLIENTS) {
                    fresh.mesh = true;
                    fresh.guest = e.slot == CLIENTS + NL_MESH_PEERS;
                    fresh.way = e.way;
                    fresh.has_way = e.way.port != 0;
                    memcpy(fresh.peer, e.id, sizeof fresh.peer);
                } else {
                    if (stream_of(&e, &fresh) == 0) return;
                    text_of(fresh.remote, &e.remote_ip, e.remote_port);
                    text_of(fresh.local, &e.local_ip, e.local_port);
                }
                if (fresh.mesh) snprintf(fresh.local, sizeof fresh.local, "0.0.0.0:%u", fresh.guest ? 0 : mesh_port());
                fresh.on = true;
            }
            if (!write_one(ST_LINK_CONNECTED, &fresh, 0, 0, openCount + 1, e.mono, e.wall)) return;
            *o = fresh;
            fresh.on = false;
            openCount++;
        } else if (e.what == ST_LINK_PATH && o->on) {
            for (; pathAt < SLOTS; pathAt++) {
                struct open *p = &opened[(CLIENTS + pathAt) % SLOTS];         // the session first
                if (!p->on || !p->mesh || memcmp(p->peer, o->peer, sizeof p->peer)) continue;
                p->way = e.way;
                p->has_way = true;
                if (!write_one(ST_LINK_PATH, p, 0, 0, openCount, e.mono, e.wall)) return;
            }
            pathAt = 0;
        } else if (e.what == ST_LINK_UPGRADED && o->on) {
            o->service = e.service;
            if (!write_one(ST_LINK_UPGRADED, o, 0, 0, openCount, e.mono, e.wall)) return;
        } else if (e.what == ST_LINK_DISCONNECTED && o->on) {
            if (!write_one(ST_LINK_DISCONNECTED, o, e.reason, e.code, openCount - 1, e.mono, e.wall)) return;
            o->on = false;
            openCount--;
        }
        portENTER_CRITICAL(&lock);
        out++;
        portEXIT_CRITICAL(&lock);
    }
}

bool links_start(struct nl_store *s)
{
    store = s;
    queue = state_add("normfs/connections", 4);
    if (queue < 0) return false;
    store->reserved = queue + 1;
    uint64_t last;
    startOffset = nl_last_id(store, queue, &last) ? last + 1 : 0;
    if (write_one(ST_LINK_STARTED, NULL, 0, 0, 0, clock_mono_ns(), clock_wall_ns())) return true;
    ESP_LOGE(TAG, "the start was not written");
    return false;
}

struct links_info links_info(void) { return (struct links_info){openCount, leftOut}; }
