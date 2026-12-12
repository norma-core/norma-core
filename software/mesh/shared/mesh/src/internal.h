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

/* Handshake datagram (cookie or fragment) already routed to link l. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(event);
    requires \separated(n, l, event);
    requires \separated(l, d + (0 .. len - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(event, d + (0 .. len - 1));
    requires \separated(event, path + (0 .. path_len - 1));
    assigns n->work, n->cookie_work.tokens, n->cookie_work.last, *l, *event;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_FLOOR ||
      *event == MESH_LINK_CONNECTED; */
mesh_status mesh_link_step(mesh_node *n, mesh_link *l, const uint8_t *d,
                           uint32_t len, const uint8_t *path, uint32_t path_len,
                           uint8_t *event, uint64_t now);

/* Record datagram already routed to link l. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(pt + (0 .. cap - 1));
    requires \valid(pt_len);
    requires \valid(event);
    requires \separated(n, l, pt + (0 .. cap - 1), pt_len, event);
    requires \separated(d + (0 .. len - 1), n, l, pt + (0 .. cap - 1), pt_len,
                        event);
    requires \separated(path + (0 .. path_len - 1), n, l, pt + (0 .. cap - 1),
                        pt_len, event);
    assigns n->failures, *l, pt[0 .. cap - 1], *pt_len, *event;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_DATA ||
      *event == MESH_LINK_CONNECTED || *event == MESH_LINK_MIGRATED ||
      *event == MESH_LINK_CLOSED;
    ensures *pt_len == \old(*pt_len) || *pt_len <= cap; */
mesh_status mesh_link_record(mesh_node *n, mesh_link *l, const uint8_t *d,
                             uint32_t len, const uint8_t *path,
                             uint32_t path_len, uint8_t *pt, uint32_t cap,
                             uint32_t *pt_len, uint8_t *event, uint64_t now);

#endif
