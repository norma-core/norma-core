#pragma once
// Keeps single sectors of the card in memory. FAT reads its folders and tables one sector at a time, again and again: with
// thousands of files in a folder every open took a quarter of a second. Writes always go to the card first, nothing waits here.
#include <stdbool.h>
#include <stdint.h>

#define SC_WAYS 4
struct sector_cache {
    uint32_t sets;                       // a power of 2
    uint8_t *data;                       // sets * SC_WAYS * 512 bytes
    struct { uint32_t sector, used; bool there; } *line;         // sets * SC_WAYS
    uint32_t clock, hits, misses;
    bool (*read)(void *card, uint8_t *buf, uint32_t sector, uint32_t count);
    bool (*write)(void *card, const uint8_t *buf, uint32_t sector, uint32_t count);
    void *card;
};
bool sc_read(struct sector_cache *c, uint8_t *buf, uint32_t sector, uint32_t count);
bool sc_write(struct sector_cache *c, const uint8_t *buf, uint32_t sector, uint32_t count);
void sc_forget(struct sector_cache *c);  // everything
