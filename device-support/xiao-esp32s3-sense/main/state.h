#pragma once
// The state index: queue "inference-states" tells the viewer the newest record of every queue of this station.
#include "nl_store.h"
void state_init(struct nl_store *store);
int state_add(const char *queue, uint32_t type);         // before the first state_write. Returns the queue
void state_show(int queue, bool on);                     // off: left out of the index, as a camera's queue while the camera is off
bool state_append(int queue, const uint8_t *data, size_t len);     // waits up to a second for a card that is behind, then writes the state
void state_write(void);                                  // any task
bool state_last(uint64_t *id);
