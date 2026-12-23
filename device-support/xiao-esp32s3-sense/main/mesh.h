#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// The project's public relay: for peers outside the home network. It sees our id, our internet address and who talks to us, but no content.
// NULL: home network only.
#define MESH_RELAY_HOST "mesh.normacore.dev"
#define MESH_RELAY_PORT 443

bool mesh_start(uint16_t udp_port, uint16_t normfs_port, uint16_t web_port);     // call it with Wi-Fi on: the first start makes the secret identity
const uint8_t *mesh_id(void);            // 48 bytes, NULL: the mesh is not running
int mesh_connected(void);
const char *mesh_state(void);            // for the log
void mesh_tick(void);                    // often, from a task that may wait: looks up the relay and our own address
void mesh_keys(const uint8_t **sign, const uint8_t **contact);             // public ones, 1952 and 1184 bytes; only when mesh_id gives something
bool mesh_sign(const uint8_t *msg, size_t n, uint8_t *sig);                // 3309 bytes; 24 kB of stack
void mesh_print_invite(void);            // SECRET: who has it gets in
