#define _GNU_SOURCE
#define _DARWIN_C_SOURCE
#define _POSIX_C_SOURCE 200809L

#include <stddef.h>
#include <stdint.h>

#if defined(_WIN32)
#include <windows.h>
#else
#include <fcntl.h>
#include <sys/file.h>
#include <time.h>
#endif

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

size_t mesh_ffi_sizeof_stream_header(void) { return sizeof(mesh_stream_header); }
size_t mesh_ffi_alignof_stream_header(void) { return _Alignof(mesh_stream_header); }

void mesh_ffi_node_offsets(size_t out[6])
{
    out[0] = offsetof(mesh_node, node_id);
    out[1] = offsetof(mesh_node, boot_id);
    out[2] = offsetof(mesh_node, cookies);
    out[3] = offsetof(mesh_node, work);
    out[4] = offsetof(mesh_node, cookie_work);
    out[5] = offsetof(mesh_node, failures);
}

void mesh_ffi_link_offsets(size_t out[9])
{
    out[0] = offsetof(mesh_link, pair);
    out[1] = offsetof(mesh_link, local_is_a);
    out[2] = offsetof(mesh_link, seed);
    out[3] = offsetof(mesh_link, peer_pk);
    out[4] = offsetof(mesh_link, path);
    out[5] = offsetof(mesh_link, active_path);
    out[6] = offsetof(mesh_link, floor);
    out[7] = offsetof(mesh_link, session);
    out[8] = offsetof(mesh_link, resp);
}

void mesh_ffi_relay_offsets(size_t out[6])
{
    out[0] = offsetof(mesh_relay, boot_id);
    out[1] = offsetof(mesh_relay, cookies);
    out[2] = offsetof(mesh_relay, work);
    out[3] = offsetof(mesh_relay, total_pkts);
    out[4] = offsetof(mesh_relay, total_bytes);
    out[5] = offsetof(mesh_relay, slot_pkt_cap);
}

void mesh_ffi_relay_slot_offsets(size_t out[7])
{
    out[0] = offsetof(mesh_relay_slot, active);
    out[1] = offsetof(mesh_relay_slot, expires);
    out[2] = offsetof(mesh_relay_slot, ip);
    out[3] = offsetof(mesh_relay_slot, circuit_id);
    out[4] = offsetof(mesh_relay_slot, node_id);
    out[5] = offsetof(mesh_relay_slot, fwd_pkts);
    out[6] = offsetof(mesh_relay_slot, fwd_bytes);
}

void mesh_ffi_stream_header_offsets(size_t out[8])
{
    out[0] = offsetof(mesh_stream_header, flags);
    out[1] = offsetof(mesh_stream_header, port);
    out[2] = offsetof(mesh_stream_header, stream_id);
    out[3] = offsetof(mesh_stream_header, seq);
    out[4] = offsetof(mesh_stream_header, ack_next);
    out[5] = offsetof(mesh_stream_header, sack_bits);
    out[6] = offsetof(mesh_stream_header, rwnd_segs);
    out[7] = offsetof(mesh_stream_header, payload_len);
}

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

void mesh_ffi_link_abort_attempt(mesh_link *l, uint64_t restore_floor)
{
    mesh_initiator_wipe(&l->init);
    mesh_responder_wipe(&l->resp);
    mesh_assembly_reset(&l->in);
    mesh_crypto_wipe(l->generation, MESH_GENERATION_SIZE);
    mesh_crypto_wipe(l->tag, MESH_HASH_SIZE);
    l->phase = 0;
    l->out_flight = 0;
    l->out_index = 0;
    l->out_count = 0;
    l->floor = restore_floor;
}

int mesh_ffi_continuous_ms(uint64_t *out_ms)
{
    if (out_ms == NULL) {
        return -1;
    }
#if defined(_WIN32)
    *out_ms = (uint64_t)GetTickCount64();
    return 0;
#else
    struct timespec ts;
#if defined(CLOCK_BOOTTIME)
    if (clock_gettime(CLOCK_BOOTTIME, &ts) == 0 && ts.tv_sec >= 0) {
        *out_ms = (uint64_t)ts.tv_sec * 1000ULL +
                  (uint64_t)(ts.tv_nsec / 1000000L);
        return 0;
    }
#endif
#if defined(CLOCK_MONOTONIC)
    /* On macOS >= 10.12, CLOCK_MONOTONIC uses mach_continuous_time() and
       continues advancing while the machine is suspended. */
    if (clock_gettime(CLOCK_MONOTONIC, &ts) == 0 && ts.tv_sec >= 0) {
        *out_ms = (uint64_t)ts.tv_sec * 1000ULL +
                  (uint64_t)(ts.tv_nsec / 1000000L);
        return 0;
    }
#endif
    return -1;
#endif
}

#if defined(_WIN32)
int mesh_ffi_try_lock_handle(void *handle)
{
    OVERLAPPED ov;
    if (handle == NULL || handle == INVALID_HANDLE_VALUE) {
        return -1;
    }
    ZeroMemory(&ov, sizeof(ov));
    return LockFileEx((HANDLE)handle,
                      LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1,
                      0, &ov)
               ? 0
               : -1;
}
#else
int mesh_ffi_try_lock_fd(int fd)
{
    if (fd < 0) {
        return -1;
    }
    return flock(fd, LOCK_EX | LOCK_NB) == 0 ? 0 : -1;
}

int mesh_ffi_o_nofollow(void)
{
#if defined(O_NOFOLLOW)
    return (int)O_NOFOLLOW;
#else
    return 0;
#endif
}
#endif
