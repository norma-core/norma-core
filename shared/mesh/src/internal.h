/* Helpers shared between source files; not part of the interface. */
#ifndef MESH_INTERNAL_H
#define MESH_INTERNAL_H

#include "mesh/mesh.h"

/* One tuple field: its four-byte length, then its bytes. */
/*@ requires off <= 16384 && n <= 16384;
    requires \valid(out + (off .. off + 4 + n - 1));
    requires \valid_read(src + (0 .. n - 1));
    requires \separated(out + (off .. off + 4 + n - 1), src + (0 .. n - 1));
    assigns out[off .. off + 4 + n - 1];
    ensures mesh_be32(out + off) == n;
    ensures \forall integer i; 0 <= i < n ==> out[off + 4 + i] == src[i]; */
void mesh_put_field(uint8_t *out, uint32_t off, const uint8_t *src, uint32_t n);

#endif
