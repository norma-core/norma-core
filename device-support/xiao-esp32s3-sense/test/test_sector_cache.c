// Millions of random reads and writes against a pretended card that also fails: what is read is always what the card holds.
// gcc -g -O1 -fsanitize=address,undefined -Imain test/test_sector_cache.c main/sector_cache.c -o /tmp/tsc && /tmp/tsc
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "sector_cache.h"
#define N 4000
static uint8_t card[N][512];
static bool rd(void *a, uint8_t *b, uint32_t s, uint32_t n) { (void)a; if (rand() % 97 == 0) { memset(b, 0xEE, 512); return false; } memcpy(b, card[s], n * 512); return true; }
static bool wr(void *a, const uint8_t *b, uint32_t s, uint32_t n)        // a failed write may have changed a part
{
    (void)a;
    uint32_t good = rand() % 97 ? n : (uint32_t)rand() % (n + 1);
    memcpy(card[s], b, good * 512);
    if (good == n) return true;
    if (rand() % 2) memset(card[s + good], rand(), 512);
    return false;
}
int main(void)
{
    static uint8_t data[64 * SC_WAYS * 512], b[40 * 512];
    struct sector_cache c = {.sets = 64, .data = data, .line = calloc(64 * SC_WAYS, sizeof *c.line), .read = rd, .write = wr, .clock = 0xFFFF0000u};
    long checks = 0;
    for (long i = 0; i < 3000000; i++) {
        uint32_t near = rand() % 3 ? 300 : N, s = (uint32_t)rand() % near, n = rand() % 3 ? 1 : 1 + (uint32_t)rand() % 32;
        if (s + n > N) n = N - s;
        if (rand() % 3) {
            if (sc_read(&c, b, s, n)) { checks++; if (memcmp(b, card[s], n * 512)) return printf("WRONG at %ld: sector %u + %u\n", i, s, n), 1; }
        } else {
            for (uint32_t k = 0; k < n; k++) memset(b + k * 512, rand(), 512);
            sc_write(&c, b, s, n);
        }
        if (rand() % 100000 == 0) sc_forget(&c);
    }
    printf("sector cache: %ld reads right, %u from memory, %u from the card\n", checks, c.hits, c.misses);
    free(c.line);
    return 0;
}
