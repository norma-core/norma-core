#pragma once
// It also takes the commands for the camera and writes the connection log.
// Two small queues of the real station: "dmesg/rx" (this board's log) and "inference-tags/rx" (tags that a viewer puts on a moment).
#include <stdbool.h>
#include <stddef.h>
#include "nl_store.h"
void journal_keep_log(void);                             // first of all: from here on log lines are kept in memory
size_t journal_last(char *out, size_t cap);              // the newest log text, for GET /api/log
bool journal_start(struct nl_store *store, bool log);              // before the first state_write
