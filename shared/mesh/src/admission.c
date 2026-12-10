#include "internal.h"
#include "mesh/crypto.h"

static const uint8_t MESH_A_FLIGHT[14] = {
    0x6d, 0x65, 0x73, 0x68, 0x2d, 0x66, 0x6c, 0x69, 0x67, 0x68, 0x74, 0x2d, 0x72, 0x31};
static const uint8_t MESH_A_PATH[12] = {
    0x6d, 0x65, 0x73, 0x68, 0x2d, 0x70, 0x61, 0x74, 0x68, 0x2d, 0x72, 0x31};
static const uint8_t MESH_A_COOKIE[14] = {
    0x6d, 0x65, 0x73, 0x68, 0x2d, 0x63, 0x6f, 0x6f, 0x6b, 0x69, 0x65, 0x2d, 0x72, 0x31};

void mesh_flight_commitment(uint8_t *out, uint8_t flight,
                            const uint8_t *logical, uint32_t len)
{
    uint8_t prefix[29];
    prefix[0] = 0;
    prefix[1] = 3;
    mesh_put_field(prefix, 2, MESH_A_FLIGHT, 14);
    mesh_put_u32(prefix + 20, 1);
    prefix[24] = flight;
    mesh_put_u32(prefix + 25, len);
    mesh_crypto_sha384_2(out, prefix, 29, logical, len);
}

mesh_status mesh_fragment_encode(uint8_t *out, uint32_t *written,
                                 uint8_t flight, uint8_t index,
                                 const uint8_t *logical, uint32_t len,
                                 const uint8_t *na, const uint8_t *commitment,
                                 const uint8_t *generation, const uint8_t *tag)
{
    mesh_fragment info;

    if (flight < 1 || flight > 4 || len != mesh_flight_length(flight)) {
        return MESH_REJECT;
    }
    if (mesh_fragment_header_encode(out, flight, index, na, commitment,
                                    generation, tag, &info) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_copy(out + MESH_FRAGMENT_HEADER_SIZE,
              logical + (uint32_t)info.index * MESH_CHUNK, info.payload_len);
    *written = MESH_FRAGMENT_HEADER_SIZE + info.payload_len;
    return MESH_OK;
}

void mesh_assembly_reset(mesh_assembly *a)
{
    a->active = 0;
    a->complete = 0;
    a->flight = 0;
    a->count = 0;
    a->total = 0;
    a->deadline = 0;
    /*@ loop invariant 0 <= i <= MESH_MAX_FRAGMENTS;
        loop assigns i, a->have[0 .. MESH_MAX_FRAGMENTS - 1];
        loop variant MESH_MAX_FRAGMENTS - i; */
    for (uint32_t i = 0; i < MESH_MAX_FRAGMENTS; i++) {
        a->have[i] = 0;
    }
}

mesh_status mesh_assembly_start(mesh_assembly *a, uint8_t flight,
                                const uint8_t *na, const uint8_t *commitment,
                                uint64_t deadline)
{
    uint16_t total;

    mesh_assembly_reset(a);
    if (flight < 1 || flight > 4) {
        return MESH_REJECT;
    }
    total = mesh_flight_length(flight);
    mesh_copy(a->na, na, MESH_NONCE_SIZE);
    mesh_copy(a->commitment, commitment, MESH_HASH_SIZE);
    a->deadline = deadline;
    a->flight = flight;
    a->total = total;
    a->count = (uint8_t)((total + (MESH_CHUNK - 1)) / MESH_CHUNK);
    a->active = 1;
    return MESH_OK;
}

/* 1 when every position of the flight has arrived. */
/*@ requires mesh_assembly_valid(a) && a->active == 1;
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_assembly_full(const mesh_assembly *a)
{
    /*@ loop invariant 0 <= i <= a->count;
        loop assigns i;
        loop variant a->count - i; */
    for (uint32_t i = 0; i < a->count; i++) {
        if (!a->have[i]) {
            return 0;
        }
    }
    return 1;
}

mesh_status mesh_assembly_add(mesh_assembly *a, const uint8_t *d, uint32_t len,
                              uint64_t now)
{
    mesh_fragment f;
    uint8_t digest[48];
    uint32_t off;

    if (!a->active || a->complete || now >= a->deadline) {
        return MESH_REJECT;
    }
    if (mesh_fragment_decode(d, len, &f) != MESH_OK || f.flight != a->flight ||
        !mesh_equal(d + MESH_FRAGMENT_NA_OFFSET, a->na, MESH_NONCE_SIZE) ||
        !mesh_equal(d + MESH_FRAGMENT_COMMITMENT_OFFSET, a->commitment,
                    MESH_HASH_SIZE)) {
        return MESH_REJECT;
    }
    off = (uint32_t)f.index * MESH_CHUNK;
    if (a->have[f.index]) {
        /* The first bytes at a position stay; only an exact repeat passes. */
        return mesh_equal(a->data + off, d + MESH_FRAGMENT_HEADER_SIZE,
                          f.payload_len)
                   ? MESH_OK
                   : MESH_REJECT;
    }
    mesh_copy(a->data + off, d + MESH_FRAGMENT_HEADER_SIZE, f.payload_len);
    a->have[f.index] = 1;
    if (!mesh_assembly_full(a)) {
        return MESH_OK;
    }
    mesh_flight_commitment(digest, a->flight, a->data, a->total);
    if (!mesh_equal(digest, a->commitment, MESH_HASH_SIZE)) {
        mesh_assembly_reset(a);
        return MESH_REJECT;
    }
    a->complete = 1;
    return MESH_OK;
}

mesh_status mesh_path_encode(uint8_t *out, uint32_t *written,
                             const uint8_t *socket_id, uint32_t interface_index,
                             uint8_t family, const uint8_t *local,
                             uint16_t local_port, const uint8_t *remote,
                             uint16_t remote_port, const uint8_t *label,
                             uint32_t label_len)
{
    uint8_t field[17];
    uint32_t n;
    uint32_t off;

    if ((family != 4 && family != 6) || interface_index == 0 ||
        local_port == 0 || remote_port == 0 ||
        label_len > MESH_RELAY_LABEL_MAX) {
        return MESH_REJECT;
    }
    n = family == 4 ? 4 : 16;
    out[0] = 0;
    out[1] = 8;
    mesh_put_field(out, 2, MESH_A_PATH, 12);
    mesh_put_field(out, 18, socket_id, 16);
    mesh_put_u32(field, interface_index);
    mesh_put_field(out, 38, field, 4);
    field[0] = family;
    mesh_copy(field + 1, local, n);
    mesh_put_field(out, 46, field, n + 1);
    off = 51 + n;
    mesh_put_u16(field, local_port);
    mesh_put_field(out, off, field, 2);
    off += 6;
    field[0] = family;
    mesh_copy(field + 1, remote, n);
    mesh_put_field(out, off, field, n + 1);
    off += 5 + n;
    mesh_put_u16(field, remote_port);
    mesh_put_field(out, off, field, 2);
    off += 6;
    mesh_put_field(out, off, label, label_len);
    *written = off + 4 + label_len;
    return MESH_OK;
}

/*@ requires \valid(p + (0 .. n - 1));
    assigns p[0 .. n - 1];
    ensures \forall integer i; 0 <= i < n ==> p[i] == 0; */
static void mesh_zero(uint8_t *p, uint32_t n)
{
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==> p[j] == 0;
        loop assigns i, p[0 .. n - 1];
        loop variant n - i; */
    for (uint32_t i = 0; i < n; i++) {
        p[i] = 0;
    }
}

mesh_status mesh_path_decode(const uint8_t *d, uint32_t len, mesh_path *out)
{
    uint8_t family;
    uint32_t n;
    uint32_t if_idx;
    uint16_t lport;
    uint16_t rport;
    uint32_t label_len;

    if (len < 80 || len > MESH_PATH_MAX_SIZE || d[0] != 0 || d[1] != 8 ||
        mesh_get_u32(d + 2) != 12 || !mesh_equal(d + 6, MESH_A_PATH, 12) ||
        mesh_get_u32(d + 18) != 16 || mesh_get_u32(d + 38) != 4) {
        return MESH_REJECT;
    }
    family = d[50];
    if (family != 4 && family != 6) {
        return MESH_REJECT;
    }
    n = family == 4 ? 4u : 16u;
    if (len < 72u + 2u * n || mesh_get_u32(d + 46) != n + 1u ||
        mesh_get_u32(d + 51 + n) != 2 ||
        mesh_get_u32(d + 57 + n) != n + 1u || d[61 + n] != family ||
        mesh_get_u32(d + 62 + 2u * n) != 2) {
        return MESH_REJECT;
    }
    label_len = mesh_get_u32(d + 68 + 2u * n);
    if_idx = mesh_get_u32(d + 42);
    lport = mesh_get_u16(d + 55 + n);
    rport = mesh_get_u16(d + 66 + 2u * n);
    if (label_len > MESH_RELAY_LABEL_MAX || len != 72u + 2u * n + label_len ||
        if_idx == 0 || lport == 0 || rport == 0) {
        return MESH_REJECT;
    }
    mesh_zero(out->local, 16);
    mesh_zero(out->remote, 16);
    mesh_zero(out->label, MESH_RELAY_LABEL_MAX);
    mesh_copy(out->socket_id, d + 22, 16);
    out->interface_index = if_idx;
    out->family = family;
    mesh_copy(out->local, d + 51, n);
    out->local_port = lport;
    mesh_copy(out->remote, d + 62 + n, n);
    out->remote_port = rport;
    mesh_copy(out->label, d + 72 + 2u * n, label_len);
    out->label_len = label_len;
    return MESH_OK;
}

void mesh_cookie_keys_init(mesh_cookie_keys *k)
{
    mesh_crypto_wipe(k->secret[0], 32);
    mesh_crypto_wipe(k->secret[1], 32);
    k->live[0] = 0;
    k->live[1] = 0;
    k->expires[0] = 0;
    k->expires[1] = 0;
    k->born = 0;
    k->issued = 0;
}

mesh_status mesh_cookie_keys_refresh(mesh_cookie_keys *k, uint64_t now)
{
    if (k->live[0] && now < k->born) {
        /* The clock went backwards: end every generation. */
        mesh_crypto_wipe(k->secret[0], 32);
        mesh_crypto_wipe(k->secret[1], 32);
        k->live[0] = 0;
        k->live[1] = 0;
    } else {
        if (k->live[1] && now >= k->expires[1]) {
            mesh_crypto_wipe(k->secret[1], 32);
            k->live[1] = 0;
        }
        if (k->live[0] && now >= k->expires[0]) {
            mesh_crypto_wipe(k->secret[0], 32);
            k->live[0] = 0;
        }
    }
    if (k->live[0] && now - k->born < MESH_COOKIE_ROTATE_MS) {
        return MESH_OK;
    }
    if (k->issued == UINT64_MAX || now > UINT64_MAX - MESH_COOKIE_VALID_MS) {
        return MESH_REJECT;
    }
    if (k->live[0]) {
        mesh_copy(k->secret[1], k->secret[0], 32);
        mesh_copy(k->generation[1], k->generation[0], MESH_GENERATION_SIZE);
        k->expires[1] = k->expires[0];
        k->live[1] = 1;
        k->live[0] = 0;
    }
    if (mesh_crypto_random(k->secret[0], 32) != MESH_OK) {
        mesh_crypto_wipe(k->secret[0], 32);
        mesh_crypto_wipe(k->secret[1], 32);
        k->live[1] = 0;
        return MESH_REJECT;
    }
    k->issued += 1;
    mesh_put_u64(k->generation[0], k->issued);
    k->born = now;
    k->expires[0] = now + MESH_COOKIE_VALID_MS;
    k->live[0] = 1;
    return MESH_OK;
}

/* tag = HMAC(secret, E("mesh-cookie-r1", node, boot, generation, path,
                        flight = 1, length = 4749, na, commitment)) */
/*@ requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid(tag + (0 .. 47));
    requires \valid_read(secret + (0 .. 31));
    requires \valid_read(node_id + (0 .. 47));
    requires \valid_read(boot_id + (0 .. 31));
    requires \valid_read(generation + (0 .. 7));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid_read(na + (0 .. 31));
    requires \valid_read(commitment + (0 .. 47));
    requires \separated(tag + (0 .. 47), secret + (0 .. 31));
    assigns tag[0 .. 47]; */
static void mesh_cookie_tag(uint8_t *tag, const uint8_t *secret,
                            const uint8_t *node_id, const uint8_t *boot_id,
                            const uint8_t *generation, const uint8_t *path,
                            uint32_t path_len, const uint8_t *na,
                            const uint8_t *commitment)
{
    uint8_t input[400];
    uint8_t field[2];
    uint32_t off;

    input[0] = 0;
    input[1] = 9;
    mesh_put_field(input, 2, MESH_A_COOKIE, 14);
    mesh_put_field(input, 20, node_id, 48);
    mesh_put_field(input, 72, boot_id, MESH_BOOT_ID_SIZE);
    mesh_put_field(input, 108, generation, MESH_GENERATION_SIZE);
    mesh_put_field(input, 120, path, path_len);
    off = 124 + path_len;
    field[0] = 1;
    mesh_put_field(input, off, field, 1);
    off += 5;
    mesh_put_u16(field, (uint16_t)MESH_M1_SIZE);
    mesh_put_field(input, off, field, 2);
    off += 6;
    mesh_put_field(input, off, na, MESH_NONCE_SIZE);
    off += 36;
    mesh_put_field(input, off, commitment, MESH_HASH_SIZE);
    off += 52;
    mesh_crypto_hmac_sha384(tag, secret, 32, input, off);
}

mesh_status mesh_cookie_issue(const mesh_cookie_keys *k, uint8_t *out,
                              const uint8_t *probe, uint32_t len,
                              const uint8_t *node_id, const uint8_t *boot_id,
                              const uint8_t *path, uint32_t path_len,
                              uint64_t now)
{
    uint8_t tag[48];

    if (mesh_probe_check(probe, len) != MESH_OK || !k->live[0] ||
        now >= k->expires[0]) {
        return MESH_REJECT;
    }
    mesh_cookie_tag(tag, k->secret[0], node_id, boot_id, k->generation[0], path,
                    path_len, probe + MESH_PROBE_NA_OFFSET,
                    probe + MESH_PROBE_COMMITMENT_OFFSET);
    mesh_cookie_encode(out, probe + MESH_PROBE_NA_OFFSET,
                       probe + MESH_PROBE_COMMITMENT_OFFSET, k->generation[0],
                       tag);
    return MESH_OK;
}

mesh_status mesh_cookie_verify(const mesh_cookie_keys *k,
                               const uint8_t *fragment, uint32_t len,
                               const uint8_t *node_id, const uint8_t *boot_id,
                               const uint8_t *path, uint32_t path_len,
                               uint64_t now)
{
    mesh_fragment f;
    uint8_t tag[48];
    uint32_t g;

    if (mesh_fragment_decode(fragment, len, &f) != MESH_OK || f.flight != 1) {
        return MESH_REJECT;
    }
    if (k->live[0] && now < k->expires[0] &&
        mesh_equal(fragment + MESH_FRAGMENT_GENERATION_OFFSET, k->generation[0],
                   MESH_GENERATION_SIZE)) {
        g = 0;
    } else if (k->live[1] && now < k->expires[1] &&
               mesh_equal(fragment + MESH_FRAGMENT_GENERATION_OFFSET,
                          k->generation[1], MESH_GENERATION_SIZE)) {
        g = 1;
    } else {
        return MESH_REJECT;
    }
    mesh_cookie_tag(tag, k->secret[g], node_id, boot_id, k->generation[g], path,
                    path_len, fragment + MESH_FRAGMENT_NA_OFFSET,
                    fragment + MESH_FRAGMENT_COMMITMENT_OFFSET);
    return mesh_crypto_equal(tag, fragment + MESH_FRAGMENT_TAG_OFFSET, 48)
               ? MESH_OK
               : MESH_REJECT;
}

void mesh_bucket_init(mesh_bucket *b, uint32_t capacity, uint64_t interval_ms,
                      uint64_t now)
{
    b->capacity = capacity;
    b->tokens = capacity;
    b->interval_ms = interval_ms;
    b->last = now;
}

mesh_status mesh_bucket_take(mesh_bucket *b, uint64_t now)
{
    if (now > b->last) {
        uint64_t earned = (now - b->last) / b->interval_ms;
        if (earned >= b->capacity - b->tokens) {
            b->tokens = b->capacity;
            b->last = now;
        } else {
            b->tokens += (uint32_t)earned;
            b->last += earned * b->interval_ms;
        }
    }
    if (b->tokens == 0) {
        return MESH_REJECT;
    }
    b->tokens -= 1;
    return MESH_OK;
}
