#include "internal.h"
#include "mesh/crypto.h"

static const uint8_t MESH_H_USER[15] = {
    0x6d, 0x65, 0x73, 0x68, 0x2d, 0x75, 0x73, 0x65, 0x72, 0x2d, 0x69, 0x64, 0x2d, 0x76, 0x31};
static const uint8_t MESH_H_ALG[9] = {
    0x4d, 0x4c, 0x2d, 0x44, 0x53, 0x41, 0x2d, 0x36, 0x35};
static const uint8_t MESH_H_ASSOC[19] = {
    0x6d, 0x65, 0x73, 0x68, 0x2d, 0x61, 0x73, 0x73, 0x6f, 0x63, 0x69, 0x61, 0x74, 0x69, 0x6f, 0x6e, 0x2d, 0x72, 0x31};

/* The transcript buffer holds E(t1,sigA,finA) as it grows. Each value that
   is hashed along the way is a prefix or an inner slice of it, differing
   only in a field count that is patched as the next field arrives:

     [0]      count, len 9248
     [6]      t1 = count, len 5877
     [12]       t0 = 00 03, len 4743
     [18]         m1_inner (4743)
     [4761]       len 32, nb; len 1088, ct          t0 ends at 5889
     [5889]     len 3309, sigB                      E(t0,sigB) ends at 9202
     [9202]     len 48, finB                        t1 ends at 9254
     [9254]   len 3309, sigA                        E(t1,sigA) ends at 12567
     [12567]  len 48, finA                          ends at 12619            */

/*@ requires \valid(w + (0 .. 12618));
    requires \valid_read(m1 + (0 .. 4748));
    requires \separated(w + (0 .. 12618), m1 + (0 .. 4748));
    assigns w[12 .. 4760]; */
static void mesh_tr_m1(uint8_t *w, const uint8_t *m1)
{
    w[12] = 0;
    w[13] = 3;
    mesh_put_u32(w + 14, MESH_M1_INNER_SIZE);
    w[18] = 0;
    w[19] = 2;
    mesh_copy(w + 20, m1 + 8, MESH_M1_SIZE - 8);
}

/* Appends nb and ct; sid = H(t0). */
/*@ requires \valid(w + (0 .. 12618));
    requires \valid(sid + (0 .. 47));
    requires \valid_read(nb + (0 .. 31));
    requires \valid_read(ct + (0 .. 1087));
    requires \separated(w + (0 .. 12618), nb + (0 .. 31));
    requires \separated(w + (0 .. 12618), ct + (0 .. 1087));
    requires \separated(w + (0 .. 12618), sid + (0 .. 47));
    assigns w[4761 .. 5888], sid[0 .. 47]; */
static void mesh_tr_m2(uint8_t *w, uint8_t *sid, const uint8_t *nb,
                       const uint8_t *ct)
{
    mesh_put_field(w, 4761, nb, MESH_NONCE_SIZE);
    mesh_put_field(w, 4797, ct, MESH_KEM_CT_SIZE);
    mesh_crypto_sha384(sid, w + 12, MESH_T0_SIZE);
}

/* Appends sigB; digest = H(E(t0,sigB)). */
/*@ requires \valid(w + (0 .. 12618));
    requires \valid(digest + (0 .. 47));
    requires \valid_read(sig + (0 .. 3308));
    requires \separated(w + (0 .. 12618), sig + (0 .. 3308));
    requires \separated(w + (0 .. 12618), digest + (0 .. 47));
    assigns w[6 .. 11], w[5889 .. 9201], digest[0 .. 47]; */
static void mesh_tr_sig_b(uint8_t *w, uint8_t *digest, const uint8_t *sig)
{
    w[6] = 0;
    w[7] = 2;
    mesh_put_u32(w + 8, MESH_T0_SIZE);
    mesh_put_field(w, 5889, sig, MESH_SIG_SIZE);
    mesh_crypto_sha384(digest, w + 6, MESH_T0_SIGNED_SIZE);
}

/* Appends finB; digest = H(t1). */
/*@ requires \valid(w + (0 .. 12618));
    requires \valid(digest + (0 .. 47));
    requires \valid_read(fin + (0 .. 47));
    requires \separated(w + (0 .. 12618), fin + (0 .. 47));
    requires \separated(w + (0 .. 12618), digest + (0 .. 47));
    assigns w[7], w[9202 .. 9253], digest[0 .. 47]; */
static void mesh_tr_fin_b(uint8_t *w, uint8_t *digest, const uint8_t *fin)
{
    w[7] = 3;
    mesh_put_field(w, 9202, fin, MESH_MAC_SIZE);
    mesh_crypto_sha384(digest, w + 6, MESH_T1_SIZE);
}

/* Appends sigA; digest = H(E(t1,sigA)). */
/*@ requires \valid(w + (0 .. 12618));
    requires \valid(digest + (0 .. 47));
    requires \valid_read(sig + (0 .. 3308));
    requires \separated(w + (0 .. 12618), sig + (0 .. 3308));
    requires \separated(w + (0 .. 12618), digest + (0 .. 47));
    assigns w[0 .. 5], w[9254 .. 12566], digest[0 .. 47]; */
static void mesh_tr_sig_a(uint8_t *w, uint8_t *digest, const uint8_t *sig)
{
    w[0] = 0;
    w[1] = 2;
    mesh_put_u32(w + 2, MESH_T1_SIZE);
    mesh_put_field(w, 9254, sig, MESH_SIG_SIZE);
    mesh_crypto_sha384(digest, w, MESH_T1_SIGNED_SIZE);
}

/* Appends finA; digest = H(E(t1,sigA,finA)). */
/*@ requires \valid(w + (0 .. 12618));
    requires \valid(digest + (0 .. 47));
    requires \valid_read(fin + (0 .. 47));
    requires \separated(w + (0 .. 12618), fin + (0 .. 47));
    requires \separated(w + (0 .. 12618), digest + (0 .. 47));
    assigns w[1], w[12567 .. 12618], digest[0 .. 47]; */
static void mesh_tr_fin_a(uint8_t *w, uint8_t *digest, const uint8_t *fin)
{
    w[1] = 3;
    mesh_put_field(w, 12567, fin, MESH_MAC_SIZE);
    mesh_crypto_sha384(digest, w, MESH_T1_FINAL_SIZE);
}

/* mac = HMAC(K(secret,label,sid), data) */
/*@ requires \valid(mac + (0 .. 47));
    requires \valid_read(secret + (0 .. secret_len - 1));
    requires \valid_read(sid + (0 .. 47));
    requires \valid_read(data + (0 .. len - 1));
    requires \separated(mac + (0 .. 47), secret + (0 .. secret_len - 1));
    requires \separated(mac + (0 .. 47), sid + (0 .. 47));
    requires \separated(mac + (0 .. 47), data + (0 .. len - 1));
    requires 1 <= secret_len <= 48 && 1 <= label <= 8;
    assigns mac[0 .. 47]; */
static void mesh_keyed_mac(uint8_t *mac, const uint8_t *secret,
                           uint32_t secret_len, uint8_t label,
                           const uint8_t *sid, const uint8_t *data,
                           uint32_t len)
{
    uint8_t key[48];
    (void)mesh_derive(key, 48, secret, secret_len, label, sid);
    mesh_crypto_hmac_sha384(mac, key, 48, data, len);
    mesh_crypto_wipe(key, 48);
}

/* Signs E(label,digest). */
/*@ requires \valid(sig + (0 .. 3308));
    requires \valid_read(seed + (0 .. 31));
    requires \valid_read(digest + (0 .. 47));
    requires \separated(sig + (0 .. 3308), seed + (0 .. 31));
    requires 1 <= label <= 3;
    assigns sig[0 .. 3308];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_sign_bound(uint8_t *sig, const uint8_t *seed,
                                   uint8_t label, const uint8_t *digest)
{
    uint8_t input[MESH_BOUND_MAX_SIZE];
    uint32_t n = mesh_bound_input(input, label, digest);
    return mesh_crypto_sign(sig, seed, input, n);
}

/*@ requires \valid_read(pk + (0 .. 1951));
    requires \valid_read(digest + (0 .. 47));
    requires \valid_read(sig + (0 .. 3308));
    requires 1 <= label <= 3;
    assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_verify_bound(const uint8_t *pk, uint8_t label,
                                     const uint8_t *digest, const uint8_t *sig)
{
    uint8_t input[MESH_BOUND_MAX_SIZE];
    uint32_t n = mesh_bound_input(input, label, digest);
    return mesh_crypto_verify(pk, input, n, sig);
}

void mesh_identity(uint8_t *out, const uint8_t *pk)
{
    uint8_t input[1990];
    input[0] = 0;
    input[1] = 3;
    mesh_put_field(input, 2, MESH_H_USER, 15);
    mesh_put_field(input, 21, MESH_H_ALG, 9);
    mesh_put_field(input, 34, pk, MESH_PK_SIZE);
    mesh_crypto_sha384(out, input, 1990);
}

/* 1 if a sorts before b as an unsigned big-endian number, 0 if after, 2 if
   they are equal. Identities are public. */
/*@ requires \valid_read(a + (0 .. 47));
    requires \valid_read(b + (0 .. 47));
    assigns \nothing;
    ensures \result == 0 || \result == 1 || \result == 2; */
static int mesh_id_order(const uint8_t *a, const uint8_t *b)
{
    /*@ loop invariant 0 <= i <= 48;
        loop assigns i;
        loop variant 48 - i; */
    for (uint32_t i = 0; i < 48; i++) {
        if (a[i] != b[i]) {
            return a[i] < b[i] ? 1 : 0;
        }
    }
    return 2;
}

mesh_status mesh_pair_init(mesh_pair *out, const uint8_t *local_pk,
                           const uint8_t *peer_pk)
{
    uint8_t local[48];
    uint8_t peer[48];
    uint8_t input[129];
    int order;

    mesh_identity(local, local_pk);
    mesh_identity(peer, peer_pk);
    order = mesh_id_order(local, peer);
    if (order == 2) {
        return MESH_REJECT;
    }
    if (order == 1) {
        mesh_copy(out->a_id, local, 48);
        mesh_copy(out->b_id, peer, 48);
        out->local_is_a = 1;
    } else {
        mesh_copy(out->a_id, peer, 48);
        mesh_copy(out->b_id, local, 48);
        out->local_is_a = 0;
    }
    input[0] = 0;
    input[1] = 3;
    mesh_put_field(input, 2, MESH_H_ASSOC, 19);
    mesh_put_field(input, 25, out->a_id, 48);
    mesh_put_field(input, 77, out->b_id, 48);
    mesh_crypto_sha384(out->association, input, 129);
    return MESH_OK;
}

/* Remembers which flight was just accepted, for mesh_*_repeat. */
/*@ requires 1 <= len <= MESH_FLIGHT_CAP;
    requires \valid(seen + (0 .. 47));
    requires \valid(repeats);
    requires \valid_read(flight + (0 .. len - 1));
    requires \separated(seen + (0 .. 47), flight + (0 .. len - 1));
    requires \separated(repeats, seen + (0 .. 47));
    assigns seen[0 .. 47], *repeats;
    ensures *repeats == 0; */
static void mesh_remember(uint8_t *seen, uint8_t *repeats, uint8_t number,
                          const uint8_t *flight, uint32_t len)
{
    mesh_flight_commitment(seen, number, flight, len);
    *repeats = 0;
}

/* 1 when `flight` is the remembered one and a repeat is still allowed. */
/*@ requires 1 <= len <= MESH_FLIGHT_CAP;
    requires \valid_read(seen + (0 .. 47));
    requires \valid_read(flight + (0 .. len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> repeats < MESH_FLIGHT_REPEATS; */
static int mesh_is_repeat(const uint8_t *seen, uint8_t repeats, uint8_t number,
                          const uint8_t *flight, uint32_t len)
{
    uint8_t digest[48];

    if (repeats >= MESH_FLIGHT_REPEATS) {
        return 0;
    }
    mesh_flight_commitment(digest, number, flight, len);
    return mesh_equal(digest, seen, MESH_HASH_SIZE) ? 1 : 0;
}

/*@ requires \valid(h);
    requires \valid_read(pair);
    requires \valid_read(seed + (0 .. 31));
    requires \separated(h, pair);
    requires \separated(h, seed + (0 .. 31));
    assigns *h;
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_initiator_start_steps(mesh_initiator *h,
                                              const mesh_pair *pair,
                                              const uint8_t *seed,
                                              uint64_t seq)
{
    uint8_t ek[MESH_KEM_PK_SIZE];
    uint8_t header[MESH_HEADER_SIZE];
    uint8_t digest[48];
    uint8_t sig[MESH_SIG_SIZE];

    if (pair->local_is_a != 1) {
        return MESH_REJECT;
    }
    if (mesh_crypto_random(h->na, MESH_NONCE_SIZE) != MESH_OK ||
        mesh_crypto_kem_keygen(ek, h->dk) != MESH_OK) {
        mesh_crypto_wipe(h->dk, 2400);
        return MESH_REJECT;
    }
    if (mesh_header_encode(header, pair->association, pair->a_id, pair->b_id,
                           seq, h->na, ek) != MESH_OK) {
        mesh_crypto_wipe(h->dk, 2400);
        return MESH_REJECT;
    }
    mesh_crypto_sha384(digest, header, MESH_HEADER_SIZE);
    if (mesh_sign_bound(sig, seed, MESH_BOUND_INITIATION, digest) != MESH_OK) {
        mesh_crypto_wipe(h->dk, 2400);
        return MESH_REJECT;
    }
    mesh_m1_encode(h->m1, header, sig);
    mesh_tr_m1(h->transcript, h->m1);
    return MESH_OK;
}

mesh_status mesh_initiator_start(mesh_initiator *h, const mesh_pair *pair,
                                 const uint8_t *seed, uint64_t seq)
{
    mesh_status status = mesh_initiator_start_steps(h, pair, seed, seq);
    h->state = status == MESH_OK ? MESH_HS_WAIT_M2 : MESH_HS_IDLE;
    return status;
}

mesh_status mesh_initiator_m2(mesh_initiator *h, const uint8_t *seed,
                              const uint8_t *peer_pk, const uint8_t *m2,
                              uint32_t len)
{
    uint8_t digest[48];
    uint8_t mac[48];
    uint8_t sig[MESH_SIG_SIZE];

    if (h->state != MESH_HS_WAIT_M2 ||
        mesh_m2_check(m2, len, h->na) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_tr_m2(h->transcript, h->sid, m2 + MESH_M2_NB_OFFSET,
               m2 + MESH_M2_CT_OFFSET);
    if (mesh_verify_bound(peer_pk, MESH_BOUND_RESPONDER, h->sid,
                          m2 + MESH_M2_SIG_OFFSET) != MESH_OK) {
        return MESH_REJECT;
    }
    if (mesh_crypto_kem_decaps(h->ss, m2 + MESH_M2_CT_OFFSET, h->dk) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    mesh_tr_sig_b(h->transcript, digest, m2 + MESH_M2_SIG_OFFSET);
    mesh_keyed_mac(mac, h->ss, 32, MESH_LABEL_FINISHED_B, h->sid, digest, 48);
    if (!mesh_crypto_equal(mac, m2 + MESH_M2_FIN_OFFSET, 48)) {
        mesh_crypto_wipe(h->ss, 32);
        return MESH_REJECT;
    }
    mesh_tr_fin_b(h->transcript, digest, m2 + MESH_M2_FIN_OFFSET);
    if (mesh_sign_bound(sig, seed, MESH_BOUND_INITIATOR, digest) != MESH_OK) {
        mesh_crypto_wipe(h->ss, 32);
        return MESH_REJECT;
    }
    mesh_tr_sig_a(h->transcript, digest, sig);
    mesh_keyed_mac(mac, h->ss, 32, MESH_LABEL_FINISHED_A, h->sid, digest, 48);
    mesh_tr_fin_a(h->transcript, digest, mac);
    (void)mesh_derive(h->root, MESH_ROOT_SIZE, h->ss, 32,
                      MESH_LABEL_SESSION_ROOT, digest);
    mesh_m3_encode(h->m3, h->sid, sig, mac);
    mesh_crypto_wipe(h->ss, 32);
    mesh_crypto_wipe(h->dk, 2400);
    mesh_remember(h->seen, &h->repeats, 2, m2, len);
    h->state = MESH_HS_WAIT_M4;
    return MESH_OK;
}

mesh_status mesh_initiator_m4(mesh_initiator *h, const uint8_t *m4,
                              uint32_t len)
{
    uint8_t input[MESH_BOUND_MAX_SIZE];
    uint8_t mac[48];
    uint32_t n;

    if (h->state != MESH_HS_WAIT_M4 ||
        mesh_m4_check(m4, len, h->sid) != MESH_OK) {
        return MESH_REJECT;
    }
    n = mesh_bound_input(input, MESH_BOUND_ACCEPTED, h->sid);
    mesh_keyed_mac(mac, h->root, MESH_ROOT_SIZE, MESH_LABEL_CONFIRM_B, h->sid,
                   input, n);
    if (!mesh_crypto_equal(mac, m4 + MESH_M4_ACK_OFFSET, 48)) {
        return MESH_REJECT;
    }
    h->state = MESH_HS_COMPLETE;
    return MESH_OK;
}

/* Checks M1 syntax, sequence floor and ML-DSA signature without touching h. */
/*@ requires \valid(seq);
    requires \valid_read(pair);
    requires \valid_read(peer_pk + (0 .. 1951));
    requires \valid_read(m1 + (0 .. len - 1));
    requires \separated(seq, m1 + (0 .. len - 1));
    requires \separated(seq, pair);
    assigns *seq;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> floor <= *seq < 18446744073709551615 &&
      len == MESH_M1_SIZE && pair->local_is_a == 0; */
static mesh_status mesh_responder_m1_auth(const mesh_pair *pair,
                                          const uint8_t *peer_pk,
                                          const uint8_t *m1, uint32_t len,
                                          uint64_t floor, uint64_t *seq)
{
    uint8_t digest[48];
    uint64_t value = 0;

    if (pair->local_is_a != 0) {
        return MESH_REJECT;
    }
    if (mesh_m1_check(m1, len, pair->association, pair->a_id, pair->b_id,
                      &value) != MESH_OK ||
        value < floor) {
        return MESH_REJECT;
    }
    mesh_crypto_sha384(digest, m1 + MESH_M1_HEADER_OFFSET, MESH_HEADER_SIZE);
    if (mesh_verify_bound(peer_pk, MESH_BOUND_INITIATION, digest,
                          m1 + MESH_M1_SIG_OFFSET) != MESH_OK) {
        return MESH_REJECT;
    }
    *seq = value;
    return MESH_OK;
}

/* Post-authentication responder work: KEM encapsulation, transcript and M2. */
/*@ requires \valid(h);
    requires \valid_read(seed + (0 .. 31));
    requires \valid_read(m1 + (0 .. MESH_M1_SIZE - 1));
    requires \separated(h, seed + (0 .. 31));
    requires \separated(h, m1 + (0 .. MESH_M1_SIZE - 1));
    assigns *h;
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_responder_m1_steps(mesh_responder *h,
                                           const uint8_t *seed,
                                           const uint8_t *m1)
{
    uint8_t digest[48];
    uint8_t mac[48];
    uint8_t nb[MESH_NONCE_SIZE];
    uint8_t ct[MESH_KEM_CT_SIZE];
    uint8_t sig[MESH_SIG_SIZE];

    if (mesh_crypto_kem_encaps(ct, h->ss,
                               m1 + MESH_M1_HEADER_OFFSET +
                                   MESH_HEADER_EK_OFFSET) != MESH_OK ||
        mesh_crypto_random(nb, MESH_NONCE_SIZE) != MESH_OK) {
        mesh_crypto_wipe(h->ss, 32);
        return MESH_REJECT;
    }
    mesh_copy(h->na, m1 + MESH_M1_HEADER_OFFSET + MESH_HEADER_NA_OFFSET,
              MESH_NONCE_SIZE);
    mesh_tr_m1(h->transcript, m1);
    mesh_tr_m2(h->transcript, h->sid, nb, ct);
    if (mesh_sign_bound(sig, seed, MESH_BOUND_RESPONDER, h->sid) != MESH_OK) {
        mesh_crypto_wipe(h->ss, 32);
        return MESH_REJECT;
    }
    mesh_tr_sig_b(h->transcript, digest, sig);
    mesh_keyed_mac(mac, h->ss, 32, MESH_LABEL_FINISHED_B, h->sid, digest, 48);
    mesh_tr_fin_b(h->transcript, digest, mac);
    mesh_m2_encode(h->m2, h->na, nb, ct, sig, mac);
    return MESH_OK;
}

mesh_status mesh_responder_m1(mesh_responder *h, const mesh_pair *pair,
                              const uint8_t *seed, const uint8_t *peer_pk,
                              const uint8_t *m1, uint32_t len, uint64_t floor,
                              uint64_t *seq)
{
    uint64_t value = 0;

    if (mesh_responder_m1_auth(pair, peer_pk, m1, len, floor, &value) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    /* Authenticated from here on: only now is KEM and session state spent. */
    if (mesh_responder_m1_steps(h, seed, m1) != MESH_OK) {
        mesh_responder_wipe(h);
        return MESH_REJECT;
    }
    mesh_remember(h->seen, &h->repeats, 1, m1, MESH_M1_SIZE);
    h->state = MESH_HS_WAIT_M3;
    *seq = value;
    return MESH_OK;
}

mesh_status mesh_responder_m3(mesh_responder *h, const uint8_t *peer_pk,
                              const uint8_t *m3, uint32_t len)
{
    uint8_t input[MESH_BOUND_MAX_SIZE];
    uint8_t digest[48];
    uint8_t mac[48];
    uint32_t n;

    if (h->state != MESH_HS_WAIT_M3 ||
        mesh_m3_check(m3, len, h->sid) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_crypto_sha384(digest, h->transcript + 6, MESH_T1_SIZE);
    if (mesh_verify_bound(peer_pk, MESH_BOUND_INITIATOR, digest,
                          m3 + MESH_M3_SIG_OFFSET) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_tr_sig_a(h->transcript, digest, m3 + MESH_M3_SIG_OFFSET);
    mesh_keyed_mac(mac, h->ss, 32, MESH_LABEL_FINISHED_A, h->sid, digest, 48);
    if (!mesh_crypto_equal(mac, m3 + MESH_M3_FIN_OFFSET, 48)) {
        return MESH_REJECT;
    }
    mesh_tr_fin_a(h->transcript, digest, m3 + MESH_M3_FIN_OFFSET);
    (void)mesh_derive(h->root, MESH_ROOT_SIZE, h->ss, 32,
                      MESH_LABEL_SESSION_ROOT, digest);
    mesh_crypto_wipe(h->ss, 32);
    n = mesh_bound_input(input, MESH_BOUND_ACCEPTED, h->sid);
    mesh_keyed_mac(mac, h->root, MESH_ROOT_SIZE, MESH_LABEL_CONFIRM_B, h->sid,
                   input, n);
    mesh_m4_encode(h->m4, h->sid, mac);
    mesh_remember(h->seen, &h->repeats, 3, m3, len);
    h->state = MESH_HS_COMPLETE;
    return MESH_OK;
}

mesh_status mesh_initiator_repeat(mesh_initiator *h, const uint8_t *m2,
                                  uint32_t len)
{
    if (h->state != MESH_HS_WAIT_M4 || len != MESH_M2_SIZE ||
        !mesh_is_repeat(h->seen, h->repeats, 2, m2, len)) {
        return MESH_REJECT;
    }
    h->repeats += 1;
    return MESH_OK;
}

mesh_status mesh_responder_repeat(mesh_responder *h, const uint8_t *flight,
                                  uint32_t len, uint8_t *reply)
{
    uint8_t number;

    if (h->state == MESH_HS_WAIT_M3 && len == MESH_M1_SIZE) {
        number = 1;
    } else if (h->state == MESH_HS_COMPLETE && len == MESH_M3_SIZE) {
        number = 3;
    } else {
        return MESH_REJECT;
    }
    if (!mesh_is_repeat(h->seen, h->repeats, number, flight, len)) {
        return MESH_REJECT;
    }
    h->repeats += 1;
    *reply = (uint8_t)(number + 1);
    return MESH_OK;
}

void mesh_initiator_wipe(mesh_initiator *h)
{
    mesh_crypto_wipe(h->dk, 2400);
    mesh_crypto_wipe(h->ss, 32);
    mesh_crypto_wipe(h->root, MESH_ROOT_SIZE);
    mesh_crypto_wipe(h->seen, MESH_HASH_SIZE);
    h->repeats = 0;
    h->state = MESH_HS_IDLE;
}

void mesh_responder_wipe(mesh_responder *h)
{
    mesh_crypto_wipe(h->ss, 32);
    mesh_crypto_wipe(h->root, MESH_ROOT_SIZE);
    mesh_crypto_wipe(h->seen, MESH_HASH_SIZE);
    h->repeats = 0;
    h->state = MESH_HS_IDLE;
}
