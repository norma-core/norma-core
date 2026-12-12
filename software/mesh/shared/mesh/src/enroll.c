#include "internal.h"
#include "mesh/crypto.h"

static const uint8_t MESH_ENROLL_COOKIE_DOMAIN[21] = {
    'm', 'e', 's', 'h', '-', 'e', 'n', 'r', 'o', 'l', 'l',
    '-', 'c', 'o', 'o', 'k', 'i', 'e', '-', 'r', '1'};

static const uint8_t MESH_ENROLL_INVITE_DOMAIN[14] = {
    'm', 'e', 's', 'h', '-', 'i', 'n', 'v', 'i', 't', 'e', '-', 'r', '1'};

/*@ requires \valid_read(d + (0 .. 3));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x50 && d[3] == 0); */
static int mesh_enroll_has_magic(const uint8_t *d)
{
    return d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x50 && d[3] == 0;
}

/*@ requires \valid(d + (0 .. 3));
    assigns d[0 .. 3];
    ensures d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x50 && d[3] == 0; */
static void mesh_enroll_put_magic(uint8_t *d)
{
    d[0] = 0x4d;
    d[1] = 0x52;
    d[2] = 0x50;
    d[3] = 0;
}

/*@ requires from <= to <= MESH_UDP_CAP;
    requires \valid(p + (from .. to - 1));
    assigns p[from .. to - 1];
    ensures \forall integer i; from <= i < to ==> p[i] == 0; */
static void mesh_enroll_zero_range(uint8_t *p, uint32_t from, uint32_t to)
{
    /*@ loop invariant from <= i <= to;
        loop invariant \forall integer j; from <= j < i ==> p[j] == 0;
        loop assigns i, p[from .. to - 1];
        loop variant to - i; */
    for (uint32_t i = from; i < to; i++) {
        p[i] = 0;
    }
}

/*@ requires from <= to <= MESH_UDP_CAP;
    requires \valid_read(p + (from .. to - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (\forall integer i; from <= i < to ==> p[i] == 0); */
static int mesh_enroll_range_is_zero(const uint8_t *p, uint32_t from,
                                     uint32_t to)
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

uint8_t mesh_enroll_datagram_kind(const uint8_t *d, uint32_t len)
{
    uint8_t kind;

    if (len < 5 || len > MESH_RELAY_MAX_INNER || !mesh_enroll_has_magic(d)) {
        return 0;
    }
    kind = d[4];
    if ((kind == MESH_ENROLL_KIND_PROBE || kind == MESH_ENROLL_KIND_COOKIE) &&
        len == MESH_ENROLL_HELLO_SIZE) {
        return kind;
    }
    if (kind == MESH_ENROLL_KIND_PUSH && len == MESH_ENROLL_PUSH_SIZE) {
        return kind;
    }
    if (kind == MESH_ENROLL_KIND_REPLY && len == MESH_ENROLL_REPLY_SIZE) {
        return kind;
    }
    return 0;
}

/* tag = HMAC(secret, E("mesh-enroll-cookie-r1", boot_id, generation, path,
                        sender_id, target_id, nonce)) */
/*@ requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid(tag + (0 .. 47));
    requires \valid_read(secret + (0 .. 31));
    requires \valid_read(boot_id + (0 .. 31));
    requires \valid_read(generation + (0 .. 7));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid_read(sender_id + (0 .. 47));
    requires \valid_read(target_id + (0 .. 47));
    requires \valid_read(nonce + (0 .. 15));
    requires \separated(tag + (0 .. 47), secret + (0 .. 31));
    assigns tag[0 .. 47]; */
static void mesh_enroll_cookie_tag(uint8_t *tag, const uint8_t *secret,
                                   const uint8_t *boot_id,
                                   const uint8_t *generation,
                                   const uint8_t *path, uint32_t path_len,
                                   const uint8_t *sender_id,
                                   const uint8_t *target_id,
                                   const uint8_t *nonce)
{
    uint8_t input[384];
    uint32_t off;

    input[0] = 0;
    input[1] = 7;
    mesh_put_field(input, 2, MESH_ENROLL_COOKIE_DOMAIN, 21);
    mesh_put_field(input, 27, boot_id, MESH_BOOT_ID_SIZE);
    mesh_put_field(input, 63, generation, MESH_GENERATION_SIZE);
    mesh_put_field(input, 75, path, path_len);
    off = 79 + path_len;
    mesh_put_field(input, off, sender_id, MESH_ID_SIZE);
    off += 52;
    mesh_put_field(input, off, target_id, MESH_ID_SIZE);
    off += 52;
    mesh_put_field(input, off, nonce, MESH_ENROLL_NONCE_SIZE);
    off += 20;
    mesh_crypto_hmac_sha384(tag, secret, 32, input, off);
}

/* tag = HMAC(invite_secret, E("mesh-invite-r1", nonce, sender_id, target_id)) */
/*@ requires \valid(tag + (0 .. 47));
    requires \valid_read(invite_secret + (0 .. 31));
    requires \valid_read(nonce + (0 .. 15));
    requires \valid_read(sender_id + (0 .. 47));
    requires \valid_read(target_id + (0 .. 47));
    requires \separated(tag + (0 .. 47), invite_secret + (0 .. 31));
    assigns tag[0 .. 47]; */
static void mesh_enroll_invite_tag(uint8_t *tag, const uint8_t *invite_secret,
                                   const uint8_t *nonce,
                                   const uint8_t *sender_id,
                                   const uint8_t *target_id)
{
    uint8_t input[144];

    input[0] = 0;
    input[1] = 4;
    mesh_put_field(input, 2, MESH_ENROLL_INVITE_DOMAIN, 14);
    mesh_put_field(input, 20, nonce, MESH_ENROLL_NONCE_SIZE);
    mesh_put_field(input, 40, sender_id, MESH_ID_SIZE);
    mesh_put_field(input, 92, target_id, MESH_ID_SIZE);
    mesh_crypto_hmac_sha384(tag, invite_secret, MESH_INVITE_SECRET_SIZE, input,
                            144);
}

void mesh_enroll_probe_encode(uint8_t *out, const uint8_t *nonce,
                              const uint8_t *sender_id,
                              const uint8_t *target_id)
{
    mesh_enroll_put_magic(out);
    out[4] = MESH_ENROLL_KIND_PROBE;
    out[5] = 0;
    out[6] = 0;
    out[7] = 0;
    mesh_copy(out + 8, nonce, MESH_ENROLL_NONCE_SIZE);
    mesh_copy(out + 24, sender_id, MESH_ID_SIZE);
    mesh_copy(out + 72, target_id, MESH_ID_SIZE);
    mesh_enroll_zero_range(out, 120, MESH_ENROLL_HELLO_SIZE);
}

mesh_status mesh_enroll_cookie_issue(const mesh_cookie_keys *k, uint8_t *out,
                                     const uint8_t *probe, uint32_t len,
                                     const uint8_t *local_id,
                                     const uint8_t *boot_id,
                                     const uint8_t *path, uint32_t path_len,
                                     uint64_t now)
{
    uint8_t tag[MESH_HASH_SIZE];

    if (len != MESH_ENROLL_HELLO_SIZE ||
        mesh_enroll_datagram_kind(probe, len) != MESH_ENROLL_KIND_PROBE ||
        !mesh_enroll_range_is_zero(probe, 5, 8) ||
        !mesh_enroll_range_is_zero(probe, 120, MESH_ENROLL_HELLO_SIZE) ||
        mesh_is_zero(probe + 8, MESH_ENROLL_NONCE_SIZE) ||
        mesh_is_zero(probe + 24, MESH_ID_SIZE) ||
        !mesh_equal(probe + 72, local_id, MESH_ID_SIZE) ||
        mesh_equal(probe + 24, local_id, MESH_ID_SIZE) || !k->live[0] ||
        now >= k->expires[0]) {
        return MESH_REJECT;
    }
    mesh_enroll_cookie_tag(tag, k->secret[0], boot_id, k->generation[0], path,
                           path_len, probe + 24, local_id, probe + 8);
    mesh_enroll_put_magic(out);
    out[4] = MESH_ENROLL_KIND_COOKIE;
    out[5] = 0;
    out[6] = 0;
    out[7] = 0;
    mesh_copy(out + 8, probe + 8, MESH_ENROLL_NONCE_SIZE);
    mesh_copy(out + 24, probe + 24, MESH_ID_SIZE);
    mesh_copy(out + 72, local_id, MESH_ID_SIZE);
    mesh_copy(out + 120, k->generation[0], MESH_GENERATION_SIZE);
    mesh_copy(out + 128, tag, MESH_HASH_SIZE);
    return MESH_OK;
}

mesh_status mesh_enroll_push_encode(uint8_t *out, uint8_t part,
                                    const uint8_t *cookie_pkt,
                                    uint32_t cookie_len,
                                    const uint8_t *sender_id,
                                    const uint8_t *target_id,
                                    const uint8_t *nonce,
                                    const uint8_t *sender_pk,
                                    uint8_t has_invite,
                                    const uint8_t *invite_secret)
{
    uint32_t pk_off;

    if ((part != 0 && part != 1) || (has_invite != 0 && has_invite != 1) ||
        cookie_len != MESH_ENROLL_HELLO_SIZE ||
        mesh_enroll_datagram_kind(cookie_pkt, cookie_len) !=
            MESH_ENROLL_KIND_COOKIE ||
        !mesh_enroll_range_is_zero(cookie_pkt, 5, 8) ||
        mesh_is_zero(nonce, MESH_ENROLL_NONCE_SIZE) ||
        mesh_is_zero(sender_id, MESH_ID_SIZE) ||
        mesh_is_zero(target_id, MESH_ID_SIZE) ||
        mesh_equal(sender_id, target_id, MESH_ID_SIZE) ||
        !mesh_equal(cookie_pkt + 8, nonce, MESH_ENROLL_NONCE_SIZE) ||
        !mesh_equal(cookie_pkt + 24, sender_id, MESH_ID_SIZE) ||
        !mesh_equal(cookie_pkt + 72, target_id, MESH_ID_SIZE)) {
        return MESH_REJECT;
    }
    mesh_enroll_put_magic(out);
    out[4] = MESH_ENROLL_KIND_PUSH;
    out[5] = part;
    out[6] = has_invite;
    out[7] = 0;
    mesh_copy(out + 8, nonce, MESH_ENROLL_NONCE_SIZE);
    mesh_copy(out + 24, sender_id, MESH_ID_SIZE);
    mesh_copy(out + 72, cookie_pkt + 120, MESH_GENERATION_SIZE);
    mesh_copy(out + 80, cookie_pkt + 128, MESH_HASH_SIZE);
    if (has_invite == 1) {
        mesh_enroll_invite_tag(out + 128, invite_secret, nonce, sender_id,
                               target_id);
    } else {
        mesh_enroll_zero_range(out, 128, 176);
    }
    pk_off = (uint32_t)part * MESH_ENROLL_PART_SIZE;
    mesh_copy(out + MESH_ENROLL_PUSH_HEADER_SIZE, sender_pk + pk_off,
              MESH_ENROLL_PART_SIZE);
    return MESH_OK;
}

mesh_status mesh_enroll_push_verify(
    const mesh_cookie_keys *k, const uint8_t *d, uint32_t len,
    const uint8_t *local_id, const uint8_t *boot_id, const uint8_t *path,
    uint32_t path_len, uint64_t now, uint8_t *part_out,
    uint8_t *has_invite_out, uint8_t *nonce_out, uint8_t *sender_id_out,
    uint8_t *invite_tag_out, uint8_t *pk_part_out)
{
    uint8_t expected_tag[MESH_HASH_SIZE];
    uint32_t g;

    if (len != MESH_ENROLL_PUSH_SIZE ||
        mesh_enroll_datagram_kind(d, len) != MESH_ENROLL_KIND_PUSH ||
        (d[5] != 0 && d[5] != 1) || (d[6] != 0 && d[6] != 1) || d[7] != 0 ||
        mesh_is_zero(d + 8, MESH_ENROLL_NONCE_SIZE) ||
        mesh_is_zero(d + 24, MESH_ID_SIZE) ||
        mesh_equal(d + 24, local_id, MESH_ID_SIZE)) {
        return MESH_REJECT;
    }
    if (d[6] == 0 && !mesh_enroll_range_is_zero(d, 128, 176)) {
        return MESH_REJECT;
    }
    if (k->live[0] && now < k->expires[0] &&
        mesh_equal(d + 72, k->generation[0], MESH_GENERATION_SIZE)) {
        g = 0;
    } else if (k->live[1] && now < k->expires[1] &&
               mesh_equal(d + 72, k->generation[1], MESH_GENERATION_SIZE)) {
        g = 1;
    } else {
        return MESH_REJECT;
    }
    mesh_enroll_cookie_tag(expected_tag, k->secret[g], boot_id,
                           k->generation[g], path, path_len, d + 24, local_id,
                           d + 8);
    if (!mesh_crypto_equal(expected_tag, d + 80, MESH_HASH_SIZE)) {
        return MESH_REJECT;
    }
    *part_out = d[5];
    *has_invite_out = d[6];
    mesh_copy(nonce_out, d + 8, MESH_ENROLL_NONCE_SIZE);
    mesh_copy(sender_id_out, d + 24, MESH_ID_SIZE);
    mesh_copy(invite_tag_out, d + 128, MESH_HASH_SIZE);
    mesh_copy(pk_part_out, d + MESH_ENROLL_PUSH_HEADER_SIZE,
              MESH_ENROLL_PART_SIZE);
    return MESH_OK;
}

mesh_status mesh_enroll_invite_check(const uint8_t *invite_secret,
                                     const uint8_t *nonce,
                                     const uint8_t *sender_id,
                                     const uint8_t *local_id,
                                     const uint8_t *invite_tag)
{
    uint8_t expected[MESH_HASH_SIZE];

    mesh_enroll_invite_tag(expected, invite_secret, nonce, sender_id, local_id);
    return mesh_crypto_equal(expected, invite_tag, MESH_HASH_SIZE)
               ? MESH_OK
               : MESH_REJECT;
}

mesh_status mesh_enroll_reply_encode(uint8_t *out, uint8_t part,
                                     const uint8_t *nonce,
                                     const uint8_t *local_id,
                                     const uint8_t *recipient_id,
                                     const uint8_t *local_pk)
{
    uint32_t pk_off;

    if (part != 0 && part != 1) {
        return MESH_REJECT;
    }
    mesh_enroll_put_magic(out);
    out[4] = MESH_ENROLL_KIND_REPLY;
    out[5] = part;
    out[6] = 0;
    out[7] = 0;
    mesh_copy(out + 8, nonce, MESH_ENROLL_NONCE_SIZE);
    mesh_copy(out + 24, local_id, MESH_ID_SIZE);
    mesh_copy(out + 72, recipient_id, MESH_ID_SIZE);
    mesh_enroll_zero_range(out, 120, MESH_ENROLL_REPLY_HEADER_SIZE);
    pk_off = (uint32_t)part * MESH_ENROLL_PART_SIZE;
    mesh_copy(out + MESH_ENROLL_REPLY_HEADER_SIZE, local_pk + pk_off,
              MESH_ENROLL_PART_SIZE);
    return MESH_OK;
}

mesh_status mesh_enroll_reply_decode(const uint8_t *d, uint32_t len,
                                     const uint8_t *expected_nonce,
                                     const uint8_t *expected_sender_id,
                                     const uint8_t *local_id,
                                     uint8_t *part_out, uint8_t *pk_part_out)
{
    if (len != MESH_ENROLL_REPLY_SIZE ||
        mesh_enroll_datagram_kind(d, len) != MESH_ENROLL_KIND_REPLY ||
        (d[5] != 0 && d[5] != 1) || d[6] != 0 || d[7] != 0 ||
        !mesh_enroll_range_is_zero(d, 120, MESH_ENROLL_REPLY_HEADER_SIZE) ||
        !mesh_equal(d + 8, expected_nonce, MESH_ENROLL_NONCE_SIZE) ||
        !mesh_equal(d + 24, expected_sender_id, MESH_ID_SIZE) ||
        !mesh_equal(d + 72, local_id, MESH_ID_SIZE) ||
        mesh_equal(expected_sender_id, local_id, MESH_ID_SIZE)) {
        return MESH_REJECT;
    }
    *part_out = d[5];
    mesh_copy(pk_part_out, d + MESH_ENROLL_REPLY_HEADER_SIZE,
              MESH_ENROLL_PART_SIZE);
    return MESH_OK;
}

mesh_status mesh_enroll_key_check(const uint8_t *pk, const uint8_t *expected_id,
                                  const uint8_t *local_id)
{
    uint8_t derived_id[MESH_ID_SIZE];

    if (mesh_is_zero(expected_id, MESH_ID_SIZE) ||
        mesh_equal(expected_id, local_id, MESH_ID_SIZE)) {
        return MESH_REJECT;
    }
    mesh_identity(derived_id, pk);
    return mesh_equal(derived_id, expected_id, MESH_ID_SIZE) ? MESH_OK
                                                             : MESH_REJECT;
}
