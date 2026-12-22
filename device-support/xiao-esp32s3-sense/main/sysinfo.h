#pragma once
#include "nl_net.h"
// Once a second: chip load, memory, tasks, card, Wi-Fi and temperature into the queue "system/rx", as the real station does.
void sysinfo_start(struct nl_store *store, const struct nl_net *net, const char *serial);
