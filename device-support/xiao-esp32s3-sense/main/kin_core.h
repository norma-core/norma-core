#pragma once
// The arm calculation as the station's kinematics.rs does it, for the nc-lamp: which joint angles put the light at a place, and is the way there free.
// It moves nothing. No ESP-IDF in here: test/kinematics compares it with the station's own code on a PC.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "st_messages.h"

struct kin;                                              // 15 kB, may lie in PSRAM
size_t kin_size(void);
// Works out a kinematics.Command: up to 2.5 s on the board, 5 kB of stack.
void kin_solve(struct kin *k, const uint8_t *body, size_t len);
// The kinematics.Result of the last kin_solve. 0: out is too small.
size_t kin_result(const struct kin *k, uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *id, size_t id_len);
// A kinematics.Result without solving: error NULL is S_BUSY, else S_REJECTED. The model's name comes from the command when that can be read.
size_t kin_refuse(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *id, size_t id_len, const uint8_t *body, size_t len, const char *error);
bool kin_readable(const uint8_t *body, size_t len);
// The model as kinematics.ModelEvent (t: when), or alone as kinematics.Model (t NULL), to see whether it changed.
size_t kin_model(uint8_t *out, size_t cap, const struct st_stamp *t);
