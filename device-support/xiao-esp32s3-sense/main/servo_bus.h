#pragma once
// ST3215 servos on the XIAO's UART pins, for a board like Seeed's Bus Servo Driver Board: the XIAO plugs into it.
#include <stdbool.h>
#include <stdint.h>
#include "nl_store.h"
struct servo_info { int motors; bool echo; uint32_t requests, timeouts, errors, commands, lap_us, stack, cal_stack; };      // lap_us: the longest round since the last call
bool servo_start(struct nl_store *store, const char *serial);
struct servo_info servo_info(void);
