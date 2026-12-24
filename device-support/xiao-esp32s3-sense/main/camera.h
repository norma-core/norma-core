#pragma once
#include "nl_store.h"
// Starts the camera and a task that writes every picture, and the state index after it, into the store. False: no camera.
struct config;
bool camera_start(struct nl_store *store, const char *serial, const struct config *c);
struct camera_info { uint32_t frames, failed, last_len, skipped; float fps; int quality, waiting, w, h, rate, frame_skip; uint32_t wait_get, wait_store, wait_state, joined; };     // waiting: percent of the memory for video that is not on the card yet. joined: two pictures in one, the second was cut off
struct camera_info camera_info(void);
struct camera_view { bool present, wanted, on, hot, hflip, vflip; int ae; };     // hot: off until the chip is cooler
struct camera_view camera_view(void);
bool camera_present(void);
void camera_set(bool on, bool hflip, bool vflip, int ae);                       // waits up to 3 s until the camera is on or off
size_t camera_photo(uint8_t *out, size_t cap);                                   // the next picture, a JPEG. 0: none
void camera_command(const uint8_t *id, size_t id_len, const uint8_t *body, size_t len);         // a usbvideo.Command with its id. One task only
void camera_save(void);                                                          // on or off to flash. From a task whose stack is in internal RAM
uint64_t clock_wall_ns(void);            // main.c
uint64_t clock_mono_ns(void);
extern uint64_t app_start_id;
