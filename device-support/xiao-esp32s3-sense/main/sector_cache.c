#include "sector_cache.h"
#include <string.h>

static int find(struct sector_cache *c, uint32_t sector)
{
    uint32_t first = (sector & (c->sets - 1)) * SC_WAYS;
    for (uint32_t i = first; i < first + SC_WAYS; i++) if (c->line[i].there && c->line[i].sector == sector) return (int)i;
    return -1;
}

static void keep(struct sector_cache *c, uint32_t sector, const uint8_t *buf)
{
    uint32_t first = (sector & (c->sets - 1)) * SC_WAYS, at = first;
    int old = find(c, sector);
    if (old >= 0) at = (uint32_t)old;
    else for (uint32_t i = first; i < first + SC_WAYS; i++) {            // a free place, or the one not used for longest
        if (!c->line[i].there) { at = i; break; }
        if (c->clock - c->line[i].used > c->clock - c->line[at].used) at = i;
    }
    memcpy(c->data + at * 512, buf, 512);
    c->line[at].sector = sector;
    c->line[at].used = ++c->clock;
    c->line[at].there = true;
}

bool sc_read(struct sector_cache *c, uint8_t *buf, uint32_t sector, uint32_t count)
{
    if (count != 1) return c->read(c->card, buf, sector, count);         // the card is always up to date
    int i = find(c, sector);
    if (i >= 0) {
        memcpy(buf, c->data + (uint32_t)i * 512, 512);
        c->line[i].used = ++c->clock;
        c->hits++;
        return true;
    }
    c->misses++;
    if (!c->read(c->card, buf, sector, 1)) return false;
    keep(c, sector, buf);
    return true;
}

bool sc_write(struct sector_cache *c, const uint8_t *buf, uint32_t sector, uint32_t count)
{
    for (uint32_t k = 0; k < count; k++) {               // before the write: when it fails, nobody knows what the card has
        int i = find(c, sector + k);
        if (i >= 0) c->line[i].there = false;
    }
    if (!c->write(c->card, buf, sector, count)) return false;
    if (count == 1) keep(c, sector, buf);
    return true;
}

void sc_forget(struct sector_cache *c) { for (uint32_t i = 0; i < c->sets * SC_WAYS; i++) c->line[i].there = false; }
