#pragma once
// ST3215 bus servos the way norma-core's driver does it (software/drivers/st3215): the same four queues with the same records, commands
// from the queue "commands", ranges, calibration. Plain C without ESP-IDF, so that a PC can compare it with the real driver: test/motors.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "nl_net.h"

#ifndef ST_BUSES
#define ST_BUSES 2
#endif
#define ST_SCAN_IDS 8                    // looks for motors 1 to 8, like the real driver
#define ST_MOTORS 12                     // in the state. A command to an absent motor shows up there too
#define ST_IDS 32                        // ranges are kept for ids below this
#define ST_CMD 1024                      // the longest command

struct st_port {                         // how to talk to the wire. Half duplex, 1,000,000 baud
    void *arg;
    void (*send)(void *arg, const uint8_t *b, size_t n);                    // returns when it is sent
    size_t (*receive)(void *arg, uint8_t *b, size_t n, uint32_t ms);        // n bytes, or what came in this time
    void (*drop)(void *arg);                                                // forgets what came before
};
struct st_bus_info { const char *port_name, *serial, *manufacturer, *product; uint32_t vid, pid; };

struct st_motor {
    uint32_t id;
    uint64_t rx_id, mono, wall;
    uint32_t low, high;
    bool frozen, has_error;
    uint8_t result;                      // of the last command: 0 running, 1 done, 2 rejected, 3 failed
    uint8_t data_len;
    uint16_t error_len, cmd_len;
    uint8_t data[253], error[720], cmd[ST_CMD];          // error, cmd: encoded messages
};
struct st_range { uint32_t low, high; bool known, frozen; };
struct st_calibration { bool shown; int status; uint32_t step, steps; const char *phase; char error[80]; };

struct st3215;
struct st_bus {
    struct st3215 *d;
    struct st_bus_info info;
    struct st_port port;
    bool shown, echo;                    // shown: a motor has answered, the bus is in the state. echo: our own bytes come back
    uint64_t mono, wall;                 // of its last record
    struct st_motor motor[ST_MOTORS];
    int motors;
    struct st_range range[ST_IDS];
    uint8_t point[ST_SCAN_IDS + 1][512]; // positions seen since the last reset, one bit each
    bool frozen;                         // ranges stay
    uint8_t eeprom[ST_SCAN_IDS + 1][40];
    bool have_eeprom[ST_SCAN_IDS + 1], seen[ST_SCAN_IDS + 1];
    uint64_t missing[ST_SCAN_IDS + 1];   // ms, 0: answers
    uint64_t tx_next, next_scan, command_at, search_at;  // ms
    uint8_t cmd[ST_CMD];
    uint16_t cmd_len;
    struct st_calibration cal;
    volatile bool cal_stop, cal_again, cal_runs;
    uint32_t cal_motors;                 // 6 or 8
    uint8_t cal_point[ST_SCAN_IDS + 1][512];
    uint64_t cal_commands;
    const char *cal_error;
    uint32_t reads, timeouts, errors, commands, lap_us;  // for the log. lap_us: the longest round
};

struct st3215 {
    struct nl_store *store;
    const struct nl_clock *clock;
    uint64_t app_start_id;
    void (*lock)(void *), (*unlock)(void *);             // guards everything here except talking on the wire
    void *lock_arg;
    void (*sleep)(uint32_t ms);
    bool (*last_state)(uint64_t *id);                    // the newest inference-states record. May be NULL
    void (*published)(void);                             // after a new st3215/inference record. May be NULL
    bool (*start_calibration)(struct st_bus *b);         // begins a task that calls st3215_calibrate(b)
    bool read_only;                                      // commands from the queue are rejected: something else moves these motors
    int rx, tx, meta, inference, commands;               // queues
    uint64_t commands_next;
    volatile uint32_t version;                           // grows with every published state
    struct st_bus bus[ST_BUSES];
    int buses;
    uint8_t in[16 * 1024], out[24 * 1024], work[2 * 1024];
};

// Fill store, clock, app_start_id, lock ... first. False: the queues cannot be opened.
bool st3215_init(struct st3215 *d);
struct st_bus *st3215_add(struct st3215 *d, const struct st_bus_info *info, const struct st_port *port);     // NULL: no more room
void st3215_turn(struct st_bus *b);                      // one command, one round over the motors, or 1 ms of sleep. In a task per bus, for ever
void st3215_calibrate(struct st_bus *b);                 // the arm finds its limits by moving against them; returns when done or stopped

// One request on the wire, from the task that calls st3215_turn. out: what a read brings, n bytes. False: no good answer. To everybody (0xFE): no answer.
bool st_talk(struct st_bus *b, uint8_t id, uint8_t what, const uint8_t *p, size_t len, uint8_t *out, size_t n);

// ---- between st3215.c and st3215_calibrate.c
enum { CAL_IDLE, CAL_RUNS, CAL_DONE, CAL_FAILED, CAL_STOPPED };
struct st_arc { uint32_t low, high; };
struct st_arc st_arc_of(const uint8_t point[512]);
uint16_t st_position(uint16_t raw);
void st_send(struct st_bus *b, const uint8_t *id, size_t id_len, uint32_t field, const uint8_t *body, size_t len);      // a record in st3215/tx
void st_progress(struct st_bus *b, int status, const char *phase, const char *error);
