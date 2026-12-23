#pragma once
// The connection log "normfs/connections", as the real station writes it: every client and every mesh session that comes, changes its way or goes.
#include <stdbool.h>
#include <stdint.h>
#include "nl_net.h"
bool links_start(struct nl_store *store);                // before the network service: marks the start of this run
void links_net(const struct nl_link *l);                 // nl_net_config.link
struct nl_mesh;
void links_mesh(const struct nl_mesh *m, bool guest);   // guest: the endpoint for a browser from the cloud, with m NULL when it is gone. Else our own:                // often, and before a stream is opened, from the mesh's task: the session must stand in the log first
void links_stream(const struct nl_mesh *m, bool guest, uint16_t local_port, uint16_t mesh_port, const uint8_t id[48], uint64_t stream);       // which mesh stream a connection from 127.0.0.1 is
void links_write(void);                                  // often, from one task that may wait for the card
struct links_info { int open; uint32_t left_out; };      // left_out: connections that were not logged, because the card was behind for long
struct links_info links_info(void);
