#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
// station.yaml on the card, read once at the start as in the real station. As there, a part that is not in the file is off.
// Used here: drivers/system-info, usb-video, st3215 and dmesg, mesh, cloud-offload. The rest is checked for its form alone.
#define CONFIG_FORMATS 8
struct config_format { int w, h; float fps; };           // w 0: the largest. fps 0: the most, -1: the least
#define CONFIG_ALLOWED 16
struct config_mesh {
    bool on;
    uint16_t port;                                       // UDP
    char relay[80];                                      // host name, "": home network only
    uint16_t relay_port;
    int relays, tcp_relays;                              // how many the file names: only the first UDP relay is used
    bool self_relay;                                     // cannot be done here
    bool only;                                           // only the peers of `allowed` may open queues and the viewer
    int allowed_count;
    uint8_t allowed[CONFIG_ALLOWED][48];
};
struct config_s3 {
    bool given, on;                                      // given: the part is in the file. Without a bucket it is off
    char endpoint[100], region[32], bucket[64], access[132], secret[132];        // SECRET
    uint64_t exclude;                                    // queues that are not sent, for config_excluded
};
struct config {
    bool system_info, motors, dmesg;
    bool cloud;                                          // that part of the file has no effect here: a pairing lies in its own file
    struct config_mesh mesh;
    struct config_s3 s3;
    bool video;                                          // drivers/usb-video is there and enabled
    struct config_format formats[CONFIG_FORMATS];        // in the order of preference. None: the camera's normal one
    int format_count;
    unsigned frame_skip;                                 // leaves out so many pictures after each one that is kept
    int jpeg_quality;                                    // not in the real station, which ignores it: 4 (fine, large) to 63
    unsigned resize_target;                              // cannot be done here
    bool vp8;                                            // cannot be done here
};
#define CONFIG_MAX 4096
extern const char config_default[];                      // the file that is written when there is none
// Reads text of n bytes. False: `why` says what is wrong, *c is not to be used.
bool config_excluded(uint64_t exclude, const char *queue); // the full name of a queue: "/<instance>/..."
bool config_parse(const char *text, size_t n, struct config *c, char *why, size_t cap);
