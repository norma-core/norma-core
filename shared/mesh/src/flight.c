#include "mesh/mesh.h"

static const uint8_t MESH_L_SUITE[7] = {0x73, 0x75, 0x69, 0x74, 0x65, 0x2d, 0x31};
static const uint8_t MESH_L_M1[2] = {0x6d, 0x31};
static const uint8_t MESH_L_M2[2] = {0x6d, 0x32};
static const uint8_t MESH_L_M3[2] = {0x6d, 0x33};
static const uint8_t MESH_L_M4[2] = {0x6d, 0x34};
static const uint8_t MESH_L_INITIATION[10] = {0x69, 0x6e, 0x69, 0x74, 0x69, 0x61, 0x74, 0x69, 0x6f, 0x6e};
static const uint8_t MESH_L_RESPONDER[9] = {0x72, 0x65, 0x73, 0x70, 0x6f, 0x6e, 0x64, 0x65, 0x72};
static const uint8_t MESH_L_INITIATOR[9] = {0x69, 0x6e, 0x69, 0x74, 0x69, 0x61, 0x74, 0x6f, 0x72};
static const uint8_t MESH_L_ACCEPTED[8] = {0x61, 0x63, 0x63, 0x65, 0x70, 0x74, 0x65, 0x64};

/* One tuple field: its four-byte length, then its bytes. */
/*@ requires off <= 16384 && n <= 16384;
    requires \valid(out + (off .. off + 4 + n - 1));
    requires \valid_read(src + (0 .. n - 1));
    requires \separated(out + (off .. off + 4 + n - 1), src + (0 .. n - 1));
    assigns out[off .. off + 4 + n - 1];
    ensures mesh_be32(out + off) == n;
    ensures \forall integer i; 0 <= i < n ==> out[off + 4 + i] == src[i]; */
static void mesh_put_field(uint8_t *out, uint32_t off, const uint8_t *src,
                           uint32_t n)
{
    mesh_put_u32(out + off, n);
    mesh_copy(out + off + 4, src, n);
}

/*@ requires off <= 16384 && n <= 16384;
    requires \valid_read(d + (off .. off + n - 1));
    requires \valid_read(want + (0 .. n - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (\forall integer i; 0 <= i < n ==> d[off + i] == want[i]); */
static int mesh_field_is(const uint8_t *d, uint32_t off, const uint8_t *want,
                         uint32_t n)
{
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==> d[off + j] == want[j];
        loop assigns i;
        loop variant n - i; */
    for (uint32_t i = 0; i < n; i++) {
        if (d[off + i] != want[i]) {
            return 0;
        }
    }
    return 1;
}

/*@ requires \valid_read(h + (0 .. 1423));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==> mesh_header_frame(h); */
static int mesh_header_frame_ok(const uint8_t *h)
{
    return h[0] == 0 && h[1] == 8 && mesh_get_u32(h + 2) == 15 &&
           h[6] == 0x6d && h[7] == 0x65 && h[8] == 0x73 && h[9] == 0x68 &&
           h[10] == 0x2d && h[11] == 0x73 && h[12] == 0x65 && h[13] == 0x73 &&
           h[14] == 0x73 && h[15] == 0x69 && h[16] == 0x6f && h[17] == 0x6e &&
           h[18] == 0x2d && h[19] == 0x72 && h[20] == 0x31 &&
           mesh_get_u32(h + 21) == 7 &&
           h[25] == 0x73 && h[26] == 0x75 && h[27] == 0x69 && h[28] == 0x74 &&
           h[29] == 0x65 && h[30] == 0x2d && h[31] == 0x31 &&
           mesh_get_u32(h + 32) == 48 && mesh_get_u32(h + 84) == 48 &&
           mesh_get_u32(h + 136) == 48 && mesh_get_u32(h + 188) == 8 &&
           mesh_get_u32(h + 200) == 32 && mesh_get_u32(h + 236) == 1184;
}

/* The first header field: the length and bytes of "mesh-session-r1". */
/*@ requires \valid(out + (2 .. 20));
    assigns out[2 .. 20];
    ensures mesh_be32(out + 2) == 15;
    ensures out[6] == 0x6d && out[7] == 0x65 && out[8] == 0x73 && out[9] == 0x68 && out[10] == 0x2d && out[11] == 0x73 && out[12] == 0x65 && out[13] == 0x73 && out[14] == 0x73 && out[15] == 0x69 && out[16] == 0x6f && out[17] == 0x6e && out[18] == 0x2d && out[19] == 0x72 && out[20] == 0x31; */
static void mesh_put_session_label(uint8_t *out)
{
    mesh_put_u32(out + 2, 15);
    out[6] = 0x6d;
    out[7] = 0x65;
    out[8] = 0x73;
    out[9] = 0x68;
    out[10] = 0x2d;
    out[11] = 0x73;
    out[12] = 0x65;
    out[13] = 0x73;
    out[14] = 0x73;
    out[15] = 0x69;
    out[16] = 0x6f;
    out[17] = 0x6e;
    out[18] = 0x2d;
    out[19] = 0x72;
    out[20] = 0x31;
}

/*@ requires \valid(out + (0 .. 31));
    assigns out[0 .. 31];
    ensures mesh_header_session(out) && mesh_header_suite(out); */
static void mesh_put_header_labels(uint8_t *out)
{
    out[0] = 0;
    out[1] = 8;
    mesh_put_field(out, 21, MESH_L_SUITE, 7);
    mesh_put_session_label(out);
}

mesh_status mesh_header_encode(uint8_t *out, const uint8_t *association,
                               const uint8_t *a_id, const uint8_t *b_id,
                               uint64_t seq, const uint8_t *na,
                               const uint8_t *ek)
{
    if (seq == 0 || seq == UINT64_MAX) {
        return MESH_REJECT;
    }
    mesh_put_field(out, 32, association, MESH_ID_SIZE);
    mesh_put_field(out, 84, a_id, MESH_ID_SIZE);
    /*@ assert association_1: \forall integer i; 0 <= i < 48 ==> out[36 + i] == association[i]; */
    mesh_put_field(out, 136, b_id, MESH_ID_SIZE);
    /*@ assert association_2: \forall integer i; 0 <= i < 48 ==> out[36 + i] == association[i]; */
    mesh_put_u32(out + 188, 8);
    mesh_put_u64(out + MESH_HEADER_SEQ_OFFSET, seq);
    /*@ assert association_3: \forall integer i; 0 <= i < 48 ==> out[36 + i] == association[i]; */
    mesh_put_field(out, 200, na, MESH_NONCE_SIZE);
    /*@ assert association_4: \forall integer i; 0 <= i < 48 ==> out[36 + i] == association[i]; */
    mesh_put_field(out, 236, ek, MESH_KEM_PK_SIZE);
    /*@ assert association_5: \forall integer i; 0 <= i < 48 ==> out[36 + i] == association[i]; */
    /*@ assert lengths_ok: mesh_header_lengths(out); */
    mesh_put_header_labels(out);
    /*@ assert lengths_kept: mesh_header_lengths(out); */
    /*@ assert association_6: \forall integer i; 0 <= i < 48 ==> out[36 + i] == association[i]; */
    return MESH_OK;
}

void mesh_m1_encode(uint8_t *out, const uint8_t *header, const uint8_t *sig0)
{
    out[0] = 0;
    out[1] = 3;
    mesh_put_field(out, 2, MESH_L_M1, 2);
    mesh_put_field(out, 8, header, MESH_HEADER_SIZE);
    mesh_put_field(out, 1436, sig0, MESH_SIG_SIZE);
}

mesh_status mesh_m1_check(const uint8_t *d, uint32_t len,
                          const uint8_t *association, const uint8_t *a_id,
                          const uint8_t *b_id, uint64_t *seq)
{
    if (len != MESH_M1_SIZE) {
        return MESH_REJECT;
    }
    if (!(d[0] == 0 && d[1] == 3 && mesh_get_u32(d + 2) == 2 &&
          d[6] == 0x6d && d[7] == 0x31 &&
          mesh_get_u32(d + 8) == MESH_HEADER_SIZE &&
          mesh_get_u32(d + 1436) == MESH_SIG_SIZE)) {
        return MESH_REJECT;
    }
    if (!mesh_header_frame_ok(d + MESH_M1_HEADER_OFFSET)) {
        return MESH_REJECT;
    }
    if (!mesh_field_is(d, 48, association, MESH_ID_SIZE) ||
        !mesh_field_is(d, 100, a_id, MESH_ID_SIZE) ||
        !mesh_field_is(d, 152, b_id, MESH_ID_SIZE)) {
        return MESH_REJECT;
    }
    uint64_t value = mesh_get_u64(d + 204);
    if (value == 0 || value == UINT64_MAX) {
        return MESH_REJECT;
    }
    *seq = value;
    return MESH_OK;
}

void mesh_m2_encode(uint8_t *out, const uint8_t *na, const uint8_t *nb,
                    const uint8_t *ct, const uint8_t *sig, const uint8_t *fin)
{
    out[0] = 0;
    out[1] = 6;
    mesh_put_field(out, 2, MESH_L_M2, 2);
    mesh_put_field(out, 8, na, MESH_NONCE_SIZE);
    mesh_put_field(out, 44, nb, MESH_NONCE_SIZE);
    mesh_put_field(out, 80, ct, MESH_KEM_CT_SIZE);
    mesh_put_field(out, 1172, sig, MESH_SIG_SIZE);
    mesh_put_field(out, 4485, fin, MESH_MAC_SIZE);
}

mesh_status mesh_m2_check(const uint8_t *d, uint32_t len, const uint8_t *na)
{
    if (len != MESH_M2_SIZE) {
        return MESH_REJECT;
    }
    if (!(d[0] == 0 && d[1] == 6 && mesh_get_u32(d + 2) == 2 &&
          d[6] == 0x6d && d[7] == 0x32 &&
          mesh_get_u32(d + 8) == MESH_NONCE_SIZE &&
          mesh_get_u32(d + 44) == MESH_NONCE_SIZE &&
          mesh_get_u32(d + 80) == MESH_KEM_CT_SIZE &&
          mesh_get_u32(d + 1172) == MESH_SIG_SIZE &&
          mesh_get_u32(d + 4485) == MESH_MAC_SIZE)) {
        return MESH_REJECT;
    }
    return mesh_field_is(d, MESH_M2_NA_OFFSET, na, MESH_NONCE_SIZE)
               ? MESH_OK
               : MESH_REJECT;
}

void mesh_m3_encode(uint8_t *out, const uint8_t *sid, const uint8_t *sig,
                    const uint8_t *fin)
{
    out[0] = 0;
    out[1] = 4;
    mesh_put_field(out, 2, MESH_L_M3, 2);
    mesh_put_field(out, 8, sid, MESH_SID_SIZE);
    mesh_put_field(out, 60, sig, MESH_SIG_SIZE);
    mesh_put_field(out, 3373, fin, MESH_MAC_SIZE);
}

mesh_status mesh_m3_check(const uint8_t *d, uint32_t len, const uint8_t *sid)
{
    if (len != MESH_M3_SIZE) {
        return MESH_REJECT;
    }
    if (!(d[0] == 0 && d[1] == 4 && mesh_get_u32(d + 2) == 2 &&
          d[6] == 0x6d && d[7] == 0x33 &&
          mesh_get_u32(d + 8) == MESH_SID_SIZE &&
          mesh_get_u32(d + 60) == MESH_SIG_SIZE &&
          mesh_get_u32(d + 3373) == MESH_MAC_SIZE)) {
        return MESH_REJECT;
    }
    return mesh_field_is(d, MESH_M3_SID_OFFSET, sid, MESH_SID_SIZE)
               ? MESH_OK
               : MESH_REJECT;
}

void mesh_m4_encode(uint8_t *out, const uint8_t *sid, const uint8_t *ack)
{
    out[0] = 0;
    out[1] = 3;
    mesh_put_field(out, 2, MESH_L_M4, 2);
    mesh_put_field(out, 8, sid, MESH_SID_SIZE);
    mesh_put_field(out, 60, ack, MESH_MAC_SIZE);
}

mesh_status mesh_m4_check(const uint8_t *d, uint32_t len, const uint8_t *sid)
{
    if (len != MESH_M4_SIZE) {
        return MESH_REJECT;
    }
    if (!(d[0] == 0 && d[1] == 3 && mesh_get_u32(d + 2) == 2 &&
          d[6] == 0x6d && d[7] == 0x34 &&
          mesh_get_u32(d + 8) == MESH_SID_SIZE &&
          mesh_get_u32(d + 60) == MESH_MAC_SIZE)) {
        return MESH_REJECT;
    }
    return mesh_field_is(d, MESH_M4_SID_OFFSET, sid, MESH_SID_SIZE)
               ? MESH_OK
               : MESH_REJECT;
}

uint32_t mesh_transcript_encode(uint8_t *out, const uint8_t *a, uint32_t an,
                                const uint8_t *b, uint32_t bn,
                                const uint8_t *c, uint32_t cn)
{
    out[0] = 0;
    out[1] = cn == 0 ? 2 : 3;
    mesh_put_field(out, 2, a, an);
    mesh_put_field(out, 6 + an, b, bn);
    if (cn == 0) {
        return 10 + an + bn;
    }
    mesh_put_field(out, 10 + an + bn, c, cn);
    return 14 + an + bn + cn;
}

void mesh_m1_inner(uint8_t *out, const uint8_t *m1)
{
    out[0] = 0;
    out[1] = 2;
    mesh_copy(out + 2, m1 + 8, MESH_M1_SIZE - 8);
    /*@ assert copied: \forall integer i; 0 <= i < 4741 ==>
          out[2 + i] == m1[8 + i]; */
}

uint32_t mesh_bound_input(uint8_t *out, uint8_t label, const uint8_t *digest)
{
    uint32_t n;
    out[0] = 0;
    out[1] = 2;
    if (label == MESH_BOUND_INITIATION) {
        n = 10;
        mesh_put_field(out, 2, MESH_L_INITIATION, n);
        /*@ assert out[6] == 0x69 && out[7] == 0x6e && out[8] == 0x69 && out[9] == 0x74 && out[10] == 0x69 && out[11] == 0x61 && out[12] == 0x74 && out[13] == 0x69 && out[14] == 0x6f && out[15] == 0x6e; */
    } else if (label == MESH_BOUND_RESPONDER) {
        n = 9;
        mesh_put_field(out, 2, MESH_L_RESPONDER, n);
        /*@ assert out[6] == 0x72 && out[7] == 0x65 && out[8] == 0x73 && out[9] == 0x70 && out[10] == 0x6f && out[11] == 0x6e && out[12] == 0x64 && out[13] == 0x65 && out[14] == 0x72; */
    } else if (label == MESH_BOUND_INITIATOR) {
        n = 9;
        mesh_put_field(out, 2, MESH_L_INITIATOR, n);
        /*@ assert out[6] == 0x69 && out[7] == 0x6e && out[8] == 0x69 && out[9] == 0x74 && out[10] == 0x69 && out[11] == 0x61 && out[12] == 0x74 && out[13] == 0x6f && out[14] == 0x72; */
    } else if (label == MESH_BOUND_ACCEPTED) {
        n = 8;
        mesh_put_field(out, 2, MESH_L_ACCEPTED, n);
        /*@ assert out[6] == 0x61 && out[7] == 0x63 && out[8] == 0x63 && out[9] == 0x65 && out[10] == 0x70 && out[11] == 0x74 && out[12] == 0x65 && out[13] == 0x64; */
    } else {
        return 0;
    }
    /*@ ghost kept_from: ; */
    mesh_put_field(out, 6 + n, digest, MESH_HASH_SIZE);
    /*@ assert kept: \forall integer i; 0 <= i < 6 + n ==>
          out[i] == \at(out[i], kept_from); */
    return 10 + n + MESH_HASH_SIZE;
}
