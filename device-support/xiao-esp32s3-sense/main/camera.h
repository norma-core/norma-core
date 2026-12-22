#pragma once
#include "nl_store.h"
// Starts the camera and a task that writes every picture, and the state index after it, into the store. False: no camera.
bool camera_start(struct nl_store *store, const char *serial);
struct camera_info { uint32_t frames, failed, last_len; float fps; };
struct camera_info camera_info(void);
uint64_t clock_wall_ns(void);            // main.c
uint64_t clock_mono_ns(void);
extern uint64_t app_start_id;
