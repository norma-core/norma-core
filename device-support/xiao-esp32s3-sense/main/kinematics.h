#pragma once
// Answers the station's questions about the arm (STC_KINEMATICS_COMMAND): queues "kinematics/models" and "kinematics/results". It never moves a motor.
#include "nl_store.h"
bool kinematics_start(struct nl_store *store);           // after nvs_flash_init, before the first state_write
void kin_accept(const uint8_t *id, size_t id_len, const uint8_t *body, size_t len);      // one task only
struct kin_info { uint32_t answers, busy, last_ms, longest_ms, stack; };
struct kin_info kin_info(void);
