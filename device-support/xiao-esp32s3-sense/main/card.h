#pragma once
// The microSD card of the Sense board, and the task that writes the queues to it. It never formats a card.
#include "nl_store.h"
bool card_start(struct nl_store *store);                 // before the first queue is opened. False: no card, memory only
struct card_info { bool ok; char name[8]; uint64_t total, available, written, lost; uint32_t errors, slowest_ms; };
struct card_info card_info(void);
