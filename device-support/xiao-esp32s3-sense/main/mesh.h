#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// A relay is for peers outside the home network. It sees our id, our internet address and who talks to us, but no content.
struct config_mesh;
bool mesh_start(const struct config_mesh *c, uint16_t normfs_port, uint16_t web_port, uint16_t files_port);     // files_port: what a browser from the cloud may read. Call it with Wi-Fi on: the first start makes the secret identity
uint16_t mesh_port(void);                // UDP
const uint8_t *mesh_id(void);            // 48 bytes, NULL: the mesh is not running
const uint8_t *mesh_viewer_id(void);     // our temporary identity for a browser from the cloud: the present or the last one
int mesh_connected(void);
const char *mesh_state(void);            // for the log
void mesh_tick(void);                    // often, from a task that may wait: looks up the relay and our own address
void mesh_keys(const uint8_t **sign, const uint8_t **contact);             // public ones, 1952 and 1184 bytes; only when mesh_id gives something
bool mesh_sign(const uint8_t *msg, size_t n, uint8_t *sig);                // 3309 bytes; 24 kB of stack
void mesh_print_invite(void);            // SECRET: who has it gets in
