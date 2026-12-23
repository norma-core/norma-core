#pragma once
// The station's own messages (protobuf), as the real station writes them: camera frames, the state index, the start record.
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

struct st_stamp { uint64_t mono_ns, wall_ns, app_start_id, index; };
struct st_camera { const char *manufacturer, *product, *serial, *unique_id; uint32_t vendor_id, product_id; };

struct st_format { uint32_t index, width, height; float fps; };                  // always MJPG

// Each returns the length, or 0 when out is too small.
// usbvideo.RxEnvelope with one JPEG picture. last_state: id of the newest inference-states record, or NULL.
size_t st_camera_frame(uint8_t *out, size_t cap, const struct st_camera *cam, const struct st_stamp *t, const struct st_format *f,
                       const uint64_t *last_state, const uint8_t *jpeg, size_t jpeg_len);

enum st_camera_event { ST_CAM_CONNECTED = 1, ST_CAM_START = 3, ST_CAM_END = 4, ST_CAM_DISCONNECTED = 5, ST_CAM_SUCCESS = 8, ST_CAM_REJECTED = 9, ST_CAM_FAILED = 10, ST_CAM_DISABLED = 12 };
struct st_event {
    enum st_camera_event type;
    const struct st_camera *cam;         // may be NULL, as the four below
    const struct st_format *formats;
    size_t count;
    const char *error, *queue;           // queue: the full name of the camera's video queue
    const uint64_t *last_state;
    const uint8_t *command;              // the record that st_camera_taken made
    size_t command_len;
};
size_t st_camera_event(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_event *e);            // usbvideo.RxEnvelope

// A usbvideo.Command. False: it cannot be read, or its target is longer than here
struct st_ask {
    char target[80];
    bool set_format, format;             // which parts are there
    int mode;                            // 0 automatic, 1 the format below, 2 off
    uint32_t fourcc, index, width, height, frame_index, frame_skip, resize_target;
    float fps;
    size_t guid;                         // its length
};
#define ST_MJPG 0x4D4A5047u              // the first letter in the highest byte
bool st_camera_ask(const uint8_t *body, size_t len, struct st_ask *a);
size_t st_camera_taken(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *id, size_t id_len, const char *target, const uint8_t *body, size_t len);    // usbvideo.TxEnvelope

enum st_link_kind { ST_LINK_CONNECTED = 1, ST_LINK_DISCONNECTED = 2, ST_LINK_PATH = 3, ST_LINK_UPGRADED = 4, ST_LINK_STARTED = 6 };
struct st_link {                         // numbers as in normfs_connections.proto
    enum st_link_kind kind;
    const uint8_t *id;                   // 16 bytes, NULL for ST_LINK_STARTED
    uint64_t duration_ns, stream, start_offset;
    int service, transport, reason;
    uint32_t port, code, active;
    const char *remote, *local;
    const uint8_t *peer, *self;          // 48 bytes or NULL
};
size_t st_connection(uint8_t *out, size_t cap, const struct st_stamp *t, const struct st_link *l);               // normfs.connections.Event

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
