// The motor driver of this firmware on a PC: lite <tcp port> <folder> <instance id, 64 hex>. Buses from ST3215_PORTS="path=serial,...", like the reference.
#define _GNU_SOURCE
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>
#include "crc32c_soft.h"
#include "nl_disk.h"
#include "st3215.h"

static uint64_t stamp(clockid_t c) { struct timespec t; clock_gettime(c, &t); return (uint64_t)t.tv_sec * 1000000000u + (uint64_t)t.tv_nsec; }
static uint64_t wall(void) { return stamp(CLOCK_REALTIME); }
static uint64_t mono(void) { return stamp(CLOCK_MONOTONIC); }
static uint64_t mono_ms(void) { return mono() / 1000000; }
static const struct nl_clock clock_ = {wall, mono};
static void take(void *m) { pthread_mutex_lock(m); }
static void give(void *m) { pthread_mutex_unlock(m); }
static void sleep_ms(uint32_t n) { usleep(n * 1000); }
static pthread_mutex_t storeLock = PTHREAD_MUTEX_INITIALIZER, diskLock = PTHREAD_MUTEX_INITIALIZER, motorLock = PTHREAD_MUTEX_INITIALIZER;
static volatile sig_atomic_t stop;
static void on_stop(int s) { (void)s; stop = 1; }

static void port_send(void *a, const uint8_t *b, size_t n) { if (write((int)(intptr_t)a, b, n) != (ssize_t)n) perror("send"); }
static size_t port_receive(void *a, uint8_t *b, size_t n, uint32_t ms)
{
    size_t got = 0;
    for (uint64_t end = mono_ms() + ms; got < n;) {
        uint64_t now = mono_ms();
        struct pollfd p = {(int)(intptr_t)a, POLLIN, 0};
        if (now > end || poll(&p, 1, (int)(end - now)) <= 0) break;
        ssize_t r = read(p.fd, b + got, n - got);
        if (r <= 0) break;
        got += (size_t)r;
    }
    return got;
}
static void port_drop(void *a) { tcflush((int)(intptr_t)a, TCIFLUSH); }
static struct st3215 d;
static void *bus_task(void *b) { while (!stop) st3215_turn(b); return NULL; }
static void *cal_task(void *b) { st3215_calibrate(b); return NULL; }
static bool start_cal(struct st_bus *b) { pthread_t t; return pthread_create(&t, NULL, cal_task, b) == 0 && pthread_detach(t) == 0; }

static bool last_state(uint64_t *id) { return nl_last_id(d.store, nl_queue_open(d.store, "inference-states", 16), id); }

int main(int argc, char **argv)
{
    uint8_t id[32];
    if (argc != 4) return 2;
    for (int i = 0; i < 32; i++) { unsigned v; if (sscanf(argv[3] + 2 * i, "%2x", &v) != 1) return 2; id[i] = (uint8_t)v; }
    crc32c_soft_init();
    static const struct nl_rule rules[] = {{"", 32 * 1024, 4, 1 << 20, 1 << 30, false}};
    static struct nl_store s;
    static struct nl_disk disk;
    static uint8_t arena[8 << 20], io[16384] __attribute__((aligned(512)));
    nl_store_init(&s, arena, sizeof arena, rules, 1, id);
    s.lock = take; s.unlock = give; s.lock_arg = &storeLock;
    nl_disk_init(&disk, &(struct nl_disk_config){.root = argv[2], .io = io, .io_cap = sizeof io, .step_ms = 5, .sync_ms = 200, .mono_ms = mono_ms, .lock = take, .unlock = give, .lock_arg = &diskLock}, &s);
    d = (struct st3215){.store = &s, .clock = &clock_, .app_start_id = wall() / 1000000000, .lock = take, .unlock = give, .lock_arg = &motorLock, .sleep = sleep_ms, .start_calibration = start_cal, .last_state = last_state};
    if (!st3215_init(&d)) return 3;
    static const struct nl_net_config cfg = {.rx_cap = 1 << 17, .tx_cap = 1 << 18, .clock = &clock_};
    struct nl_net_config c = cfg;
    c.tcp_port = (uint16_t)atoi(argv[1]);
    static struct nl_net *n;
    n = nl_net_start(malloc(nl_net_size(&c)), &c, &s);
    if (!n) return fprintf(stderr, "port taken\n"), 1;
    signal(SIGTERM, on_stop);
    static char ports[1000];
    snprintf(ports, sizeof ports, "%s", getenv("ST3215_PORTS"));
    pthread_t t[ST_BUSES];
    for (char *p = strtok(ports, ","); p; p = strtok(NULL, ",")) {
        char *serial = strchr(p, '=');
        *serial++ = 0;
        int fd = open(p, O_RDWR | O_NOCTTY);
        struct termios m;
        tcgetattr(fd, &m);
        cfmakeraw(&m);
        tcsetattr(fd, TCSANOW, &m);
        const struct st_bus_info i = {p, serial, "Maker", "Prod", 0x1a86, 0x55d3};
        const struct st_port port = {(void *)(intptr_t)fd, port_send, port_receive, port_drop};
        struct st_bus *b = st3215_add(&d, &i, &port);
        pthread_create(&t[d.buses - 1], NULL, bus_task, b);
    }
    while (!stop) { nl_net_poll(n, 2); while (nl_disk_step(&s)) {} }
    for (int i = 0; i < d.buses; i++) pthread_join(t[i], NULL);
    nl_disk_sync(&s);
    fprintf(stderr, "disk %u errors, %llu lost\n", disk.errors, (unsigned long long)disk.lost);
    return 0;
}
