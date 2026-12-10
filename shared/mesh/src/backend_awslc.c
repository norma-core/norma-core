/* The primitives of mesh/crypto.h on AWS-LC. This file is outside the proofs:
   it is the trusted glue between the proved code and the library. */
#include <limits.h>

#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <openssl/mem.h>
#include <openssl/nid.h>
#include <openssl/rand.h>
#include <openssl/sha.h>

#include "mesh/crypto.h"

/* Never hand a null pointer to the library, even with a zero length. */
static const uint8_t mesh_empty[1] = {0};

void mesh_crypto_sha384(uint8_t *out, const uint8_t *data, uint32_t len)
{
    SHA384(len ? data : mesh_empty, len, out);
}

void mesh_crypto_sha384_2(uint8_t *out, const uint8_t *a, uint32_t a_len,
                          const uint8_t *b, uint32_t b_len)
{
    SHA512_CTX ctx;
    if (SHA384_Init(&ctx) != 1 ||
        SHA384_Update(&ctx, a_len ? a : mesh_empty, a_len) != 1 ||
        SHA384_Update(&ctx, b_len ? b : mesh_empty, b_len) != 1 ||
        SHA384_Final(out, &ctx) != 1) {
        /* An output that is not a digest must not look like one. */
        OPENSSL_cleanse(out, 48);
    }
    OPENSSL_cleanse(&ctx, sizeof ctx);
}

void mesh_crypto_hmac_sha384(uint8_t *out, const uint8_t *key, uint32_t key_len,
                             const uint8_t *data, uint32_t len)
{
    unsigned int n = 0;
    if (key_len > INT_MAX) {
        OPENSSL_cleanse(out, 48);
        return;
    }
    if (HMAC(EVP_sha384(), key_len ? key : mesh_empty, key_len,
             len ? data : mesh_empty, len, out, &n) == NULL || n != 48) {
        /* An output that is not a MAC must not look like one. */
        OPENSSL_cleanse(out, 48);
    }
}

mesh_status mesh_crypto_aead_seal(uint8_t *out, const uint8_t *key,
                                  const uint8_t *nonce, const uint8_t *aad,
                                  uint32_t aad_len, const uint8_t *pt,
                                  uint32_t len)
{
    mesh_status status = MESH_REJECT;
    int n = 0;
    EVP_CIPHER_CTX *ctx;

    if (aad_len > INT_MAX || len > INT_MAX) {
        return MESH_REJECT;
    }
    ctx = EVP_CIPHER_CTX_new();
    if (ctx != NULL &&
        EVP_EncryptInit_ex(ctx, EVP_chacha20_poly1305(), NULL, key, nonce) == 1 &&
        EVP_EncryptUpdate(ctx, NULL, &n, aad_len ? aad : mesh_empty,
                          (int)aad_len) == 1 &&
        (len == 0 || EVP_EncryptUpdate(ctx, out, &n, pt, (int)len) == 1) &&
        EVP_EncryptFinal_ex(ctx, out + len, &n) == 1 &&
        EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_AEAD_GET_TAG, 16, out + len) == 1) {
        status = MESH_OK;
    }
    EVP_CIPHER_CTX_free(ctx);
    if (status != MESH_OK) {
        OPENSSL_cleanse(out, (size_t)len + 16);
    }
    return status;
}

mesh_status mesh_crypto_aead_open(uint8_t *out, const uint8_t *key,
                                  const uint8_t *nonce, const uint8_t *aad,
                                  uint32_t aad_len, const uint8_t *ct,
                                  uint32_t len)
{
    mesh_status status = MESH_REJECT;
    int n = 0;
    uint8_t tag[16];
    uint8_t last[16];
    EVP_CIPHER_CTX *ctx;

    if (aad_len > INT_MAX || len > INT_MAX) {
        return MESH_REJECT;
    }
    for (int i = 0; i < 16; i++) {
        tag[i] = ct[len + (uint32_t)i];
    }
    ctx = EVP_CIPHER_CTX_new();
    if (ctx != NULL &&
        EVP_DecryptInit_ex(ctx, EVP_chacha20_poly1305(), NULL, key, nonce) == 1 &&
        EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_AEAD_SET_TAG, 16, tag) == 1 &&
        EVP_DecryptUpdate(ctx, NULL, &n, aad_len ? aad : mesh_empty,
                          (int)aad_len) == 1 &&
        (len == 0 || EVP_DecryptUpdate(ctx, out, &n, ct, (int)len) == 1) &&
        EVP_DecryptFinal_ex(ctx, last, &n) == 1) {
        status = MESH_OK;
    }
    EVP_CIPHER_CTX_free(ctx);
    if (status != MESH_OK && len != 0) {
        OPENSSL_cleanse(out, len);
    }
    return status;
}

void mesh_crypto_wipe(uint8_t *p, uint32_t n)
{
    if (n != 0) {
        OPENSSL_cleanse(p, n);
    }
}

int mesh_crypto_equal(const uint8_t *a, const uint8_t *b, uint32_t n)
{
    return n == 0 || CRYPTO_memcmp(a, b, n) == 0;
}

mesh_status mesh_crypto_random(uint8_t *out, uint32_t n)
{
    if (n == 0) {
        return MESH_OK;
    }
    return RAND_bytes(out, n) == 1 ? MESH_OK : MESH_REJECT;
}

mesh_status mesh_crypto_kem_keygen(uint8_t *ek, uint8_t *dk)
{
    mesh_status status = MESH_REJECT;
    size_t ek_len = MESH_KEM_PK_SIZE;
    size_t dk_len = MESH_KEM_SK_SIZE;
    EVP_PKEY *key = NULL;
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_id(EVP_PKEY_KEM, NULL);

    if (ctx != NULL && EVP_PKEY_CTX_kem_set_params(ctx, NID_MLKEM768) == 1 &&
        EVP_PKEY_keygen_init(ctx) == 1 && EVP_PKEY_keygen(ctx, &key) == 1 &&
        EVP_PKEY_get_raw_public_key(key, ek, &ek_len) == 1 &&
        ek_len == MESH_KEM_PK_SIZE &&
        EVP_PKEY_get_raw_private_key(key, dk, &dk_len) == 1 &&
        dk_len == MESH_KEM_SK_SIZE) {
        status = MESH_OK;
    }
    EVP_PKEY_free(key);
    EVP_PKEY_CTX_free(ctx);
    if (status != MESH_OK) {
        OPENSSL_cleanse(dk, MESH_KEM_SK_SIZE);
    }
    return status;
}

mesh_status mesh_crypto_kem_encaps(uint8_t *ct, uint8_t *ss, const uint8_t *ek)
{
    mesh_status status = MESH_REJECT;
    size_t ct_len = MESH_KEM_CT_SIZE;
    size_t ss_len = MESH_KEM_SS_SIZE;
    EVP_PKEY *key =
        EVP_PKEY_kem_new_raw_public_key(NID_MLKEM768, ek, MESH_KEM_PK_SIZE);
    EVP_PKEY_CTX *ctx = key != NULL ? EVP_PKEY_CTX_new(key, NULL) : NULL;

    if (ctx != NULL &&
        EVP_PKEY_encapsulate(ctx, ct, &ct_len, ss, &ss_len) == 1 &&
        ct_len == MESH_KEM_CT_SIZE && ss_len == MESH_KEM_SS_SIZE) {
        status = MESH_OK;
    }
    EVP_PKEY_CTX_free(ctx);
    EVP_PKEY_free(key);
    if (status != MESH_OK) {
        OPENSSL_cleanse(ss, MESH_KEM_SS_SIZE);
    }
    return status;
}

mesh_status mesh_crypto_kem_decaps(uint8_t *ss, const uint8_t *ct,
                                   const uint8_t *dk)
{
    mesh_status status = MESH_REJECT;
    size_t ss_len = MESH_KEM_SS_SIZE;
    EVP_PKEY *key =
        EVP_PKEY_kem_new_raw_secret_key(NID_MLKEM768, dk, MESH_KEM_SK_SIZE);
    EVP_PKEY_CTX *ctx = key != NULL ? EVP_PKEY_CTX_new(key, NULL) : NULL;

    if (ctx != NULL &&
        EVP_PKEY_decapsulate(ctx, ss, &ss_len, ct, MESH_KEM_CT_SIZE) == 1 &&
        ss_len == MESH_KEM_SS_SIZE) {
        status = MESH_OK;
    }
    EVP_PKEY_CTX_free(ctx);
    EVP_PKEY_free(key);
    if (status != MESH_OK) {
        OPENSSL_cleanse(ss, MESH_KEM_SS_SIZE);
    }
    return status;
}

/* The ML-DSA context string of every signature in this protocol. */
static const uint8_t mesh_sign_context[15] = {'m', 'e', 's', 'h', '-', 's', 'e', 's',
                                              's', 'i', 'o', 'n', '-', 'r', '1'};

mesh_status mesh_crypto_sign_public_key(uint8_t *pk, const uint8_t *seed)
{
    mesh_status status = MESH_REJECT;
    size_t len = MESH_SIGN_PK_SIZE;
    EVP_PKEY *key = EVP_PKEY_pqdsa_new_raw_private_key(NID_MLDSA65, seed,
                                                       MESH_SIGN_SEED_SIZE);

    if (key != NULL && EVP_PKEY_get_raw_public_key(key, pk, &len) == 1 &&
        len == MESH_SIGN_PK_SIZE) {
        status = MESH_OK;
    }
    EVP_PKEY_free(key);
    return status;
}

mesh_status mesh_crypto_sign(uint8_t *sig, const uint8_t *seed,
                             const uint8_t *msg, uint32_t len)
{
    mesh_status status = MESH_REJECT;
    size_t sig_len = MESH_SIG_SIZE;
    EVP_PKEY_CTX *pctx = NULL;
    EVP_MD_CTX *md = EVP_MD_CTX_new();
    EVP_PKEY *key = EVP_PKEY_pqdsa_new_raw_private_key(NID_MLDSA65, seed,
                                                       MESH_SIGN_SEED_SIZE);

    if (md != NULL && key != NULL &&
        EVP_DigestSignInit(md, &pctx, NULL, NULL, key) == 1 &&
        EVP_PKEY_CTX_set1_signature_context_string(
            pctx, mesh_sign_context, sizeof mesh_sign_context) == 1 &&
        EVP_DigestSign(md, sig, &sig_len, len ? msg : mesh_empty, len) == 1 &&
        sig_len == MESH_SIG_SIZE) {
        status = MESH_OK;
    }
    EVP_MD_CTX_free(md);
    EVP_PKEY_free(key);
    if (status != MESH_OK) {
        OPENSSL_cleanse(sig, MESH_SIG_SIZE);
    }
    return status;
}

mesh_status mesh_crypto_verify(const uint8_t *pk, const uint8_t *msg,
                               uint32_t len, const uint8_t *sig)
{
    mesh_status status = MESH_REJECT;
    EVP_PKEY_CTX *pctx = NULL;
    EVP_MD_CTX *md = EVP_MD_CTX_new();
    EVP_PKEY *key =
        EVP_PKEY_pqdsa_new_raw_public_key(NID_MLDSA65, pk, MESH_SIGN_PK_SIZE);

    if (md != NULL && key != NULL &&
        EVP_DigestVerifyInit(md, &pctx, NULL, NULL, key) == 1 &&
        EVP_PKEY_CTX_set1_signature_context_string(
            pctx, mesh_sign_context, sizeof mesh_sign_context) == 1 &&
        EVP_DigestVerify(md, sig, MESH_SIG_SIZE, len ? msg : mesh_empty, len) ==
            1) {
        status = MESH_OK;
    }
    EVP_MD_CTX_free(md);
    EVP_PKEY_free(key);
    return status;
}
