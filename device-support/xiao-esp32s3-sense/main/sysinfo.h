#pragma once
#include "nl_net.h"
// Once a second: chip load, memory, tasks, card, Wi-Fi and temperature into the queue "system/rx", as the real station does.
float sysinfo_temp(void);                // the chip, in degrees C. 0: not known yet
void sysinfo_start(struct nl_store *store, const struct nl_net *net, const char *serial, bool write);         // write false: only measures the temperature, which the camera needs
