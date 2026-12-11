#include "mesh/mesh.h"

/*@ requires \valid_read(d + (0 .. 3));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x31 && d[3] == 0); */
static int mesh_has_magic(const uint8_t *d)
{
    return d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x31 && d[3] == 0;
}

/*@ requires \valid(d + (0 .. 3));
    assigns d[0 .. 3];
    ensures d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x31 && d[3] == 0; */
static void mesh_put_magic(uint8_t *d)
{
    d[0] = 0x4d;
    d[1] = 0x52;
    d[2] = 0x31;
    d[3] = 0;
}

/*@ requires from <= to <= 4096;
    requires \valid(p + (from .. to - 1));
    assigns p[from .. to - 1];
    ensures \forall integer i; from <= i < to ==> p[i] == 0; */
static void mesh_zero_range(uint8_t *p, uint32_t from, uint32_t to)
{
    /*@ loop invariant from <= i <= to;
        loop invariant \forall integer j; from <= j < i ==> p[j] == 0;
        loop assigns i, p[from .. to - 1];
        loop variant to - i; */
    for (uint32_t i = from; i < to; i++) {
        p[i] = 0;
    }
}

/*@ requires from <= to <= 4096;
    requires \valid_read(p + (from .. to - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (\forall integer i; from <= i < to ==> p[i] == 0); */
static int mesh_range_is_zero(const uint8_t *p, uint32_t from, uint32_t to)
{
    /*@ loop invariant from <= i <= to;
        loop invariant \forall integer j; from <= j < i ==> p[j] == 0;
        loop assigns i;
        loop variant to - i; */
    for (uint32_t i = from; i < to; i++) {
        if (p[i] != 0) {
            return 0;
        }
    }
    return 1;
}

uint16_t mesh_flight_length(uint8_t flight)
{
    switch (flight) {
    case 1:
        return 4749;
    case 2:
        return 4537;
    case 3:
        return 3425;
    case 4:
        return 112;
    default:
        return 0;
    }
}

mesh_status mesh_fragment_geometry(uint32_t total, uint32_t index, uint32_t count,
                               uint32_t length, uint32_t mtu)
{
    if (total < 1 || total > MESH_FLIGHT_CAP || total > mtu) {
        return MESH_REJECT;
    }
    if (count != (total + (MESH_CHUNK - 1)) / MESH_CHUNK || index >= count) {
        return MESH_REJECT;
    }
    uint32_t rest = total - index * MESH_CHUNK;
    uint32_t want = rest < MESH_CHUNK ? rest : MESH_CHUNK;
    return length == want ? MESH_OK : MESH_REJECT;
}

uint8_t mesh_datagram_kind(const uint8_t *d, uint32_t len)
{
    if (len < 5 || len > MESH_UDP_CAP || !mesh_has_magic(d)) {
        return 0;
    }
    uint8_t kind = d[4];
    return (kind >= MESH_KIND_PROBE && kind <= MESH_KIND_RECORD) ? kind : 0;
}

/*@ requires \valid_read(d + (0 .. 159));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> d[4] == kind && d[5] == 1 &&
      mesh_be16(d + 6) == 4749; */
static int mesh_initial_prefix(const uint8_t *d, uint8_t kind)
{
    return mesh_has_magic(d) && d[4] == kind && d[5] == 1 &&
           mesh_get_u16(d + 6) == 4749;
}

mesh_status mesh_probe_check(const uint8_t *d, uint32_t len)
{
    if (len != MESH_PROBE_SIZE || !mesh_initial_prefix(d, MESH_KIND_PROBE)) {
        return MESH_REJECT;
    }
    return mesh_range_is_zero(d, 88, 160) ? MESH_OK : MESH_REJECT;
}

mesh_status mesh_cookie_check(const uint8_t *d, uint32_t len)
{
    if (len != MESH_PROBE_SIZE || !mesh_initial_prefix(d, MESH_KIND_COOKIE)) {
        return MESH_REJECT;
    }
    return mesh_range_is_zero(d, 144, 160) ? MESH_OK : MESH_REJECT;
}

void mesh_probe_encode(uint8_t *out, const uint8_t *na,
                     const uint8_t *commitment)
{
    mesh_put_magic(out);
    out[4] = MESH_KIND_PROBE;
    out[5] = 1;
    mesh_put_u16(out + 6, 4749);
    mesh_copy(out + MESH_PROBE_NA_OFFSET, na, MESH_NONCE_SIZE);
    mesh_copy(out + MESH_PROBE_COMMITMENT_OFFSET, commitment, MESH_HASH_SIZE);
    mesh_zero_range(out, 88, 160);
}

void mesh_cookie_encode(uint8_t *out, const uint8_t *na,
                      const uint8_t *commitment, const uint8_t *generation,
                      const uint8_t *tag)
{
    mesh_put_magic(out);
    out[4] = MESH_KIND_COOKIE;
    out[5] = 1;
    mesh_put_u16(out + 6, 4749);
    mesh_copy(out + MESH_PROBE_NA_OFFSET, na, MESH_NONCE_SIZE);
    mesh_copy(out + MESH_PROBE_COMMITMENT_OFFSET, commitment, MESH_HASH_SIZE);
    mesh_copy(out + MESH_COOKIE_GENERATION_OFFSET, generation,
            MESH_GENERATION_SIZE);
    mesh_copy(out + MESH_COOKIE_TAG_OFFSET, tag, MESH_HASH_SIZE);
    mesh_zero_range(out, 144, 160);
}

mesh_status mesh_fragment_decode(const uint8_t *d, uint32_t len, mesh_fragment *out)
{
    if (len < MESH_FRAGMENT_HEADER_SIZE || len > MESH_UDP_CAP ||
        !mesh_has_magic(d) || d[4] != MESH_KIND_FRAGMENT) {
        return MESH_REJECT;
    }
    uint8_t flight = d[5];
    uint8_t index = d[6];
    uint8_t count = d[7];
    uint16_t total = mesh_get_u16(d + 8);
    uint16_t length = mesh_get_u16(d + 10);
    if (flight < 1 || flight > 4 || total != mesh_flight_length(flight)) {
        return MESH_REJECT;
    }
    if (len - MESH_FRAGMENT_HEADER_SIZE != length) {
        return MESH_REJECT;
    }
    if (mesh_fragment_geometry(total, index, count, length, MESH_FLIGHT_CAP) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    if (flight != 1 && !mesh_range_is_zero(d, MESH_FRAGMENT_GENERATION_OFFSET,
                                           MESH_FRAGMENT_HEADER_SIZE)) {
        return MESH_REJECT;
    }
    out->flight = flight;
    out->index = index;
    out->count = count;
    out->total = total;
    out->payload_len = length;
    return MESH_OK;
}

mesh_status mesh_fragment_header_encode(uint8_t *out, uint8_t flight,
                                    uint8_t index, const uint8_t *na,
                                    const uint8_t *commitment,
                                    const uint8_t *generation,
                                    const uint8_t *tag, mesh_fragment *info)
{
    if (flight < 1 || flight > 4) {
        return MESH_REJECT;
    }
    uint32_t total = mesh_flight_length(flight);
    uint32_t count = (total + (MESH_CHUNK - 1)) / MESH_CHUNK;
    if (index >= count) {
        return MESH_REJECT;
    }
    uint32_t rest = total - (uint32_t)index * MESH_CHUNK;
    uint32_t length = rest < MESH_CHUNK ? rest : MESH_CHUNK;
    if (flight != 1 && (!mesh_is_zero(generation, MESH_GENERATION_SIZE) ||
                        !mesh_is_zero(tag, MESH_HASH_SIZE))) {
        return MESH_REJECT;
    }
    info->flight = flight;
    info->index = index;
    info->count = (uint8_t)count;
    info->total = (uint16_t)total;
    info->payload_len = (uint16_t)length;
    mesh_put_magic(out);
    out[4] = MESH_KIND_FRAGMENT;
    out[5] = flight;
    out[6] = index;
    out[7] = (uint8_t)count;
    mesh_put_u16(out + 8, (uint16_t)total);
    mesh_put_u16(out + 10, (uint16_t)length);
    mesh_copy(out + MESH_FRAGMENT_NA_OFFSET, na, MESH_NONCE_SIZE);
    mesh_copy(out + MESH_FRAGMENT_COMMITMENT_OFFSET, commitment, MESH_HASH_SIZE);
    mesh_copy(out + MESH_FRAGMENT_GENERATION_OFFSET, generation,
            MESH_GENERATION_SIZE);
    mesh_copy(out + MESH_FRAGMENT_TAG_OFFSET, tag, MESH_HASH_SIZE);
    /*@ assert header_written: out[4] == 3 && out[5] == flight &&
          out[6] == index && out[7] == count &&
          mesh_be16(out + 8) == total && mesh_be16(out + 10) == length; */
    /*@ assert info_kept: info->flight == flight && info->index == index &&
          info->count == count; */
    return MESH_OK;
}

mesh_status mesh_record_fields_check(uint8_t type, uint8_t direction,
                                 uint64_t number, uint32_t plaintext_len,
                                 uint64_t limit)
{
    if (type < MESH_RECORD_READY || type > MESH_RECORD_CLOSE || direction > 1) {
        return MESH_REJECT;
    }
    if (number >= limit || plaintext_len > MESH_RECORD_MAX_PLAINTEXT) {
        return MESH_REJECT;
    }
    if (type == MESH_RECORD_READY) {
        return (direction == 0 && plaintext_len == 0) ? MESH_OK : MESH_REJECT;
    }
    if (type == MESH_RECORD_READY_ACK || type == MESH_RECORD_REKEY_REQUEST) {
        return (direction == 1 && plaintext_len == 0) ? MESH_OK : MESH_REJECT;
    }
    if (type == MESH_RECORD_PATH_CHALLENGE ||
        type == MESH_RECORD_PATH_RESPONSE) {
        return plaintext_len == 32 ? MESH_OK : MESH_REJECT;
    }
    if (type == MESH_RECORD_CLOSE) {
        return plaintext_len == 1 ? MESH_OK : MESH_REJECT;
    }
    return (plaintext_len > MESH_DATA_HEADER_SIZE &&
            plaintext_len <= MESH_DATA_HEADER_SIZE + MESH_CHUNK)
               ? MESH_OK
               : MESH_REJECT;
}

mesh_status mesh_record_header_encode(uint8_t *out, uint8_t type,
                                  uint8_t direction, const uint8_t *sid,
                                  uint64_t number, uint32_t plaintext_len,
                                  uint64_t limit)
{
    if (mesh_record_fields_check(type, direction, number, plaintext_len,
                               limit) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_put_magic(out);
    out[4] = MESH_KIND_RECORD;
    out[5] = type;
    out[6] = direction;
    out[7] = 0;
    mesh_copy(out + MESH_RECORD_SID_OFFSET, sid, MESH_SID_SIZE);
    mesh_put_u64(out + MESH_RECORD_NUMBER_OFFSET, number);
    mesh_put_u16(out + 64, (uint16_t)plaintext_len);
    return MESH_OK;
}

mesh_status mesh_record_decode(const uint8_t *d, uint32_t len,
                           const uint8_t *expected_sid,
                           uint8_t expected_direction, uint64_t limit,
                           mesh_record *out)
{
    if (len < MESH_RECORD_OVERHEAD || len > MESH_UDP_CAP || !mesh_has_magic(d) ||
        d[4] != MESH_KIND_RECORD || d[7] != 0) {
        return MESH_REJECT;
    }
    uint8_t type = d[5];
    uint8_t direction = d[6];
    uint64_t number = mesh_get_u64(d + MESH_RECORD_NUMBER_OFFSET);
    uint16_t length = mesh_get_u16(d + 64);
    if (direction != expected_direction ||
        !mesh_equal(d + MESH_RECORD_SID_OFFSET, expected_sid, MESH_SID_SIZE)) {
        return MESH_REJECT;
    }
    if (len - MESH_RECORD_OVERHEAD != length) {
        return MESH_REJECT;
    }
    if (mesh_record_fields_check(type, direction, number, length, limit) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    out->type = type;
    out->direction = direction;
    out->number = number;
    out->plaintext_len = length;
    return MESH_OK;
}

void mesh_nonce(uint8_t *out, const uint8_t *iv, uint64_t number)
{
    uint8_t counter[8];
    mesh_put_u64(counter, number);
    /*@ loop invariant 0 <= i <= 4;
        loop invariant \forall integer j; 0 <= j < i ==> out[j] == iv[j];
        loop assigns i, out[0 .. 3];
        loop variant 4 - i; */
    for (uint32_t i = 0; i < 4; i++) {
        out[i] = iv[i];
    }
    /*@ loop invariant 0 <= i <= 8;
        loop invariant \forall integer j; 0 <= j < 4 ==> out[j] == iv[j];
        loop assigns i, out[4 .. 11];
        loop variant 8 - i; */
    for (uint32_t i = 0; i < 8; i++) {
        out[4 + i] = (uint8_t)((uint32_t)(iv[4 + i] ^ counter[i]) & 0xffu);
    }
}

mesh_status mesh_data_decode(const uint8_t *pt, uint32_t len,
                         uint64_t packet_number, uint64_t limit, uint32_t mtu,
                         mesh_data *out)
{
    if (len <= MESH_DATA_HEADER_SIZE || len > MESH_DATA_HEADER_SIZE + MESH_CHUNK) {
        return MESH_REJECT;
    }
    if (pt[0] != 1 || pt[1] != 1) {
        return MESH_REJECT;
    }
    uint64_t base = mesh_get_u64(pt + 2);
    uint16_t total = mesh_get_u16(pt + 10);
    uint8_t index = pt[12];
    uint8_t count = pt[13];
    if (mesh_fragment_geometry(total, index, count, len - MESH_DATA_HEADER_SIZE,
                             mtu) != MESH_OK) {
        return MESH_REJECT;
    }
    if (base >= limit || count > limit - base) {
        return MESH_REJECT;
    }
    if (packet_number < base || packet_number - base != index) {
        return MESH_REJECT;
    }
    out->base = base;
    out->total = total;
    out->index = index;
    out->count = count;
    out->payload_len = (uint16_t)(len - MESH_DATA_HEADER_SIZE);
    return MESH_OK;
}

mesh_status mesh_data_header_encode(uint8_t *out, uint64_t base, uint32_t total,
                                uint32_t index, uint64_t limit, uint32_t mtu,
                                mesh_data *info)
{
    if (total < 1 || total > MESH_FLIGHT_CAP || total > mtu) {
        return MESH_REJECT;
    }
    uint32_t count = (total + (MESH_CHUNK - 1)) / MESH_CHUNK;
    if (index >= count || base >= limit || count > limit - base) {
        return MESH_REJECT;
    }
    uint32_t rest = total - index * MESH_CHUNK;
    uint32_t length = rest < MESH_CHUNK ? rest : MESH_CHUNK;
    out[0] = 1;
    out[1] = 1;
    mesh_put_u64(out + 2, base);
    mesh_put_u16(out + 10, (uint16_t)total);
    out[12] = (uint8_t)index;
    out[13] = (uint8_t)count;
    info->base = base;
    info->total = (uint16_t)total;
    info->index = (uint8_t)index;
    info->count = (uint8_t)count;
    info->payload_len = (uint16_t)length;
    return MESH_OK;
}
