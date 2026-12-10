/*
 * mesh: the cryptographic primitives the library calls.
 *
 * These functions are the trust boundary. Their contracts are assumed,
 * not proved: the proofs of the code that calls them hold only if the linked
 * implementation writes no more than stated here. src/backend_awslc.c
 * implements them with AWS-LC, the library Station already links.
 */
#ifndef MESH_CRYPTO_H
#define MESH_CRYPTO_H

#include "mesh/mesh.h"

#ifdef __cplusplus
extern "C" {
#endif

/* SHA-384. */
/*@ requires \valid(out + (0 .. 47));
    requires \valid_read(data + (0 .. len - 1));
    requires \separated(out + (0 .. 47), data + (0 .. len - 1));
    assigns out[0 .. 47]; */
void mesh_crypto_sha384(uint8_t *out, const uint8_t *data, uint32_t len);

/* SHA-384 of a followed by b. */
/*@ requires \valid(out + (0 .. 47));
    requires \valid_read(a + (0 .. a_len - 1));
    requires \valid_read(b + (0 .. b_len - 1));
    requires \separated(out + (0 .. 47), a + (0 .. a_len - 1));
    requires \separated(out + (0 .. 47), b + (0 .. b_len - 1));
    assigns out[0 .. 47]; */
void mesh_crypto_sha384_2(uint8_t *out, const uint8_t *a, uint32_t a_len,
                          const uint8_t *b, uint32_t b_len);

/* HMAC-SHA-384 with the full 48-byte output. */
/*@ requires \valid(out + (0 .. 47));
    requires \valid_read(key + (0 .. key_len - 1));
    requires \valid_read(data + (0 .. len - 1));
    requires \separated(out + (0 .. 47), key + (0 .. key_len - 1));
    requires \separated(out + (0 .. 47), data + (0 .. len - 1));
    assigns out[0 .. 47]; */
void mesh_crypto_hmac_sha384(uint8_t *out, const uint8_t *key, uint32_t key_len,
                             const uint8_t *data, uint32_t len);

/* ChaCha20-Poly1305 (RFC 8439). Writes len ciphertext bytes then the 16-byte
   tag. A failure means the primitive could not run, not a property of the
   input. */
/*@ requires \valid(out + (0 .. len + 15));
    requires \valid_read(key + (0 .. 31));
    requires \valid_read(nonce + (0 .. 11));
    requires \valid_read(aad + (0 .. aad_len - 1));
    requires \valid_read(pt + (0 .. len - 1));
    requires \separated(out + (0 .. len + 15), key + (0 .. 31));
    requires \separated(out + (0 .. len + 15), nonce + (0 .. 11));
    requires \separated(out + (0 .. len + 15), aad + (0 .. aad_len - 1));
    requires \separated(out + (0 .. len + 15), pt + (0 .. len - 1));
    assigns out[0 .. len + 15];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_aead_seal(uint8_t *out, const uint8_t *key,
                                  const uint8_t *nonce, const uint8_t *aad,
                                  uint32_t aad_len, const uint8_t *pt,
                                  uint32_t len);

/* Verifies the tag over aad and the len ciphertext bytes, then writes len
   plaintext bytes. On rejection the output holds no plaintext. */
/*@ requires \valid(out + (0 .. len - 1));
    requires \valid_read(key + (0 .. 31));
    requires \valid_read(nonce + (0 .. 11));
    requires \valid_read(aad + (0 .. aad_len - 1));
    requires \valid_read(ct + (0 .. len + 15));
    requires \separated(out + (0 .. len - 1), key + (0 .. 31));
    requires \separated(out + (0 .. len - 1), nonce + (0 .. 11));
    requires \separated(out + (0 .. len - 1), aad + (0 .. aad_len - 1));
    requires \separated(out + (0 .. len - 1), ct + (0 .. len + 15));
    assigns out[0 .. len - 1];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_aead_open(uint8_t *out, const uint8_t *key,
                                  const uint8_t *nonce, const uint8_t *aad,
                                  uint32_t aad_len, const uint8_t *ct,
                                  uint32_t len);

/* Overwrites secret bytes in a way the compiler may not remove. */
/*@ requires \valid(p + (0 .. n - 1));
    assigns p[0 .. n - 1]; */
void mesh_crypto_wipe(uint8_t *p, uint32_t n);

/* Constant-time comparison of n bytes; 1 if equal, else 0. */
/*@ requires \valid_read(a + (0 .. n - 1));
    requires \valid_read(b + (0 .. n - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
int mesh_crypto_equal(const uint8_t *a, const uint8_t *b, uint32_t n);

/* Cryptographically secure random bytes. */
/*@ requires \valid(out + (0 .. n - 1));
    assigns out[0 .. n - 1];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_random(uint8_t *out, uint32_t n);

/* ML-KEM-768. Encapsulation rejects an invalid encapsulation key. A failed
   decapsulation is an error of the primitive; a damaged ciphertext of the
   right length still yields a secret, which authenticates nothing. */
#define MESH_KEM_SK_SIZE 2400u
#define MESH_KEM_SS_SIZE 32u

/*@ requires \valid(ek + (0 .. 1183));
    requires \valid(dk + (0 .. 2399));
    requires \separated(ek + (0 .. 1183), dk + (0 .. 2399));
    assigns ek[0 .. 1183], dk[0 .. 2399];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_kem_keygen(uint8_t *ek, uint8_t *dk);

/*@ requires \valid(ct + (0 .. 1087));
    requires \valid(ss + (0 .. 31));
    requires \valid_read(ek + (0 .. 1183));
    requires \separated(ct + (0 .. 1087), ss + (0 .. 31), ek + (0 .. 1183));
    assigns ct[0 .. 1087], ss[0 .. 31];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_kem_encaps(uint8_t *ct, uint8_t *ss, const uint8_t *ek);

/*@ requires \valid(ss + (0 .. 31));
    requires \valid_read(ct + (0 .. 1087));
    requires \valid_read(dk + (0 .. 2399));
    requires \separated(ss + (0 .. 31), ct + (0 .. 1087));
    requires \separated(ss + (0 .. 31), dk + (0 .. 2399));
    assigns ss[0 .. 31];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_kem_decaps(uint8_t *ss, const uint8_t *ct,
                                   const uint8_t *dk);

/* ML-DSA-65 with the context string "mesh-session-r1". The signing key is
   the 32-byte seed; the library keeps its own copy of it. */
#define MESH_SIGN_SEED_SIZE 32u
#define MESH_SIGN_PK_SIZE 1952u

/*@ requires \valid(pk + (0 .. 1951));
    requires \valid_read(seed + (0 .. 31));
    requires \separated(pk + (0 .. 1951), seed + (0 .. 31));
    assigns pk[0 .. 1951];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_sign_public_key(uint8_t *pk, const uint8_t *seed);

/*@ requires \valid(sig + (0 .. 3308));
    requires \valid_read(seed + (0 .. 31));
    requires \valid_read(msg + (0 .. len - 1));
    requires \separated(sig + (0 .. 3308), seed + (0 .. 31));
    requires \separated(sig + (0 .. 3308), msg + (0 .. len - 1));
    assigns sig[0 .. 3308];
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_sign(uint8_t *sig, const uint8_t *seed,
                             const uint8_t *msg, uint32_t len);

/*@ requires \valid_read(pk + (0 .. 1951));
    requires \valid_read(msg + (0 .. len - 1));
    requires \valid_read(sig + (0 .. 3308));
    assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT; */
mesh_status mesh_crypto_verify(const uint8_t *pk, const uint8_t *msg,
                               uint32_t len, const uint8_t *sig);

#ifdef __cplusplus
}
#endif

#endif
