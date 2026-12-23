#pragma once
// The station's own messages (protobuf), as the real station writes them: camera frames, the state index, the start record.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

struct st_stamp { uint64_t mono_ns, wall_ns, app_start_id, index; };
struct st_camera { const char *manufacturer, *product, *serial, *unique_id; uint32_t vendor_id, product_id; };

// Each returns the length, or 0 when out is too small.
// usbvideo.RxEnvelope with one JPEG picture. last_state: id of the newest inference-states record, or NULL.
size_t st_camera_frame(uint8_t *out, size_t cap, const struct st_camera *cam, const struct st_stamp *t, uint32_t width, uint32_t height,
                       float fps, const uint64_t *last_state, const uint8_t *jpeg, size_t jpeg_len);

struct st_entry { const char *queue; uint64_t last_id; uint32_t type; };         // queue: the full name, "/<instance>/..."
#define ST_TYPE_SYSTEM 0
#define ST_TYPE_USB_VIDEO 21
size_t st_states(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_entry *e, size_t count);    // inference.InferenceRx

size_t st_startup(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t uuid[32], const char *version);   // startups.StationStartup

struct st_cpu { const char *name; uint32_t mhz; float usage; };                  // usage in percent
struct st_disk { const char *kind, *fs, *name, *mount; uint64_t total, available, written; };
struct st_net { const char *iface, *mac, *ip; uint64_t received, sent; };
struct st_task { uint32_t pid; const char *name, *status; float usage; };
struct st_sensor { const char *id, *name; float value; };
struct st_system {
    const char *os, *os_release, *board, *board_vendor, *board_version, *hostname, *arch, *name, *unique_id;
    uint64_t memory_total, memory_used;
    const struct st_cpu *cpus;       size_t cpu_count;
    const struct st_disk *disks;     size_t disk_count;
    const struct st_net *nets;       size_t net_count;
    const struct st_task *tasks;     size_t task_count;
    const struct st_sensor *sensors; size_t sensor_count;
};
size_t st_sysinfo(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_system *y);    // sysinfo.Envelope

// inference_tags.RxEnvelope from the body of an inference_tags.Command. 0 also when the command cannot be read.
size_t st_tag(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *body, size_t len);

enum st_log_signal { ST_LOG_STARTED = 1, ST_LOG_LINES = 2, ST_LOG_UP_TO_DATE = 3, ST_LOG_GAP = 4 };
struct st_log { enum st_log_signal signal; const char *lines; size_t count; bool backlog; uint64_t dropped; };    // lines: one after the other, each with its 0
size_t st_log(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_log *l);           // dmesg.RxEnvelope
// A line of ESP-IDF's log, "I (19060) station: text", as Linux gives it in /dev/kmsg: "6,<number>,19060000,-;station: text\n". Other text gets now_us.
// Returns the length without the 0, or 0 when out is too small.
size_t st_log_line(char *out, size_t cap, const char *line, size_t len, uint32_t number, uint64_t now_us);
