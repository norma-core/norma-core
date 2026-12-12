#include "internal.h"
#include "mesh/crypto.h"

static const uint8_t MESH_RY_COOKIE[20] = {
    'm', 'e', 's', 'h', '-', 'r', 'e', 'l', 'a', 'y',
    '-', 'c', 'o', 'o', 'k', 'i', 'e', '-', 'v', '1'};

/*@ requires \valid_read(d + (0 .. 3));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x59 && d[3] == 0); */
static int mesh_ry_has_magic(const uint8_t *d)
{
    return d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x59 && d[3] == 0;
}

/*@ requires \valid(d + (0 .. 3));
    assigns d[0 .. 3];
    ensures d[0] == 0x4d && d[1] == 0x52 && d[2] == 0x59 && d[3] == 0; */
static void mesh_ry_put_magic(uint8_t *d)
{
    d[0] = 0x4d;
    d[1] = 0x52;
    d[2] = 0x59;
    d[3] = 0;
}

/*@ requires from <= to <= MESH_UDP_CAP;
    requires \valid(p + (from .. to - 1));
    assigns p[from .. to - 1];
    ensures \forall integer i; from <= i < to ==> p[i] == 0; */
static void mesh_ry_zero_range(uint8_t *p, uint32_t from, uint32_t to)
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
static int mesh_ry_range_is_zero(const uint8_t *p, uint32_t from, uint32_t to)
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

/*@ assigns \nothing; */
static uint64_t mesh_ry_after(uint64_t now, uint64_t delta)
{
    return now <= UINT64_MAX - delta ? now + delta : UINT64_MAX;
}

uint8_t mesh_relay_datagram_kind(const uint8_t *d, uint32_t len)
{
    uint8_t kind;

    if (len < 5 || len > MESH_UDP_CAP || !mesh_ry_has_magic(d)) {
        return 0;
    }
    kind = d[4];
    return (kind >= MESH_RELAY_KIND_HELLO && kind <= MESH_RELAY_KIND_FORWARD)
               ? kind
               : 0;
}

void mesh_relay_hello_encode(uint8_t *out, const uint8_t *node_id,
                             const uint8_t *nonce)
{
    mesh_ry_put_magic(out);
    out[4] = MESH_RELAY_KIND_HELLO;
    mesh_ry_zero_range(out, 5, 8);
    mesh_copy(out + 8, node_id, MESH_ID_SIZE);
    mesh_copy(out + 56, nonce, MESH_RELAY_NONCE_SIZE);
    mesh_ry_zero_range(out, 72, MESH_RELAY_HELLO_SIZE);
}

mesh_status mesh_relay_hello_check(const uint8_t *d, uint32_t len)
{
    if (len != MESH_RELAY_HELLO_SIZE || !mesh_ry_has_magic(d) ||
        d[4] != MESH_RELAY_KIND_HELLO || !mesh_ry_range_is_zero(d, 5, 8) ||
        !mesh_ry_range_is_zero(d, 72, MESH_RELAY_HELLO_SIZE)) {
        return MESH_REJECT;
    }
    return MESH_OK;
}

mesh_status mesh_relay_challenge_check(const uint8_t *d, uint32_t len,
                                       const uint8_t *node_id,
                                       const uint8_t *nonce)
{
    if (len != MESH_RELAY_HELLO_SIZE || !mesh_ry_has_magic(d) ||
        d[4] != MESH_RELAY_KIND_CHALLENGE || !mesh_ry_range_is_zero(d, 5, 8) ||
        !mesh_equal(d + 8, node_id, MESH_ID_SIZE) ||
        !mesh_equal(d + 56, nonce, MESH_RELAY_NONCE_SIZE)) {
        return MESH_REJECT;
    }
    return MESH_OK;
}

mesh_status mesh_relay_bind_encode(uint8_t *out, const uint8_t *challenge,
                                   uint32_t challenge_len,
                                   const uint8_t *node_id,
                                   const uint8_t *nonce,
                                   const uint8_t *peer_id)
{
    if (mesh_relay_challenge_check(challenge, challenge_len, node_id, nonce) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    mesh_ry_put_magic(out);
    out[4] = MESH_RELAY_KIND_BIND;
    mesh_ry_zero_range(out, 5, 8);
    mesh_copy(out + 8, node_id, MESH_ID_SIZE);
    mesh_copy(out + 56, nonce, MESH_RELAY_NONCE_SIZE);
    mesh_copy(out + 72, challenge + 72, MESH_GENERATION_SIZE + MESH_MAC_SIZE);
    mesh_copy(out + 128, peer_id, MESH_ID_SIZE);
    return MESH_OK;
}

/*@ requires \valid_read(d + (off .. off + MESH_RELAY_CANDIDATE_SIZE - 1));
    requires \valid(out);
    requires \separated(out, d + (off .. off + MESH_RELAY_CANDIDATE_SIZE - 1));
    requires off <= MESH_RELAY_PEERS_MAX_SIZE - MESH_RELAY_CANDIDATE_SIZE;
    assigns *out;
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_relay_candidate_decode(const uint8_t *d, uint32_t off,
                                               mesh_relay_candidate *out)
{
    uint8_t fam = d[off + 16];
    uint16_t port = mesh_get_u16(d + off + 18);

    if (mesh_is_zero(d + off, MESH_RELAY_CIRCUIT_SIZE) ||
        (fam != 4 && fam != 6) || d[off + 17] != 0 || port == 0 ||
        !mesh_ry_range_is_zero(d, off + 36, off + 40) ||
        (fam == 4 && !mesh_ry_range_is_zero(d, off + 24, off + 36))) {
        return MESH_REJECT;
    }
    mesh_copy(out->circuit_id, d + off, MESH_RELAY_CIRCUIT_SIZE);
    out->family = fam;
    mesh_copy(out->ip, d + off + 20, 16);
    out->port = port;
    return MESH_OK;
}

mesh_status mesh_relay_peers_decode(const uint8_t *d, uint32_t len,
                                    const uint8_t *expected_nonce,
                                    mesh_relay_peers *out)
{
    uint8_t count;
    uint8_t fam;
    uint16_t port;

    if (len < MESH_RELAY_PEERS_HEADER_SIZE ||
        len > MESH_RELAY_PEERS_MAX_SIZE || !mesh_ry_has_magic(d) ||
        d[4] != MESH_RELAY_KIND_PEERS) {
        return MESH_REJECT;
    }
    count = d[5];
    fam = d[6];
    port = mesh_get_u16(d + 56);
    if (count > MESH_RELAY_MAX_CANDIDATES ||
        len != MESH_RELAY_PEERS_HEADER_SIZE +
                   (uint32_t)count * MESH_RELAY_CANDIDATE_SIZE ||
        (fam != 4 && fam != 6) || d[7] != 0 ||
        !mesh_equal(d + 8, expected_nonce, MESH_RELAY_NONCE_SIZE) ||
        mesh_is_zero(d + 24, MESH_RELAY_CIRCUIT_SIZE) || port == 0 ||
        !mesh_ry_range_is_zero(d, 58, 64) ||
        (fam == 4 && !mesh_ry_range_is_zero(d, 44, 56))) {
        return MESH_REJECT;
    }
    mesh_copy(out->nonce, d + 8, MESH_RELAY_NONCE_SIZE);
    mesh_copy(out->self_circuit, d + 24, MESH_RELAY_CIRCUIT_SIZE);
    out->self_family = fam;
    mesh_copy(out->self_ip, d + 40, 16);
    out->self_port = port;
    mesh_copy(out->peer_id, d + 64, MESH_ID_SIZE);
    out->count = count;

    /*@ loop invariant 0 <= i <= MESH_RELAY_MAX_CANDIDATES;
        loop assigns i, out->candidates[0 .. MESH_RELAY_MAX_CANDIDATES - 1];
        loop variant MESH_RELAY_MAX_CANDIDATES - i; */
    for (uint32_t i = 0; i < MESH_RELAY_MAX_CANDIDATES; i++) {
        mesh_ry_zero_range(out->candidates[i].circuit_id, 0,
                           MESH_RELAY_CIRCUIT_SIZE);
        out->candidates[i].family = 0;
        mesh_ry_zero_range(out->candidates[i].ip, 0, 16);
        out->candidates[i].port = 0;
    }

    /*@ loop invariant 0 <= i <= count;
        loop assigns i, out->candidates[0 .. MESH_RELAY_MAX_CANDIDATES - 1];
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        uint32_t off =
            MESH_RELAY_PEERS_HEADER_SIZE + i * MESH_RELAY_CANDIDATE_SIZE;
        if (mesh_relay_candidate_decode(d, off, &out->candidates[i]) !=
            MESH_OK) {
            return MESH_REJECT;
        }
    }
    return MESH_OK;
}

/*@ requires 5 <= inner_len <= MESH_RELAY_MAX_INNER;
    requires \valid(out + (0 .. MESH_RELAY_FORWARD_HEADER_SIZE + inner_len - 1));
    requires \valid_read(circuit_id + (0 .. MESH_RELAY_CIRCUIT_SIZE - 1));
    requires \valid_read(inner + (0 .. inner_len - 1));
    requires \separated(out + (0 .. MESH_RELAY_FORWARD_HEADER_SIZE + inner_len - 1),
                        circuit_id + (0 .. MESH_RELAY_CIRCUIT_SIZE - 1),
                        inner + (0 .. inner_len - 1));
    assigns out[0 .. MESH_RELAY_FORWARD_HEADER_SIZE + inner_len - 1];
    ensures \forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
      out[8 + i] == circuit_id[i];
    ensures \forall integer i; 0 <= i < inner_len ==>
      out[MESH_RELAY_FORWARD_HEADER_SIZE + i] == inner[i]; */
static void mesh_relay_write_forward(uint8_t *out, const uint8_t *circuit_id,
                                     const uint8_t *inner, uint32_t inner_len)
{
    mesh_ry_put_magic(out);
    out[4] = MESH_RELAY_KIND_FORWARD;
    out[5] = 0;
    mesh_put_u16(out + 6, (uint16_t)inner_len);
    mesh_copy(out + 8, circuit_id, MESH_RELAY_CIRCUIT_SIZE);
    mesh_copy(out + MESH_RELAY_FORWARD_HEADER_SIZE, inner, inner_len);
}

mesh_status mesh_relay_forward_wrap(uint8_t *out, uint32_t cap,
                                    uint32_t *written,
                                    const uint8_t *circuit_id,
                                    const uint8_t *inner, uint32_t inner_len)
{
    if (inner_len < 5 || inner_len > MESH_RELAY_MAX_INNER ||
        cap < MESH_RELAY_FORWARD_HEADER_SIZE + inner_len ||
        mesh_is_zero(circuit_id, MESH_RELAY_CIRCUIT_SIZE) ||
        (mesh_datagram_kind(inner, inner_len) == 0 &&
         mesh_enroll_datagram_kind(inner, inner_len) == 0)) {
        return MESH_REJECT;
    }
    mesh_relay_write_forward(out, circuit_id, inner, inner_len);
    *written = MESH_RELAY_FORWARD_HEADER_SIZE + inner_len;
    return MESH_OK;
}

/*@ ensures \result == MESH_OK ==>
      *inner_off == MESH_RELAY_FORWARD_HEADER_SIZE &&
      5 <= *inner_len <= MESH_RELAY_MAX_INNER &&
      len == MESH_RELAY_FORWARD_HEADER_SIZE + *inner_len &&
      (\forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
         circuit_id[i] == d[8 + i]); */
mesh_status mesh_relay_forward_unwrap(const uint8_t *d, uint32_t len,
                                      uint8_t *circuit_id, uint32_t *inner_off,
                                      uint32_t *inner_len)
{
    uint32_t pay_len;

    if (len < MESH_RELAY_FORWARD_HEADER_SIZE + 5 || len > MESH_UDP_CAP ||
        !mesh_ry_has_magic(d) || d[4] != MESH_RELAY_KIND_FORWARD ||
        d[5] != 0) {
        return MESH_REJECT;
    }
    pay_len = mesh_get_u16(d + 6);
    if (len != MESH_RELAY_FORWARD_HEADER_SIZE + pay_len ||
        mesh_is_zero(d + 8, MESH_RELAY_CIRCUIT_SIZE) ||
        (mesh_datagram_kind(d + MESH_RELAY_FORWARD_HEADER_SIZE, pay_len) == 0 &&
         mesh_enroll_datagram_kind(d + MESH_RELAY_FORWARD_HEADER_SIZE,
                                   pay_len) == 0)) {
        return MESH_REJECT;
    }
    mesh_copy(circuit_id, d + 8, MESH_RELAY_CIRCUIT_SIZE);
    *inner_off = MESH_RELAY_FORWARD_HEADER_SIZE;
    *inner_len = pay_len;
    return MESH_OK;
}

/* ----------------------------------------------------- relay server state */

void mesh_rate_bucket_init(mesh_rate_bucket *b, uint32_t capacity,
                           uint32_t refill_per_ms, uint64_t now)
{
    if (refill_per_ms == 0) {
        b->capacity = 0;
        b->tokens = 0;
        b->refill_per_ms = 0;
        b->last = now;
    } else {
        b->capacity = capacity;
        b->tokens = capacity;
        b->refill_per_ms = refill_per_ms;
        b->last = now;
    }
}

mesh_status mesh_rate_bucket_take(mesh_rate_bucket *b, uint32_t cost,
                                  uint64_t now)
{
    if (b->refill_per_ms == 0) {
        return MESH_OK;
    }
    if (cost > b->capacity) {
        return MESH_REJECT;
    }
    if (now > b->last) {
        uint64_t elapsed = now - b->last;
        uint32_t deficit = b->capacity - b->tokens;
        if (elapsed >= (uint64_t)deficit) {
            b->tokens = b->capacity;
        } else {
            uint64_t earned = elapsed * (uint64_t)b->refill_per_ms;
            if (earned >= (uint64_t)deficit) {
                b->tokens = b->capacity;
            } else {
                b->tokens += (uint32_t)earned;
            }
        }
        b->last = now;
    }
    if (b->tokens < cost) {
        return MESH_REJECT;
    }
    b->tokens -= cost;
    return MESH_OK;
}

void mesh_relay_init(mesh_relay *r, const uint8_t *boot_id, uint32_t work_cap,
                     uint64_t work_interval_ms, uint64_t now)
{
    mesh_copy(r->boot_id, boot_id, MESH_BOOT_ID_SIZE);
    mesh_cookie_keys_init(&r->cookies);
    mesh_bucket_init(&r->work, work_cap, work_interval_ms, now);
    mesh_rate_bucket_init(&r->total_pkts, 0, 0, now);
    mesh_rate_bucket_init(&r->total_bytes, 0, 0, now);
    r->slot_pkt_cap = 0;
    r->slot_pkt_per_ms = 0;
    r->slot_byte_cap = 0;
    r->slot_byte_per_ms = 0;
}

void mesh_relay_set_limits(mesh_relay *r, uint32_t slot_pkt_cap,
                           uint32_t slot_pkt_per_ms, uint32_t slot_byte_cap,
                           uint32_t slot_byte_per_ms, uint32_t total_pkt_cap,
                           uint32_t total_pkt_per_ms, uint32_t total_byte_cap,
                           uint32_t total_byte_per_ms, uint64_t now)
{
    mesh_rate_bucket_init(&r->total_pkts, total_pkt_cap, total_pkt_per_ms, now);
    mesh_rate_bucket_init(&r->total_bytes, total_byte_cap, total_byte_per_ms,
                          now);
    r->slot_pkt_cap = slot_pkt_per_ms == 0 ? 0 : slot_pkt_cap;
    r->slot_pkt_per_ms = slot_pkt_per_ms;
    r->slot_byte_cap = slot_byte_per_ms == 0 ? 0 : slot_byte_cap;
    r->slot_byte_per_ms = slot_byte_per_ms;
}

/*@ requires \valid(s);
    assigns *s;
    ensures s->active == 0 && s->path_len == 0 && mesh_relay_slot_ok(s); */
static void mesh_relay_slot_clear(mesh_relay_slot *s)
{
    s->active = 0;
    s->family = 0;
    s->port = 0;
    s->path_len = 0;
    s->expires = 0;
    mesh_ry_zero_range(s->ip, 0, 16);
    mesh_ry_zero_range(s->circuit_id, 0, MESH_RELAY_CIRCUIT_SIZE);
    mesh_ry_zero_range(s->node_id, 0, MESH_ID_SIZE);
    mesh_ry_zero_range(s->path, 0, MESH_PATH_MAX_SIZE);
    mesh_rate_bucket_init(&s->fwd_pkts, 0, 0, 0);
    mesh_rate_bucket_init(&s->fwd_bytes, 0, 0, 0);
}

void mesh_relay_slots_init(mesh_relay_slot *slots, uint32_t slot_count)
{
    /*@ loop invariant 0 <= i <= slot_count;
        loop invariant \forall integer j; 0 <= j < i ==>
          slots[j].active == 0 && slots[j].path_len == 0 &&
          mesh_relay_slot_ok(&slots[j]);
        loop assigns i, slots[0 .. slot_count - 1];
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        mesh_relay_slot_clear(&slots[i]);
    }
}

/* tag = HMAC(secret, E("mesh-relay-cookie-v1", boot_id, generation, path,
                        node_id, nonce)) */
/*@ requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid(tag + (0 .. 47));
    requires \valid_read(secret + (0 .. 31));
    requires \valid_read(boot_id + (0 .. 31));
    requires \valid_read(generation + (0 .. 7));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid_read(node_id + (0 .. 47));
    requires \valid_read(nonce + (0 .. 15));
    requires \separated(tag + (0 .. 47), secret + (0 .. 31));
    assigns tag[0 .. 47]; */
static void mesh_relay_cookie_tag(uint8_t *tag, const uint8_t *secret,
                                  const uint8_t *boot_id,
                                  const uint8_t *generation,
                                  const uint8_t *path, uint32_t path_len,
                                  const uint8_t *node_id, const uint8_t *nonce)
{
    uint8_t input[320];
    uint32_t off;

    input[0] = 0;
    input[1] = 6;
    mesh_put_field(input, 2, MESH_RY_COOKIE, 20);
    mesh_put_field(input, 26, boot_id, MESH_BOOT_ID_SIZE);
    mesh_put_field(input, 62, generation, MESH_GENERATION_SIZE);
    mesh_put_field(input, 74, path, path_len);
    off = 78 + path_len;
    mesh_put_field(input, off, node_id, MESH_ID_SIZE);
    off += 52;
    mesh_put_field(input, off, nonce, MESH_RELAY_NONCE_SIZE);
    off += 20;
    mesh_crypto_hmac_sha384(tag, secret, 32, input, off);
}

/*@ requires \valid(out + (0 .. MESH_RELAY_HELLO_SIZE - 1));
    requires \valid_read(node_id + (0 .. 47));
    requires \valid_read(nonce + (0 .. 15));
    requires \valid_read(generation + (0 .. 7));
    requires \valid_read(tag + (0 .. 47));
    requires \separated(out + (0 .. MESH_RELAY_HELLO_SIZE - 1),
                        node_id + (0 .. 47), nonce + (0 .. 15),
                        generation + (0 .. 7), tag + (0 .. 47));
    assigns out[0 .. MESH_RELAY_HELLO_SIZE - 1]; */
static void mesh_relay_challenge_encode(uint8_t *out, const uint8_t *node_id,
                                        const uint8_t *nonce,
                                        const uint8_t *generation,
                                        const uint8_t *tag)
{
    mesh_ry_put_magic(out);
    out[4] = MESH_RELAY_KIND_CHALLENGE;
    mesh_ry_zero_range(out, 5, 8);
    mesh_copy(out + 8, node_id, MESH_ID_SIZE);
    mesh_copy(out + 56, nonce, MESH_RELAY_NONCE_SIZE);
    mesh_copy(out + 72, generation, MESH_GENERATION_SIZE);
    mesh_copy(out + 80, tag, MESH_MAC_SIZE);
}

/*@ requires mesh_relay_valid(r);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(bind_pkt + (0 .. MESH_RELAY_BIND_SIZE - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_relay_cookie_verify(const mesh_relay *r,
                                            const uint8_t *bind_pkt,
                                            const uint8_t *path,
                                            uint32_t path_len, uint64_t now)
{
    uint8_t tag[48];
    uint32_t g;

    if (r->cookies.live[0] && now < r->cookies.expires[0] &&
        mesh_equal(bind_pkt + 72, r->cookies.generation[0],
                   MESH_GENERATION_SIZE)) {
        g = 0;
    } else if (r->cookies.live[1] && now < r->cookies.expires[1] &&
               mesh_equal(bind_pkt + 72, r->cookies.generation[1],
                          MESH_GENERATION_SIZE)) {
        g = 1;
    } else {
        return MESH_REJECT;
    }
    mesh_relay_cookie_tag(tag, r->cookies.secret[g], r->boot_id,
                          r->cookies.generation[g], path, path_len,
                          bind_pkt + 8, bind_pkt + 56);
    return mesh_crypto_equal(tag, bind_pkt + 80, MESH_MAC_SIZE) ? MESH_OK
                                                                : MESH_REJECT;
}

/*@ requires \valid_read(s);
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==> (s->active != 0 && now < s->expires); */
static int mesh_relay_slot_live(const mesh_relay_slot *s, uint64_t now)
{
    return (s->active != 0 && now < s->expires) ? 1 : 0;
}

/*@ requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid_read(node_id + (0 .. MESH_ID_SIZE - 1));
    assigns \nothing;
    ensures \result == MESH_RELAY_NO_SLOT || \result < slot_count; */
static uint32_t mesh_relay_find_exact(const mesh_relay_slot *slots,
                                      uint32_t slot_count, const uint8_t *path,
                                      uint32_t path_len, const uint8_t *node_id,
                                      uint64_t now)
{
    /*@ loop invariant 0 <= i <= slot_count;
        loop assigns i;
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        if (mesh_relay_slot_live(&slots[i], now) &&
            slots[i].path_len == path_len &&
            mesh_equal(slots[i].path, path, path_len) &&
            mesh_equal(slots[i].node_id, node_id, MESH_ID_SIZE)) {
            return i;
        }
    }
    return MESH_RELAY_NO_SLOT;
}

/*@ requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == MESH_RELAY_NO_SLOT || \result < slot_count;
    ensures \result < slot_count ==>
      slots[\result].active != 0 && now < slots[\result].expires &&
      slots[\result].path_len == path_len &&
      (\forall integer i; 0 <= i < path_len ==>
         slots[\result].path[i] == path[i]); */
static uint32_t mesh_relay_find_by_path(const mesh_relay_slot *slots,
                                        uint32_t slot_count,
                                        const uint8_t *path, uint32_t path_len,
                                        uint64_t now)
{
    /*@ loop invariant 0 <= i <= slot_count;
        loop assigns i;
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        if (mesh_relay_slot_live(&slots[i], now) &&
            slots[i].path_len == path_len &&
            mesh_equal(slots[i].path, path, path_len)) {
            return i;
        }
    }
    return MESH_RELAY_NO_SLOT;
}

/*@ requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires \valid_read(cid + (0 .. MESH_RELAY_CIRCUIT_SIZE - 1));
    assigns \nothing;
    ensures \result == MESH_RELAY_NO_SLOT || \result < slot_count;
    ensures \result < slot_count ==>
      slots[\result].active != 0 && now < slots[\result].expires &&
      (\forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
         slots[\result].circuit_id[i] == cid[i]); */
static uint32_t mesh_relay_find_by_circuit(const mesh_relay_slot *slots,
                                           uint32_t slot_count,
                                           const uint8_t *cid, uint64_t now)
{
    /*@ loop invariant 0 <= i <= slot_count;
        loop assigns i;
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        if (mesh_relay_slot_live(&slots[i], now) &&
            mesh_equal(slots[i].circuit_id, cid, MESH_RELAY_CIRCUIT_SIZE)) {
            return i;
        }
    }
    return MESH_RELAY_NO_SLOT;
}

/* IPv4 circuits are capped per /32; IPv6 circuits are capped per /64 prefix
   (first 8 octets) so a single host's /64 allocation cannot bypass `per_ip`. */
/*@ assigns \nothing;
    ensures \result == 8u || \result == 16u; */
static uint32_t mesh_relay_ip_key_len(uint8_t family)
{
    return (family == 6u) ? 8u : 16u;
}

/*@ requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires \valid_read(ip + (0 .. 15));
    assigns \nothing;
    ensures \result <= slot_count; */
static uint32_t mesh_relay_count_ip(const mesh_relay_slot *slots,
                                    uint32_t slot_count, uint8_t family,
                                    const uint8_t *ip, uint64_t now)
{
    uint32_t n = 0;
    uint32_t key_len = mesh_relay_ip_key_len(family);

    /*@ loop invariant 0 <= i <= slot_count;
        loop invariant n <= i;
        loop assigns i, n;
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        if (mesh_relay_slot_live(&slots[i], now) && slots[i].family == family &&
            mesh_equal(slots[i].ip, ip, key_len)) {
            n += 1;
        }
    }
    return n;
}

/*@ requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires \valid_read(ip + (0 .. 15));
    requires \valid_read(node_id + (0 .. MESH_ID_SIZE - 1));
    assigns \nothing;
    ensures \result <= slot_count; */
static uint32_t mesh_relay_count_ip_node(const mesh_relay_slot *slots,
                                         uint32_t slot_count, uint8_t family,
                                         const uint8_t *ip,
                                         const uint8_t *node_id, uint64_t now)
{
    uint32_t n = 0;
    uint32_t key_len = mesh_relay_ip_key_len(family);

    /*@ loop invariant 0 <= i <= slot_count;
        loop invariant n <= i;
        loop assigns i, n;
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        if (mesh_relay_slot_live(&slots[i], now) && slots[i].family == family &&
            mesh_equal(slots[i].ip, ip, key_len) &&
            mesh_equal(slots[i].node_id, node_id, MESH_ID_SIZE)) {
            n += 1;
        }
    }
    return n;
}

/*@ requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    assigns \nothing;
    ensures \result == MESH_RELAY_NO_SLOT || \result < slot_count; */
static uint32_t mesh_relay_find_free(const mesh_relay_slot *slots,
                                     uint32_t slot_count, uint64_t now)
{
    /*@ loop invariant 0 <= i <= slot_count;
        loop assigns i;
        loop variant slot_count - i; */
    for (uint32_t i = 0; i < slot_count; i++) {
        if (!mesh_relay_slot_live(&slots[i], now)) {
            return i;
        }
    }
    return MESH_RELAY_NO_SLOT;
}

/*@ requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires self_idx < slot_count;
    requires \valid_read(client);
    requires \valid_read(nonce + (0 .. MESH_RELAY_NONCE_SIZE - 1));
    requires \valid_read(peer_id + (0 .. MESH_ID_SIZE - 1));
    requires \separated(out + (0 .. MESH_UDP_CAP - 1),
                        slots + (0 .. slot_count - 1), client,
                        nonce + (0 .. MESH_RELAY_NONCE_SIZE - 1),
                        peer_id + (0 .. MESH_ID_SIZE - 1));
    assigns out[0 .. MESH_RELAY_PEERS_MAX_SIZE - 1];
    ensures MESH_RELAY_PEERS_HEADER_SIZE <= \result <=
      MESH_RELAY_PEERS_MAX_SIZE; */
static uint32_t mesh_relay_write_peers(uint8_t *out,
                                       const mesh_relay_slot *slots,
                                       uint32_t slot_count, uint32_t self_idx,
                                       const mesh_path *client,
                                       const uint8_t *nonce,
                                       const uint8_t *peer_id, uint64_t now)
{
    uint8_t count = 0;

    mesh_ry_put_magic(out);
    out[4] = MESH_RELAY_KIND_PEERS;
    out[6] = client->family;
    out[7] = 0;
    mesh_copy(out + 8, nonce, MESH_RELAY_NONCE_SIZE);
    mesh_copy(out + 24, slots[self_idx].circuit_id, MESH_RELAY_CIRCUIT_SIZE);
    mesh_copy(out + 40, client->remote, 16);
    if (client->family == 4) {
        mesh_ry_zero_range(out, 44, 56);
    }
    mesh_put_u16(out + 56, client->remote_port);
    mesh_ry_zero_range(out, 58, 64);
    mesh_copy(out + 64, peer_id, MESH_ID_SIZE);

    if (slot_count > 0 && !mesh_is_zero(peer_id, MESH_ID_SIZE)) {
        uint32_t idx_scan = mesh_get_u32(nonce) % slot_count;

        /*@ loop invariant 0 <= step <= slot_count;
            loop invariant idx_scan < slot_count;
            loop invariant count <= MESH_RELAY_MAX_CANDIDATES;
            loop assigns step, idx_scan, count,
              out[MESH_RELAY_PEERS_HEADER_SIZE .. MESH_RELAY_PEERS_MAX_SIZE - 1];
            loop variant slot_count - step; */
        for (uint32_t step = 0;
             step < slot_count && count < MESH_RELAY_MAX_CANDIDATES; step++) {
            uint32_t j = idx_scan;
            idx_scan = (j + 1u < slot_count) ? (j + 1u) : 0u;
            if (j != self_idx && mesh_relay_slot_live(&slots[j], now) &&
                mesh_equal(slots[j].node_id, peer_id, MESH_ID_SIZE) &&
                (slots[j].family == 4 || slots[j].family == 6) &&
                slots[j].port > 0 &&
                !mesh_is_zero(slots[j].circuit_id, MESH_RELAY_CIRCUIT_SIZE)) {
                uint32_t off = MESH_RELAY_PEERS_HEADER_SIZE +
                               (uint32_t)count * MESH_RELAY_CANDIDATE_SIZE;
                mesh_copy(out + off, slots[j].circuit_id,
                          MESH_RELAY_CIRCUIT_SIZE);
                out[off + 16] = slots[j].family;
                out[off + 17] = 0;
                mesh_put_u16(out + off + 18, slots[j].port);
                mesh_copy(out + off + 20, slots[j].ip, 16);
                if (slots[j].family == 4) {
                    mesh_ry_zero_range(out, off + 24, off + 36);
                }
                mesh_ry_zero_range(out, off + 36, off + 40);
                count = (uint8_t)(count + 1u);
            }
        }
    }
    out[5] = count;
    return MESH_RELAY_PEERS_HEADER_SIZE +
           (uint32_t)count * MESH_RELAY_CANDIDATE_SIZE;
}

/*@ requires mesh_relay_valid(r);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(out_len);
    requires \valid(dst_path + (0 .. MESH_PATH_MAX_SIZE - 1));
    requires \valid(dst_path_len);
    requires \separated(r, out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    requires \separated(d + (0 .. len - 1), r, out + (0 .. MESH_UDP_CAP - 1),
                        out_len, dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    requires \separated(path + (0 .. path_len - 1), r,
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    assigns *r, out[0 .. MESH_RELAY_HELLO_SIZE - 1], *out_len,
            dst_path[0 .. MESH_PATH_MAX_SIZE - 1], *dst_path_len;
    ensures mesh_relay_valid(r);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      *out_len == MESH_RELAY_HELLO_SIZE && *dst_path_len == path_len;
    ensures \result == MESH_REJECT ==>
      *out_len == \old(*out_len) && *dst_path_len == \old(*dst_path_len); */
static mesh_status mesh_relay_on_hello(mesh_relay *r, const uint8_t *d,
                                       uint32_t len, const uint8_t *path,
                                       uint32_t path_len, uint8_t *out,
                                       uint32_t *out_len, uint8_t *dst_path,
                                       uint32_t *dst_path_len, uint64_t now)
{
    mesh_path client;
    uint8_t tag[48];

    if (mesh_relay_hello_check(d, len) != MESH_OK ||
        mesh_path_decode(path, path_len, &client) != MESH_OK ||
        client.label_len != 0) {
        return MESH_REJECT;
    }
    if (mesh_bucket_take(&r->work, now) != MESH_OK ||
        mesh_cookie_keys_refresh(&r->cookies, now) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_relay_cookie_tag(tag, r->cookies.secret[0], r->boot_id,
                          r->cookies.generation[0], path, path_len, d + 8,
                          d + 56);
    mesh_relay_challenge_encode(out, d + 8, d + 56, r->cookies.generation[0],
                                tag);
    *out_len = MESH_RELAY_HELLO_SIZE;
    mesh_copy(dst_path, path, path_len);
    *dst_path_len = path_len;
    return MESH_OK;
}

/*@ requires mesh_relay_valid(r);
    requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires \valid(dst);
    requires \separated(dst, r, slots + (0 .. slot_count - 1));
    assigns *dst;
    ensures *dst == val;
    ensures mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count);
    ensures \forall integer k; 0 <= k < slot_count ==>
              slots[k].path_len == \old(slots[k].path_len); */
static void mesh_relay_put32(const mesh_relay *r, const mesh_relay_slot *slots,
                             uint32_t slot_count, uint32_t *dst, uint32_t val)
{
    (void)r;
    (void)slots;
    (void)slot_count;
    *dst = val;
}

/*@ requires mesh_relay_valid(r);
    requires slot_count <= MESH_RELAY_MAX_SLOTS && idx < slot_count;
    requires \valid(slots + (0 .. slot_count - 1));
    requires \separated(r, slots + (0 .. slot_count - 1));
    requires \forall integer k; 0 <= k < slot_count && k != idx ==>
               mesh_relay_slot_ok(&slots[k]);
    assigns slots[idx].fwd_pkts, slots[idx].fwd_bytes;
    ensures mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
static void mesh_relay_slot_init_limits(const mesh_relay *r,
                                        mesh_relay_slot *slots,
                                        uint32_t slot_count, uint32_t idx,
                                        uint64_t now)
{
    (void)slot_count;
    mesh_rate_bucket_init(&slots[idx].fwd_pkts, r->slot_pkt_cap,
                          r->slot_pkt_per_ms, now);
    /*@ assert mesh_rate_bucket_ok(&slots[idx].fwd_pkts); */
    /*@ assert \forall integer k; 0 <= k < slot_count && k != idx ==>
                 mesh_relay_slot_ok(&slots[k]); */
    mesh_rate_bucket_init(&slots[idx].fwd_bytes, r->slot_byte_cap,
                          r->slot_byte_per_ms, now);
    /*@ assert mesh_relay_slot_ok(&slots[idx]); */
    /*@ assert \forall integer k; 0 <= k < slot_count && k != idx ==>
                 mesh_relay_slot_ok(&slots[k]); */
}

/*@ requires mesh_relay_valid(r);
    requires slot_count <= MESH_RELAY_MAX_SLOTS && src_idx < slot_count;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires \separated(r, slots + (0 .. slot_count - 1));
    assigns r->total_pkts.tokens, r->total_pkts.last,
            r->total_bytes.tokens, r->total_bytes.last,
            slots[src_idx].fwd_pkts.tokens, slots[src_idx].fwd_pkts.last,
            slots[src_idx].fwd_bytes.tokens, slots[src_idx].fwd_bytes.last;
    ensures mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count);
    ensures \forall integer k; 0 <= k < slot_count ==>
              slots[k].expires == \old(slots[k].expires) &&
              slots[k].path_len == \old(slots[k].path_len) &&
              slots[k].active == \old(slots[k].active);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_relay_take_limits(mesh_relay *r,
                                          mesh_relay_slot *slots,
                                          uint32_t slot_count,
                                          uint32_t src_idx, uint32_t bytes,
                                          uint64_t now)
{
    (void)slot_count;
    if (mesh_rate_bucket_take(&slots[src_idx].fwd_pkts, MESH_RELAY_PKT_COST,
                              now) != MESH_OK) {
        /*@ assert mesh_relay_slot_ok(&slots[src_idx]); */
        /*@ assert mesh_relay_slots_valid(slots, slot_count); */
        return MESH_REJECT;
    }
    /*@ assert mesh_relay_slots_valid(slots, slot_count) && mesh_relay_valid(r); */
    if (mesh_rate_bucket_take(&slots[src_idx].fwd_bytes, bytes, now) !=
        MESH_OK) {
        /*@ assert mesh_relay_slot_ok(&slots[src_idx]); */
        /*@ assert mesh_relay_slots_valid(slots, slot_count); */
        return MESH_REJECT;
    }
    /*@ assert mesh_relay_slots_valid(slots, slot_count) && mesh_relay_valid(r); */
    if (mesh_rate_bucket_take(&r->total_pkts, MESH_RELAY_PKT_COST, now) !=
        MESH_OK) {
        /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
        return MESH_REJECT;
    }
    /*@ assert mesh_relay_slots_valid(slots, slot_count) && mesh_relay_valid(r); */
    if (mesh_rate_bucket_take(&r->total_bytes, bytes, now) != MESH_OK) {
        /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
        return MESH_REJECT;
    }
    /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
    return MESH_OK;
}

/*@ requires mesh_relay_valid(r);
    requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(out_len);
    requires \valid(dst_path + (0 .. MESH_PATH_MAX_SIZE - 1));
    requires \valid(dst_path_len);
    requires \separated(r, slots + (0 .. slot_count - 1),
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    requires \separated(d + (0 .. len - 1), r, slots + (0 .. slot_count - 1),
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    requires \separated(path + (0 .. path_len - 1), r,
                        slots + (0 .. slot_count - 1),
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    assigns slots[0 .. slot_count - 1],
            out[0 .. MESH_RELAY_PEERS_MAX_SIZE - 1], *out_len,
            dst_path[0 .. MESH_PATH_MAX_SIZE - 1], *dst_path_len;
    ensures mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      MESH_RELAY_PEERS_HEADER_SIZE <= *out_len <= MESH_RELAY_PEERS_MAX_SIZE &&
      *dst_path_len == path_len;
    ensures \result == MESH_REJECT ==>
      *out_len == \old(*out_len) && *dst_path_len == \old(*dst_path_len); */
static mesh_status mesh_relay_on_bind(const mesh_relay *r,
                                      mesh_relay_slot *slots,
                                      uint32_t slot_count, uint32_t per_ip,
                                      const uint8_t *d, uint32_t len,
                                      const uint8_t *path, uint32_t path_len,
                                      uint8_t *out, uint32_t *out_len,
                                      uint8_t *dst_path,
                                      uint32_t *dst_path_len, uint64_t now)
{
    mesh_path client;
    uint32_t idx;

    if (len != MESH_RELAY_BIND_SIZE || !mesh_ry_range_is_zero(d, 5, 8) ||
        mesh_path_decode(path, path_len, &client) != MESH_OK ||
        client.label_len != 0 ||
        mesh_relay_cookie_verify(r, d, path, path_len, now) != MESH_OK) {
        return MESH_REJECT;
    }
    idx = mesh_relay_find_exact(slots, slot_count, path, path_len, d + 8, now);
    if (idx < slot_count && !mesh_is_zero(slots[idx].circuit_id,
                                          MESH_RELAY_CIRCUIT_SIZE)) {
        slots[idx].family = client.family;
        slots[idx].port = client.remote_port;
        mesh_copy(slots[idx].ip, client.remote, 16);
        slots[idx].expires = mesh_ry_after(now, MESH_RELAY_TTL_MS);
    } else {
        uint8_t cid[MESH_RELAY_CIRCUIT_SIZE];

        if (per_ip == 0 ||
            mesh_relay_count_ip(slots, slot_count, client.family,
                                client.remote, now) >= per_ip ||
            mesh_relay_count_ip_node(slots, slot_count, client.family,
                                     client.remote, d + 8, now) >= 2u) {
            return MESH_REJECT;
        }
        idx = mesh_relay_find_free(slots, slot_count, now);
        if (idx >= slot_count ||
            mesh_crypto_random(cid, MESH_RELAY_CIRCUIT_SIZE) != MESH_OK) {
            return MESH_REJECT;
        }
        if (cid[0] == 0) {
            cid[0] = 1;
        }
        if (mesh_relay_find_by_circuit(slots, slot_count, cid, now) !=
            MESH_RELAY_NO_SLOT) {
            return MESH_REJECT;
        }
        slots[idx].active = 1;
        slots[idx].family = client.family;
        slots[idx].port = client.remote_port;
        slots[idx].path_len = path_len;
        slots[idx].expires = mesh_ry_after(now, MESH_RELAY_TTL_MS);
        mesh_copy(slots[idx].ip, client.remote, 16);
        mesh_copy(slots[idx].circuit_id, cid, MESH_RELAY_CIRCUIT_SIZE);
        mesh_copy(slots[idx].node_id, d + 8, MESH_ID_SIZE);
        mesh_copy(slots[idx].path, path, path_len);
        /*@ assert \forall integer k; 0 <= k < slot_count && k != idx ==>
                     mesh_relay_slot_ok(&slots[k]); */
        mesh_relay_slot_init_limits(r, slots, slot_count, idx, now);
    }
    /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
    {
        uint32_t peers_len = mesh_relay_write_peers(
            out, slots, slot_count, idx, &client, d + 56, d + 128, now);
        /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
        mesh_relay_put32(r, slots, slot_count, out_len, peers_len);
    }
    mesh_copy(dst_path, path, path_len);
    /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
    mesh_relay_put32(r, slots, slot_count, dst_path_len, path_len);
    return MESH_OK;
}

/*@ requires mesh_relay_valid(r);
    requires slot_count <= MESH_RELAY_MAX_SLOTS;
    requires mesh_relay_slots_valid(slots, slot_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(out_len);
    requires \valid(dst_path + (0 .. MESH_PATH_MAX_SIZE - 1));
    requires \valid(dst_path_len);
    requires \separated(r, slots + (0 .. slot_count - 1),
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    requires \separated(d + (0 .. len - 1), r, slots + (0 .. slot_count - 1),
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    requires \separated(path + (0 .. path_len - 1), r,
                        slots + (0 .. slot_count - 1),
                        out + (0 .. MESH_UDP_CAP - 1), out_len,
                        dst_path + (0 .. MESH_PATH_MAX_SIZE - 1),
                        dst_path_len);
    assigns *r, slots[0 .. slot_count - 1],
            out[0 .. MESH_UDP_CAP - 1], *out_len,
            dst_path[0 .. MESH_PATH_MAX_SIZE - 1], *dst_path_len;
    ensures mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      1 <= *out_len <= MESH_UDP_CAP &&
      1 <= *dst_path_len <= MESH_PATH_MAX_SIZE &&
      (\exists integer s, t; 0 <= s < slot_count && 0 <= t < slot_count &&
         s != t &&
         slots[s].active != 0 && now < slots[s].expires &&
         slots[s].path_len == path_len &&
         (\forall integer i; 0 <= i < path_len ==>
            slots[s].path[i] == path[i]) &&
         slots[t].active != 0 && now < slots[t].expires &&
         *dst_path_len == slots[t].path_len &&
         (\forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
            slots[t].circuit_id[i] == d[8 + i]) &&
         (\forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
            out[8 + i] == slots[s].circuit_id[i]) &&
         (\forall integer i; 0 <= i < *dst_path_len ==>
            dst_path[i] == slots[t].path[i]));
    ensures \result == MESH_REJECT ==>
      *out_len == \old(*out_len) && *dst_path_len == \old(*dst_path_len); */
static mesh_status mesh_relay_on_forward(mesh_relay *r, mesh_relay_slot *slots,
                                         uint32_t slot_count, const uint8_t *d,
                                         uint32_t len, const uint8_t *path,
                                         uint32_t path_len, uint8_t *out,
                                         uint32_t *out_len, uint8_t *dst_path,
                                         uint32_t *dst_path_len, uint64_t now)
{
    uint8_t dst_cid[MESH_RELAY_CIRCUIT_SIZE];
    uint32_t inner_off = 0;
    uint32_t inner_len = 0;
    uint32_t src_idx;
    uint32_t dst_idx;
    uint32_t dlen;
    uint32_t fwd_len;

    if (mesh_relay_forward_unwrap(d, len, dst_cid, &inner_off, &inner_len) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    src_idx = mesh_relay_find_by_path(slots, slot_count, path, path_len, now);
    if (src_idx >= slot_count ||
        mesh_is_zero(slots[src_idx].circuit_id, MESH_RELAY_CIRCUIT_SIZE)) {
        return MESH_REJECT;
    }
    dst_idx = mesh_relay_find_by_circuit(slots, slot_count, dst_cid, now);
    if (dst_idx >= slot_count || dst_idx == src_idx) {
        return MESH_REJECT;
    }
    dlen = slots[dst_idx].path_len;
    if (dlen < 1 || dlen > MESH_PATH_MAX_SIZE) {
        return MESH_REJECT;
    }
    fwd_len = MESH_RELAY_FORWARD_HEADER_SIZE + inner_len;
    if (mesh_relay_take_limits(r, slots, slot_count, src_idx, fwd_len, now) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    mesh_relay_write_forward(out, slots[src_idx].circuit_id, d + inner_off,
                             inner_len);
    /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
    mesh_relay_put32(r, slots, slot_count, out_len, fwd_len);
    mesh_copy(dst_path, slots[dst_idx].path, dlen);
    /*@ assert mesh_relay_valid(r) && mesh_relay_slots_valid(slots, slot_count); */
    mesh_relay_put32(r, slots, slot_count, dst_path_len, dlen);
    /*@ assert 0 <= src_idx < slot_count && 0 <= dst_idx < slot_count &&
               src_idx != dst_idx; */
    /*@ assert slots[src_idx].active != 0 && now < slots[src_idx].expires &&
               slots[src_idx].path_len == path_len; */
    /*@ assert slots[dst_idx].active != 0 && now < slots[dst_idx].expires &&
               *dst_path_len == slots[dst_idx].path_len; */
    /*@ assert \forall integer i; 0 <= i < path_len ==>
               slots[src_idx].path[i] == path[i]; */
    /*@ assert \forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
               slots[dst_idx].circuit_id[i] == d[8 + i]; */
    /*@ assert \forall integer i; 0 <= i < MESH_RELAY_CIRCUIT_SIZE ==>
               out[8 + i] == slots[src_idx].circuit_id[i]; */
    /*@ assert \forall integer i; 0 <= i < *dst_path_len ==>
               dst_path[i] == slots[dst_idx].path[i]; */
    return MESH_OK;
}

mesh_status mesh_relay_receive(mesh_relay *r, mesh_relay_slot *slots,
                               uint32_t slot_count, uint32_t per_ip,
                               const uint8_t *d, uint32_t len,
                               const uint8_t *path, uint32_t path_len,
                               uint8_t *out, uint32_t *out_len,
                               uint8_t *dst_path, uint32_t *dst_path_len,
                               uint64_t now)
{
    uint8_t kind = mesh_relay_datagram_kind(d, len);

    *out_len = 0;
    *dst_path_len = 0;
    if (kind == MESH_RELAY_KIND_HELLO) {
        return mesh_relay_on_hello(r, d, len, path, path_len, out, out_len,
                                   dst_path, dst_path_len, now);
    }
    if (kind == MESH_RELAY_KIND_BIND) {
        return mesh_relay_on_bind(r, slots, slot_count, per_ip, d, len, path,
                                  path_len, out, out_len, dst_path,
                                  dst_path_len, now);
    }
    if (kind == MESH_RELAY_KIND_FORWARD) {
        return mesh_relay_on_forward(r, slots, slot_count, d, len, path,
                                     path_len, out, out_len, dst_path,
                                     dst_path_len, now);
    }
    return MESH_REJECT;
}
