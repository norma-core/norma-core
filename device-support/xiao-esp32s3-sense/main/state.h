#pragma once
// The state index: queue "inference-states" tells the viewer the newest record of every queue of this station.
#include "nl_store.h"
void state_init(struct nl_store *store);
int state_add(const char *queue, uint32_t type);         // before the first state_write. Returns the queue
void state_write(void);                                  // any task
bool state_last(uint64_t *id);
