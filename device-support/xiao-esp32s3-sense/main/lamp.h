#pragma once
// The NC lamp as a device of this station: the arm, the light, and the queues wifi-lamp/<name>/rx and wifi-lamp/tx with the records that
// norma-core's wifi-lamp driver writes, so the station viewer shows its lamp card.
#include <stdbool.h>
#include "lamp_motion.h"
#include "nl_store.h"
#include "st3215.h"
#ifndef LAMP_NAME
#define LAMP_NAME "nc-lamp"
#endif
bool lamp_start(struct nl_store *store);                 // before servo_start
void lamp_bus(struct st_bus *b);                         // in the task of the motor bus, after every turn
void lamp_save(void);                                    // writes changed settings to flash. From a task whose stack is in internal RAM

// For the web server
struct lamp_view { bool torque, safe, floor_blocked; int speed, acc; const char *action; struct lm_hold hold; float target[LM_JOINTS]; struct lm_reading now[LM_JOINTS]; };
void lamp_look(struct lamp_view *v);
bool lamp_pose(const float q[LM_JOINTS], const bool has[LM_JOINTS], int speed, int acc);         // speed, acc: -1 stays
bool lamp_play(const char *name);
void lamp_torque(bool on);                               // returns when the motors have switched, or are on the way to "desk"
bool lamp_hold(float max_deg, uint32_t ms, char *why, size_t cap);       // starts the test; look at hold.result
