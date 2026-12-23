// The board's kin_core.c behind the same pipe as ref/. Run with a word: for tests of broken commands, writes nothing.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "kin_core.h"
static void out(const uint8_t *b, uint32_t n) { fwrite(&n, 4, 1, stdout); fwrite(b, 1, n, stdout); }
int main(void)
{
    static uint8_t b[20000]; const struct st_stamp t = {11, 22, 33, 0}; const uint8_t id[] = {1, 2};
    size_t n = kin_model(b, sizeof b, NULL); if (!n || kin_model(b, n - 1, NULL)) return 1; out(b, (uint32_t)kin_model(b, sizeof b, NULL));
    struct kin *k = malloc(kin_size()); uint32_t l;
    while (fread(&l, 4, 1, stdin) == 1) {
        uint8_t *c = malloc(l); if (fread(c, 1, l, stdin) != l) return 1;
        kin_solve(k, c, l); n = kin_result(k, b, sizeof b, &t, id, 2);
        uint8_t *small = malloc(n); if (kin_result(k, small, n, &t, id, 2) != n || memcmp(small, b, n)) return 1;       // exactly enough
        for (size_t j = 0; j < n; j += 7) if (kin_result(k, small, j, &t, id, 2)) return 1;
        free(small); out(b, (uint32_t)n); free(c);
    }
    fprintf(stderr, "%u B for struct kin\n", (unsigned)kin_size()); free(k); return 0;
}
