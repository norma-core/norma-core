#include <stddef.h>
#include "mesh/crypto.h"
#include "mesh/mesh.h"

size_t mesh_ffi_sizeof_path(void) { return sizeof(mesh_path); }
size_t mesh_ffi_alignof_path(void) { return _Alignof(mesh_path); }

size_t mesh_ffi_sizeof_data(void) { return sizeof(mesh_data); }
size_t mesh_ffi_alignof_data(void) { return _Alignof(mesh_data); }

size_t mesh_ffi_sizeof_node(void) { return sizeof(mesh_node); }
size_t mesh_ffi_alignof_node(void) { return _Alignof(mesh_node); }

size_t mesh_ffi_sizeof_link(void) { return sizeof(mesh_link); }
size_t mesh_ffi_alignof_link(void) { return _Alignof(mesh_link); }

size_t mesh_ffi_sizeof_entry(void) { return sizeof(mesh_entry); }
size_t mesh_ffi_alignof_entry(void) { return _Alignof(mesh_entry); }

size_t mesh_ffi_sizeof_relay_candidate(void) { return sizeof(mesh_relay_candidate); }
size_t mesh_ffi_alignof_relay_candidate(void) { return _Alignof(mesh_relay_candidate); }

size_t mesh_ffi_sizeof_relay_peers(void) { return sizeof(mesh_relay_peers); }
size_t mesh_ffi_alignof_relay_peers(void) { return _Alignof(mesh_relay_peers); }

size_t mesh_ffi_sizeof_relay_slot(void) { return sizeof(mesh_relay_slot); }
size_t mesh_ffi_alignof_relay_slot(void) { return _Alignof(mesh_relay_slot); }

size_t mesh_ffi_sizeof_relay(void) { return sizeof(mesh_relay); }
size_t mesh_ffi_alignof_relay(void) { return _Alignof(mesh_relay); }

void mesh_ffi_node_wipe(mesh_node *n)
{
    mesh_crypto_wipe((uint8_t *)n, (uint32_t)sizeof(*n));
}

void mesh_ffi_relay_wipe(mesh_relay *r, mesh_relay_slot *slots,
                         uint32_t slot_count)
{
    mesh_crypto_wipe((uint8_t *)r, (uint32_t)sizeof(*r));
    for (uint32_t i = 0; i < slot_count; i++) {
        mesh_crypto_wipe((uint8_t *)&slots[i], (uint32_t)sizeof(slots[i]));
    }
}
