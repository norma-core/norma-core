#pragma once
#include <stdbool.h>
#include <stddef.h>
// station.yaml on the card, read once at the start as in the real station. Only drivers/usb-video is used here; the rest is checked for its form alone.
#define CONFIG_FORMATS 8
struct config_format { int w, h; float fps; };           // w 0: the largest. fps 0: the most, -1: the least
struct config {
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
bool config_parse(const char *text, size_t n, struct config *c, char *why, size_t cap);
