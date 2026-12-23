#pragma once
// The microSD card of the Sense board, and the task that writes the queues to it. It never formats a card.
#include "nl_store.h"
// Mounts the card and reads its secret key, or makes one. id: the old instance id, replaced by the one that belongs to the key.
bool card_open(uint8_t id[32]);
bool card_start(struct nl_store *store);                 // after card_open and nl_store_init, before the first queue is opened. False: memory only
struct card_info { bool ok; char name[8]; uint64_t total, available, written, lost; uint32_t errors, slowest_ms, file_ms, find_ms, pack_ms, packed, dropped, cleared, hits, misses; uint64_t packed_from, packed_to;
                   uint32_t singles; uint64_t single_us, sectors, many_us; };          // writes of one sector, and of more: how many, and how long the card took
struct card_info card_info(void);
