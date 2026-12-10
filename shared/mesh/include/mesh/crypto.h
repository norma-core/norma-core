/*
 * mesh: the cryptographic primitives the library calls.
 *
 * These five functions are the trust boundary. Their contracts are assumed,
 * not proved: the proofs of the code that calls them hold only if the linked
 * implementation writes no more than stated here. src/backend_libcrypto.c
 * implements them with the EVP interface shared by AWS-LC and OpenSSL.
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

#ifdef __cplusplus
}
#endif

#endif
