/* Executable tests. The proofs cover memory safety and the stated contracts
   of the C code; these cover what proofs cannot: that derived keys and sealed
   records are the right bytes, and that tampering is rejected.

   The expected values were computed independently with Python's hashlib and
   hmac and the `cryptography` package's ChaCha20-Poly1305, from the formulas
   in the protocol profile. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mesh/crypto.h"
#include "mesh/mesh.h"

static unsigned checks;

#define CHECK(condition) \
    do { \
        checks++; \
        if (!(condition)) { \
            fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #condition); \
            exit(1); \
        } \
    } while (0)

static const uint8_t V_ROOT[48] = {
    0x2c, 0x97, 0xf7, 0x04, 0xc1, 0xcb, 0xee, 0xe6, 0x4e, 0x2f, 0xd4, 0xd9,
    0xb3, 0x03, 0xb8, 0x05, 0xd4, 0xac, 0x40, 0xee, 0x39, 0x50, 0x09, 0x33,
    0xd9, 0x13, 0xfd, 0xfc, 0x33, 0xd2, 0x54, 0x55, 0xdf, 0x14, 0xe6, 0x4e,
    0xb6, 0x07, 0x66, 0x82, 0x38, 0x99, 0x56, 0xad, 0xbc, 0xb8, 0xfc, 0x4e};
static const uint8_t V_FIN_B[48] = {
    0x82, 0xd7, 0x5b, 0x15, 0xbb, 0x27, 0x24, 0xfd, 0xea, 0xc0, 0x03, 0x6f,
    0xde, 0x61, 0x82, 0x2a, 0xc6, 0xb4, 0xbe, 0xcd, 0xf1, 0xdf, 0x7e, 0x42,
    0xdb, 0x11, 0x6c, 0x0f, 0xe5, 0xb9, 0x76, 0xf3, 0x1c, 0xce, 0xa2, 0x57,
    0x1f, 0x56, 0x65, 0x2c, 0x54, 0x8e, 0xf8, 0x3f, 0x9b, 0x7a, 0x89, 0xf6};
static const uint8_t V_KEY_AB[32] = {
    0xc6, 0xeb, 0xa1, 0xfc, 0x1e, 0xed, 0x19, 0xc4, 0xac, 0xbe, 0x5f, 0xe5,
    0x8f, 0x8c, 0xea, 0xfe, 0x86, 0xd3, 0xa2, 0xa0, 0xf8, 0x74, 0x3a, 0x49,
    0x2c, 0xcb, 0x47, 0x75, 0xb0, 0x4d, 0x1e, 0xfd};
static const uint8_t V_KEY_BA[32] = {
    0x38, 0x5c, 0x71, 0xae, 0xb0, 0x7d, 0x25, 0xd1, 0x5a, 0xd5, 0xd1, 0x02,
    0x3f, 0x23, 0x45, 0xc0, 0x9f, 0x1a, 0x47, 0x17, 0xd2, 0xaf, 0x83, 0x2e,
    0x4f, 0x9b, 0x08, 0x26, 0x68, 0xf4, 0xec, 0x7a};
static const uint8_t V_IV_AB[12] = {
    0x6c, 0x5b, 0xa2, 0x11, 0x53, 0xe2, 0xea, 0x86, 0xd8, 0x27, 0x30, 0x33};
static const uint8_t V_IV_BA[12] = {
    0xa5, 0xf4, 0xed, 0x0e, 0x2b, 0xb6, 0xf3, 0x32, 0xdb, 0x5a, 0xc1, 0x1d};
static const uint8_t V_FIN_A[48] = {
    0x67, 0x54, 0x11, 0x38, 0x65, 0xb4, 0x5b, 0x50, 0x0a, 0x80, 0xea, 0x68,
    0xdf, 0x9b, 0x0f, 0x22, 0xba, 0x13, 0x04, 0x0a, 0x31, 0x6c, 0x4e, 0xb1,
    0xf8, 0x74, 0x5c, 0xe6, 0xae, 0xbe, 0x43, 0x52, 0x4d, 0xd6, 0xce, 0x2d,
    0x51, 0xda, 0x10, 0x09, 0x24, 0xf6, 0x8d, 0xb4, 0x04, 0xd1, 0x3a, 0x7e};
static const uint8_t V_CONFIRM[48] = {
    0xb8, 0xe5, 0x0d, 0x66, 0xd8, 0x2c, 0x5e, 0xad, 0xf3, 0x85, 0xd0, 0x3e,
    0x3b, 0xc8, 0x10, 0xd2, 0x2c, 0x53, 0x85, 0xe9, 0x0c, 0xac, 0x48, 0x04,
    0x22, 0xc9, 0x76, 0x4a, 0x87, 0x9a, 0x1d, 0x95, 0x05, 0x17, 0x9d, 0x85,
    0x97, 0xfb, 0x32, 0xac, 0x2b, 0x9b, 0x5f, 0x02, 0x73, 0x17, 0x7f, 0x56};
static const uint8_t V_DATA_PT[20] = {
    0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x05, 0x00, 0x06,
    0x00, 0x01, 0x70, 0x61, 0x63, 0x6b, 0x65, 0x74};
static const uint8_t V_RECORD[102] = {
    0x4d, 0x52, 0x31, 0x00, 0x04, 0x03, 0x00, 0x00, 0x10, 0x11, 0x12, 0x13,
    0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f,
    0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b,
    0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37,
    0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e, 0x3f, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x05, 0x00, 0x14, 0x1b, 0x4f, 0xd3, 0xfe, 0xc7, 0xb4,
    0x1d, 0xd0, 0xd8, 0x7b, 0x8e, 0xd1, 0x3e, 0x04, 0xbe, 0xbe, 0x2a, 0x00,
    0xe4, 0xfc, 0xde, 0xfc, 0x1b, 0xca, 0xcd, 0x5f, 0xcc, 0x9e, 0x2b, 0x80,
    0x31, 0xbb, 0xf1, 0x67, 0x17, 0xa4};

static void fill(uint8_t *p, size_t n, uint8_t first)
{
    for (size_t i = 0; i < n; i++) {
        p[i] = (uint8_t)(first + i);
    }
}

static void test_derive(void)
{
    uint8_t ss[32], context[48], root[48], sid[48], out[48];
    mesh_traffic keys;

    fill(ss, 32, 0x00);
    fill(context, 48, 0x40);
    fill(root, 48, 0x80);
    fill(sid, 48, 0x10);

    CHECK(mesh_derive(out, 48, ss, 32, MESH_LABEL_SESSION_ROOT, context) == MESH_OK);
    CHECK(memcmp(out, V_ROOT, 48) == 0);
    CHECK(mesh_derive(out, 48, ss, 32, MESH_LABEL_FINISHED_B, context) == MESH_OK);
    CHECK(memcmp(out, V_FIN_B, 48) == 0);
    CHECK(mesh_derive(out, 48, ss, 32, MESH_LABEL_FINISHED_A, context) == MESH_OK);
    CHECK(memcmp(out, V_FIN_A, 48) == 0);
    CHECK(mesh_derive(out, 48, root, 48, MESH_LABEL_CONFIRM_B, sid) == MESH_OK);
    CHECK(memcmp(out, V_CONFIRM, 48) == 0);

    CHECK(mesh_derive(out, 0, ss, 32, MESH_LABEL_SESSION_ROOT, context) == MESH_REJECT);
    CHECK(mesh_derive(out, 48, ss, 0, MESH_LABEL_SESSION_ROOT, context) == MESH_REJECT);
    CHECK(mesh_derive(out, 48, ss, 32, 0, context) == MESH_REJECT);
    CHECK(mesh_derive(out, 48, ss, 32, 9, context) == MESH_REJECT);

    mesh_traffic_derive(&keys, root, sid);
    CHECK(memcmp(keys.key[0], V_KEY_AB, 32) == 0);
    CHECK(memcmp(keys.key[1], V_KEY_BA, 32) == 0);
    CHECK(memcmp(keys.iv[0], V_IV_AB, 12) == 0);
    CHECK(memcmp(keys.iv[1], V_IV_BA, 12) == 0);
}

static void test_record(void)
{
    const uint64_t limit = UINT64_C(1) << 24;
    uint8_t sid[48], other[48], datagram[MESH_UDP_CAP], copy[MESH_UDP_CAP];
    uint8_t plain[MESH_RECORD_MAX_PLAINTEXT];
    uint32_t written = 0;
    mesh_record rec;

    fill(sid, 48, 0x10);
    fill(other, 48, 0x11);

    /* Known answer. */
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, V_KEY_AB, V_IV_AB,
                           sid, MESH_RECORD_DATA, 0, 5, V_DATA_PT,
                           sizeof V_DATA_PT, limit) == MESH_OK);
    CHECK(written == sizeof V_RECORD);
    CHECK(memcmp(datagram, V_RECORD, written) == 0);

    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_AB, sid, 0, limit) == MESH_OK);
    CHECK(rec.type == MESH_RECORD_DATA && rec.direction == 0 && rec.number == 5);
    CHECK(rec.plaintext_len == sizeof V_DATA_PT);
    CHECK(memcmp(plain, V_DATA_PT, sizeof V_DATA_PT) == 0);

    /* Any single flipped bit anywhere in the datagram is rejected. */
    for (uint32_t i = 0; i < written; i++) {
        for (int bit = 0; bit < 8; bit++) {
            memcpy(copy, datagram, written);
            copy[i] ^= (uint8_t)(1u << bit);
            CHECK(mesh_record_open(plain, sizeof plain, &rec, copy, written,
                                   V_KEY_AB, V_IV_AB, sid, 0, limit) == MESH_REJECT);
        }
    }
    /* Truncation and extension. */
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written - 1,
                           V_KEY_AB, V_IV_AB, sid, 0, limit) == MESH_REJECT);
    memcpy(copy, datagram, written);
    copy[written] = 0;
    CHECK(mesh_record_open(plain, sizeof plain, &rec, copy, written + 1,
                           V_KEY_AB, V_IV_AB, sid, 0, limit) == MESH_REJECT);
    /* Wrong key, IV, session, direction; number at the limit; small buffer. */
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_BA,
                           V_IV_AB, sid, 0, limit) == MESH_REJECT);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_BA, sid, 0, limit) == MESH_REJECT);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_AB, other, 0, limit) == MESH_REJECT);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_AB, sid, 1, limit) == MESH_REJECT);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_AB, sid, 0, 5) == MESH_REJECT);
    CHECK(mesh_record_open(plain, sizeof V_DATA_PT - 1, &rec, datagram, written,
                           V_KEY_AB, V_IV_AB, sid, 0, limit) == MESH_REJECT);

    /* Sealing refuses what the record rules refuse. */
    written = 7;
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, V_KEY_AB, V_IV_AB,
                           sid, MESH_RECORD_DATA, 0, limit, V_DATA_PT,
                           sizeof V_DATA_PT, limit) == MESH_REJECT);
    CHECK(mesh_record_seal(datagram, MESH_RECORD_OVERHEAD + sizeof V_DATA_PT - 1,
                           &written, V_KEY_AB, V_IV_AB, sid, MESH_RECORD_DATA, 0,
                           5, V_DATA_PT, sizeof V_DATA_PT, limit) == MESH_REJECT);
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, V_KEY_AB, V_IV_AB,
                           sid, MESH_RECORD_READY, 1, 0, NULL, 0, limit) == MESH_REJECT);
    CHECK(written == 7);

    /* Empty and largest records round-trip; each direction has its own key. */
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, V_KEY_AB, V_IV_AB,
                           sid, MESH_RECORD_READY, 0, 0, NULL, 0, limit) == MESH_OK);
    CHECK(written == MESH_RECORD_OVERHEAD);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_AB, sid, 0, limit) == MESH_OK);
    CHECK(rec.type == MESH_RECORD_READY && rec.plaintext_len == 0);

    fill(copy, 1038, 3);
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, V_KEY_BA, V_IV_BA,
                           sid, MESH_RECORD_DATA, 1, 77, copy, 1038, limit) == MESH_OK);
    CHECK(written == MESH_RECORD_OVERHEAD + 1038);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_BA,
                           V_IV_BA, sid, 1, limit) == MESH_OK);
    CHECK(rec.number == 77 && rec.plaintext_len == 1038);
    CHECK(memcmp(plain, copy, 1038) == 0);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, V_KEY_AB,
                           V_IV_AB, sid, 1, limit) == MESH_REJECT);
}

static void test_flights(void)
{
    static uint8_t header[MESH_HEADER_SIZE], m1[MESH_M1_SIZE], m2[MESH_M2_SIZE];
    static uint8_t m3[MESH_M3_SIZE], m4[MESH_M4_SIZE], copy[MESH_M1_SIZE];
    static uint8_t ek[MESH_KEM_PK_SIZE], ct[MESH_KEM_CT_SIZE], sig[MESH_SIG_SIZE];
    uint8_t association[48], a[48], b[48], na[32], nb[32], sid[48], mac[48];
    uint64_t seq = 0;

    fill(association, 48, 1);
    fill(a, 48, 2);
    fill(b, 48, 3);
    fill(na, 32, 4);
    fill(nb, 32, 5);
    fill(sid, 48, 6);
    fill(mac, 48, 7);
    fill(ek, sizeof ek, 8);
    fill(ct, sizeof ct, 9);
    fill(sig, sizeof sig, 10);

    CHECK(mesh_header_encode(header, association, a, b, 0, na, ek) == MESH_REJECT);
    CHECK(mesh_header_encode(header, association, a, b, UINT64_MAX, na, ek) == MESH_REJECT);
    CHECK(mesh_header_encode(header, association, a, b, 42, na, ek) == MESH_OK);
    mesh_m1_encode(m1, header, sig);
    CHECK(mesh_m1_check(m1, sizeof m1, association, a, b, &seq) == MESH_OK);
    CHECK(seq == 42);
    CHECK(memcmp(m1 + MESH_M1_HEADER_OFFSET + MESH_HEADER_NA_OFFSET, na, 32) == 0);
    CHECK(memcmp(m1 + MESH_M1_HEADER_OFFSET + MESH_HEADER_EK_OFFSET, ek, sizeof ek) == 0);
    CHECK(memcmp(m1 + MESH_M1_SIG_OFFSET, sig, sizeof sig) == 0);
    CHECK(mesh_m1_check(m1, sizeof m1 - 1, association, a, b, &seq) == MESH_REJECT);
    CHECK(mesh_m1_check(m1, sizeof m1, association, b, a, &seq) == MESH_REJECT);
    /* Every byte before the nonce is framing or a checked field. */
    for (uint32_t i = 0; i < MESH_M1_HEADER_OFFSET + MESH_HEADER_SEQ_OFFSET; i++) {
        memcpy(copy, m1, sizeof m1);
        copy[i] ^= 0x80;
        CHECK(mesh_m1_check(copy, sizeof m1, association, a, b, &seq) == MESH_REJECT);
    }

    mesh_m2_encode(m2, na, nb, ct, sig, mac);
    CHECK(mesh_m2_check(m2, sizeof m2, na) == MESH_OK);
    CHECK(mesh_m2_check(m2, sizeof m2, nb) == MESH_REJECT);
    CHECK(memcmp(m2 + MESH_M2_CT_OFFSET, ct, sizeof ct) == 0);
    CHECK(memcmp(m2 + MESH_M2_FIN_OFFSET, mac, 48) == 0);
    for (uint32_t i = 0; i < MESH_M2_NB_OFFSET - 4; i++) {
        memcpy(copy, m2, sizeof m2);
        copy[i] ^= 0x80;
        CHECK(mesh_m2_check(copy, sizeof m2, na) == MESH_REJECT);
    }

    mesh_m3_encode(m3, sid, sig, mac);
    CHECK(mesh_m3_check(m3, sizeof m3, sid) == MESH_OK);
    CHECK(mesh_m3_check(m3, sizeof m3, mac) == MESH_REJECT);
    CHECK(memcmp(m3 + MESH_M3_SIG_OFFSET, sig, sizeof sig) == 0);

    mesh_m4_encode(m4, sid, mac);
    CHECK(mesh_m4_check(m4, sizeof m4, sid) == MESH_OK);
    CHECK(mesh_m4_check(m4, sizeof m4 + 1, sid) == MESH_REJECT);
    for (uint32_t i = 0; i < MESH_M4_ACK_OFFSET; i++) {
        memcpy(copy, m4, sizeof m4);
        copy[i] ^= 0x80;
        CHECK(mesh_m4_check(copy, sizeof m4, sid) == MESH_REJECT);
    }
}

/* Recomputes the session from the flights alone, through the transcript
   builders whose layouts are proved exactly, and without the handshake's own
   transcript buffer. */
static void independent_session(uint8_t *sid, uint8_t *root, const uint8_t *ss,
                                const uint8_t *m1, const uint8_t *m2,
                                const uint8_t *m3)
{
    static uint8_t inner[MESH_M1_INNER_SIZE], t0[MESH_T0_SIZE];
    static uint8_t t1[MESH_T1_SIZE], last[MESH_T1_FINAL_SIZE];
    uint8_t digest[48], key[48], mac[48];

    mesh_m1_inner(inner, m1);
    CHECK(mesh_transcript_encode(t0, inner, sizeof inner, m2 + MESH_M2_NB_OFFSET, 32,
                                 m2 + MESH_M2_CT_OFFSET, MESH_KEM_CT_SIZE) == sizeof t0);
    mesh_crypto_sha384(sid, t0, sizeof t0);

    CHECK(mesh_transcript_encode(last, t0, sizeof t0, m2 + MESH_M2_SIG_OFFSET,
                                 MESH_SIG_SIZE, NULL, 0) == MESH_T0_SIGNED_SIZE);
    mesh_crypto_sha384(digest, last, MESH_T0_SIGNED_SIZE);
    CHECK(mesh_derive(key, 48, ss, 32, MESH_LABEL_FINISHED_B, sid) == MESH_OK);
    mesh_crypto_hmac_sha384(mac, key, 48, digest, 48);
    CHECK(memcmp(mac, m2 + MESH_M2_FIN_OFFSET, 48) == 0);

    CHECK(mesh_transcript_encode(t1, t0, sizeof t0, m2 + MESH_M2_SIG_OFFSET,
                                 MESH_SIG_SIZE, m2 + MESH_M2_FIN_OFFSET, 48) == sizeof t1);
    CHECK(mesh_transcript_encode(last, t1, sizeof t1, m3 + MESH_M3_SIG_OFFSET,
                                 MESH_SIG_SIZE, NULL, 0) == MESH_T1_SIGNED_SIZE);
    mesh_crypto_sha384(digest, last, MESH_T1_SIGNED_SIZE);
    CHECK(mesh_derive(key, 48, ss, 32, MESH_LABEL_FINISHED_A, sid) == MESH_OK);
    mesh_crypto_hmac_sha384(mac, key, 48, digest, 48);
    CHECK(memcmp(mac, m3 + MESH_M3_FIN_OFFSET, 48) == 0);

    CHECK(mesh_transcript_encode(last, t1, sizeof t1, m3 + MESH_M3_SIG_OFFSET,
                                 MESH_SIG_SIZE, m3 + MESH_M3_FIN_OFFSET, 48) == sizeof last);
    mesh_crypto_sha384(digest, last, sizeof last);
    CHECK(mesh_derive(root, 48, ss, 32, MESH_LABEL_SESSION_ROOT, digest) == MESH_OK);
}

static void test_handshake(void)
{
    static mesh_initiator alice, alice2;
    static mesh_responder bob, bob2;
    static uint8_t pk1[MESH_PK_SIZE], pk2[MESH_PK_SIZE], pk3[MESH_PK_SIZE];
    static uint8_t copy[MESH_M1_SIZE], datagram[MESH_UDP_CAP];
    uint8_t seed1[32], seed2[32], seed3[32], id[48], ss[32], sid[48], root[48];
    uint8_t plain[64];
    const uint8_t *seed_a, *seed_b, *pk_a, *pk_b;
    mesh_pair one, two, pair_a, pair_b;
    mesh_traffic keys_a, keys_b;
    mesh_record rec;
    uint64_t seq = 0;
    uint32_t written = 0;

    fill(seed1, 32, 1);
    fill(seed2, 32, 2);
    fill(seed3, 32, 3);
    CHECK(mesh_crypto_sign_public_key(pk1, seed1) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk2, seed2) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk3, seed3) == MESH_OK);

    /* Both ends agree on the association and take opposite roles. */
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    CHECK(mesh_pair_init(&two, pk2, pk1) == MESH_OK);
    CHECK(mesh_pair_init(&one, pk1, pk1) == MESH_REJECT);
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    CHECK(one.local_is_a + two.local_is_a == 1);
    CHECK(memcmp(one.association, two.association, 48) == 0);
    CHECK(memcmp(one.a_id, two.a_id, 48) == 0 && memcmp(one.b_id, two.b_id, 48) == 0);
    CHECK(memcmp(one.a_id, one.b_id, 48) < 0);
    mesh_identity(id, one.local_is_a ? pk1 : pk2);
    CHECK(memcmp(id, one.a_id, 48) == 0);

    if (one.local_is_a) {
        pair_a = one; pair_b = two; seed_a = seed1; seed_b = seed2; pk_a = pk1; pk_b = pk2;
    } else {
        pair_a = two; pair_b = one; seed_a = seed2; seed_b = seed1; pk_a = pk2; pk_b = pk1;
    }

    /* Only A initiates, only B responds, and sequence numbers are bounded. */
    CHECK(mesh_initiator_start(&alice, &pair_b, seed_b, 7) == MESH_REJECT);
    CHECK(mesh_initiator_start(&alice, &pair_a, seed_a, 0) == MESH_REJECT);
    CHECK(mesh_initiator_start(&alice, &pair_a, seed_a, 7) == MESH_OK);
    CHECK(alice.state == MESH_HS_WAIT_M2);
    CHECK(mesh_responder_m1(&bob, &pair_a, seed_a, pk_b, alice.m1, MESH_M1_SIZE, 1,
                            &seq) == MESH_REJECT);

    /* M1: the floor, the pinned key and every byte are enforced. */
    CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk_a, alice.m1, MESH_M1_SIZE, 8,
                            &seq) == MESH_REJECT);
    CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk3, alice.m1, MESH_M1_SIZE, 1,
                            &seq) == MESH_REJECT);
    for (uint32_t i = 0; i < MESH_M1_SIZE; i += 97) {
        memcpy(copy, alice.m1, MESH_M1_SIZE);
        copy[i] ^= 1;
        CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk_a, copy, MESH_M1_SIZE, 1,
                                &seq) == MESH_REJECT);
        CHECK(bob.state == MESH_HS_IDLE);
    }
    CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk_a, alice.m1, MESH_M1_SIZE, 7,
                            &seq) == MESH_OK);
    CHECK(seq == 7 && bob.state == MESH_HS_WAIT_M3);
    /* A stale or forged M1 does not cancel a responder waiting for M3. */
    CHECK(mesh_responder_m1(&bob, &pair_a, seed_a, pk_b, alice.m1, MESH_M1_SIZE, 1,
                            &seq) == MESH_REJECT);
    CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk_a, alice.m1, MESH_M1_SIZE, 8,
                            &seq) == MESH_REJECT);
    CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk3, alice.m1, MESH_M1_SIZE, 1,
                            &seq) == MESH_REJECT);
    memcpy(copy, alice.m1, MESH_M1_SIZE);
    copy[MESH_M1_SIG_OFFSET] ^= 1;
    CHECK(mesh_responder_m1(&bob, &pair_b, seed_b, pk_a, copy, MESH_M1_SIZE, 1,
                            &seq) == MESH_REJECT);
    CHECK(bob.state == MESH_HS_WAIT_M3);

    /* The shared secret, taken here only to recompute the session below. */
    CHECK(mesh_crypto_kem_decaps(ss, bob.m2 + MESH_M2_CT_OFFSET, alice.dk) == MESH_OK);

    /* M2: a forged one is refused and does not cancel the attempt. */
    CHECK(mesh_initiator_m4(&alice, bob.m4, MESH_M4_SIZE) == MESH_REJECT);
    for (uint32_t i = 0; i < MESH_M2_SIZE; i += 89) {
        memcpy(copy, bob.m2, MESH_M2_SIZE);
        copy[i] ^= 1;
        CHECK(mesh_initiator_m2(&alice, seed_a, pk_b, copy, MESH_M2_SIZE) == MESH_REJECT);
        CHECK(alice.state == MESH_HS_WAIT_M2);
    }
    memcpy(copy, bob.m2, MESH_M2_SIZE);
    copy[MESH_M2_SIZE - 1] ^= 1;
    CHECK(mesh_initiator_m2(&alice, seed_a, pk_b, copy, MESH_M2_SIZE) == MESH_REJECT);
    CHECK(mesh_initiator_m2(&alice, seed_a, pk3, bob.m2, MESH_M2_SIZE) == MESH_REJECT);
    CHECK(mesh_initiator_m2(&alice, seed_a, pk_b, bob.m2, MESH_M2_SIZE) == MESH_OK);
    CHECK(alice.state == MESH_HS_WAIT_M4);
    CHECK(mesh_initiator_m2(&alice, seed_a, pk_b, bob.m2, MESH_M2_SIZE) == MESH_REJECT);

    /* M3: likewise. */
    for (uint32_t i = 0; i < MESH_M3_SIZE; i += 83) {
        memcpy(copy, alice.m3, MESH_M3_SIZE);
        copy[i] ^= 1;
        CHECK(mesh_responder_m3(&bob, pk_a, copy, MESH_M3_SIZE) == MESH_REJECT);
        CHECK(bob.state == MESH_HS_WAIT_M3);
    }
    memcpy(copy, alice.m3, MESH_M3_SIZE);
    copy[MESH_M3_SIZE - 1] ^= 1;
    CHECK(mesh_responder_m3(&bob, pk_a, copy, MESH_M3_SIZE) == MESH_REJECT);
    CHECK(mesh_responder_m3(&bob, pk3, alice.m3, MESH_M3_SIZE) == MESH_REJECT);
    CHECK(mesh_responder_m3(&bob, pk_a, alice.m3, MESH_M3_SIZE) == MESH_OK);
    CHECK(bob.state == MESH_HS_COMPLETE);

    /* M4: likewise. */
    for (uint32_t i = 0; i < MESH_M4_SIZE; i++) {
        memcpy(copy, bob.m4, MESH_M4_SIZE);
        copy[i] ^= 1;
        CHECK(mesh_initiator_m4(&alice, copy, MESH_M4_SIZE) == MESH_REJECT);
        CHECK(alice.state == MESH_HS_WAIT_M4);
    }
    CHECK(mesh_initiator_m4(&alice, bob.m4, MESH_M4_SIZE) == MESH_OK);
    CHECK(alice.state == MESH_HS_COMPLETE);

    /* Both ends hold the same session, and it is the one the flights define. */
    CHECK(memcmp(alice.sid, bob.sid, 48) == 0);
    CHECK(memcmp(alice.root, bob.root, 48) == 0);
    independent_session(sid, root, ss, alice.m1, bob.m2, alice.m3);
    CHECK(memcmp(sid, alice.sid, 48) == 0);
    CHECK(memcmp(root, alice.root, 48) == 0);

    /* The session carries a record each way. */
    mesh_traffic_derive(&keys_a, alice.root, alice.sid);
    mesh_traffic_derive(&keys_b, bob.root, bob.sid);
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, keys_a.key[0],
                           keys_a.iv[0], alice.sid, MESH_RECORD_READY, 0, 0, NULL, 0,
                           UINT64_C(1) << 24) == MESH_OK);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, keys_b.key[0],
                           keys_b.iv[0], bob.sid, 0, UINT64_C(1) << 24) == MESH_OK);
    CHECK(rec.type == MESH_RECORD_READY);
    CHECK(mesh_record_seal(datagram, sizeof datagram, &written, keys_b.key[1],
                           keys_b.iv[1], bob.sid, MESH_RECORD_READY_ACK, 1, 0, NULL, 0,
                           UINT64_C(1) << 24) == MESH_OK);
    CHECK(mesh_record_open(plain, sizeof plain, &rec, datagram, written, keys_a.key[1],
                           keys_a.iv[1], alice.sid, 1, UINT64_C(1) << 24) == MESH_OK);

    /* A second run between the same peers yields a different session, and
       flights from one run are refused by the other. */
    CHECK(mesh_initiator_start(&alice2, &pair_a, seed_a, 8) == MESH_OK);
    CHECK(mesh_responder_m1(&bob2, &pair_b, seed_b, pk_a, alice2.m1, MESH_M1_SIZE, 8,
                            &seq) == MESH_OK);
    CHECK(mesh_initiator_m2(&alice2, seed_a, pk_b, bob.m2, MESH_M2_SIZE) == MESH_REJECT);
    CHECK(mesh_initiator_m2(&alice2, seed_a, pk_b, bob2.m2, MESH_M2_SIZE) == MESH_OK);
    CHECK(mesh_responder_m3(&bob2, pk_a, alice.m3, MESH_M3_SIZE) == MESH_REJECT);
    CHECK(mesh_responder_m3(&bob2, pk_a, alice2.m3, MESH_M3_SIZE) == MESH_OK);
    CHECK(mesh_initiator_m4(&alice2, bob.m4, MESH_M4_SIZE) == MESH_REJECT);
    CHECK(mesh_initiator_m4(&alice2, bob2.m4, MESH_M4_SIZE) == MESH_OK);
    CHECK(memcmp(alice2.sid, alice.sid, 48) != 0);
    CHECK(memcmp(alice2.root, alice.root, 48) != 0);
    CHECK(memcmp(alice2.root, bob2.root, 48) == 0);
}

/* Carries one record from a sender session to a receiver session. */
static mesh_status pass(mesh_session *from, mesh_session *to, mesh_aggregate *budget,
                        uint8_t type, const uint8_t *pt, uint32_t len, uint64_t now,
                        uint8_t *event, mesh_record *rec, uint8_t *datagram,
                        uint32_t *written)
{
    uint8_t plain[MESH_RECORD_MAX_PLAINTEXT];
    if (mesh_session_seal(from, datagram, MESH_UDP_CAP, written, type, pt, len, now) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    return mesh_session_open(to, budget, plain, sizeof plain, rec, event, datagram,
                             *written, now);
}

static void test_session(void)
{
    static mesh_session a, b;
    static uint8_t datagram[MESH_UDP_CAP], early[MESH_UDP_CAP], old[MESH_UDP_CAP];
    uint8_t sid1[48], root1[48], sid2[48], root2[48], sid3[48], root3[48];
    uint8_t data[20] = {1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 1, 'p', 'a', 'c', 'k', 'e', 't'};
    uint8_t plain[MESH_RECORD_MAX_PLAINTEXT], event = 9;
    uint32_t written = 0, early_len = 0, old_len = 0;
    mesh_aggregate budget;
    mesh_record rec;

    fill(sid1, 48, 0x11); fill(root1, 48, 0x21);
    fill(sid2, 48, 0x12); fill(root2, 48, 0x22);
    fill(sid3, 48, 0x13); fill(root3, 48, 0x23);
    mesh_aggregate_init(&budget, 1000000);
    mesh_session_init(&a, 1);
    mesh_session_init(&b, 0);

    /* Nothing can be sent or received without a session. */
    CHECK(mesh_session_rekey_due(&a, 0) == 1);
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_READY,
                            NULL, 0, 0) == MESH_REJECT);

    /* A installs after M4, B prepares after M3. An expired, future-dated or
       non-increasing handshake is refused. */
    CHECK(mesh_session_install(&a, sid1, root1, 1, 1000, 1000 + MESH_SESSION_HARD_MS) == MESH_REJECT);
    CHECK(mesh_session_install(&a, sid1, root1, 1, 1000, 999) == MESH_REJECT);
    CHECK(mesh_session_install(&a, sid1, root1, 0, 1000, 1000) == MESH_REJECT);
    CHECK(mesh_session_install(&a, sid1, root1, 1, 1000, 1100) == MESH_OK);
    CHECK(mesh_session_install(&a, sid2, root2, 1, 1000, 1100) == MESH_REJECT);
    CHECK(mesh_session_install(&b, sid1, root1, 1, 1000, 1100) == MESH_OK);
    CHECK(a.activated == 1 && b.activated == 0 && b.current == MESH_NO_SLOT);
    CHECK(mesh_session_rekey_due(&a, 1100) == 0);

    /* A must send READY first; B cannot send on a candidate. */
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_DATA,
                            data, sizeof data, 1100) == MESH_REJECT);
    CHECK(mesh_session_seal(&b, datagram, sizeof datagram, &written,
                            MESH_RECORD_READY_ACK, NULL, 0, 1100) == MESH_REJECT);

    /* DATA overtakes READY: B drops it without consuming its number, then
       READY activates, and the delayed DATA is accepted afterwards. */
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_READY,
                            NULL, 0, 1100) == MESH_OK);
    CHECK(mesh_session_seal(&a, early, sizeof early, &early_len, MESH_RECORD_DATA, data,
                            sizeof data, 1100) == MESH_OK);
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, early,
                            early_len, 1100) == MESH_REJECT);
    CHECK(b.current == MESH_NO_SLOT);
    datagram[70] ^= 1;
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                            written, 1100) == MESH_REJECT);
    datagram[70] ^= 1;
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                            written, 1100) == MESH_OK);
    CHECK(event == MESH_EVENT_ACTIVATED && b.activated == 1 && b.current != MESH_NO_SLOT);
    CHECK(b.candidate == MESH_NO_SLOT);
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                            written, 1100) == MESH_REJECT);
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, early,
                            early_len, 1100) == MESH_OK);
    CHECK(event == MESH_EVENT_RECORD && rec.type == MESH_RECORD_DATA);
    CHECK(memcmp(plain, data, sizeof data) == 0);
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, early,
                            early_len, 1100) == MESH_REJECT);

    /* A repeated READY is answered again without another activation; the
       ACK confirms the peer and ends A's READY allowance. */
    CHECK(pass(&a, &b, &budget, MESH_RECORD_READY, NULL, 0, 1200, &event, &rec, datagram,
               &written) == MESH_OK);
    CHECK(event == MESH_EVENT_READY && b.activated == 1);
    CHECK(a.confirmed == 0);
    CHECK(pass(&b, &a, &budget, MESH_RECORD_READY_ACK, NULL, 0, 1200, &event, &rec,
               datagram, &written) == MESH_OK);
    CHECK(event == MESH_EVENT_RECORD && rec.type == MESH_RECORD_READY_ACK && a.confirmed == 1);
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_READY,
                            NULL, 0, 1200) == MESH_REJECT);
    CHECK(pass(&b, &a, &budget, MESH_RECORD_DATA, data, sizeof data, 1300, &event, &rec,
               datagram, &written) == MESH_OK);
    /* A record is never accepted by the side that sent it. */
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                            written, 1300) == MESH_REJECT);

    /* Rekey. A switches at once; B keeps sending on the old session until
       READY arrives. A still receives that old traffic during the grace. */
    CHECK(mesh_session_rekey_due(&a, 1000 + MESH_SESSION_SOFT_MS - 1) == 0);
    CHECK(mesh_session_rekey_due(&a, 1000 + MESH_SESSION_SOFT_MS) == 1);
    CHECK(mesh_session_install(&b, sid2, root2, 2, 130000, 130100) == MESH_OK);
    CHECK(mesh_session_install(&a, sid2, root2, 2, 130000, 130100) == MESH_OK);
    CHECK(a.activated == 2 && a.previous != MESH_NO_SLOT);
    CHECK(pass(&b, &a, &budget, MESH_RECORD_DATA, data, sizeof data, 130200, &event, &rec,
               datagram, &written) == MESH_OK);
    CHECK(mesh_session_seal(&b, old, sizeof old, &old_len, MESH_RECORD_DATA, data,
                            sizeof data, 130200) == MESH_OK);
    /* B's READY_ACK on the old session cannot confirm the new one. */
    CHECK(pass(&b, &a, &budget, MESH_RECORD_READY_ACK, NULL, 0, 130200, &event, &rec,
               datagram, &written) == MESH_REJECT);
    CHECK(a.confirmed == 0);
    /* At the grace deadline the previous session is gone. */
    CHECK(mesh_session_open(&a, &budget, plain, sizeof plain, &rec, &event, old, old_len,
                            130100 + MESH_SESSION_GRACE_MS) == MESH_REJECT);
    CHECK(mesh_session_open(&a, &budget, plain, sizeof plain, &rec, &event, old, old_len,
                            130100 + MESH_SESSION_GRACE_MS - 1) == MESH_OK);

    CHECK(pass(&a, &b, &budget, MESH_RECORD_READY, NULL, 0, 130300, &event, &rec, datagram,
               &written) == MESH_OK);
    CHECK(event == MESH_EVENT_ACTIVATED && b.activated == 2 && b.previous != MESH_NO_SLOT);
    /* A READY for the session B just left cannot bring it back. */
    CHECK(mesh_session_install(&b, sid1, root1, 1, 130000, 130300) == MESH_REJECT);
    CHECK(pass(&b, &a, &budget, MESH_RECORD_READY_ACK, NULL, 0, 130300, &event, &rec,
               datagram, &written) == MESH_OK);
    CHECK(a.confirmed == 1);

    /* A newer handshake replaces an unused candidate; an older one cannot. */
    CHECK(mesh_session_install(&b, sid3, root3, 4, 140000, 140000) == MESH_OK);
    CHECK(mesh_session_install(&b, sid1, root1, 3, 140000, 140000) == MESH_REJECT);
    CHECK(mesh_session_install(&b, sid1, root1, 5, 140000, 140000) == MESH_OK);
    CHECK(b.activated == 2);

    /* READY may be sent four times in all. */
    CHECK(mesh_session_install(&a, sid3, root3, 6, 150000, 150000) == MESH_OK);
    for (int i = 0; i < 4; i++) {
        CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written,
                                MESH_RECORD_READY, NULL, 0, 150000) == MESH_OK);
    }
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_READY,
                            NULL, 0, 150000) == MESH_REJECT);

    /* The hard deadline ends sending and receiving, with or without a tick. */
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_DATA, data,
                            sizeof data, 150000 + MESH_SESSION_HARD_MS - 1) == MESH_OK);
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_DATA, data,
                            sizeof data, 150000 + MESH_SESSION_HARD_MS) == MESH_REJECT);
    mesh_session_tick(&a, 150000 + MESH_SESSION_HARD_MS);
    mesh_session_tick(&b, 150000 + MESH_SESSION_HARD_MS);
    CHECK(a.current == MESH_NO_SLOT && a.previous == MESH_NO_SLOT);
    CHECK(b.current == MESH_NO_SLOT && b.candidate == MESH_NO_SLOT);
    CHECK(a.activated == 6 && b.activated == 2);
    CHECK(mesh_session_rekey_due(&a, 150000 + MESH_SESSION_HARD_MS) == 1);

    /* Failed verifications are counted per key and stop at the budget. */
    mesh_session_init(&a, 1);
    mesh_session_init(&b, 0);
    mesh_aggregate_init(&budget, 3);
    CHECK(mesh_session_install(&a, sid1, root1, 1, 0, 0) == MESH_OK);
    CHECK(mesh_session_install(&b, sid1, root1, 1, 0, 0) == MESH_OK);
    CHECK(mesh_session_seal(&a, datagram, sizeof datagram, &written, MESH_RECORD_READY,
                            NULL, 0, 0) == MESH_OK);
    datagram[written - 1] ^= 1;
    for (int i = 0; i < 3; i++) {
        CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                                written, 0) == MESH_REJECT);
    }
    CHECK(b.slot[b.candidate].verify.failed == 3 && budget.attempts == 3);
    datagram[written - 1] ^= 1;
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                            written, 0) == MESH_REJECT);
    mesh_aggregate_init(&budget, 10);
    CHECK(mesh_session_open(&b, &budget, plain, sizeof plain, &rec, &event, datagram,
                            written, 0) == MESH_OK);
}

static const uint8_t V_COMMIT_M4[48] = {
    0xfd, 0x9c, 0x96, 0x0f, 0xc8, 0xad, 0x16, 0x8e, 0xbc, 0x42, 0x02, 0x78,
    0x88, 0xa9, 0x15, 0x5f, 0x13, 0x45, 0xf1, 0x6c, 0xbd, 0x91, 0x2e, 0x65,
    0xaa, 0x2a, 0xe6, 0x6c, 0x8d, 0x27, 0x1a, 0xeb, 0x77, 0x8d, 0x68, 0xfb,
    0x62, 0xcd, 0x69, 0xc9, 0xb7, 0x81, 0xf8, 0x9f, 0x24, 0x0d, 0x4a, 0x94};
static const uint8_t V_PATH[87] = {
    0x00, 0x08, 0x00, 0x00, 0x00, 0x0c, 0x6d, 0x65, 0x73, 0x68, 0x2d, 0x70,
    0x61, 0x74, 0x68, 0x2d, 0x72, 0x31, 0x00, 0x00, 0x00, 0x10, 0x30, 0x31,
    0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d,
    0x3e, 0x3f, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x07, 0x00, 0x00,
    0x00, 0x05, 0x04, 0xc0, 0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x02, 0x0f,
    0xa0, 0x00, 0x00, 0x00, 0x05, 0x04, 0xc6, 0x33, 0x64, 0x09, 0x00, 0x00,
    0x00, 0x02, 0x13, 0x88, 0x00, 0x00, 0x00, 0x07, 0x72, 0x65, 0x6c, 0x61,
    0x79, 0x2d, 0x37};
static const uint8_t V_PATH6[104] = {
    0x00, 0x08, 0x00, 0x00, 0x00, 0x0c, 0x6d, 0x65, 0x73, 0x68, 0x2d, 0x70,
    0x61, 0x74, 0x68, 0x2d, 0x72, 0x31, 0x00, 0x00, 0x00, 0x10, 0x30, 0x31,
    0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d,
    0x3e, 0x3f, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00,
    0x00, 0x11, 0x06, 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
    0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x00, 0x00, 0x00, 0x02, 0x00,
    0x01, 0x00, 0x00, 0x00, 0x11, 0x06, 0x70, 0x71, 0x72, 0x73, 0x74, 0x75,
    0x76, 0x77, 0x78, 0x79, 0x7a, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0x00, 0x00,
    0x00, 0x02, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00};
static const uint8_t V_COOKIE[160] = {
    0x4d, 0x52, 0x31, 0x00, 0x02, 0x01, 0x12, 0x8d, 0x61, 0x62, 0x63, 0x64,
    0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d, 0x6e, 0x6f, 0x70,
    0x71, 0x72, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x7b, 0x7c,
    0x7d, 0x7e, 0x7f, 0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88,
    0x89, 0x8a, 0x8b, 0x8c, 0x8d, 0x8e, 0x8f, 0x90, 0x91, 0x92, 0x93, 0x94,
    0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c, 0x9d, 0x9e, 0x9f, 0xa0,
    0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xab, 0xac,
    0xad, 0xae, 0xaf, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01,
    0x9b, 0x58, 0x33, 0x34, 0x59, 0xf6, 0x0e, 0x97, 0x35, 0x89, 0xae, 0x86,
    0x37, 0x66, 0xd2, 0x4e, 0xbf, 0x84, 0x68, 0x16, 0x13, 0xd4, 0x3f, 0x4d,
    0x88, 0x9a, 0xef, 0x16, 0xf4, 0x2a, 0xca, 0xfb, 0x21, 0x16, 0x54, 0xc8,
    0x2a, 0x9c, 0x10, 0xd7, 0x79, 0x97, 0x97, 0xca, 0xcc, 0x0f, 0x18, 0x33,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00};

static void test_admission(void)
{
    static uint8_t flight[MESH_M1_SIZE], datagram[5][MESH_FRAGMENT_MAX_SIZE];
    static mesh_assembly assembly;
    uint8_t path[MESH_PATH_MAX_SIZE], other_path[MESH_PATH_MAX_SIZE];
    uint8_t socket_id[16], local[16], remote[16], digest[48], commitment[48];
    uint8_t node[48], boot[32], na[32], com[48], cookie[160], probe[160];
    uint8_t zero_generation[8] = {0}, zero_tag[48] = {0}, copy[MESH_FRAGMENT_MAX_SIZE];
    uint32_t n = 0, other_len = 0, size[5];
    mesh_cookie_keys keys;
    mesh_bucket bucket;

    /* Known answers: commitment, path, cookie. */
    fill(flight, 112, 5);
    mesh_flight_commitment(digest, 4, flight, 112);
    CHECK(memcmp(digest, V_COMMIT_M4, 48) == 0);

    fill(socket_id, 16, 0x30);
    memcpy(local, (uint8_t[]){192, 0, 2, 1}, 4);
    memcpy(remote, (uint8_t[]){198, 51, 100, 9}, 4);
    CHECK(mesh_path_encode(path, &n, socket_id, 7, 4, local, 4000, remote, 5000,
                           (const uint8_t *)"relay-7", 7) == MESH_OK);
    CHECK(n == sizeof V_PATH && memcmp(path, V_PATH, n) == 0);
    fill(local, 16, 0x50);
    fill(remote, 16, 0x70);
    CHECK(mesh_path_encode(other_path, &other_len, socket_id, 2, 6, local, 1, remote,
                           65535, NULL, 0) == MESH_OK);
    CHECK(other_len == sizeof V_PATH6 && memcmp(other_path, V_PATH6, other_len) == 0);
    CHECK(mesh_path_encode(copy, &other_len, socket_id, 0, 4, local, 1, remote, 1, NULL, 0) == MESH_REJECT);
    CHECK(mesh_path_encode(copy, &other_len, socket_id, 1, 5, local, 1, remote, 1, NULL, 0) == MESH_REJECT);
    CHECK(mesh_path_encode(copy, &other_len, socket_id, 1, 4, local, 0, remote, 1, NULL, 0) == MESH_REJECT);
    CHECK(mesh_path_encode(copy, &other_len, socket_id, 1, 4, local, 1, remote, 0, NULL, 0) == MESH_REJECT);
    CHECK(mesh_path_encode(copy, &other_len, socket_id, 1, 4, local, 1, remote, 1, flight, 65) == MESH_REJECT);
    other_len = sizeof V_PATH6;
    {
        mesh_path decoded;
        uint8_t zero12[12] = {0};

        CHECK(mesh_path_decode(path, n, &decoded) == MESH_OK);
        CHECK(memcmp(decoded.socket_id, socket_id, 16) == 0 &&
              decoded.interface_index == 7 && decoded.family == 4 &&
              memcmp(decoded.local, (uint8_t[]){192, 0, 2, 1}, 4) == 0 &&
              memcmp(decoded.local + 4, zero12, 12) == 0 &&
              decoded.local_port == 4000 &&
              memcmp(decoded.remote, (uint8_t[]){198, 51, 100, 9}, 4) == 0 &&
              memcmp(decoded.remote + 4, zero12, 12) == 0 &&
              decoded.remote_port == 5000 && decoded.label_len == 7 &&
              memcmp(decoded.label, "relay-7", 7) == 0);
        CHECK(mesh_path_decode(other_path, other_len, &decoded) == MESH_OK);
        CHECK(decoded.interface_index == 2 && decoded.family == 6 &&
              memcmp(decoded.local, local, 16) == 0 && decoded.local_port == 1 &&
              memcmp(decoded.remote, remote, 16) == 0 &&
              decoded.remote_port == 65535 && decoded.label_len == 0);
        CHECK(mesh_path_decode(path, n - 1, &decoded) == MESH_REJECT);
        memcpy(copy, path, n);
        copy[n] = 0;
        CHECK(mesh_path_decode(copy, n + 1, &decoded) == MESH_REJECT);
        memcpy(copy, path, n);
        copy[65] = 6; /* remote family != local family */
        CHECK(mesh_path_decode(copy, n, &decoded) == MESH_REJECT);
        memcpy(copy, path, n);
        memset(copy + 42, 0, 4); /* interface_index == 0 */
        CHECK(mesh_path_decode(copy, n, &decoded) == MESH_REJECT);
        memcpy(copy, path, n);
        memset(copy + 59, 0, 2); /* local_port == 0 */
        CHECK(mesh_path_decode(copy, n, &decoded) == MESH_REJECT);
        memcpy(copy, path, n);
        memset(copy + 74, 0, 2); /* remote_port == 0 */
        CHECK(mesh_path_decode(copy, n, &decoded) == MESH_REJECT);
        for (uint32_t i = 0; i < 22; i++) {
            memcpy(copy, path, n);
            copy[i] ^= 1;
            CHECK(mesh_path_decode(copy, n, &decoded) == MESH_REJECT);
        }
    }

    fill(node, 48, 0x21); fill(boot, 32, 0x41); fill(na, 32, 0x61); fill(com, 48, 0x81);
    mesh_cookie_keys_init(&keys);
    mesh_probe_encode(probe, na, com);
    CHECK(mesh_cookie_issue(&keys, cookie, probe, 160, node, boot, path, n, 0) == MESH_REJECT);
    CHECK(mesh_cookie_keys_refresh(&keys, 1000) == MESH_OK);
    fill(keys.secret[0], 32, 9); /* a fixed secret, for the known answer only */
    CHECK(mesh_cookie_issue(&keys, cookie, probe, 160, node, boot, path, n, 1000) == MESH_OK);
    CHECK(memcmp(cookie, V_COOKIE, 160) == 0);
    CHECK(mesh_cookie_check(cookie, 160) == MESH_OK);
    CHECK(mesh_cookie_issue(&keys, cookie, probe, 159, node, boot, path, n, 1000) == MESH_REJECT);
    CHECK(mesh_cookie_issue(&keys, cookie, cookie, 160, node, boot, path, n, 1000) == MESH_REJECT);

    /* A flight split into fragments that carry the cookie. */
    fill(flight, MESH_M1_SIZE, 3);
    mesh_flight_commitment(commitment, 1, flight, MESH_M1_SIZE);
    mesh_probe_encode(probe, na, commitment);
    CHECK(mesh_cookie_issue(&keys, cookie, probe, 160, node, boot, path, n, 1000) == MESH_OK);
    for (uint8_t i = 0; i < 5; i++) {
        CHECK(mesh_fragment_encode(datagram[i], &size[i], 1, i, flight, MESH_M1_SIZE, na,
                                   commitment, cookie + MESH_COOKIE_GENERATION_OFFSET,
                                   cookie + MESH_COOKIE_TAG_OFFSET) == MESH_OK);
        CHECK(size[i] == (i < 4 ? 1172u : 148u + 4749u - 4096u));
    }
    CHECK(mesh_fragment_encode(copy, &size[0], 1, 5, flight, MESH_M1_SIZE, na, commitment,
                               zero_generation, zero_tag) == MESH_REJECT);
    CHECK(mesh_fragment_encode(copy, &size[0], 1, 0, flight, MESH_M1_SIZE - 1, na,
                               commitment, zero_generation, zero_tag) == MESH_REJECT);
    CHECK(mesh_fragment_encode(copy, &size[0], 2, 0, flight, MESH_M2_SIZE, na, commitment,
                               cookie + MESH_COOKIE_GENERATION_OFFSET, zero_tag) == MESH_REJECT);
    size[0] = 1172;

    /* The cookie admits exactly this path, node, boot, nonce and commitment,
       and only while its generation lives. */
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], node, boot, path, n, 1000) == MESH_OK);
    CHECK(mesh_cookie_verify(&keys, datagram[4], size[4], node, boot, path, n, 1000) == MESH_OK);
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], node, boot, other_path, other_len, 1000) == MESH_REJECT);
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], com, boot, path, n, 1000) == MESH_REJECT);
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], node, node, path, n, 1000) == MESH_REJECT);
    for (uint32_t i = MESH_FRAGMENT_NA_OFFSET; i < MESH_FRAGMENT_HEADER_SIZE; i += 3) {
        memcpy(copy, datagram[0], size[0]);
        copy[i] ^= 1;
        CHECK(mesh_cookie_verify(&keys, copy, size[0], node, boot, path, n, 1000) == MESH_REJECT);
    }
    /* Rotation keeps the old generation until its own deadline, no longer. */
    CHECK(mesh_cookie_keys_refresh(&keys, 1000 + MESH_COOKIE_ROTATE_MS - 1) == MESH_OK);
    CHECK(keys.live[1] == 0);
    CHECK(mesh_cookie_keys_refresh(&keys, 1000 + MESH_COOKIE_ROTATE_MS) == MESH_OK);
    CHECK(keys.live[1] == 1 && keys.expires[1] == 1000 + MESH_COOKIE_VALID_MS);
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], node, boot, path, n,
                             1000 + MESH_COOKIE_VALID_MS - 1) == MESH_OK);
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], node, boot, path, n,
                             1000 + MESH_COOKIE_VALID_MS) == MESH_REJECT);
    CHECK(mesh_cookie_keys_refresh(&keys, 1000 + MESH_COOKIE_VALID_MS) == MESH_OK);
    CHECK(keys.live[1] == 1); /* the second generation, now previous */
    CHECK(mesh_cookie_verify(&keys, datagram[0], size[0], node, boot, path, n,
                             1000 + MESH_COOKIE_VALID_MS) == MESH_REJECT);
    /* A clock that runs backwards ends every generation. */
    CHECK(mesh_cookie_keys_refresh(&keys, 5) == MESH_OK);
    CHECK(keys.born == 5 && keys.live[0] == 1 && keys.live[1] == 0);

    /* Reassembly: any order, repeats accepted, conflicts refused. */
    mesh_assembly_reset(&assembly);
    CHECK(mesh_assembly_add(&assembly, datagram[0], size[0], 0) == MESH_REJECT);
    CHECK(mesh_assembly_start(&assembly, 5, na, commitment, 100) == MESH_REJECT);
    CHECK(mesh_assembly_start(&assembly, 1, na, commitment, 100) == MESH_OK);
    CHECK(mesh_assembly_add(&assembly, datagram[3], size[3], 0) == MESH_OK);
    CHECK(mesh_assembly_add(&assembly, datagram[3], size[3], 0) == MESH_OK);
    memcpy(copy, datagram[3], size[3]);
    copy[500] ^= 1;
    CHECK(mesh_assembly_add(&assembly, copy, size[3], 0) == MESH_REJECT);
    memcpy(copy, datagram[1], size[1]);
    copy[MESH_FRAGMENT_NA_OFFSET] ^= 1;
    CHECK(mesh_assembly_add(&assembly, copy, size[1], 0) == MESH_REJECT);
    memcpy(copy, datagram[1], size[1]);
    copy[MESH_FRAGMENT_COMMITMENT_OFFSET] ^= 1;
    CHECK(mesh_assembly_add(&assembly, copy, size[1], 0) == MESH_REJECT);
    CHECK(mesh_assembly_add(&assembly, datagram[1], size[1] - 1, 0) == MESH_REJECT);
    CHECK(mesh_assembly_add(&assembly, datagram[4], size[4], 0) == MESH_OK);
    CHECK(mesh_assembly_add(&assembly, datagram[0], size[0], 0) == MESH_OK);
    CHECK(mesh_assembly_add(&assembly, datagram[1], size[1], 0) == MESH_OK);
    CHECK(assembly.complete == 0);
    CHECK(mesh_assembly_add(&assembly, datagram[2], size[2], 100) == MESH_REJECT);
    CHECK(mesh_assembly_add(&assembly, datagram[2], size[2], 99) == MESH_OK);
    CHECK(assembly.complete == 1 && assembly.total == MESH_M1_SIZE);
    CHECK(memcmp(assembly.data, flight, MESH_M1_SIZE) == 0);
    CHECK(mesh_assembly_add(&assembly, datagram[2], size[2], 99) == MESH_REJECT);

    /* A flight that does not match its commitment is discarded whole. */
    CHECK(mesh_assembly_start(&assembly, 1, na, commitment, 100) == MESH_OK);
    memcpy(copy, datagram[0], size[0]);
    copy[200] ^= 1;
    CHECK(mesh_assembly_add(&assembly, copy, size[0], 0) == MESH_OK);
    for (int i = 1; i < 4; i++) {
        CHECK(mesh_assembly_add(&assembly, datagram[i], size[i], 0) == MESH_OK);
    }
    CHECK(mesh_assembly_add(&assembly, datagram[4], size[4], 0) == MESH_REJECT);
    CHECK(assembly.active == 0 && assembly.complete == 0);

    /* The work budget refills by elapsed time only, up to its capacity. */
    mesh_bucket_init(&bucket, 2, 100, 1000);
    CHECK(mesh_bucket_take(&bucket, 1000) == MESH_OK);
    CHECK(mesh_bucket_take(&bucket, 1000) == MESH_OK);
    CHECK(mesh_bucket_take(&bucket, 1099) == MESH_REJECT);
    CHECK(mesh_bucket_take(&bucket, 500) == MESH_REJECT);
    CHECK(mesh_bucket_take(&bucket, 1100) == MESH_OK);
    CHECK(mesh_bucket_take(&bucket, 1199) == MESH_REJECT);
    CHECK(mesh_bucket_take(&bucket, 100000) == MESH_OK);
    CHECK(mesh_bucket_take(&bucket, 100000) == MESH_OK);
    CHECK(mesh_bucket_take(&bucket, 100000) == MESH_REJECT);
}

/* Sends one whole flight as fragment datagrams, last first and each twice,
   into an assembly that the receiver started for it. */
static void carry(mesh_assembly *to, uint8_t flight, const uint8_t *logical, uint32_t len,
                  const uint8_t *na, const uint8_t *generation, const uint8_t *tag,
                  uint64_t now)
{
    uint8_t commitment[48], datagram[MESH_FRAGMENT_MAX_SIZE];
    uint32_t size = 0, count = (len + 1023) / 1024;

    mesh_flight_commitment(commitment, flight, logical, len);
    CHECK(mesh_assembly_start(to, flight, na, commitment, now + 1000) == MESH_OK);
    for (uint32_t i = count; i-- > 0;) {
        CHECK(mesh_fragment_encode(datagram, &size, flight, (uint8_t)i, logical, len, na,
                                   commitment, generation, tag) == MESH_OK);
        CHECK(mesh_datagram_kind(datagram, size) == MESH_KIND_FRAGMENT);
        CHECK(mesh_assembly_add(to, datagram, size, now) == MESH_OK);
        CHECK(mesh_assembly_add(to, datagram, size, now) == (i == 0 ? MESH_REJECT : MESH_OK));
    }
    CHECK(to->complete == 1 && to->total == len);
}

/* The whole exchange as datagrams: probe, cookie, four fragmented flights,
   READY, READY_ACK and data in both directions. */
static void test_wire(void)
{
    static mesh_initiator alice;
    static mesh_responder bob;
    static mesh_session sa, sb;
    static mesh_assembly at_a, at_b;
    static uint8_t pk1[MESH_PK_SIZE], pk2[MESH_PK_SIZE], datagram[MESH_UDP_CAP];
    uint8_t seed1[32], seed2[32], socket_id[16], addr_a[4] = {192, 0, 2, 1};
    uint8_t addr_b[4] = {198, 51, 100, 9}, path[MESH_PATH_MAX_SIZE], boot[32];
    uint8_t probe[160], cookie[160], commitment[48], zero[48] = {0};
    uint8_t data[20] = {1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 1, 'p', 'a', 'c', 'k', 'e', 't'};
    uint8_t plain[MESH_RECORD_MAX_PLAINTEXT], event = 9;
    const uint8_t *seed_a, *seed_b, *pk_a, *pk_b;
    mesh_pair one, two, *pair_a, *pair_b;
    mesh_cookie_keys keys;
    mesh_aggregate budget;
    mesh_bucket bucket;
    mesh_record rec;
    uint32_t path_len = 0, size = 0;
    uint64_t seq = 0, now = 50000;

    fill(seed1, 32, 7); fill(seed2, 32, 8); fill(socket_id, 16, 1); fill(boot, 32, 2);
    CHECK(mesh_crypto_sign_public_key(pk1, seed1) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk2, seed2) == MESH_OK);
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    CHECK(mesh_pair_init(&two, pk2, pk1) == MESH_OK);
    if (one.local_is_a) {
        pair_a = &one; pair_b = &two; seed_a = seed1; seed_b = seed2; pk_a = pk1; pk_b = pk2;
    } else {
        pair_a = &two; pair_b = &one; seed_a = seed2; seed_b = seed1; pk_a = pk2; pk_b = pk1;
    }
    mesh_session_init(&sa, 1);
    mesh_session_init(&sb, 0);
    mesh_aggregate_init(&budget, 1000);
    mesh_bucket_init(&bucket, 4, 1000, now);
    mesh_cookie_keys_init(&keys);

    /* B's view of the route A's datagrams arrive on. */
    CHECK(mesh_path_encode(path, &path_len, socket_id, 1, 4, addr_b, 7000, addr_a, 6000,
                           NULL, 0) == MESH_OK);

    /* A: M1, then a probe for it. B: one unit of work, one cookie, no state. */
    CHECK(mesh_initiator_start(&alice, pair_a, seed_a, 1) == MESH_OK);
    mesh_flight_commitment(commitment, 1, alice.m1, MESH_M1_SIZE);
    mesh_probe_encode(probe, alice.na, commitment);
    CHECK(mesh_datagram_kind(probe, 160) == MESH_KIND_PROBE);
    CHECK(mesh_bucket_take(&bucket, now) == MESH_OK);
    CHECK(mesh_cookie_keys_refresh(&keys, now) == MESH_OK);
    CHECK(mesh_cookie_issue(&keys, cookie, probe, 160, pair_b->b_id, boot, path, path_len,
                            now) == MESH_OK);
    CHECK(mesh_datagram_kind(cookie, 160) == MESH_KIND_COOKIE);
    CHECK(mesh_cookie_check(cookie, 160) == MESH_OK);

    /* A: M1 in fragments with the cookie. B checks the cookie of the first
       one it sees before it reserves an assembly. */
    CHECK(mesh_fragment_encode(datagram, &size, 1, 2, alice.m1, MESH_M1_SIZE, alice.na,
                               commitment, cookie + MESH_COOKIE_GENERATION_OFFSET,
                               cookie + MESH_COOKIE_TAG_OFFSET) == MESH_OK);
    CHECK(mesh_cookie_verify(&keys, datagram, size, pair_b->b_id, boot, path, path_len,
                             now) == MESH_OK);
    CHECK(mesh_fragment_encode(datagram, &size, 1, 2, alice.m1, MESH_M1_SIZE, alice.na,
                               commitment, zero, zero) == MESH_OK);
    CHECK(mesh_cookie_verify(&keys, datagram, size, pair_b->b_id, boot, path, path_len,
                             now) == MESH_REJECT);
    carry(&at_b, 1, alice.m1, MESH_M1_SIZE, alice.na, cookie + MESH_COOKIE_GENERATION_OFFSET,
          cookie + MESH_COOKIE_TAG_OFFSET, now);
    CHECK(mesh_responder_m1(&bob, pair_b, seed_b, pk_a, at_b.data, at_b.total, 1, &seq) == MESH_OK);

    /* The other flights carry no cookie; each side expects exactly one. */
    carry(&at_a, 2, bob.m2, MESH_M2_SIZE, alice.na, zero, zero, now);
    CHECK(mesh_initiator_m2(&alice, seed_a, pk_b, at_a.data, at_a.total) == MESH_OK);
    carry(&at_b, 3, alice.m3, MESH_M3_SIZE, alice.na, zero, zero, now);
    CHECK(mesh_responder_m3(&bob, pk_a, at_b.data, at_b.total) == MESH_OK);
    CHECK(mesh_session_install(&sb, bob.sid, bob.root, seq, now, now) == MESH_OK);
    carry(&at_a, 4, bob.m4, MESH_M4_SIZE, alice.na, zero, zero, now);
    CHECK(mesh_initiator_m4(&alice, at_a.data, at_a.total) == MESH_OK);
    CHECK(mesh_session_install(&sa, alice.sid, alice.root, 1, now, now) == MESH_OK);

    /* Records. */
    CHECK(pass(&sa, &sb, &budget, MESH_RECORD_READY, NULL, 0, now, &event, &rec, datagram,
               &size) == MESH_OK);
    CHECK(event == MESH_EVENT_ACTIVATED);
    CHECK(mesh_datagram_kind(datagram, size) == MESH_KIND_RECORD);
    CHECK(pass(&sb, &sa, &budget, MESH_RECORD_READY_ACK, NULL, 0, now, &event, &rec,
               datagram, &size) == MESH_OK);
    CHECK(sa.confirmed == 1);
    CHECK(mesh_session_seal(&sa, datagram, sizeof datagram, &size, MESH_RECORD_DATA, data,
                            sizeof data, now) == MESH_OK);
    CHECK(mesh_session_open(&sb, &budget, plain, sizeof plain, &rec, &event, datagram, size,
                            now) == MESH_OK);
    CHECK(rec.type == MESH_RECORD_DATA && memcmp(plain, data, sizeof data) == 0);
    CHECK(pass(&sb, &sa, &budget, MESH_RECORD_DATA, data, sizeof data, now, &event, &rec,
               datagram, &size) == MESH_OK);
}

/* Lost flights: the same bytes are sent again, an exact copy of an answered
   flight gets the cached answer a bounded number of times, and nothing else
   does. */
static void test_retransmit(void)
{
    static mesh_initiator alice;
    static mesh_responder bob;
    static uint8_t pk1[MESH_PK_SIZE], pk2[MESH_PK_SIZE], copy[MESH_M1_SIZE];
    static uint8_t m2[MESH_M2_SIZE], m4[MESH_M4_SIZE];
    uint8_t seed1[32], seed2[32], reply = 0, root[MESH_ROOT_SIZE], zero[MESH_ROOT_SIZE] = {0};
    const uint8_t *seed_a, *seed_b, *pk_a, *pk_b;
    mesh_pair one, two, *pair_a, *pair_b;
    mesh_retry timer;
    uint64_t seq = 0;

    fill(seed1, 32, 17); fill(seed2, 32, 18);
    CHECK(mesh_crypto_sign_public_key(pk1, seed1) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk2, seed2) == MESH_OK);
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    CHECK(mesh_pair_init(&two, pk2, pk1) == MESH_OK);
    if (one.local_is_a) {
        pair_a = &one; pair_b = &two; seed_a = seed1; seed_b = seed2; pk_a = pk1; pk_b = pk2;
    } else {
        pair_a = &two; pair_b = &one; seed_a = seed2; seed_b = seed1; pk_a = pk2; pk_b = pk1;
    }

    CHECK(mesh_initiator_start(&alice, pair_a, seed_a, 5) == MESH_OK);
    CHECK(mesh_responder_repeat(&bob, alice.m1, MESH_M1_SIZE, &reply) == MESH_REJECT);
    CHECK(mesh_responder_m1(&bob, pair_b, seed_b, pk_a, alice.m1, MESH_M1_SIZE, 1, &seq) == MESH_OK);
    memcpy(m2, bob.m2, MESH_M2_SIZE);

    /* M2 was lost: A resends M1, B answers with the identical M2, three times. */
    for (int i = 0; i < 3; i++) {
        CHECK(mesh_responder_repeat(&bob, alice.m1, MESH_M1_SIZE, &reply) == MESH_OK);
        CHECK(reply == 2 && bob.state == MESH_HS_WAIT_M3);
        CHECK(memcmp(bob.m2, m2, MESH_M2_SIZE) == 0);
    }
    CHECK(mesh_responder_repeat(&bob, alice.m1, MESH_M1_SIZE, &reply) == MESH_REJECT);
    /* Not an exact copy, wrong length, wrong flight for the state. */
    memcpy(copy, alice.m1, MESH_M1_SIZE);
    copy[MESH_M1_SIZE - 1] ^= 1;
    CHECK(mesh_responder_m1(&bob, pair_b, seed_b, pk_a, alice.m1, MESH_M1_SIZE, 1, &seq) == MESH_OK);
    CHECK(mesh_responder_repeat(&bob, copy, MESH_M1_SIZE, &reply) == MESH_REJECT);
    CHECK(mesh_responder_repeat(&bob, alice.m1, MESH_M1_SIZE - 1, &reply) == MESH_REJECT);
    CHECK(mesh_responder_repeat(&bob, alice.m1, MESH_M3_SIZE, &reply) == MESH_REJECT);
    CHECK(bob.repeats == 0);

    /* M3 was lost: B resends M2, A answers with the identical M3. */
    CHECK(mesh_initiator_repeat(&alice, bob.m2, MESH_M2_SIZE) == MESH_REJECT);
    CHECK(mesh_initiator_m2(&alice, seed_a, pk_b, bob.m2, MESH_M2_SIZE) == MESH_OK);
    memcpy(copy, alice.m3, MESH_M3_SIZE);
    CHECK(mesh_initiator_repeat(&alice, bob.m2, MESH_M2_SIZE) == MESH_OK);
    CHECK(alice.state == MESH_HS_WAIT_M4 && memcmp(alice.m3, copy, MESH_M3_SIZE) == 0);
    memcpy(copy, bob.m2, MESH_M2_SIZE);
    copy[100] ^= 1;
    CHECK(mesh_initiator_repeat(&alice, copy, MESH_M2_SIZE) == MESH_REJECT);
    CHECK(mesh_initiator_repeat(&alice, bob.m2, MESH_M2_SIZE) == MESH_OK);
    CHECK(mesh_initiator_repeat(&alice, bob.m2, MESH_M2_SIZE) == MESH_OK);
    CHECK(mesh_initiator_repeat(&alice, bob.m2, MESH_M2_SIZE) == MESH_REJECT);

    /* M4 was lost: A resends M3, B answers with the identical M4 and does
       not complete a second time. The old M1 no longer gets an answer. */
    CHECK(mesh_responder_m3(&bob, pk_a, alice.m3, MESH_M3_SIZE) == MESH_OK);
    memcpy(m4, bob.m4, MESH_M4_SIZE);
    memcpy(root, bob.root, MESH_ROOT_SIZE);
    CHECK(mesh_responder_m3(&bob, pk_a, alice.m3, MESH_M3_SIZE) == MESH_REJECT);
    CHECK(mesh_responder_repeat(&bob, alice.m1, MESH_M1_SIZE, &reply) == MESH_REJECT);
    for (int i = 0; i < 3; i++) {
        CHECK(mesh_responder_repeat(&bob, alice.m3, MESH_M3_SIZE, &reply) == MESH_OK);
        CHECK(reply == 4 && bob.state == MESH_HS_COMPLETE);
    }
    CHECK(mesh_responder_repeat(&bob, alice.m3, MESH_M3_SIZE, &reply) == MESH_REJECT);
    CHECK(memcmp(bob.m4, m4, MESH_M4_SIZE) == 0 && memcmp(bob.root, root, MESH_ROOT_SIZE) == 0);
    CHECK(mesh_initiator_m4(&alice, bob.m4, MESH_M4_SIZE) == MESH_OK);
    CHECK(memcmp(alice.root, root, MESH_ROOT_SIZE) == 0);
    CHECK(mesh_initiator_repeat(&alice, bob.m2, MESH_M2_SIZE) == MESH_REJECT);

    /* Ending an attempt removes its secrets and its answers. */
    mesh_initiator_wipe(&alice);
    mesh_responder_wipe(&bob);
    CHECK(alice.state == MESH_HS_IDLE && bob.state == MESH_HS_IDLE);
    CHECK(memcmp(alice.root, zero, MESH_ROOT_SIZE) == 0 && memcmp(bob.root, zero, MESH_ROOT_SIZE) == 0);
    CHECK(mesh_responder_repeat(&bob, alice.m3, MESH_M3_SIZE, &reply) == MESH_REJECT);

    /* The timer: four sends, waits 100, 200, 400, nothing at the deadline. */
    mesh_retry_start(&timer, 1000, 100, 2000);
    CHECK(mesh_retry_due(&timer, 1000) == MESH_OK);
    CHECK(mesh_retry_due(&timer, 1000) == MESH_REJECT);
    CHECK(mesh_retry_due(&timer, 1099) == MESH_REJECT);
    CHECK(mesh_retry_due(&timer, 1100) == MESH_OK);
    CHECK(mesh_retry_due(&timer, 1299) == MESH_REJECT);
    CHECK(mesh_retry_due(&timer, 1300) == MESH_OK);
    CHECK(mesh_retry_due(&timer, 1699) == MESH_REJECT);
    CHECK(mesh_retry_expired(&timer, 1999) == 0);
    CHECK(mesh_retry_due(&timer, 1700) == MESH_OK);
    CHECK(mesh_retry_due(&timer, 1999) == MESH_REJECT);
    CHECK(timer.left == 0);
    mesh_retry_start(&timer, 1000, 100, 1100);
    CHECK(mesh_retry_due(&timer, 1000) == MESH_OK);
    CHECK(mesh_retry_due(&timer, 1100) == MESH_REJECT);
    CHECK(mesh_retry_expired(&timer, 1100) == 1 && timer.left == 3);
    mesh_retry_start(&timer, UINT64_MAX - 5, UINT64_MAX, UINT64_MAX);
    CHECK(mesh_retry_due(&timer, UINT64_MAX - 5) == MESH_OK);
    CHECK(timer.next == UINT64_MAX && timer.wait == UINT64_MAX);
}

/* Two links and the network between them, in memory. It can drop every
   n-th datagram or a fixed share of them, in both directions. */
typedef struct {
    mesh_node node[2];
    mesh_link *link[2];
    uint8_t path[2][MESH_PATH_MAX_SIZE]; /* the route as each side sees it */
    uint32_t path_len[2];
    uint32_t sent, dropped, connected[2], floors, data[2];
    uint32_t lose_every; /* 0: nothing is lost; 1: everything */
    uint32_t lose_percent, chance;
    uint8_t last[2][MESH_RECORD_MAX_PLAINTEXT];
    uint32_t last_len[2];
} net;

static void deliver(net *w, int to, const uint8_t *d, uint32_t len, uint64_t now);

/* Sends everything `from` has to send right now. */
static void drain(net *w, int from, uint64_t now)
{
    uint8_t out[MESH_UDP_CAP];
    uint32_t n = 0;

    for (int guard = 0; guard < 64; guard++) {
        if (mesh_link_poll(w->link[from], out, &n, now) != MESH_OK) {
            return;
        }
        CHECK(n >= 1 && n <= MESH_UDP_CAP);
        deliver(w, 1 - from, out, n, now);
    }
    CHECK(0); /* a link must not send without bound */
}

static void deliver(net *w, int to, const uint8_t *d, uint32_t len, uint64_t now)
{
    uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], event = 9;
    uint32_t pt_len = 9, reply_len = 9;

    w->sent++;
    w->chance = w->chance * 1103515245u + 12345u;
    if ((w->lose_every && w->sent % w->lose_every == 0) ||
        (w->chance >> 16) % 100 < w->lose_percent) {
        w->dropped++;
        return;
    }
    (void)mesh_link_receive(&w->node[to], w->link[to], d, len, w->path[to], w->path_len[to],
                            pt, sizeof pt, &pt_len, reply, &reply_len, &event, now);
    CHECK(event <= 3 && (reply_len == 0 || reply_len == 160) && reply_len <= len);
    if (event == MESH_LINK_CONNECTED) {
        w->connected[to]++;
    } else if (event == MESH_LINK_FLOOR) {
        w->floors++;
    } else if (event == MESH_LINK_DATA) {
        w->data[to]++;
        memcpy(w->last[to], pt, pt_len);
        w->last_len[to] = pt_len;
    }
    if (reply_len) {
        deliver(w, 1 - to, reply, reply_len, now);
    }
}

/* Lets time pass in steps of 50 ms, each side sending what is due. */
static void run(net *w, uint64_t *now, uint64_t ms)
{
    for (uint64_t end = *now + ms; *now < end; *now += 50) {
        drain(w, 0, *now);
        drain(w, 1, *now);
    }
}

static void test_link(void)
{
    static mesh_link la, lb;
    static net w;
    static uint8_t pk1[MESH_PK_SIZE], pk2[MESH_PK_SIZE];
    uint8_t seed1[32], seed2[32], socket_id[16], boot_a[32], boot_b[32];
    uint8_t addr_a[4] = {192, 0, 2, 1}, addr_b[4] = {198, 51, 100, 9};
    uint8_t other[MESH_PATH_MAX_SIZE], out[MESH_UDP_CAP];
    uint8_t data[20] = {1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 1, 'p', 'a', 'c', 'k', 'e', 't'};
    const uint8_t *seed_a, *seed_b, *pk_a, *pk_b;
    mesh_pair one;
    uint32_t n = 0, other_len = 0;
    uint64_t now = 1000, seq;

    fill(seed1, 32, 27); fill(seed2, 32, 28); fill(socket_id, 16, 1);
    fill(boot_a, 32, 3); fill(boot_b, 32, 4);
    CHECK(mesh_crypto_sign_public_key(pk1, seed1) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk2, seed2) == MESH_OK);
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    if (one.local_is_a) {
        seed_a = seed1; seed_b = seed2; pk_a = pk1; pk_b = pk2;
    } else {
        seed_a = seed2; seed_b = seed1; pk_a = pk2; pk_b = pk1;
    }
    memset(&w, 0, sizeof w);
    w.link[0] = &la;
    w.link[1] = &lb;
    mesh_node_init(&w.node[0], pk_a, boot_a, 64, 10, 1000, now);
    mesh_node_init(&w.node[1], pk_b, boot_b, 64, 10, 1000, now);
    CHECK(mesh_link_init(&la, seed_a, pk_a, pk_a, 1) == MESH_REJECT);
    CHECK(mesh_link_init(&la, seed_a, pk_a, pk_b, 1) == MESH_OK);
    CHECK(mesh_link_init(&lb, seed_b, pk_b, pk_a, 1) == MESH_OK);
    CHECK(la.local_is_a == 1 && lb.local_is_a == 0);
    CHECK(mesh_path_encode(w.path[0], &w.path_len[0], socket_id, 1, 4, addr_a, 6000, addr_b,
                           7000, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(w.path[1], &w.path_len[1], socket_id, 1, 4, addr_b, 7000, addr_a,
                           6000, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(other, &other_len, socket_id, 1, 4, addr_b, 7000, addr_a, 6001,
                           NULL, 0) == MESH_OK);

    /* Nothing to send or to seal before a connection; B never starts one. */
    CHECK(mesh_link_poll(&la, out, &n, now) == MESH_REJECT);
    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now) == MESH_REJECT);
    CHECK(mesh_link_connect_due(&la, now) == 1 && mesh_link_connect_due(&lb, now) == 0);
    CHECK(mesh_link_connect(&lb, 1, w.path[1], w.path_len[1], now) == MESH_REJECT);

    /* A clean network: one pass connects both sides. */
    CHECK(mesh_link_connect(&la, 1, w.path[0], w.path_len[0], now) == MESH_OK);
    CHECK(mesh_link_connect_due(&la, now) == 0);
    run(&w, &now, 200);
    CHECK(w.connected[0] == 1 && w.connected[1] == 1 && w.floors == 1);
    CHECK(w.sent == 1 + 1 + 5 + 5 + 4 + 1 + 1 + 1); /* probe, cookie, M1..M4, READY, READY_ACK */
    CHECK(la.phase == MESH_LINK_IDLE && lb.phase == MESH_LINK_IDLE && lb.floor == 2);
    CHECK(la.session.confirmed == 1 && mesh_link_connect_due(&la, now) == 0);
    CHECK(la.init.state == MESH_HS_IDLE && lb.resp.state == MESH_HS_IDLE);
    run(&w, &now, 2000);
    CHECK(w.sent == 19); /* and then silence */

    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
    deliver(&w, 1, out, n, now);
    CHECK(w.data[1] == 1 && w.last_len[1] == sizeof data && memcmp(w.last[1], data, sizeof data) == 0);
    deliver(&w, 1, out, n, now); /* replayed */
    CHECK(w.data[1] == 1);
    CHECK(mesh_link_send(&lb, out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
    deliver(&w, 0, out, n, now);
    CHECK(w.data[0] == 1);

    /* Rekey over a network that loses every third datagram. The old session
       keeps working until the new one is in use. */
    CHECK(mesh_link_connect(&la, 1, w.path[0], w.path_len[0], now) == MESH_OK);
    run(&w, &now, 100); /* the sequence was used before: B refuses it */
    CHECK(w.connected[1] == 1 && w.floors == 1);
    /* One datagram in five is lost. A flight is resent a few times; when
       that is not enough the attempt ends and the caller starts another. */
    w.lose_percent = 20;
    w.chance = 7;
    w.sent = 0;
    for (seq = 2; seq < 12 && w.connected[1] < 2; seq++) {
        CHECK(mesh_link_connect(&la, seq, w.path[0], w.path_len[0], now) == MESH_OK);
        run(&w, &now, MESH_ATTEMPT_MS + 100);
        CHECK(la.phase == MESH_LINK_IDLE);
    }
    CHECK(w.dropped > 5);
    CHECK(w.connected[0] == 2 && w.connected[1] == 2 && lb.floor == la.session.activated + 1);
    CHECK(lb.phase == MESH_LINK_IDLE && la.session.confirmed == 1);
    w.lose_percent = 0;
    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
    deliver(&w, 1, out, n, now);
    CHECK(w.data[1] == 2);

    /* A network that delivers nothing: A gives up at the deadline, wipes the
       attempt and may start again; it sent a bounded number of probes. */
    w.lose_every = 1;
    w.sent = 0;
    CHECK(mesh_link_connect(&la, seq, w.path[0], w.path_len[0], now) == MESH_OK);
    run(&w, &now, MESH_ATTEMPT_MS - 50);
    CHECK(la.phase == MESH_LINK_PROBING && w.sent == MESH_FLIGHT_SENDS);
    run(&w, &now, 100);
    CHECK(la.phase == MESH_LINK_IDLE && la.init.state == MESH_HS_IDLE);
    CHECK(w.connected[0] == 2);
    w.lose_every = 0;

    /* Datagrams from another route do not move a pending attempt. */
    CHECK(mesh_link_connect(&la, seq + 1, w.path[0], w.path_len[0], now) == MESH_OK);
    {
        uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], cookie[160], event = 0;
        uint32_t pt_len = 0, reply_len = 0;

        CHECK(mesh_link_poll(&la, out, &n, now) == MESH_OK && n == 160);
        /* B answers a probe from the other route with a cookie for that route. */
        CHECK(mesh_link_receive(&w.node[1], &lb, out, n, other, other_len, pt, sizeof pt,
                                &pt_len, cookie, &reply_len, &event, now) == MESH_OK);
        CHECK(reply_len == 160);
        /* A refuses a cookie that arrives on a route it did not use. */
        CHECK(mesh_link_receive(&w.node[0], &la, cookie, 160, other, other_len, pt, sizeof pt,
                                &pt_len, reply, &reply_len, &event, now) == MESH_REJECT);
        CHECK(la.phase == MESH_LINK_PROBING);
        /* It takes it on its own route, and then B refuses the fragments,
           because that cookie was made for the other one. */
        CHECK(mesh_link_receive(&w.node[0], &la, cookie, 160, w.path[0], w.path_len[0], pt,
                                sizeof pt, &pt_len, reply, &reply_len, &event, now) == MESH_OK);
        CHECK(mesh_link_poll(&la, out, &n, now) == MESH_OK && n == 1172);
        CHECK(mesh_link_receive(&w.node[1], &lb, out, n, w.path[1], w.path_len[1], pt,
                                sizeof pt, &pt_len, reply, &reply_len, &event, now) == MESH_REJECT);
        CHECK(lb.phase == MESH_LINK_IDLE && lb.in.active == 0);
        /* A malformed fragment for the flight A waits on does not lock A's assembly. */
        out[5] = 2;
        CHECK(mesh_link_receive(&w.node[0], &la, out, MESH_FRAGMENT_HEADER_SIZE,
                                w.path[0], w.path_len[0], pt, sizeof pt, &pt_len,
                                reply, &reply_len, &event, now) == MESH_REJECT);
        CHECK(la.in.active == 0);
        /* Malformed probes and fragments do not spend the responder's work budget. */
        {
            uint32_t before = w.node[1].work.tokens;
            uint8_t short_probe[5] = {'M', 'R', '1', 0, MESH_KIND_PROBE};
            uint8_t short_frag[5] = {'M', 'R', '1', 0, MESH_KIND_FRAGMENT};
            CHECK(mesh_link_receive(&w.node[1], &lb, short_probe, 5, w.path[1],
                                    w.path_len[1], pt, sizeof pt, &pt_len,
                                    reply, &reply_len, &event, now) == MESH_REJECT);
            CHECK(mesh_link_receive(&w.node[1], &lb, short_frag, 5, w.path[1],
                                    w.path_len[1], pt, sizeof pt, &pt_len,
                                    reply, &reply_len, &event, now) == MESH_REJECT);
            CHECK(w.node[1].work.tokens == before);
        }
        /* Garbage and a probe sent to A are dropped. */
        memset(out, 0xaa, sizeof out);
        CHECK(mesh_link_receive(&w.node[1], &lb, out, 300, w.path[1], w.path_len[1], pt,
                                sizeof pt, &pt_len, reply, &reply_len, &event, now) == MESH_REJECT);
        mesh_probe_encode(out, la.init.na, la.out_commitment);
        CHECK(mesh_link_receive(&w.node[0], &la, out, 160, w.path[0], w.path_len[0], pt,
                                sizeof pt, &pt_len, reply, &reply_len, &event, now) == MESH_REJECT);
        CHECK(reply_len == 0);
    }

    /* The PQ work budget (`n->work`) is separate from cookie HMACs (`n->cookie_work`):
       a B with 1 PQ work unit answers PROBE via `cookie_work` and M1 (1st PQ flight),
       then refuses M3 (2nd PQ flight) when 0 PQ work units remain. */
    mesh_node_init(&w.node[1], pk_b, boot_b, 1, 100000, 1000, now);
    CHECK(mesh_link_connect(&la, seq + 2, w.path[0], w.path_len[0], now) == MESH_OK);
    w.sent = 0;
    run(&w, &now, 1000);
    CHECK(la.phase == MESH_LINK_HANDSHAKE && lb.phase == MESH_LINK_HANDSHAKE && w.connected[1] == 2);

    /* Spoofed PROBE & forged-cookie M1 flood cannot drain `n->work`: even with
       only 2 PQ work units (`interval_ms = 100000`), 500 spoofed PROBEs and 500
       forged-cookie M1 fragments leave `w.node[1].work.tokens == 2`, allowing a
       legitimate rekey to complete uninterrupted. */
    mesh_node_init(&w.node[1], pk_b, boot_b, 2, 100000, 1000, now);
    {
        uint8_t spoof_probe[MESH_PROBE_SIZE], forged_m1[MESH_FRAGMENT_HEADER_SIZE + MESH_CHUNK];
        uint8_t zero_gen[MESH_GENERATION_SIZE] = {0}, zero_tag[MESH_HASH_SIZE] = {0};
        uint8_t fake_na[32] = {9}, fake_comm[48] = {8};
        uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160];
        mesh_fragment finfo;
        uint32_t pt_len = 0, reply_len = 0;
        uint8_t event = 0;

        mesh_probe_encode(spoof_probe, fake_na, fake_comm);
        memset(forged_m1, 0, sizeof forged_m1);
        CHECK(mesh_fragment_header_encode(forged_m1, 1, 0, fake_na, fake_comm,
                                          zero_gen, zero_tag, &finfo) == MESH_OK);
        for (int k = 0; k < 500; k++) {
            (void)mesh_link_receive(&w.node[1], &lb, spoof_probe, MESH_PROBE_SIZE,
                                    w.path[1], w.path_len[1], pt, sizeof pt,
                                    &pt_len, reply, &reply_len, &event, now);
            (void)mesh_link_receive(&w.node[1], &lb, forged_m1,
                                    MESH_FRAGMENT_HEADER_SIZE + finfo.payload_len,
                                    w.path[1], w.path_len[1], pt, sizeof pt,
                                    &pt_len, reply, &reply_len, &event, now);
        }
        CHECK(w.node[1].work.tokens == 2);
    }
    CHECK(mesh_link_connect(&la, seq + 3, w.path[0], w.path_len[0], now) == MESH_OK);
    w.sent = 0;
    run(&w, &now, 1000);
    CHECK(w.connected[1] == 3);

    mesh_link_wipe(&la);
    mesh_link_wipe(&lb);
    CHECK(la.phase == MESH_LINK_IDLE && la.session.current == MESH_NO_SLOT);
    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now) == MESH_REJECT);
}

/* Three parties, each with one socket and a link to each of the others.
   Every datagram goes through mesh_hub_receive of the party it is for. */
#define PARTIES 3
typedef struct {
    mesh_node node;
    mesh_link link[PARTIES - 1]; /* to the other two, in order of their number */
    mesh_entry pool[4];
    uint8_t pk[MESH_PK_SIZE], seed[32];
    uint32_t connected, floors, data, unrouted;
    uint8_t heard_from[PARTIES];
} party;

static party town[PARTIES];

/* The link of party `me` that leads to party `other`, and the reverse. */
static uint32_t link_to(int me, int other) { return (uint32_t)(other < me ? other : other - 1); }
static int peer_of(int me, uint32_t k) { return (int)k < me ? (int)k : (int)k + 1; }

static uint32_t route_path(uint8_t *out, int me, int other)
{
    uint8_t socket_id[16], local[4] = {10, 0, 0, (uint8_t)(me + 1)};
    uint8_t remote[4] = {10, 0, 0, (uint8_t)(other + 1)};
    uint32_t n = 0;

    fill(socket_id, 16, (uint8_t)(me + 1));
    CHECK(mesh_path_encode(out, &n, socket_id, 1, 4, local, 5000, remote, 5000, NULL, 0) == MESH_OK);
    return n;
}

static void town_deliver(int from, int to, const uint8_t *d, uint32_t len, uint64_t now)
{
    uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], path[MESH_PATH_MAX_SIZE], event = 9;
    uint32_t pt_len = 9, reply_len = 9, which = 9;
    uint32_t path_len = route_path(path, to, from);
    party *p = &town[to];

    mesh_status status =
        mesh_hub_receive(&p->node, p->link, PARTIES - 1, p->pool, 4, 2, d, len, path, path_len,
                         pt, sizeof pt, &pt_len, reply, &reply_len, &event, &which, now);
    CHECK(which == MESH_NO_LINK || which < PARTIES - 1);
    if (which == MESH_NO_LINK && status != MESH_OK) {
        p->unrouted++; /* neither a link's, nor a probe, nor part of an M1 */
    } else if (event != MESH_LINK_NONE) {
        CHECK(peer_of(to, which) == from); /* the datagram reached the link of its sender */
    }
    if (event == MESH_LINK_CONNECTED) {
        p->connected++;
    } else if (event == MESH_LINK_FLOOR) {
        p->floors++;
    } else if (event == MESH_LINK_DATA) {
        p->data++;
        CHECK(pt_len == 20 && pt[19] == (uint8_t)from);
        p->heard_from[from]++;
    }
    if (reply_len) {
        town_deliver(to, from, reply, reply_len, now);
    }
}

static void town_run(uint64_t *now, uint64_t ms)
{
    uint8_t out[MESH_UDP_CAP];
    uint32_t n = 0;

    for (uint64_t end = *now + ms; *now < end; *now += 50) {
        for (int me = 0; me < PARTIES; me++) {
            for (uint32_t k = 0; k < PARTIES - 1; k++) {
                for (int guard = 0; guard < 64 && mesh_link_poll(&town[me].link[k], out, &n, *now) == MESH_OK; guard++) {
                    town_deliver(me, peer_of(me, k), out, n, *now);
                }
            }
        }
    }
}

/* Probes `resp` on `path` and sends `m1` in five fragments with the cookie. */
static mesh_status hub_send_m1(party *resp, const uint8_t *m1, const uint8_t *na,
                               const uint8_t *path, uint32_t path_len,
                               uint32_t *which_out, uint8_t *event_out,
                               uint64_t now)
{
    uint8_t probe[160], cookie[160], reply[160], commitment[48];
    uint8_t frag[MESH_FRAGMENT_MAX_SIZE], pt[MESH_RECORD_MAX_PLAINTEXT];
    uint8_t event = 9;
    uint32_t size = 0, pt_len = 9, reply_len = 9, which = 9;
    mesh_status status = MESH_REJECT;

    mesh_flight_commitment(commitment, 1, m1, MESH_M1_SIZE);
    mesh_probe_encode(probe, na, commitment);
    CHECK(mesh_hub_receive(&resp->node, resp->link, PARTIES - 1, resp->pool, 4,
                           2, probe, 160, path, path_len, pt, sizeof pt,
                           &pt_len, cookie, &reply_len, &event, &which,
                           now) == MESH_OK);
    CHECK(reply_len == 160 && pt_len == 0 && event == MESH_LINK_NONE &&
          which == MESH_NO_LINK);
    for (uint8_t i = 0; i < 5; i++) {
        CHECK(mesh_fragment_encode(frag, &size, 1, i, m1, MESH_M1_SIZE, na,
                                   commitment,
                                   cookie + MESH_COOKIE_GENERATION_OFFSET,
                                   cookie + MESH_COOKIE_TAG_OFFSET) == MESH_OK);
        status = mesh_hub_receive(&resp->node, resp->link, PARTIES - 1,
                                  resp->pool, 4, 2, frag, size, path, path_len,
                                  pt, sizeof pt, &pt_len, reply, &reply_len,
                                  &event, &which, now);
        CHECK(reply_len == 0 && pt_len == 0 && event <= 3);
        if (i < 4) {
            CHECK(status == MESH_OK && which == MESH_NO_LINK &&
                  event == MESH_LINK_NONE);
        }
    }
    *which_out = which;
    *event_out = event;
    return status;
}

static void test_hub(void)
{
    uint8_t boot[32], path[MESH_PATH_MAX_SIZE], out[MESH_UDP_CAP];
    uint8_t data[20] = {1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 1, 'p', 'a', 'c', 'k', 'e', 0};
    uint32_t n = 0, starters = 0;
    uint64_t now = 1000;

    memset(town, 0, sizeof town);
    for (int me = 0; me < PARTIES; me++) {
        fill(town[me].seed, 32, (uint8_t)(40 + me));
        CHECK(mesh_crypto_sign_public_key(town[me].pk, town[me].seed) == MESH_OK);
    }
    for (int me = 0; me < PARTIES; me++) {
        fill(boot, 32, (uint8_t)(60 + me));
        mesh_node_init(&town[me].node, town[me].pk, boot, 64, 10, 1000, now);
        mesh_pool_init(town[me].pool, 4);
        for (int other = 0; other < PARTIES; other++) {
            if (other != me) {
                CHECK(mesh_link_init(&town[me].link[link_to(me, other)], town[me].seed,
                                     town[me].pk, town[other].pk, 1) == MESH_OK);
            }
        }
    }
    /* All three pairs start at the same moment, so a party that answers two
       peers has two M1s in its pool at once. */
    for (int me = 0; me < PARTIES; me++) {
        for (uint32_t k = 0; k < PARTIES - 1; k++) {
            if (mesh_link_connect_due(&town[me].link[k], now)) {
                uint32_t path_len = route_path(path, me, peer_of(me, k));
                CHECK(mesh_link_connect(&town[me].link[k], 1, path, path_len, now) == MESH_OK);
                starters++;
            }
        }
    }
    CHECK(starters == 3);
    town_run(&now, 300);
    for (int me = 0; me < PARTIES; me++) {
        CHECK(town[me].connected == 2 && town[me].unrouted == 0);
        for (uint32_t k = 0; k < PARTIES - 1; k++) {
            CHECK(town[me].link[k].session.current < MESH_NO_SLOT);
        }
    }
    CHECK(town[0].floors + town[1].floors + town[2].floors == 3);

    /* Data on every pair, each way, reaches the right link. */
    for (int me = 0; me < PARTIES; me++) {
        for (uint32_t k = 0; k < PARTIES - 1; k++) {
            data[19] = (uint8_t)me;
            CHECK(mesh_link_send(&town[me].link[k], out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
            town_deliver(me, peer_of(me, k), out, n, now);
        }
    }
    for (int me = 0; me < PARTIES; me++) {
        CHECK(town[me].data == 2);
        for (int other = 0; other < PARTIES; other++) {
            CHECK(town[me].heard_from[other] == (other == me ? 0 : 1));
        }
    }

    /* A record for a session nobody has, and garbage, reach no link. */
    out[MESH_RECORD_SID_OFFSET] ^= 1;
    town_deliver(0, 1, out, n, now);
    memset(out, 0x55, sizeof out);
    town_deliver(0, 1, out, 200, now);
    CHECK(town[1].unrouted == 2 && town[1].data == 2);

    /* Multi-peer rekey and isolation under attack: find the party that only
       initiates (ia), the party that only responds (ib), and the third (ic). */
    {
        int ia = -1, ib = -1, ic = -1;
        for (int me = 0; me < PARTIES; me++) {
            if (town[me].link[0].local_is_a && town[me].link[1].local_is_a) {
                ia = me;
            } else if (!town[me].link[0].local_is_a && !town[me].link[1].local_is_a) {
                ib = me;
            } else {
                ic = me;
            }
        }
        CHECK(ia >= 0 && ib >= 0 && ic >= 0);

        /* An initiator-only hub, empty hubs, and malformed headers spend no work. */
        {
            uint8_t probe[160], frag[MESH_FRAGMENT_MAX_SIZE], reply[160];
            uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], na[32] = {0}, com[48] = {0};
            uint8_t short_probe[5] = {'M', 'R', '1', 0, MESH_KIND_PROBE};
            uint8_t short_frag[5] = {'M', 'R', '1', 0, MESH_KIND_FRAGMENT};
            uint8_t event = 9;
            uint32_t path_len = route_path(path, ia, ib), fsize = 0;
            uint32_t pt_len = 9, reply_len = 9, which = 9;
            uint32_t before_a = town[ia].node.work.tokens;
            uint32_t before_b = town[ib].node.work.tokens;

            mesh_probe_encode(probe, na, com);
            CHECK(mesh_fragment_encode(frag, &fsize, 1, 0, town[0].link[0].init.m1,
                                       MESH_M1_SIZE, na, com, na, com) == MESH_OK);
            CHECK(mesh_hub_receive(&town[ia].node, town[ia].link, PARTIES - 1,
                                   town[ia].pool, 4, 2, probe, 160, path,
                                   path_len, pt, sizeof pt, &pt_len, reply,
                                   &reply_len, &event, &which, now) == MESH_REJECT);
            CHECK(reply_len == 0 && pt_len == 0 && event == MESH_LINK_NONE &&
                  which == MESH_NO_LINK);
            CHECK(mesh_hub_receive(&town[ia].node, town[ia].link, PARTIES - 1,
                                   town[ia].pool, 4, 2, frag, fsize, path,
                                   path_len, pt, sizeof pt, &pt_len, reply,
                                   &reply_len, &event, &which, now) == MESH_REJECT);
            CHECK(town[ia].node.work.tokens == before_a);

            CHECK(mesh_hub_receive(&town[ib].node, NULL, 0, town[ib].pool, 4, 2,
                                   probe, 160, path, path_len, pt, sizeof pt,
                                   &pt_len, reply, &reply_len, &event, &which,
                                   now) == MESH_REJECT);
            CHECK(mesh_hub_receive(&town[ib].node, town[ib].link, PARTIES - 1,
                                   NULL, 0, 0, frag, fsize, path, path_len, pt,
                                   sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now) == MESH_REJECT);
            /* Note: the empty-pool call above verified a bad cookie and spent 1 work token;
               short datagrams below must spend 0. */
            before_b = town[ib].node.work.tokens;
            CHECK(mesh_hub_receive(&town[ib].node, town[ib].link, PARTIES - 1,
                                   town[ib].pool, 4, 2, short_probe, 5, path,
                                   path_len, pt, sizeof pt, &pt_len, reply,
                                   &reply_len, &event, &which, now) == MESH_REJECT);
            CHECK(mesh_hub_receive(&town[ib].node, town[ib].link, PARTIES - 1,
                                   town[ib].pool, 4, 2, short_frag, 5, path,
                                   path_len, pt, sizeof pt, &pt_len, reply,
                                   &reply_len, &event, &which, now) == MESH_REJECT);
            CHECK(town[ib].node.work.tokens == before_b);
        }

        /* Start a rekey from ia to ib and pause mid-M3 (2 of 4 fragments at ib). */
        {
            static uint8_t saved_m1[MESH_M1_SIZE], forged_m1[MESH_M1_SIZE];
            static uint8_t m3_frag[4][MESH_FRAGMENT_MAX_SIZE];
            uint32_t m3_len[4];
            uint8_t saved_na[32], atk_na[32];
            uint8_t path_ab[MESH_PATH_MAX_SIZE], path_ba[MESH_PATH_MAX_SIZE];
            uint8_t path_bc[MESH_PATH_MAX_SIZE], atk_path[MESH_PATH_MAX_SIZE];
            uint8_t socket_id[16], local_b[4] = {10, 0, 0, (uint8_t)(ib + 1)};
            uint8_t remote_atk[4] = {10, 0, 9, 9};
            uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], event = 9;
            uint32_t ka = link_to(ia, ib), kb = link_to(ib, ia);
            uint32_t path_ab_len = route_path(path_ab, ia, ib);
            uint32_t path_ba_len = route_path(path_ba, ib, ia);
            uint32_t path_bc_len = route_path(path_bc, ib, ic);
            uint32_t atk_len = 0, pt_len = 0, reply_len = 0, which = 0;
            mesh_link *la = &town[ia].link[ka];
            mesh_link *lb = &town[ib].link[kb];

            fill(socket_id, 16, (uint8_t)(ib + 1));
            CHECK(mesh_path_encode(atk_path, &atk_len, socket_id, 1, 4, local_b,
                                   5000, remote_atk, 5001, NULL, 0) == MESH_OK);

            CHECK(mesh_link_connect(la, 2, path_ab, path_ab_len, now) == MESH_OK);
            /* Probe -> cookie -> 5 M1 fragments. */
            CHECK(mesh_link_poll(la, out, &n, now) == MESH_OK);
            town_deliver(ia, ib, out, n, now);
            memcpy(saved_m1, la->init.m1, MESH_M1_SIZE);
            memcpy(saved_na, la->init.na, 32);
            for (int i = 0; i < 5; i++) {
                CHECK(mesh_link_poll(la, out, &n, now) == MESH_OK);
                town_deliver(ia, ib, out, n, now);
            }
            CHECK(lb->phase == MESH_LINK_HANDSHAKE &&
                  lb->resp.state == MESH_HS_WAIT_M3 && lb->floor == 3);
            /* 5 M2 fragments back to ia. */
            for (int i = 0; i < 5; i++) {
                CHECK(mesh_link_poll(lb, out, &n, now) == MESH_OK);
                town_deliver(ib, ia, out, n, now);
            }
            CHECK(la->init.state == MESH_HS_WAIT_M4 && la->out_flight == 3);
            for (int i = 0; i < 4; i++) {
                CHECK(mesh_link_poll(la, m3_frag[i], &m3_len[i], now) == MESH_OK);
            }
            /* Deliver only the first two M3 fragments to ib. */
            town_deliver(ia, ib, m3_frag[0], m3_len[0], now);
            town_deliver(ia, ib, m3_frag[1], m3_len[1], now);
            CHECK(lb->in.active == 1 && lb->in.flight == 3 && lb->in.complete == 0);

            /* Responder connect call does not cancel lb's active handshake. */
            CHECK(mesh_link_connect(lb, 9, path_ba, path_ba_len, now) == MESH_REJECT);
            CHECK(lb->phase == MESH_LINK_HANDSHAKE && lb->in.active == 1);

            /* Cross-peer na collision: M3 fragment from ic's route is not routed to lb. */
            CHECK(mesh_hub_receive(&town[ib].node, town[ib].link, PARTIES - 1,
                                   town[ib].pool, 4, 2, m3_frag[2], m3_len[2],
                                   path_bc, path_bc_len, pt, sizeof pt, &pt_len,
                                   reply, &reply_len, &event, &which,
                                   now) == MESH_REJECT);
            CHECK(which == MESH_NO_LINK && lb->in.active == 1 &&
                  lb->in.complete == 0);

            /* Duplicate M1 from another route does not burn M2 repeat budget or touch M3. */
            CHECK(hub_send_m1(&town[ib], saved_m1, saved_na, atk_path, atk_len,
                              &which, &event, now) == MESH_REJECT);
            CHECK(which == kb && event == MESH_LINK_NONE &&
                  lb->resp.repeats == 0 && lb->in.active == 1);

            /* Three duplicate M1s on the real route resend M2; a 4th is refused cleanly;
               none of them clobber the in-progress M3 reassembly in lb->in. */
            for (int r = 0; r < 3; r++) {
                CHECK(hub_send_m1(&town[ib], saved_m1, saved_na, path_ba,
                                  path_ba_len, &which, &event, now) == MESH_OK);
                CHECK(which == kb && event == MESH_LINK_NONE &&
                      lb->out_index == 0 && lb->in.active == 1);
                for (int i = 0; i < 5; i++) {
                    CHECK(mesh_link_poll(lb, out, &n, now) == MESH_OK);
                }
            }
            CHECK(hub_send_m1(&town[ib], saved_m1, saved_na, path_ba,
                              path_ba_len, &which, &event, now) == MESH_REJECT);
            CHECK(which == kb && lb->phase == MESH_LINK_HANDSHAKE &&
                  lb->resp.state == MESH_HS_WAIT_M3 && lb->in.active == 1);

            /* Forged M1 with seq >= floor naming lb's association is rejected without
               cancelling lb's pending attempt or touching lb->in. */
            fill(atk_na, 32, 0x99);
            memcpy(forged_m1, saved_m1, MESH_M1_SIZE);
            forged_m1[MESH_M1_HEADER_OFFSET + MESH_HEADER_SEQ_OFFSET + 7] = 99;
            CHECK(hub_send_m1(&town[ib], forged_m1, atk_na, atk_path, atk_len,
                              &which, &event, now) == MESH_REJECT);
            CHECK(which == kb && event == MESH_LINK_NONE &&
                  lb->phase == MESH_LINK_HANDSHAKE &&
                  lb->resp.state == MESH_HS_WAIT_M3 && lb->in.active == 1);

            /* M1 for an unknown association reaches no link and releases its pool slot. */
            forged_m1[MESH_M1_HEADER_OFFSET + MESH_HEADER_ASSOCIATION_OFFSET] ^= 1;
            fill(atk_na, 32, 0xaa);
            CHECK(hub_send_m1(&town[ib], forged_m1, atk_na, atk_path, atk_len,
                              &which, &event, now) == MESH_REJECT);
            CHECK(which == MESH_NO_LINK && event == MESH_LINK_NONE);
            for (int i = 0; i < 4; i++) {
                CHECK(town[ib].pool[i].a.active == 0);
            }

            /* The remaining two genuine M3 fragments finish the rekey while ic talks. */
            data[19] = (uint8_t)ic;
            CHECK(mesh_link_send(&town[ic].link[link_to(ic, ib)], out,
                                 sizeof out, &n, data, sizeof data, now) == MESH_OK);
            town_deliver(ic, ib, out, n, now);
            CHECK(town[ib].data == 3);

            town_deliver(ia, ib, m3_frag[2], m3_len[2], now);
            town_deliver(ia, ib, m3_frag[3], m3_len[3], now);
            town_run(&now, 200);
            CHECK(town[ia].connected == 3 && town[ib].connected == 3);
            CHECK(la->session.activated == 2 && lb->session.activated == 2 &&
                  la->session.confirmed == 1);
            data[19] = (uint8_t)ia;
            CHECK(mesh_link_send(la, out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
            town_deliver(ia, ib, out, n, now);
            CHECK(town[ib].data == 4);
        }
    }

    /* The pool: a route may hold two reassemblies; the third is refused,
       other routes are not affected, and nothing in progress is evicted. */
    {
        static mesh_entry pool[3];
        static uint8_t flight[MESH_M1_SIZE], datagram[MESH_FRAGMENT_MAX_SIZE];
        uint8_t na[32], commitment[48], zero[48] = {0}, other[MESH_PATH_MAX_SIZE];
        uint32_t size = 0, index = 9, path_len = route_path(path, 0, 1);
        uint32_t other_len = route_path(other, 0, 2);

        mesh_pool_init(pool, 3);
        fill(flight, MESH_M1_SIZE, 1);
        mesh_flight_commitment(commitment, 1, flight, MESH_M1_SIZE);
        for (uint8_t i = 0; i < 4; i++) {
            fill(na, 32, i);
            CHECK(mesh_fragment_encode(datagram, &size, 1, 0, flight, MESH_M1_SIZE, na,
                                       commitment, zero, zero) == MESH_OK);
            if (i < 2) {
                CHECK((index = mesh_pool_add(pool, 3, 2, datagram, size, path, path_len, now)) != MESH_NO_ENTRY);
                CHECK(index == i);
                CHECK((index = mesh_pool_add(pool, 3, 2, datagram, size, path, path_len, now)) != MESH_NO_ENTRY);
                CHECK(index == i); /* the same reassembly again */
            } else if (i == 2) {
                CHECK(mesh_pool_add(pool, 3, 2, datagram, size, path, path_len, now) == MESH_NO_ENTRY);
                CHECK((index = mesh_pool_add(pool, 3, 2, datagram, size, other, other_len, now)) != MESH_NO_ENTRY);
                CHECK(index == 2);
            } else {
                CHECK(mesh_pool_add(pool, 3, 2, datagram, size, other, other_len, now) == MESH_NO_ENTRY);
                CHECK((index = mesh_pool_add(pool, 3, 2, datagram, size, other, other_len, now + MESH_ASSEMBLY_MS)) != MESH_NO_ENTRY);
                CHECK(index == 0); /* the first entry had expired */
            }
        }
        mesh_pool_release(pool, 3, 1);
        CHECK(pool[1].a.active == 0);
        /* Rejected fragments (wrong flight, truncated body, or expired clock) leak no slot. */
        CHECK(mesh_pool_add(pool, 3, 2, datagram, size - 1, path, path_len, now) == MESH_NO_ENTRY);
        CHECK(pool[1].a.active == 0);
        CHECK(mesh_pool_add(pool, 3, 2, datagram, size, other, other_len, UINT64_MAX) == MESH_NO_ENTRY);
        CHECK(pool[1].a.active == 0 && pool[1].path_len == 0);
        datagram[5] = 2;
        CHECK(mesh_pool_add(pool, 3, 2, datagram, size, path, path_len, now) == MESH_NO_ENTRY);
    }
}

/* Post-handshake path validation: off-path reflection resistance, non-eviction
   of live probes, reordered old-packet watermark, previous-session isolation,
   spoofed-source READY, proactive mesh_link_probe_path, and rekey over the
   newly validated route. */
static void test_path_validation(void)
{
    static mesh_link la, lb;
    static mesh_entry pool_a[2], pool_b[2];
    static uint8_t pk1[MESH_PK_SIZE], pk2[MESH_PK_SIZE];
    mesh_node na, nb;
    mesh_pair one;
    const uint8_t *seed_a, *seed_b, *pk_a, *pk_b;
    uint8_t seed1[32], seed2[32], boot_a[32], boot_b[32], sid_a[16], sid_b[16];
    uint8_t addr_a[4] = {10, 1, 0, 1}, addr_b[4] = {10, 1, 0, 2};
    uint8_t addr_v[4] = {203, 0, 113, 77};
    uint8_t pab1[MESH_PATH_MAX_SIZE], pba1[MESH_PATH_MAX_SIZE];
    uint8_t pab2[MESH_PATH_MAX_SIZE], pba2[MESH_PATH_MAX_SIZE];
    uint8_t pab3[MESH_PATH_MAX_SIZE], pba3[MESH_PATH_MAX_SIZE];
    uint8_t pvic[MESH_PATH_MAX_SIZE], tx[MESH_PATH_MAX_SIZE];
    uint8_t out[MESH_UDP_CAP], delayed[MESH_UDP_CAP], old_sess[MESH_UDP_CAP];
    uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160];
    uint8_t data[20] = {1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 1, 'm', 'o', 'v', 'e', 'd', '!'};
    uint8_t event = 0;
    uint32_t lab1 = 0, lba1 = 0, lab2 = 0, lba2 = 0, lab3 = 0, lba3 = 0;
    uint32_t lvic = 0, tx_len = 0, n = 0, delayed_len = 0, old_len = 0;
    uint32_t pt_len = 0, reply_len = 0, which = 0;
    uint64_t now = 5000;

    fill(seed1, 32, 71); fill(seed2, 32, 72);
    fill(boot_a, 32, 81); fill(boot_b, 32, 82);
    fill(sid_a, 16, 91); fill(sid_b, 16, 92);
    CHECK(mesh_crypto_sign_public_key(pk1, seed1) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk2, seed2) == MESH_OK);
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    if (one.local_is_a) {
        seed_a = seed1; seed_b = seed2; pk_a = pk1; pk_b = pk2;
    } else {
        seed_a = seed2; seed_b = seed1; pk_a = pk2; pk_b = pk1;
    }
    mesh_node_init(&na, pk_a, boot_a, 64, 10, 1000, now);
    mesh_node_init(&nb, pk_b, boot_b, 64, 10, 1000, now);
    mesh_pool_init(pool_a, 2);
    mesh_pool_init(pool_b, 2);
    CHECK(mesh_link_init(&la, seed_a, pk_a, pk_b, 1) == MESH_OK);
    CHECK(mesh_link_init(&lb, seed_b, pk_b, pk_a, 1) == MESH_OK);

    CHECK(mesh_path_encode(pab1, &lab1, sid_a, 1, 4, addr_a, 6100, addr_b, 7100, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pba1, &lba1, sid_b, 1, 4, addr_b, 7100, addr_a, 6100, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pab2, &lab2, sid_a, 1, 4, addr_a, 6200, addr_b, 7100, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pba2, &lba2, sid_b, 1, 4, addr_b, 7100, addr_a, 6200, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pab3, &lab3, sid_a, 1, 4, addr_a, 6300, addr_b, 7100, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pba3, &lba3, sid_b, 1, 4, addr_b, 7100, addr_a, 6300, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pvic, &lvic, sid_b, 1, 4, addr_b, 7100, addr_v, 9999, NULL, 0) == MESH_OK);

    /* Before a session exists, route lookup and path probing fail cleanly. */
    CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_REJECT);
    CHECK(mesh_link_probe_path(&la, pab2, lab2, now) == MESH_REJECT);

    /* Connect on route 1 through mesh_hub_receive and mesh_link_poll_to. */
    CHECK(mesh_link_connect(&la, 1, pab1, lab1, now) == MESH_OK);
    for (int step = 0; step < 8; step++) {
        while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
            CHECK(tx_len == lab1 && memcmp(tx, pab1, lab1) == 0);
            (void)mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba1, lba1,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
            if (reply_len) {
                (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, reply,
                                       reply_len, pab1, lab1, pt, sizeof pt,
                                       &pt_len, out, &n, &event, &which, now);
            }
        }
        while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
            CHECK(tx_len == lba1 && memcmp(tx, pba1, lba1) == 0);
            (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab1, lab1,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
        }
    }
    CHECK(la.session.confirmed == 1);
    CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_OK &&
          tx_len == lab1 && memcmp(tx, pab1, lab1) == 0);
    CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
          tx_len == lba1 && memcmp(tx, pba1, lba1) == 0);
    CHECK(mesh_link_probe_path(&la, pab1, lab1, now) == MESH_REJECT);

    /* 1. Off-path source spoofing: an encrypted DATA record forwarded with
       victim source pvic delivers DATA, keeps active_path == pba1, sends at
       most 4 PATH_CHALLENGE probes to pvic, and expires cleanly at 3 s. */
    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pvic, lvic, pt,
                           sizeof pt, &pt_len, reply, &reply_len, &event,
                           &which, now) == MESH_OK);
    CHECK(event == MESH_LINK_DATA && which == 0 && lb.probing == 1);
    CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
          tx_len == lba1 && memcmp(tx, pba1, lba1) == 0);
    {
        uint32_t challenges = 0;
        for (uint64_t dt = 0; dt < MESH_PATH_MS; dt += 50) {
            if (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now + dt) == MESH_OK) {
                CHECK(n == MESH_RECORD_OVERHEAD + MESH_NONCE_SIZE);
                CHECK(tx_len == lvic && memcmp(tx, pvic, lvic) == 0);
                challenges++;
            }
        }
        CHECK(challenges == MESH_FLIGHT_SENDS);
        now += MESH_PATH_MS;
        CHECK(mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_REJECT);
        CHECK(lb.probing == 0);
        CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
              tx_len == lba1 && memcmp(tx, pba1, lba1) == 0);
    }

    /* Save one earlier packet on route 1 (delayed in the network) before A
       moves to route 2. */
    CHECK(mesh_link_send(&la, delayed, sizeof delayed, &delayed_len, data,
                         sizeof data, now) == MESH_OK);

    /* 2. Genuine roam to route 2 + non-eviction under spoofed flood:
       A sends DATA from port 6200 (pba2); while B's probe of pba2 is live, an
       attacker sends another valid record spoofed from pvic, which must NOT
       evict B's probe of pba2. Both ends then validate route 2. */
    {
        uint8_t spoofed[MESH_UDP_CAP];
        uint32_t spoofed_len = 0, mig_a = 0, mig_b = 0;

        CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now) == MESH_OK);
        CHECK(mesh_link_send(&la, spoofed, sizeof spoofed, &spoofed_len, data,
                             sizeof data, now) == MESH_OK);
        CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba2, lba2,
                               pt, sizeof pt, &pt_len, reply, &reply_len,
                               &event, &which, now) == MESH_OK);
        CHECK(lb.probing == 1 && lb.probe_path_len == lba2 &&
              memcmp(lb.probe_path, pba2, lba2) == 0);
        /* Spoofed packet from pvic arrives while pba2 probe is in progress. */
        CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, spoofed, spoofed_len,
                               pvic, lvic, pt, sizeof pt, &pt_len, reply,
                               &reply_len, &event, &which, now) == MESH_OK);
        CHECK(lb.probing == 1 && lb.probe_path_len == lba2 &&
              memcmp(lb.probe_path, pba2, lba2) == 0);

        /* Exchange PATH_CHALLENGE and PATH_RESPONSE on route 2. */
        for (int round = 0; round < 4; round++) {
            while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
                CHECK(tx_len == lba2 && memcmp(tx, pba2, lba2) == 0);
                CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab2,
                                       lab2, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which,
                                       now) == MESH_OK);
                if (event == MESH_LINK_MIGRATED) {
                    mig_a++;
                }
            }
            while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
                CHECK(tx_len == lab2 && memcmp(tx, pab2, lab2) == 0);
                CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba2,
                                       lba2, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which,
                                       now) == MESH_OK);
                if (event == MESH_LINK_MIGRATED) {
                    mig_b++;
                }
            }
        }
        CHECK(mig_a == 1 && mig_b == 1 && la.probing == 0 && lb.probing == 0);
        CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_OK &&
              tx_len == lab2 && memcmp(tx, pab2, lab2) == 0);
        CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
              tx_len == lba2 && memcmp(tx, pba2, lba2) == 0);
    }

    /* 3. Anti-rollback watermark: the delayed older packet arriving late on
       old route pba1 still delivers DATA, but does NOT trigger a probe back
       to pba1 because its record number is below lb.active_num. */
    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, delayed, delayed_len,
                           pba1, lba1, pt, sizeof pt, &pt_len, reply,
                           &reply_len, &event, &which, now) == MESH_OK);
    CHECK(event == MESH_LINK_DATA && lb.probing == 0);
    CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
          tx_len == lba2 && memcmp(tx, pba2, lba2) == 0);

    /* Save one sealed DATA record from session 1 before rekeying to session 2,
       to test previous-session isolation during the grace period. */
    CHECK(mesh_link_send(&la, old_sess, sizeof old_sess, &old_len, data,
                         sizeof data, now) == MESH_OK);

    /* 4. Rekey over migrated route 2, with READY spoofed as coming from pvic:
       B activates session 2 with active_path == pba2 (from cand_path, NOT pvic!),
       sends READY_ACK to pba2, and only probes pvic. */
    now += 100;
    CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_OK);
    CHECK(mesh_link_connect(&la, 2, tx, tx_len, now) == MESH_OK);
    for (int step = 0; step < 6 && la.phase != MESH_LINK_IDLE; step++) {
        while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
            (void)mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba2, lba2,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
            if (reply_len) {
                (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, reply,
                                       reply_len, pab2, lab2, pt, sizeof pt,
                                       &pt_len, out, &n, &event, &which, now);
            }
        }
        while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
            (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab2, lab2,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
        }
    }
    /* First poll on la after M4 is READY: deliver it to lb with spoofed pvic! */
    CHECK(mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK);
    CHECK(tx_len == lab2 && memcmp(tx, pab2, lab2) == 0);
    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pvic, lvic, pt,
                           sizeof pt, &pt_len, reply, &reply_len, &event,
                           &which, now) == MESH_OK);
    CHECK(event == MESH_LINK_CONNECTED && lb.probing == 1);
    /* B's active route is pba2 (validated handshake route), NOT pvic! */
    CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
          tx_len == lba2 && memcmp(tx, pba2, lba2) == 0);
    /* READY_ACK goes to pba2; expire the pvic probe afterwards. */
    CHECK(mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK);
    CHECK(tx_len == lba2 && memcmp(tx, pba2, lba2) == 0);
    CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab2, lab2, pt,
                           sizeof pt, &pt_len, reply, &reply_len, &event,
                           &which, now) == MESH_OK);
    CHECK(la.session.confirmed == 1);
    now += MESH_PATH_MS;
    (void)mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now);
    CHECK(lb.probing == 0);

    /* 5. Previous-session record arriving on old route pba1 during grace
       delivers DATA without probing pba1 on the current session. */
    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, old_sess, old_len, pba1,
                           lba1, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now) == MESH_OK);
    CHECK(event == MESH_LINK_DATA && lb.probing == 0);

    /* 6. Proactive mesh_link_probe_path migrates both ends to route 3 with no
       application DATA sent. */
    CHECK(mesh_link_probe_path(&la, pab3, lab3, now) == MESH_OK);
    {
        uint32_t mig_a = 0, mig_b = 0;
        for (int round = 0; round < 4; round++) {
            while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
                CHECK(tx_len == lab3 && memcmp(tx, pab3, lab3) == 0);
                CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba3,
                                       lba3, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which,
                                       now) == MESH_OK);
                if (event == MESH_LINK_MIGRATED) {
                    mig_b++;
                }
            }
            while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
                CHECK(tx_len == lba3 && memcmp(tx, pba3, lba3) == 0);
                CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab3,
                                       lab3, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which,
                                       now) == MESH_OK);
                if (event == MESH_LINK_MIGRATED) {
                    mig_a++;
                }
            }
        }
        CHECK(mig_a == 1 && mig_b == 1);
        CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_OK &&
              tx_len == lab3 && memcmp(tx, pab3, lab3) == 0);
        CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
              tx_len == lba3 && memcmp(tx, pba3, lba3) == 0);
    }

    mesh_link_wipe(&la);
    mesh_link_wipe(&lb);
    CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_REJECT);
}

static void relay_client_bind(mesh_relay *r, mesh_relay_slot *slots,
                              uint32_t slot_count, uint32_t per_ip,
                              const uint8_t *client_path, uint32_t client_len,
                              const uint8_t *node_id, const uint8_t *peer_id,
                              mesh_relay_peers *peers_out, uint64_t now)
{
    uint8_t hello[MESH_RELAY_HELLO_SIZE], chal[MESH_UDP_CAP];
    uint8_t bind_pkt[MESH_RELAY_BIND_SIZE], peers_pkt[MESH_UDP_CAP];
    uint8_t dst[MESH_PATH_MAX_SIZE], nonce[MESH_RELAY_NONCE_SIZE];
    uint32_t chal_len = 0, peers_len = 0, dst_len = 0;

    CHECK(mesh_crypto_random(nonce, sizeof nonce) == MESH_OK);
    mesh_relay_hello_encode(hello, node_id, nonce);
    CHECK(mesh_relay_hello_check(hello, sizeof hello) == MESH_OK);
    CHECK(mesh_relay_receive(r, slots, slot_count, per_ip, hello, sizeof hello,
                             client_path, client_len, chal, &chal_len, dst,
                             &dst_len, now) == MESH_OK);
    CHECK(chal_len == MESH_RELAY_HELLO_SIZE && dst_len == client_len &&
          memcmp(dst, client_path, client_len) == 0);
    CHECK(mesh_relay_bind_encode(bind_pkt, chal, chal_len, node_id, nonce,
                                 peer_id) == MESH_OK);
    CHECK(mesh_relay_receive(r, slots, slot_count, per_ip, bind_pkt,
                             sizeof bind_pkt, client_path, client_len,
                             peers_pkt, &peers_len, dst, &dst_len,
                             now) == MESH_OK);
    CHECK(dst_len == client_len && memcmp(dst, client_path, client_len) == 0);
    CHECK(mesh_relay_peers_decode(peers_pkt, peers_len, nonce, peers_out) ==
          MESH_OK);
}

static void test_relay(void)
{
    uint8_t seed_a[32], seed_b[32], pk_a[MESH_PK_SIZE], pk_b[MESH_PK_SIZE];
    uint8_t id_a[48], id_b[48], zero_id[48] = {0};
    uint8_t boot_a[32], boot_b[32], boot_r[32];
    uint8_t sock_a[16] = {1}, sock_b[16] = {2}, sock_r[16] = {9};
    uint8_t ip_a[16] = {10, 0, 0, 1}, ip_b[16] = {10, 0, 0, 2};
    uint8_t ip_e[16] = {10, 0, 0, 66}, ip_r[16] = {198, 51, 100, 1};
    uint8_t p_ra[MESH_PATH_MAX_SIZE], p_rb[MESH_PATH_MAX_SIZE];
    uint8_t p_re1[MESH_PATH_MAX_SIZE], p_re2[MESH_PATH_MAX_SIZE],
        p_re3[MESH_PATH_MAX_SIZE], p_nested[MESH_PATH_MAX_SIZE];
    uint32_t l_ra = 0, l_rb = 0, l_re1 = 0, l_re2 = 0, l_re3 = 0, l_nested = 0;
    mesh_relay relay;
    mesh_relay_slot slots[8];
    mesh_relay_peers pa, pb, pe;
    uint64_t now = 50000;

    for (uint32_t i = 0; i < 32; i++) {
        seed_a[i] = (uint8_t)(0x21u + i);
        seed_b[i] = (uint8_t)(0x61u + i);
        boot_a[i] = (uint8_t)(0xa1u + i);
        boot_b[i] = (uint8_t)(0xb1u + i);
        boot_r[i] = (uint8_t)(0xc1u + i);
    }
    CHECK(mesh_crypto_sign_public_key(pk_a, seed_a) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk_b, seed_b) == MESH_OK);
    mesh_identity(id_a, pk_a);
    mesh_identity(id_b, pk_b);

    /* Relay's view of client UDP paths (local = relay, remote = client). */
    CHECK(mesh_path_encode(p_ra, &l_ra, sock_r, 1, 4, ip_r, 3478, ip_a, 41001,
                           NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(p_rb, &l_rb, sock_r, 1, 4, ip_r, 3478, ip_b, 41002,
                           NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(p_re1, &l_re1, sock_r, 1, 4, ip_r, 3478, ip_e,
                           50001, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(p_re2, &l_re2, sock_r, 1, 4, ip_r, 3478, ip_e,
                           50002, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(p_re3, &l_re3, sock_r, 1, 4, ip_r, 3478, ip_e,
                           50003, NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(p_nested, &l_nested, sock_r, 1, 4, ip_r, 3478, ip_a,
                           41001, (const uint8_t *)"lbl", 3) == MESH_OK);

    mesh_relay_init(&relay, boot_r, 32, 10, now);
    mesh_relay_slots_init(slots, 8);

    /* 1. Wire codecs, 1,196-byte max fragment wrap, and tamper refusal. */
    {
        uint8_t hello[MESH_RELAY_HELLO_SIZE], nonce[16] = {7, 8, 9};
        uint8_t frag[MESH_UDP_CAP] = {0x4d, 0x52, 0x31, 0x00,
                                      MESH_KIND_FRAGMENT};
        uint8_t wrapped[MESH_UDP_CAP], cid[16] = {0xaa, 1}, cid_out[16];
        uint32_t wlen = 0, ioff = 0, ilen = 0;

        mesh_relay_hello_encode(hello, id_a, nonce);
        CHECK(mesh_relay_datagram_kind(hello, sizeof hello) ==
              MESH_RELAY_KIND_HELLO);
        hello[90] ^= 1;
        CHECK(mesh_relay_hello_check(hello, sizeof hello) == MESH_REJECT);
        hello[90] ^= 1;
        CHECK(mesh_relay_hello_check(hello, sizeof hello) == MESH_OK);

        /* Full 1,172-byte handshake fragment fits inside 1,200-byte MESH_UDP_CAP
           when wrapped (24 + 1172 = 1196 <= 1200). */
        CHECK(mesh_relay_forward_wrap(wrapped, sizeof wrapped, &wlen, cid, frag,
                                      1172) == MESH_OK);
        CHECK(wlen == 1196);
        CHECK(mesh_relay_forward_unwrap(wrapped, wlen, cid_out, &ioff, &ilen) ==
              MESH_OK);
        CHECK(ioff == 24 && ilen == 1172 && memcmp(cid, cid_out, 16) == 0);

        /* Nested "MRY\0" inside FORWARD and all-zero circuit ids are refused. */
        CHECK(mesh_relay_forward_wrap(wrapped, sizeof wrapped, &wlen, cid,
                                      hello, sizeof hello) == MESH_REJECT);
        memset(cid_out, 0, sizeof cid_out);
        CHECK(mesh_relay_forward_wrap(wrapped, sizeof wrapped, &wlen, cid_out,
                                      frag, 160) == MESH_REJECT);
    }

    /* 2. Spoofed BIND, nested relay routes, unbound FORWARD, and per-IP caps. */
    {
        uint8_t hello[MESH_RELAY_HELLO_SIZE], chal[MESH_UDP_CAP];
        uint8_t bind_pkt[MESH_RELAY_BIND_SIZE], out[MESH_UDP_CAP];
        uint8_t dst[MESH_PATH_MAX_SIZE], nonce[16] = {1, 2, 3, 4};
        uint8_t fake_fwd[MESH_UDP_CAP], probe_pkt[160] = {0x4d, 0x52, 0x31, 0, 1};
        uint8_t dummy_cid[16] = {5};
        uint32_t out_len = 99, dst_len = 99, fw_len = 0;

        mesh_relay_hello_encode(hello, id_b, nonce);
        /* Nested relay path cannot bind. */
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, hello, sizeof hello,
                                 p_nested, l_nested, out, &out_len, dst,
                                 &dst_len, now) == MESH_REJECT);
        CHECK(out_len == 0 && dst_len == 0);

        /* Cookie issued to p_rb is rejected if replayed from p_re1 (spoofed). */
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, hello, sizeof hello, p_rb,
                                 l_rb, chal, &out_len, dst, &dst_len,
                                 now) == MESH_OK);
        CHECK(mesh_relay_bind_encode(bind_pkt, chal, out_len, id_b, nonce,
                                     zero_id) == MESH_OK);
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, bind_pkt, sizeof bind_pkt,
                                 p_re1, l_re1, out, &out_len, dst, &dst_len,
                                 now) == MESH_REJECT);

        /* Unbound sender cannot forward packets through the relay. */
        CHECK(mesh_relay_forward_wrap(fake_fwd, sizeof fake_fwd, &fw_len,
                                      dummy_cid, probe_pkt, 160) == MESH_OK);
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, fake_fwd, fw_len, p_re1,
                                 l_re1, out, &out_len, dst, &dst_len,
                                 now) == MESH_REJECT);

        /* Attacker at ip_e squats id_b across rotating ports: capped at per_ip=2
           without blocking honest B at ip_b. */
        relay_client_bind(&relay, slots, 8, 2, p_re1, l_re1, id_b, zero_id, &pe,
                          now);
        relay_client_bind(&relay, slots, 8, 2, p_re2, l_re2, id_b, zero_id, &pe,
                          now);
        mesh_relay_hello_encode(hello, id_b, nonce);
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, hello, sizeof hello,
                                 p_re3, l_re3, chal, &out_len, dst, &dst_len,
                                 now) == MESH_OK);
        CHECK(mesh_relay_bind_encode(bind_pkt, chal, out_len, id_b, nonce,
                                     zero_id) == MESH_OK);
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, bind_pkt, sizeof bind_pkt,
                                 p_re3, l_re3, out, &out_len, dst, &dst_len,
                                 now) == MESH_REJECT);

        /* IPv6 /64 prefix cap: distinct /128 hosts inside the same /64 share
           the `per_ip=2` quota, while a host in a different /64 is admitted. */
        {
            mesh_relay r6;
            mesh_relay_slot s6[8];
            mesh_relay_peers p6;
            uint8_t ip6_r[16] = {0x20, 0x01, 0x0d, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9};
            uint8_t ip6_h1[16] = {0x20, 0x01, 0x0d, 0xb8, 0x11, 0x11, 0x22, 0x22, 0, 0, 0, 0, 0, 0, 0, 1};
            uint8_t ip6_h2[16] = {0x20, 0x01, 0x0d, 0xb8, 0x11, 0x11, 0x22, 0x22, 0, 0, 0, 0, 0, 0, 0, 2};
            uint8_t ip6_h3[16] = {0x20, 0x01, 0x0d, 0xb8, 0x11, 0x11, 0x22, 0x22, 0, 0, 0, 0, 0, 0, 0, 3};
            uint8_t ip6_other64[16] = {0x20, 0x01, 0x0d, 0xb8, 0x11, 0x11, 0x22, 0x23, 0, 0, 0, 0, 0, 0, 0, 1};
            uint8_t ph1[MESH_PATH_MAX_SIZE], ph2[MESH_PATH_MAX_SIZE],
                ph3[MESH_PATH_MAX_SIZE], ph4[MESH_PATH_MAX_SIZE];
            uint32_t lh1 = 0, lh2 = 0, lh3 = 0, lh4 = 0;

            mesh_relay_init(&r6, boot_r, 32, 1, now);
            mesh_relay_slots_init(s6, 8);
            CHECK(mesh_path_encode(ph1, &lh1, sock_r, 1, 6, ip6_r, 3478, ip6_h1, 51001, NULL, 0) == MESH_OK);
            CHECK(mesh_path_encode(ph2, &lh2, sock_r, 1, 6, ip6_r, 3478, ip6_h2, 51002, NULL, 0) == MESH_OK);
            CHECK(mesh_path_encode(ph3, &lh3, sock_r, 1, 6, ip6_r, 3478, ip6_h3, 51003, NULL, 0) == MESH_OK);
            CHECK(mesh_path_encode(ph4, &lh4, sock_r, 1, 6, ip6_r, 3478, ip6_other64, 51004, NULL, 0) == MESH_OK);

            relay_client_bind(&r6, s6, 8, 2, ph1, lh1, id_a, zero_id, &p6, now);
            relay_client_bind(&r6, s6, 8, 2, ph2, lh2, id_b, zero_id, &p6, now);

            mesh_relay_hello_encode(hello, id_a, nonce);
            CHECK(mesh_relay_receive(&r6, s6, 8, 2, hello, sizeof hello, ph3, lh3,
                                     chal, &out_len, dst, &dst_len, now) == MESH_OK);
            CHECK(mesh_relay_bind_encode(bind_pkt, chal, out_len, id_a, nonce, zero_id) == MESH_OK);
            CHECK(mesh_relay_receive(&r6, s6, 8, 2, bind_pkt, sizeof bind_pkt, ph3, lh3,
                                     out, &out_len, dst, &dst_len, now) == MESH_REJECT);

            relay_client_bind(&r6, s6, 8, 2, ph4, lh4, id_b, zero_id, &p6, now);
        }
    }

    /* 3. Honest B binds; honest A binds and discovers candidates (2 squatted +
       1 honest B), connects over the relay to honest B, exchanges DATA, then
       validates B's discovered direct UDP route and migrates off the relay. */
    relay_client_bind(&relay, slots, 8, 2, p_rb, l_rb, id_b, id_a, &pb, now);
    CHECK(pb.self_family == 4 && pb.self_port == 41002 &&
          memcmp(pb.self_ip, ip_b, 4) == 0);
    relay_client_bind(&relay, slots, 8, 2, p_ra, l_ra, id_a, id_b, &pa, now);
    CHECK(pa.self_family == 4 && pa.self_port == 41001 && pa.count == 3);

    {
        mesh_node na, nb;
        mesh_link la, lb;
        mesh_entry pool_a[4], pool_b[4];
        uint8_t *first_pk = pk_a, *second_pk = pk_b;
        uint8_t *first_seed = seed_a, *second_seed = seed_b;
        /* Pick which of (a, b) is side A so side A initiates over the relay. */
        mesh_pair pair;
        uint8_t rel_ab[MESH_PATH_MAX_SIZE], rel_ba[MESH_PATH_MAX_SIZE];
        uint8_t dir_ab[MESH_PATH_MAX_SIZE], dir_ba[MESH_PATH_MAX_SIZE];
        uint32_t l_rel_ab = 0, l_rel_ba = 0, l_dir_ab = 0, l_dir_ba = 0;
        uint8_t out[MESH_UDP_CAP], wire[MESH_UDP_CAP], r_out[MESH_UDP_CAP];
        uint8_t tx[MESH_PATH_MAX_SIZE], r_dst[MESH_PATH_MAX_SIZE];
        uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160], cid[16];
        uint8_t msg[32] = {0}, event = 0;
        uint32_t n = 0, wlen = 0, r_len = 0, tx_len = 0, r_dst_len = 0;
        uint32_t pt_len = 0, reply_len = 0, which = 0, ioff = 0, ilen = 0;

        CHECK(mesh_pair_init(&pair, pk_a, pk_b) == MESH_OK);
        if (!pair.local_is_a) {
            /* Swap so la is always side A at ip_a:41001 and lb is side B at
               ip_b:41002. Re-bind with the swapped keys cleanly. */
            first_pk = pk_b;
            first_seed = seed_b;
            second_pk = pk_a;
            second_seed = seed_a;
            mesh_identity(id_a, first_pk);
            mesh_identity(id_b, second_pk);
            mesh_relay_slots_init(slots, 8);
            relay_client_bind(&relay, slots, 8, 2, p_rb, l_rb, id_b, id_a, &pb,
                              now);
            relay_client_bind(&relay, slots, 8, 2, p_ra, l_ra, id_a, id_b, &pa,
                              now);
            CHECK(pa.count == 1);
        }

        mesh_node_init(&na, first_pk, boot_a, 64, 10, 1u << 20, now);
        mesh_node_init(&nb, second_pk, boot_b, 64, 10, 1u << 20, now);
        mesh_pool_init(pool_a, 4);
        mesh_pool_init(pool_b, 4);
        CHECK(mesh_link_init(&la, first_seed, first_pk, second_pk, 1) ==
              MESH_OK);
        CHECK(mesh_link_init(&lb, second_seed, second_pk, first_pk, 1) ==
              MESH_OK);
        CHECK(la.local_is_a == 1 && lb.local_is_a == 0);

        /* Find honest B's candidate in pa (the one whose reflexive IP is ip_b)
           and build A's relayed mesh_path with label = B's 16-byte circuit_id. */
        {
            const mesh_relay_candidate *cand_b = NULL;
            for (uint8_t i = 0; i < pa.count; i++) {
                if (memcmp(pa.candidates[i].ip, ip_b, 4) == 0 &&
                    pa.candidates[i].port == 41002) {
                    cand_b = &pa.candidates[i];
                }
            }
            CHECK(cand_b != NULL);
            CHECK(mesh_path_encode(rel_ab, &l_rel_ab, sock_a, 1, 4, ip_a, 41001,
                                   ip_r, 3478, cand_b->circuit_id,
                                   MESH_RELAY_CIRCUIT_SIZE) == MESH_OK);
            /* Direct route discovered from cand_b's reflexive IP:port! */
            CHECK(mesh_path_encode(dir_ab, &l_dir_ab, sock_a, 1, 4, ip_a, 41001,
                                   cand_b->ip, cand_b->port, NULL,
                                   0) == MESH_OK);
        }
        CHECK(mesh_path_encode(dir_ba, &l_dir_ba, sock_b, 1, 4, ip_b, 41002,
                               ip_a, 41001, NULL, 0) == MESH_OK);

        /* Bootstrap full R1 handshake exclusively through mesh_relay_receive! */
        CHECK(mesh_link_connect(&la, 1, rel_ab, l_rel_ab, now) == MESH_OK);
        for (int round = 0; round < 12; round++) {
            while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) ==
                   MESH_OK) {
                mesh_path dec;
                CHECK(mesh_path_decode(tx, tx_len, &dec) == MESH_OK &&
                      dec.label_len == MESH_RELAY_CIRCUIT_SIZE);
                CHECK(mesh_relay_forward_wrap(wire, sizeof wire, &wlen,
                                              dec.label, out, n) == MESH_OK);
                CHECK(mesh_relay_receive(&relay, slots, 8, 2, wire, wlen, p_ra,
                                         l_ra, r_out, &r_len, r_dst, &r_dst_len,
                                         now) == MESH_OK);
                CHECK(r_dst_len == l_rb && memcmp(r_dst, p_rb, l_rb) == 0);
                CHECK(mesh_relay_forward_unwrap(r_out, r_len, cid, &ioff,
                                                &ilen) == MESH_OK);
                CHECK(memcmp(cid, pa.self_circuit, 16) == 0);
                CHECK(mesh_path_encode(rel_ba, &l_rel_ba, sock_b, 1, 4, ip_b,
                                       41002, ip_r, 3478, cid, 16) == MESH_OK);
                (void)mesh_hub_receive(&nb, &lb, 1, pool_b, 4, 2, r_out + ioff,
                                       ilen, rel_ba, l_rel_ba, pt, sizeof pt,
                                       &pt_len, reply, &reply_len, &event,
                                       &which, now);
                if (reply_len) {
                    CHECK(mesh_relay_forward_wrap(wire, sizeof wire, &wlen, cid,
                                                  reply, reply_len) == MESH_OK);
                    CHECK(mesh_relay_receive(&relay, slots, 8, 2, wire, wlen,
                                             p_rb, l_rb, r_out, &r_len, r_dst,
                                             &r_dst_len, now) == MESH_OK);
                    CHECK(mesh_relay_forward_unwrap(r_out, r_len, cid, &ioff,
                                                    &ilen) == MESH_OK);
                    (void)mesh_hub_receive(&na, &la, 1, pool_a, 4, 2,
                                           r_out + ioff, ilen, rel_ab, l_rel_ab,
                                           pt, sizeof pt, &pt_len, reply,
                                           &reply_len, &event, &which, now);
                }
            }
            while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) ==
                   MESH_OK) {
                mesh_path dec;
                CHECK(mesh_path_decode(tx, tx_len, &dec) == MESH_OK &&
                      dec.label_len == MESH_RELAY_CIRCUIT_SIZE);
                CHECK(mesh_relay_forward_wrap(wire, sizeof wire, &wlen,
                                              dec.label, out, n) == MESH_OK);
                CHECK(mesh_relay_receive(&relay, slots, 8, 2, wire, wlen, p_rb,
                                         l_rb, r_out, &r_len, r_dst, &r_dst_len,
                                         now) == MESH_OK);
                CHECK(r_dst_len == l_ra && memcmp(r_dst, p_ra, l_ra) == 0);
                CHECK(mesh_relay_forward_unwrap(r_out, r_len, cid, &ioff,
                                                &ilen) == MESH_OK);
                (void)mesh_hub_receive(&na, &la, 1, pool_a, 4, 2, r_out + ioff,
                                       ilen, rel_ab, l_rel_ab, pt, sizeof pt,
                                       &pt_len, reply, &reply_len, &event,
                                       &which, now);
            }
        }
        CHECK(la.session.current < MESH_NO_SLOT && la.session.confirmed == 1);
        CHECK(lb.session.current < MESH_NO_SLOT);

        /* Exchange DATA over the relay first. */
        memcpy(msg, "relayed payload A->B", 20);
        CHECK(mesh_link_send(&la, out, sizeof out, &n, msg, 20, now) ==
              MESH_OK);
        CHECK(mesh_relay_forward_wrap(wire, sizeof wire, &wlen, pb.self_circuit,
                                      out, n) == MESH_OK);
        CHECK(mesh_relay_receive(&relay, slots, 8, 2, wire, wlen, p_ra, l_ra,
                                 r_out, &r_len, r_dst, &r_dst_len,
                                 now) == MESH_OK);
        CHECK(mesh_relay_forward_unwrap(r_out, r_len, cid, &ioff, &ilen) ==
              MESH_OK);
        CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 4, 2, r_out + ioff, ilen,
                               rel_ba, l_rel_ba, pt, sizeof pt, &pt_len, reply,
                               &reply_len, &event, &which, now) == MESH_OK);
        CHECK(event == MESH_LINK_DATA && pt_len == 20 &&
              memcmp(pt, "relayed payload A->B", 20) == 0);

        /* Upgrade from the relayed route to the discovered direct UDP route via
           PATH_CHALLENGE / PATH_RESPONSE! */
        CHECK(mesh_link_probe_path(&la, dir_ab, l_dir_ab, now) == MESH_OK);
        for (int round = 0; round < 4; round++) {
            while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) ==
                   MESH_OK) {
                CHECK(tx_len == l_dir_ab && memcmp(tx, dir_ab, l_dir_ab) == 0);
                CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 4, 2, out, n,
                                       dir_ba, l_dir_ba, pt, sizeof pt, &pt_len,
                                       reply, &reply_len, &event, &which,
                                       now) == MESH_OK);
            }
            while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) ==
                   MESH_OK) {
                CHECK(tx_len == l_dir_ba && memcmp(tx, dir_ba, l_dir_ba) == 0);
                CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 4, 2, out, n,
                                       dir_ab, l_dir_ab, pt, sizeof pt, &pt_len,
                                       reply, &reply_len, &event, &which,
                                       now) == MESH_OK);
            }
        }
        /* Both endpoints have migrated off the relay onto direct UDP! */
        CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_OK &&
              tx_len == l_dir_ab && memcmp(tx, dir_ab, l_dir_ab) == 0);
        CHECK(mesh_link_route(&lb, tx, &tx_len) == MESH_OK &&
              tx_len == l_dir_ba && memcmp(tx, dir_ba, l_dir_ba) == 0);

        mesh_link_wipe(&la);
        mesh_link_wipe(&lb);
    }
}

/* R1 link control records: side B soft-limit REKEY_REQUEST triggering side A
   mesh_link_connect_due, bounded resends, previous-session isolation for
   REKEY_REQUEST and CLOSE, and authenticated CLOSE teardown both ways with
   replay and sequence-rollback protection. */
static void test_link_controls(void)
{
    static mesh_link la, lb;
    static mesh_entry pool_a[2], pool_b[2];
    static uint8_t pk1[MESH_PK_SIZE], pk2[MESH_PK_SIZE];
    mesh_node na, nb;
    mesh_pair one;
    const uint8_t *seed_a, *seed_b, *pk_a, *pk_b;
    uint8_t seed1[32], seed2[32], boot_a[32], boot_b[32], sid_a[16], sid_b[16];
    uint8_t addr_a[4] = {10, 4, 0, 1}, addr_b[4] = {10, 4, 0, 2};
    uint8_t pab[MESH_PATH_MAX_SIZE], pba[MESH_PATH_MAX_SIZE], tx[MESH_PATH_MAX_SIZE];
    uint8_t out[MESH_UDP_CAP], rekey_pkt[MESH_UDP_CAP], old_close[MESH_UDP_CAP];
    uint8_t old_rekey[MESH_UDP_CAP], close_pkt[MESH_UDP_CAP];
    uint8_t pt[MESH_RECORD_MAX_PLAINTEXT], reply[160];
    uint8_t data[20] = {1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 0, 1, 'a', 'l', 'i', 'v', 'e', '!'};
    uint8_t event = 0;
    uint32_t lab = 0, lba = 0, tx_len = 0, n = 0, rekey_len = 0;
    uint32_t old_close_len = 0, old_rekey_len = 0, close_len = 0;
    uint32_t pt_len = 0, reply_len = 0, which = 0;
    uint64_t now = 10000;

    fill(seed1, 32, 91); fill(seed2, 32, 92);
    fill(boot_a, 32, 93); fill(boot_b, 32, 94);
    fill(sid_a, 16, 95); fill(sid_b, 16, 96);
    CHECK(mesh_crypto_sign_public_key(pk1, seed1) == MESH_OK);
    CHECK(mesh_crypto_sign_public_key(pk2, seed2) == MESH_OK);
    CHECK(mesh_pair_init(&one, pk1, pk2) == MESH_OK);
    if (one.local_is_a) {
        seed_a = seed1; pk_a = pk1; seed_b = seed2; pk_b = pk2;
    } else {
        seed_a = seed2; pk_a = pk2; seed_b = seed1; pk_b = pk1;
    }
    mesh_node_init(&na, pk_a, boot_a, 64, 1, 1000, now);
    mesh_node_init(&nb, pk_b, boot_b, 64, 1, 1000, now);
    CHECK(mesh_link_init(&la, seed_a, pk_a, pk_b, 1) == MESH_OK);
    CHECK(mesh_link_init(&lb, seed_b, pk_b, pk_a, 1) == MESH_OK);
    mesh_pool_init(pool_a, 2);
    mesh_pool_init(pool_b, 2);
    CHECK(mesh_path_encode(pab, &lab, sid_a, 1, 4, addr_a, 50001, addr_b, 50002,
                           NULL, 0) == MESH_OK);
    CHECK(mesh_path_encode(pba, &lba, sid_b, 1, 4, addr_b, 50002, addr_a, 50001,
                           NULL, 0) == MESH_OK);

    /* Close fails when no current session exists. */
    CHECK(mesh_link_close(&la, 1, close_pkt, sizeof close_pkt, &close_len, now) == MESH_REJECT);

    /* Establish session seq=1 and settle READY / READY_ACK. */
    CHECK(mesh_link_connect(&la, 1, pab, lab, now) == MESH_OK);
    for (int step = 0; step < 32; step++) {
        int moved = 0;
        while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
            moved = 1;
            if (mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba, lba,
                                 pt, sizeof pt, &pt_len, reply, &reply_len,
                                 &event, &which, now) == MESH_OK && reply_len) {
                (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, reply, reply_len,
                                       pab, lab, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which, now);
            }
        }
        while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
            moved = 1;
            (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab, lab,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
        }
        if (!moved) break;
    }
    CHECK(la.session.current < MESH_NO_SLOT && lb.session.current < MESH_NO_SLOT);
    CHECK(la.session.confirmed == 1);
    CHECK(mesh_link_connect_due(&la, now) == 0);
    /* Neither side polls anything before soft limits. */
    CHECK(mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now + 100) == MESH_REJECT);

    /* Trigger side B's soft record threshold while side A is still fresh. */
    lb.session.slot[lb.session.current].send.next = MESH_SESSION_SOFT_RECORDS;
    {
        int sent_rekeys = 0;
        uint64_t t = now + 200;
        for (int i = 0; i < 20; i++, t += 1000) {
            if (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, t) == MESH_OK) {
                CHECK(n == MESH_RECORD_OVERHEAD);
                CHECK(out[4] == MESH_KIND_RECORD &&
                      out[5] == MESH_RECORD_REKEY_REQUEST && out[6] == 1);
                CHECK(tx_len == lba && memcmp(tx, pba, lba) == 0);
                if (sent_rekeys == 0) {
                    memcpy(rekey_pkt, out, n);
                    rekey_len = n;
                }
                sent_rekeys++;
            }
        }
        /* Bounded resend schedule: exactly MESH_RETRY_MAX (4) sends. */
        CHECK(sent_rekeys == 4);
    }

    /* Pre-seal CLOSE and REKEY_REQUEST on session 1 (fresh record numbers
       above rekey_pkt) so we can verify they are ignored once session 1
       retires to previous after rekey. */
    {
        uint8_t reason = 99;
        uint8_t none[1] = {0};
        CHECK(mesh_session_seal(&lb.session, old_close, sizeof old_close,
                                &old_close_len, MESH_RECORD_CLOSE, &reason, 1,
                                now + 220) == MESH_OK);
        CHECK(mesh_session_seal(&lb.session, old_rekey, sizeof old_rekey,
                                &old_rekey_len, MESH_RECORD_REKEY_REQUEST, none, 0,
                                now + 220) == MESH_OK);
    }

    /* Wrong direction REKEY_REQUEST (on side B) is refused. */
    CHECK(mesh_link_receive(&nb, &lb, rekey_pkt, rekey_len, pba, lba, pt,
                            sizeof pt, &pt_len, reply, &reply_len, &event,
                            now + 250) == MESH_REJECT);

    /* Delivering side B's REKEY_REQUEST to side A sets mesh_link_connect_due! */
    CHECK(mesh_link_connect_due(&la, now + 250) == 0);
    CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, rekey_pkt, rekey_len,
                           pab, lab, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 250) == MESH_OK);
    CHECK(which == 0 && event == MESH_LINK_NONE && pt_len == 0);
    CHECK(mesh_link_connect_due(&la, now + 250) == 1);
    /* Replay of the same REKEY_REQUEST is refused by the replay window. */
    CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, rekey_pkt, rekey_len,
                           pab, lab, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 260) == MESH_REJECT);

    /* Side A starts rekey seq=2; rekey_requested clears immediately and new
       session activates on both sides, clearing side B's rekey_req_active. */
    now += 300;
    CHECK(mesh_link_connect(&la, 2, pab, lab, now) == MESH_OK);
    CHECK(la.rekey_requested == 0);
    CHECK(mesh_link_connect_due(&la, now) == 0);
    for (int step = 0; step < 32; step++) {
        int moved = 0;
        while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
            moved = 1;
            if (mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba, lba,
                                 pt, sizeof pt, &pt_len, reply, &reply_len,
                                 &event, &which, now) == MESH_OK && reply_len) {
                (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, reply, reply_len,
                                       pab, lab, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which, now);
            }
        }
        while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
            moved = 1;
            (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab, lab,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
        }
        if (!moved) break;
    }
    CHECK(la.session.activated == 2 && lb.session.activated == 2);
    CHECK(la.session.previous < MESH_NO_SLOT);
    CHECK(la.rekey_requested == 0 && lb.rekey_req_active == 0);
    CHECK(mesh_link_connect_due(&la, now) == 0);

    /* Stale CLOSE and REKEY_REQUEST from session 1 (now in previous) MUST NOT
       close session 2 or request a rekey, and their plaintext is wiped. */
    pt[0] = 0x55;
    CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, old_close, old_close_len,
                           pab, lab, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 10) == MESH_OK);
    CHECK(event == MESH_LINK_NONE && pt_len == 0 && pt[0] == 0);
    CHECK(la.session.current < MESH_NO_SLOT);
    CHECK(mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, old_rekey, old_rekey_len,
                           pab, lab, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 20) == MESH_OK);
    CHECK(event == MESH_LINK_NONE && mesh_link_connect_due(&la, now + 20) == 0);

    /* Session 2 still exchanges DATA cleanly. */
    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now + 30) == MESH_OK);
    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba, lba,
                           pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 30) == MESH_OK);
    CHECK(event == MESH_LINK_DATA && pt_len == sizeof data &&
          memcmp(pt, data, sizeof data) == 0);

    /* Side A sends authenticated CLOSE (reason=42): wipes local session slots,
       keeps activated==2, and side B tears down with MESH_LINK_CLOSED + reason. */
    CHECK(mesh_link_close(&la, 42, close_pkt, sizeof close_pkt, &close_len,
                          now + 40) == MESH_OK);
    CHECK(close_len == MESH_RECORD_OVERHEAD + 1);
    CHECK(la.session.current == MESH_NO_SLOT && la.session.previous == MESH_NO_SLOT);
    CHECK(la.session.activated == 2);
    CHECK(mesh_link_send(&la, out, sizeof out, &n, data, sizeof data, now + 40) == MESH_REJECT);
    CHECK(mesh_link_route(&la, tx, &tx_len) == MESH_REJECT);

    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, close_pkt, close_len,
                           pba, lba, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 45) == MESH_OK);
    CHECK(which == 0 && event == MESH_LINK_CLOSED && pt_len == 1 && pt[0] == 42);
    CHECK(lb.session.current == MESH_NO_SLOT && lb.session.previous == MESH_NO_SLOT);
    CHECK(lb.session.activated == 2 && lb.floor >= 2);
    CHECK(mesh_link_send(&lb, out, sizeof out, &n, data, sizeof data, now + 45) == MESH_REJECT);
    /* Replaying CLOSE is refused. */
    CHECK(mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, close_pkt, close_len,
                           pba, lba, pt, sizeof pt, &pt_len, reply, &reply_len,
                           &event, &which, now + 46) == MESH_REJECT);

    /* Reconnect with seq=3 succeeds and side B can also CLOSE -> side A. */
    now += 100;
    CHECK(mesh_link_connect(&la, 3, pab, lab, now) == MESH_OK);
    for (int step = 0; step < 32; step++) {
        int moved = 0;
        while (mesh_link_poll_to(&la, out, &n, tx, &tx_len, now) == MESH_OK) {
            moved = 1;
            if (mesh_hub_receive(&nb, &lb, 1, pool_b, 2, 2, out, n, pba, lba,
                                 pt, sizeof pt, &pt_len, reply, &reply_len,
                                 &event, &which, now) == MESH_OK && reply_len) {
                (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, reply, reply_len,
                                       pab, lab, pt, sizeof pt, &pt_len, reply,
                                       &reply_len, &event, &which, now);
            }
        }
        while (mesh_link_poll_to(&lb, out, &n, tx, &tx_len, now) == MESH_OK) {
            moved = 1;
            (void)mesh_hub_receive(&na, &la, 1, pool_a, 2, 2, out, n, pab, lab,
                                   pt, sizeof pt, &pt_len, reply, &reply_len,
                                   &event, &which, now);
        }
        if (!moved) break;
    }
    CHECK(la.session.activated == 3 && lb.session.activated == 3);
    CHECK(mesh_link_close(&lb, 7, close_pkt, sizeof close_pkt, &close_len,
                          now + 20) == MESH_OK);
    CHECK(lb.session.current == MESH_NO_SLOT && lb.session.activated == 3);
    CHECK(mesh_link_receive(&na, &la, close_pkt, close_len, pab, lab, pt,
                            sizeof pt, &pt_len, reply, &reply_len, &event,
                            now + 25) == MESH_OK);
    CHECK(event == MESH_LINK_CLOSED && pt_len == 1 && pt[0] == 7);
    CHECK(la.session.current == MESH_NO_SLOT && la.session.activated == 3);

    mesh_link_wipe(&la);
    mesh_link_wipe(&lb);
}

static void test_security_hardening(void)
{
    /* F1: mesh_session_rekey_due triggers at 50% verify.failed threshold. */
    {
        mesh_session s;
        uint8_t sid[48] = {1};
        uint8_t root[48] = {2};

        mesh_session_init(&s, 1);
        CHECK(mesh_session_install(&s, sid, root, 1, 1000, 1000) == MESH_OK);
        CHECK(s.current < MESH_NO_SLOT);
        CHECK(mesh_session_rekey_due(&s, 1500) == 0);
        s.slot[s.current].verify.failed = (MESH_SESSION_VERIFY_FAILURES / 2u) - 1u;
        CHECK(mesh_session_rekey_due(&s, 1500) == 0);
        s.slot[s.current].verify.failed = MESH_SESSION_VERIFY_FAILURES / 2u;
        CHECK(mesh_session_rekey_due(&s, 1500) == 1);
    }

    /* F2: (IP, node_id) squatting cap (<= 2 even when per_ip=16) + nonce-rotated
       candidate window so slot[4] cannot be starved by slots[0..3]. */
    {
        mesh_relay relay;
        mesh_relay_slot slots[8];
        uint8_t rboot[32] = {0x99}, rsock[16] = {0x77};
        uint8_t ip_r[16] = {198, 51, 100, 1};
        uint8_t ip_squat[16] = {203, 0, 113, 10};
        uint8_t target_id[48] = {0xaa};
        uint8_t other_id[48] = {0xbb};
        uint8_t querier_id[48] = {0xcc};
        uint8_t zero_id[48] = {0};
        uint8_t path[MESH_PATH_MAX_SIZE], dst[MESH_PATH_MAX_SIZE];
        uint8_t hello[MESH_RELAY_HELLO_SIZE], chal[MESH_UDP_CAP];
        uint8_t bind_pkt[MESH_RELAY_BIND_SIZE], peers_pkt[MESH_UDP_CAP];
        mesh_relay_peers peers_out;
        uint32_t plen = 0, out_len = 0, dst_len = 0;
        uint64_t now = 5000;

        mesh_relay_init(&relay, rboot, 256, 1, now);
        mesh_relay_slots_init(slots, 8);

        /* Same IP binds target_id on port 50001 and 50002 (allowed: NAT port roam),
           but 3rd bind for target_id from same IP is rejected even with per_ip=16! */
        CHECK(mesh_path_encode(path, &plen, rsock, 1, 4, ip_r, 3478, ip_squat,
                               50001, NULL, 0) == MESH_OK);
        relay_client_bind(&relay, slots, 8, 16, path, plen, target_id, zero_id,
                          &peers_out, now);
        CHECK(mesh_path_encode(path, &plen, rsock, 1, 4, ip_r, 3478, ip_squat,
                               50002, NULL, 0) == MESH_OK);
        relay_client_bind(&relay, slots, 8, 16, path, plen, target_id, zero_id,
                          &peers_out, now);

        CHECK(mesh_path_encode(path, &plen, rsock, 1, 4, ip_r, 3478, ip_squat,
                               50003, NULL, 0) == MESH_OK);
        {
            uint8_t nonce[16] = {3};
            mesh_relay_hello_encode(hello, target_id, nonce);
            CHECK(mesh_relay_receive(&relay, slots, 8, 16, hello, sizeof hello,
                                     path, plen, chal, &out_len, dst, &dst_len,
                                     now) == MESH_OK);
            CHECK(mesh_relay_bind_encode(bind_pkt, chal, out_len, target_id,
                                         nonce, zero_id) == MESH_OK);
            CHECK(mesh_relay_receive(&relay, slots, 8, 16, bind_pkt,
                                     sizeof bind_pkt, path, plen, peers_pkt,
                                     &out_len, dst, &dst_len,
                                     now) == MESH_REJECT);
        }
        /* Different node_id from same IP IS still allowed under per_ip=16. */
        relay_client_bind(&relay, slots, 8, 16, path, plen, other_id, zero_id,
                          &peers_out, now);

        /* Fill 5 distinct-IP slots for target_id (slots 0,1 already hold target_id;
           add 3 more IPs -> 5 total > MESH_RELAY_MAX_CANDIDATES=4), and verify
           varying query nonces surfaces the 5th candidate (port 60005). */
        for (uint16_t k = 0; k < 3; k++) {
            uint8_t ip_k[16] = {203, 0, 113, (uint8_t)(20 + k)};
            CHECK(mesh_path_encode(path, &plen, rsock, 1, 4, ip_r, 3478, ip_k,
                                   (uint16_t)(60003u + k), NULL, 0) == MESH_OK);
            relay_client_bind(&relay, slots, 8, 16, path, plen, target_id,
                              zero_id, &peers_out, now);
        }

        {
            uint8_t ip_q[16] = {192, 0, 2, 77};
            int saw_fifth = 0;
            CHECK(mesh_path_encode(path, &plen, rsock, 1, 4, ip_r, 3478, ip_q,
                                   44000, NULL, 0) == MESH_OK);
            for (uint32_t off = 0; off < 8; off++) {
                uint8_t nonce[16] = {0};
                mesh_put_u32(nonce, off);
                mesh_relay_hello_encode(hello, querier_id, nonce);
                CHECK(mesh_relay_receive(&relay, slots, 8, 16, hello,
                                         sizeof hello, path, plen, chal,
                                         &out_len, dst, &dst_len,
                                         now) == MESH_OK);
                CHECK(mesh_relay_bind_encode(bind_pkt, chal, out_len,
                                             querier_id, nonce,
                                             target_id) == MESH_OK);
                CHECK(mesh_relay_receive(&relay, slots, 8, 16, bind_pkt,
                                         sizeof bind_pkt, path, plen,
                                         peers_pkt, &out_len, dst, &dst_len,
                                         now) == MESH_OK);
                CHECK(mesh_relay_peers_decode(peers_pkt, out_len, nonce,
                                              &peers_out) == MESH_OK);
                CHECK(peers_out.count == 4);
                for (uint8_t c = 0; c < peers_out.count; c++) {
                    if (peers_out.candidates[c].port == 60005u) {
                        saw_fifth = 1;
                    }
                }
            }
            CHECK(saw_fifth == 1);
        }
    }
}

static void fill_pattern(uint8_t *buf, size_t n, uint8_t base)
{
    for (size_t i = 0; i < n; i++) {
        buf[i] = (uint8_t)(base + (uint8_t)i);
    }
}

static void test_enroll_and_relay_limits(void)
{
    /* 1. Deterministic subkey derivation from root .crypto_seed */
    {
        uint8_t root1[32];
        uint8_t root2[32];
        uint8_t sub1a[32];
        uint8_t sub1b[32];
        uint8_t sub2[32];
        uint8_t pk[MESH_PK_SIZE];

        fill_pattern(root1, sizeof root1, 0x31);
        fill_pattern(root2, sizeof root2, 0x32);
        mesh_seed_derive(sub1a, root1);
        mesh_seed_derive(sub1b, root1);
        mesh_seed_derive(sub2, root2);
        CHECK(memcmp(sub1a, sub1b, 32) == 0);
        CHECK(memcmp(sub1a, root1, 32) != 0);
        CHECK(memcmp(sub1a, sub2, 32) != 0);
        CHECK(mesh_crypto_sign_public_key(pk, sub1a) == MESH_OK);
    }

    /* 2. Open-relay FORWARD per-circuit and global rate/byte token buckets */
    {
        mesh_relay relay;
        mesh_relay_slot slots[4];
        mesh_relay_peers pa, pb;
        uint8_t boot[32];
        uint8_t rsock[16];
        uint8_t ip_r[16] = {198, 51, 100, 1};
        uint8_t ip_a[16] = {203, 0, 113, 10};
        uint8_t ip_b[16] = {203, 0, 113, 20};
        uint8_t path_a[MESH_PATH_MAX_SIZE];
        uint8_t path_b[MESH_PATH_MAX_SIZE];
        uint32_t plen_a = 0, plen_b = 0;
        uint8_t id_a[48], id_b[48];
        uint8_t probe[MESH_ENROLL_HELLO_SIZE];
        uint8_t nonce[16];
        uint8_t fwd[MESH_UDP_CAP];
        uint8_t out[MESH_UDP_CAP];
        uint8_t dst[MESH_PATH_MAX_SIZE];
        uint32_t fwd_len = 0, out_len = 0, dst_len = 0;
        uint64_t now = 10000;

        fill_pattern(boot, sizeof boot, 0x91);
        fill_pattern(rsock, sizeof rsock, 0x92);
        fill_pattern(id_a, sizeof id_a, 0xa1);
        fill_pattern(id_b, sizeof id_b, 0xb2);
        fill_pattern(nonce, sizeof nonce, 0x77);

        mesh_relay_init(&relay, boot, 64, 1, now);
        /* Cap each circuit to burst=2 packets (10 pps = 10 milli-pkts/ms) and burst=500 bytes (200 B/ms) */
        mesh_relay_set_limits(&relay, 2 * MESH_RELAY_PKT_COST, 10, 500, 200,
                              10 * MESH_RELAY_PKT_COST, 5000, 4000, 1000, now);
        mesh_relay_slots_init(slots, 4);

        CHECK(mesh_path_encode(path_a, &plen_a, rsock, 1, 4, ip_r, 3478, ip_a,
                               50001, NULL, 0) == MESH_OK);
        CHECK(mesh_path_encode(path_b, &plen_b, rsock, 1, 4, ip_r, 3478, ip_b,
                               50002, NULL, 0) == MESH_OK);
        relay_client_bind(&relay, slots, 4, 4, path_b, plen_b, id_b, id_a, &pb,
                          now);
        relay_client_bind(&relay, slots, 4, 4, path_a, plen_a, id_a, id_b, &pa,
                          now);

        /* Wrap an MRP PROBE (176 B -> 200 B FORWARD frame) */
        mesh_enroll_probe_encode(probe, nonce, id_a, id_b);
        CHECK(mesh_relay_forward_wrap(fwd, sizeof fwd, &fwd_len,
                                      pb.self_circuit, probe,
                                      sizeof probe) == MESH_OK);
        CHECK(fwd_len == 200);

        /* Packet 1 (200 B) and Packet 2 (200 B -> 400 B spent <= 500 B, 2 pkts spent) pass */
        CHECK(mesh_relay_receive(&relay, slots, 4, 4, fwd, fwd_len, path_a,
                                 plen_a, out, &out_len, dst, &dst_len,
                                 now) == MESH_OK);
        CHECK(mesh_relay_receive(&relay, slots, 4, 4, fwd, fwd_len, path_a,
                                 plen_a, out, &out_len, dst, &dst_len,
                                 now) == MESH_OK);
        /* Packet 3 at same millisecond exceeds both 2-pkt and 500-B burst -> REJECT */
        CHECK(mesh_relay_receive(&relay, slots, 4, 4, fwd, fwd_len, path_a,
                                 plen_a, out, &out_len, dst, &dst_len,
                                 now) == MESH_REJECT);
        /* Re-binding keepalive on an existing slot must NOT reset its spent traffic quota! */
        relay_client_bind(&relay, slots, 4, 4, path_a, plen_a, id_a, id_b, &pa,
                          now);
        CHECK(mesh_relay_receive(&relay, slots, 4, 4, fwd, fwd_len, path_a,
                                 plen_a, out, &out_len, dst, &dst_len,
                                 now) == MESH_REJECT);
        /* At +50 ms, 10 pps only refilled 500 milli-pkts (< 1000 needed for 1 packet) -> REJECT */
        CHECK(mesh_relay_receive(&relay, slots, 4, 4, fwd, fwd_len, path_a,
                                 plen_a, out, &out_len, dst, &dst_len,
                                 now + 50) == MESH_REJECT);
        /* At +100 ms, 10 pps refilled 1000 milli-pkts (= 1 packet) -> PASS */
        CHECK(mesh_relay_receive(&relay, slots, 4, 4, fwd, fwd_len, path_a,
                                 plen_a, out, &out_len, dst, &dst_len,
                                 now + 100) == MESH_OK);
    }

    /* 3. Decentralized 2-part ML-DSA-65 public-key exchange ("MRP\0") + R2 negative control */
    {
        uint8_t seed_a[32], seed_b[32], seed_evil[32];
        uint8_t pk_a[MESH_PK_SIZE], pk_b[MESH_PK_SIZE], pk_evil[MESH_PK_SIZE];
        uint8_t id_a[48], id_b[48];
        uint8_t boot_b[32];
        uint8_t invite_secret[32], wrong_secret[32];
        mesh_cookie_keys cookies_b;
        uint8_t sock[16];
        uint8_t ip_a[16] = {127, 0, 0, 1};
        uint8_t ip_b[16] = {127, 0, 0, 1};
        uint8_t path_ba[MESH_PATH_MAX_SIZE];
        uint8_t path_other[MESH_PATH_MAX_SIZE];
        uint32_t plen_ba = 0, plen_other = 0;
        uint8_t nonce[16];
        uint8_t probe[MESH_ENROLL_HELLO_SIZE];
        uint8_t cookie[MESH_ENROLL_HELLO_SIZE];
        uint8_t push0[MESH_ENROLL_PUSH_SIZE], push1[MESH_ENROLL_PUSH_SIZE];
        uint8_t rep0[MESH_ENROLL_REPLY_SIZE], rep1[MESH_ENROLL_REPLY_SIZE];
        uint8_t rx_pk_a[MESH_PK_SIZE], rx_pk_b[MESH_PK_SIZE];
        uint8_t part = 0, has_inv = 0;
        uint8_t rx_nonce[16], rx_sender[48], rx_inv_tag[48];
        uint64_t now = 50000;

        fill_pattern(seed_a, sizeof seed_a, 0x11);
        fill_pattern(seed_b, sizeof seed_b, 0x22);
        fill_pattern(seed_evil, sizeof seed_evil, 0x33);
        fill_pattern(boot_b, sizeof boot_b, 0x44);
        fill_pattern(invite_secret, sizeof invite_secret, 0x55);
        fill_pattern(wrong_secret, sizeof wrong_secret, 0x66);
        fill_pattern(sock, sizeof sock, 0x77);
        fill_pattern(nonce, sizeof nonce, 0x88);

        CHECK(mesh_crypto_sign_public_key(pk_a, seed_a) == MESH_OK);
        CHECK(mesh_crypto_sign_public_key(pk_b, seed_b) == MESH_OK);
        CHECK(mesh_crypto_sign_public_key(pk_evil, seed_evil) == MESH_OK);
        mesh_identity(id_a, pk_a);
        mesh_identity(id_b, pk_b);

        mesh_cookie_keys_init(&cookies_b);
        CHECK(mesh_cookie_keys_refresh(&cookies_b, now) == MESH_OK);
        CHECK(mesh_path_encode(path_ba, &plen_ba, sock, 1, 4, ip_b, 47002, ip_a,
                               47001, NULL, 0) == MESH_OK);
        CHECK(mesh_path_encode(path_other, &plen_other, sock, 1, 4, ip_b, 47002,
                               ip_a, 47999, NULL, 0) == MESH_OK);

        mesh_enroll_probe_encode(probe, nonce, id_a, id_b);
        CHECK(mesh_enroll_cookie_issue(&cookies_b, cookie, probe, sizeof probe,
                                       id_b, boot_b, path_ba, plen_ba,
                                       now) == MESH_OK);
        /* Wrong target_id in probe is refused */
        CHECK(mesh_enroll_cookie_issue(&cookies_b, cookie, probe, sizeof probe,
                                       id_a, boot_b, path_ba, plen_ba,
                                       now) == MESH_REJECT);

        CHECK(mesh_enroll_push_encode(push0, 0, cookie, sizeof cookie, id_a,
                                      id_b, nonce, pk_a, 1,
                                      invite_secret) == MESH_OK);
        CHECK(mesh_enroll_push_encode(push1, 1, cookie, sizeof cookie, id_a,
                                      id_b, nonce, pk_a, 1,
                                      invite_secret) == MESH_OK);

        /* PUSH from a different route fails stateless cookie check */
        CHECK(mesh_enroll_push_verify(
                  &cookies_b, push0, sizeof push0, id_b, boot_b, path_other,
                  plen_other, now, &part, &has_inv, rx_nonce, rx_sender,
                  rx_inv_tag, rx_pk_a) == MESH_REJECT);

        /* Valid route verifies both halves + invite HMAC + self-certifying SHA-384 NodeId */
        CHECK(mesh_enroll_push_verify(&cookies_b, push0, sizeof push0, id_b,
                                      boot_b, path_ba, plen_ba, now, &part,
                                      &has_inv, rx_nonce, rx_sender,
                                      rx_inv_tag, rx_pk_a) == MESH_OK);
        CHECK(part == 0 && has_inv == 1);
        CHECK(mesh_enroll_invite_check(invite_secret, rx_nonce, rx_sender, id_b,
                                       rx_inv_tag) == MESH_OK);
        CHECK(mesh_enroll_invite_check(wrong_secret, rx_nonce, rx_sender, id_b,
                                       rx_inv_tag) == MESH_REJECT);

        CHECK(mesh_enroll_push_verify(
                  &cookies_b, push1, sizeof push1, id_b, boot_b, path_ba,
                  plen_ba, now, &part, &has_inv, rx_nonce, rx_sender,
                  rx_inv_tag, rx_pk_a + MESH_ENROLL_PART_SIZE) == MESH_OK);
        CHECK(part == 1);
        CHECK(mesh_enroll_key_check(rx_pk_a, rx_sender, id_b) == MESH_OK);
        CHECK(memcmp(rx_pk_a, pk_a, MESH_PK_SIZE) == 0);
        /* R2 negative control: substituting pk_evil for id_a is rejected! */
        CHECK(mesh_enroll_key_check(pk_evil, rx_sender, id_b) == MESH_REJECT);
        /* Self-peering is rejected */
        CHECK(mesh_enroll_key_check(pk_b, id_b, id_b) == MESH_REJECT);

        /* Responder replies with 2 halves of pk_b */
        CHECK(mesh_enroll_reply_encode(rep0, 0, rx_nonce, id_b, rx_sender,
                                       pk_b) == MESH_OK);
        CHECK(mesh_enroll_reply_encode(rep1, 1, rx_nonce, id_b, rx_sender,
                                       pk_b) == MESH_OK);
        CHECK(mesh_enroll_reply_decode(rep0, sizeof rep0, nonce, id_b, id_a,
                                       &part, rx_pk_b) == MESH_OK);
        CHECK(part == 0);
        CHECK(mesh_enroll_reply_decode(
                  rep1, sizeof rep1, nonce, id_b, id_a, &part,
                  rx_pk_b + MESH_ENROLL_PART_SIZE) == MESH_OK);
        CHECK(part == 1);
        CHECK(mesh_enroll_key_check(rx_pk_b, id_b, id_a) == MESH_OK);
        CHECK(memcmp(rx_pk_b, pk_b, MESH_PK_SIZE) == 0);
    }
}

static void test_stream(void)
{
    uint8_t buf[MESH_CHUNK + 8];
    mesh_stream_header h, out_h;
    uint8_t id_a[MESH_ID_SIZE], id_b[MESH_ID_SIZE];

    memset(buf, 0, sizeof buf);
    memset(id_a, 0x11, sizeof id_a);
    memset(id_b, 0x22, sizeof id_b);

    /* 1. All 7 canonical flag states round-trip bijectively. */
    /* RST */
    h = (mesh_stream_header){MESH_STREAM_FLAG_RST, 0, 5, 0, 0, 0, 0, 0};
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_has_magic(buf, MESH_STREAM_HEADER_SIZE) == 1);
    CHECK(mesh_stream_has_magic(buf, MESH_STREAM_HEADER_SIZE - 1) == 0);
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_OK);
    CHECK(out_h.flags == h.flags && out_h.stream_id == 5 && out_h.payload_len == 0);

    /* SYN */
    h = (mesh_stream_header){MESH_STREAM_FLAG_SYN, 1, 7, 0, 0, 0, 64, 0};
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_OK);
    CHECK(out_h.port == 1 && out_h.rwnd_segs == 64);

    /* SYN_ACK | ACK */
    h = (mesh_stream_header){
        MESH_STREAM_FLAG_SYN_ACK | MESH_STREAM_FLAG_ACK, 2, 7, 0, 1, 0, 64, 0};
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_OK);
    CHECK(out_h.port == 2 && out_h.ack_next == 1);

    /* ACK & WIN_PROBE */
    h = (mesh_stream_header){MESH_STREAM_FLAG_ACK, 0, 7, 10, 9, UINT64_C(0x55aa), 32, 0};
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_OK);
    CHECK(out_h.seq == 10 && out_h.ack_next == 9 && out_h.sack_bits == UINT64_C(0x55aa));

    h.flags = MESH_STREAM_FLAG_ACK | MESH_STREAM_FLAG_WIN_PROBE;
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_OK);
    CHECK(out_h.flags == (MESH_STREAM_FLAG_ACK | MESH_STREAM_FLAG_WIN_PROBE));

    /* DATA | ACK (max single-chunk payload 988 B => 1,024 B wire chunk) */
    h = (mesh_stream_header){
        MESH_STREAM_FLAG_DATA | MESH_STREAM_FLAG_ACK, 0, 9,
        MESH_STREAM_MAX_SEGS - 1u, MESH_STREAM_MAX_SEGS, UINT64_MAX,
        MESH_STREAM_MAX_WINDOW, MESH_STREAM_MAX_PAYLOAD};
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_header_decode(buf, MESH_CHUNK, &out_h) == MESH_OK);
    CHECK(out_h.payload_len == MESH_STREAM_MAX_PAYLOAD &&
          out_h.seq == MESH_STREAM_MAX_SEGS - 1u);

    /* FIN | ACK */
    h = (mesh_stream_header){
        MESH_STREAM_FLAG_FIN | MESH_STREAM_FLAG_ACK, 0, 9,
        MESH_STREAM_MAX_SEGS - 1u, 1, 0, 16, 0};
    CHECK(mesh_stream_header_encode(buf, &h) == MESH_OK);
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_OK);

    /* 2. Rejections: reserved byte, bad flags, stream_id==0, seq>=2^30, oversize chunk. */
    buf[5] = 1;
    CHECK(mesh_stream_header_decode(buf, MESH_STREAM_HEADER_SIZE, &out_h) == MESH_REJECT);
    buf[5] = 0;
    CHECK(mesh_stream_header_decode(buf, MESH_CHUNK + 1u, &out_h) == MESH_REJECT);

    /* Exhaustively check that out of all 256 flag values, ONLY the 7 canonical values
       can ever pass `mesh_stream_header_check`. */
    {
        uint32_t accepted_flags = 0;
        for (uint32_t f = 0; f < 256u; f++) {
            mesh_stream_header probe = {
                (uint8_t)f,
                (f == MESH_STREAM_FLAG_SYN ||
                 f == (MESH_STREAM_FLAG_SYN_ACK | MESH_STREAM_FLAG_ACK))
                    ? (uint16_t)1
                    : (uint16_t)0,
                1u,
                (f == (MESH_STREAM_FLAG_DATA | MESH_STREAM_FLAG_ACK) ||
                 f == (MESH_STREAM_FLAG_FIN | MESH_STREAM_FLAG_ACK))
                    ? 1u
                    : 0u,
                (f == (MESH_STREAM_FLAG_SYN_ACK | MESH_STREAM_FLAG_ACK)) ? 1u : 0u,
                0u,
                0u,
                (f == (MESH_STREAM_FLAG_DATA | MESH_STREAM_FLAG_ACK)) ? 1u : 0u};
            if (mesh_stream_header_check(&probe)) {
                accepted_flags++;
            }
        }
        CHECK(accepted_flags == 7u);
    }

    h = (mesh_stream_header){
        MESH_STREAM_FLAG_DATA | MESH_STREAM_FLAG_ACK, 0, 9,
        MESH_STREAM_MAX_SEGS, 1, 0, 16, 1};
    CHECK(mesh_stream_header_check(&h) == 0);
    h.seq = 1;
    h.stream_id = 0;
    CHECK(mesh_stream_header_check(&h) == 0);

    /* 3. Role-parity stream ID ownership (`id_a < id_b`: A owns odd, B owns even). */
    CHECK(mesh_stream_id_remote_ok(id_a, id_b, 2) == 1);
    CHECK(mesh_stream_id_remote_ok(id_a, id_b, 1) == 0);
    CHECK(mesh_stream_id_remote_ok(id_b, id_a, 1) == 1);
    CHECK(mesh_stream_id_remote_ok(id_b, id_a, 2) == 0);
    CHECK(mesh_stream_id_remote_ok(id_a, id_a, 1) == 0);
    CHECK(mesh_stream_id_remote_ok(id_a, id_b, 0) == 0);

    /* 4. Overflow-free receive window & 64-bit SACK bit translation. */
    CHECK(mesh_stream_rx_in_window(1, 1) == 1);
    CHECK(mesh_stream_rx_in_window(1, 64) == 1);
    CHECK(mesh_stream_rx_in_window(1, 65) == 0);
    CHECK(mesh_stream_rx_in_window(0, 1) == 0);
    CHECK(mesh_stream_rx_in_window(10, 9) == 0);
    CHECK(mesh_stream_rx_in_window(MESH_STREAM_MAX_SEGS, MESH_STREAM_MAX_SEGS) == 0);

    CHECK(mesh_stream_sack_seq(10, 0, 20) == 11);
    CHECK(mesh_stream_sack_seq(10, 8, 20) == 19);
    CHECK(mesh_stream_sack_seq(10, 9, 20) == 0);
    CHECK(mesh_stream_sack_seq(10, 64, 200) == 0);
    CHECK(mesh_stream_sack_seq(UINT32_MAX, 0, UINT32_MAX) == 0);
}

int main(void)
{
    test_derive();
    test_record();
    test_flights();
    test_handshake();
    test_session();
    test_admission();
    test_wire();
    test_retransmit();
    test_link();
    test_hub();
    test_path_validation();
    test_relay();
    test_link_controls();
    test_security_hardening();
    test_enroll_and_relay_limits();
    test_stream();
    printf("%u checks passed\n", checks);
    return 0;
}
