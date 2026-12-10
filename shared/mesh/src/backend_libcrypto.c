/* The primitives of mesh/crypto.h on the EVP interface that AWS-LC and
   OpenSSL share. This file is outside the proofs. */
#include <limits.h>

#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <openssl/sha.h>

#include "mesh/crypto.h"

/* The two libraries disagree on the type of an HMAC key length. */
#if defined(OPENSSL_IS_AWSLC) || defined(OPENSSL_IS_BORINGSSL)
#define MESH_HMAC_KEY_LEN size_t
#else
#define MESH_HMAC_KEY_LEN int
#endif

/* Never hand a null pointer to the library, even with a zero length. */
static const uint8_t mesh_empty[1] = {0};

void mesh_crypto_sha384(uint8_t *out, const uint8_t *data, uint32_t len)
{
    SHA384(len ? data : mesh_empty, len, out);
}

void mesh_crypto_hmac_sha384(uint8_t *out, const uint8_t *key, uint32_t key_len,
                             const uint8_t *data, uint32_t len)
{
    unsigned int n = 0;
    if (key_len > INT_MAX) {
        OPENSSL_cleanse(out, 48);
        return;
    }
    if (HMAC(EVP_sha384(), key_len ? key : mesh_empty, (MESH_HMAC_KEY_LEN)key_len,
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
