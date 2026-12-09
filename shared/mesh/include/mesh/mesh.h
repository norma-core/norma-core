/*
 * mesh: byte codecs and finite record state for the R1 signed-KEM session
 * profile. This header is the whole public interface of the crypto-free core.
 *
 * Every function is specified in ACSL and checked with Frama-C/WP (see the
 * Makefile's `prove` target). Parsing a message is never authentication:
 * signatures, MACs, AEAD, cookies, clocks and policy are separate layers.
 */
#ifndef MESH_MESH_H
#define MESH_MESH_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum { MESH_OK = 0, MESH_REJECT = 1 } mesh_status;

#define MESH_UDP_CAP 1200u
#define MESH_FLIGHT_CAP 8192u
#define MESH_TRANSCRIPT_CAP 12619u
#define MESH_CHUNK 1024u
#define MESH_MAX_FRAGMENTS 8u

#define MESH_NONCE_SIZE 32u
#define MESH_HASH_SIZE 48u
#define MESH_SID_SIZE 48u
#define MESH_GENERATION_SIZE 8u
#define MESH_AEAD_NONCE_SIZE 12u
#define MESH_AEAD_TAG_SIZE 16u

#define MESH_KIND_PROBE 1u
#define MESH_KIND_COOKIE 2u
#define MESH_KIND_FRAGMENT 3u
#define MESH_KIND_RECORD 4u

#define MESH_PROBE_SIZE 160u
#define MESH_PROBE_NA_OFFSET 8u
#define MESH_PROBE_COMMITMENT_OFFSET 40u
#define MESH_COOKIE_GENERATION_OFFSET 88u
#define MESH_COOKIE_TAG_OFFSET 96u

#define MESH_FRAGMENT_HEADER_SIZE 148u
#define MESH_FRAGMENT_NA_OFFSET 12u
#define MESH_FRAGMENT_COMMITMENT_OFFSET 44u
#define MESH_FRAGMENT_GENERATION_OFFSET 92u
#define MESH_FRAGMENT_TAG_OFFSET 100u

#define MESH_RECORD_HEADER_SIZE 66u
#define MESH_RECORD_SID_OFFSET 8u
#define MESH_RECORD_NUMBER_OFFSET 56u
#define MESH_RECORD_OVERHEAD 82u
#define MESH_RECORD_MAX_PLAINTEXT 1118u

#define MESH_RECORD_READY 1u
#define MESH_RECORD_READY_ACK 2u
#define MESH_RECORD_DATA 3u
#define MESH_RECORD_PATH_CHALLENGE 4u
#define MESH_RECORD_PATH_RESPONSE 5u
#define MESH_RECORD_REKEY_REQUEST 6u
#define MESH_RECORD_CLOSE 7u

#define MESH_DATA_HEADER_SIZE 14u

/* Replay window width. The R1 profile value is 1,024; other values exist only
   so that tests can explore small windows exhaustively. */
#ifndef MESH_REPLAY_WIDTH
#define MESH_REPLAY_WIDTH 1024
#endif

/* ------------------------------------------------------------------ bytes */

/*@
  logic integer mesh_be16{L}(uint8_t *p) = \at(p[0], L) * 256 + \at(p[1], L);
  logic integer mesh_be32{L}(uint8_t *p) =
    mesh_be16{L}(p) * 65536 + mesh_be16{L}(p + 2);
  logic integer mesh_be64{L}(uint8_t *p) =
    mesh_be32{L}(p) * 4294967296 + mesh_be32{L}(p + 4);
*/

/*@ requires \valid_read(p + (0 .. 1));
    assigns \nothing;
    ensures \result == mesh_be16(p); */
uint16_t mesh_get_u16(const uint8_t *p);

/*@ requires \valid_read(p + (0 .. 3));
    assigns \nothing;
    ensures \result == mesh_be32(p); */
uint32_t mesh_get_u32(const uint8_t *p);

/*@ requires \valid_read(p + (0 .. 7));
    assigns \nothing;
    ensures \result == mesh_be64(p); */
uint64_t mesh_get_u64(const uint8_t *p);

/*@ requires \valid(p + (0 .. 1));
    assigns p[0 .. 1];
    ensures mesh_be16(p) == v; */
void mesh_put_u16(uint8_t *p, uint16_t v);

/*@ requires \valid(p + (0 .. 3));
    assigns p[0 .. 3];
    ensures mesh_be32(p) == v; */
void mesh_put_u32(uint8_t *p, uint32_t v);

/*@ requires \valid(p + (0 .. 7));
    assigns p[0 .. 7];
    ensures mesh_be64(p) == v; */
void mesh_put_u64(uint8_t *p, uint64_t v);

/* Early-exit comparison for PUBLIC values only (magic, literals, session
   IDs). Secret comparisons belong to the crypto backend. */
/*@ requires \valid_read(a + (0 .. n - 1));
    requires \valid_read(b + (0 .. n - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      (\forall integer i; 0 <= i < n ==> a[i] == b[i]); */
int mesh_equal(const uint8_t *a, const uint8_t *b, uint32_t n);

/*@ requires \valid_read(p + (0 .. n - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==> (\forall integer i; 0 <= i < n ==> p[i] == 0); */
int mesh_is_zero(const uint8_t *p, uint32_t n);

/*@ requires \valid(dst + (0 .. n - 1));
    requires \valid_read(src + (0 .. n - 1));
    requires \separated(dst + (0 .. n - 1), src + (0 .. n - 1));
    assigns dst[0 .. n - 1];
    ensures \forall integer i; 0 <= i < n ==> dst[i] == src[i]; */
void mesh_copy(uint8_t *dst, const uint8_t *src, uint32_t n);

/* ------------------------------------------------- canonical tuple E(...) */

typedef struct {
    const uint8_t *ptr;
    uint32_t len;
} mesh_slice;

/* A field is a byte string of min..max bytes. A non-null literal fixes its
   exact contents; then min == max == the literal's length. */
typedef struct {
    uint32_t min;
    uint32_t max;
    const uint8_t *literal;
} mesh_field_spec;

typedef struct {
    uint32_t off;
    uint32_t len;
} mesh_span;

/*@
  predicate mesh_schema_ok{L}(mesh_field_spec *s, integer n) =
    \valid_read(s + (0 .. n - 1)) &&
    (\forall integer i; 0 <= i < n ==> s[i].min <= s[i].max) &&
    (\forall integer i; 0 <= i < n ==> s[i].literal != \null ==>
       s[i].min == s[i].max &&
       \valid_read(s[i].literal + (0 .. s[i].max - 1)));

  predicate mesh_field_ok{L}(uint8_t *data, integer len, mesh_field_spec *s,
                           mesh_span *out, integer j) =
    6 <= out[j].off && out[j].off + out[j].len <= len &&
    s[j].min <= out[j].len <= s[j].max &&
    mesh_be32{L}(data + (out[j].off - 4)) == out[j].len &&
    (s[j].literal != \null ==>
       \forall integer k; 0 <= k < out[j].len ==>
         data[out[j].off + k] == s[j].literal[k]);
*/

/* Decodes E(x1..xn) against an exact schema. Accepts only the unique
   canonical layout: the declared count, each length prefix followed by
   exactly that many bytes, and no trailing data. */
/*@ requires \valid_read(data + (0 .. len - 1));
    requires mesh_schema_ok(schema, count);
    requires \valid(out + (0 .. count - 1));
    requires \separated(out + (0 .. count - 1), schema + (0 .. count - 1));
    requires \separated(out + (0 .. count - 1), data + (0 .. len - 1));
    requires \forall integer i; 0 <= i < count ==> schema[i].literal != \null ==>
      \separated(out + (0 .. count - 1),
                 schema[i].literal + (0 .. schema[i].max - 1));
    assigns out[0 .. count - 1];
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 2 <= len <= MESH_FLIGHT_CAP;
    ensures \result == MESH_OK ==> mesh_be16(data) == count;
    ensures \result == MESH_OK ==>
      \forall integer j; 0 <= j < count ==>
        mesh_field_ok(data, len, schema, out, j);
    ensures \result == MESH_OK ==> count > 0 ==> out[0].off == 6;
    ensures \result == MESH_OK ==>
      \forall integer j; 0 < j < count ==>
        out[j].off == out[j - 1].off + out[j - 1].len + 4;
    ensures \result == MESH_OK ==> count == 0 ==> len == 2;
    ensures \result == MESH_OK ==> count > 0 ==>
      out[count - 1].off + out[count - 1].len == len; */
mesh_status mesh_tuple_decode(const uint8_t *data, uint32_t len,
                          const mesh_field_spec *schema, uint32_t count,
                          mesh_span *out);

/* Encodes E(fields) into out. `limit` is the protocol bound on the encoded
   size (MESH_FLIGHT_CAP for network messages, MESH_TRANSCRIPT_CAP for locally
   assembled transcripts). The contents of out are unspecified on rejection. */
/*@ requires \valid(out + (0 .. cap - 1));
    requires \valid(written);
    requires \valid_read(fields + (0 .. count - 1));
    requires \forall integer i; 0 <= i < count ==>
      \valid_read(fields[i].ptr + (0 .. fields[i].len - 1));
    requires \forall integer i; 0 <= i < count ==>
      \separated(out + (0 .. cap - 1),
                 fields[i].ptr + (0 .. fields[i].len - 1));
    requires \separated(out + (0 .. cap - 1), fields + (0 .. count - 1));
    requires \separated(written, out + (0 .. cap - 1));
    requires \separated(written, fields + (0 .. count - 1));
    assigns out[0 .. cap - 1], *written;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 2 <= *written <= cap && *written <= limit;
    ensures \result == MESH_OK ==> mesh_be16(out) == count; */
mesh_status mesh_tuple_encode(uint8_t *out, uint32_t cap, const mesh_slice *fields,
                          uint32_t count, uint32_t limit, uint32_t *written);

/* ------------------------------------------------- handshake datagrams */

/*@
  logic integer mesh_flight_len(integer flight) =
    flight == 1 ? 4749 : flight == 2 ? 4537 :
    flight == 3 ? 3425 : flight == 4 ? 112 : 0;

  predicate mesh_geometry_ok(integer total, integer index, integer count,
                           integer length, integer mtu) =
    1 <= total <= 8192 && total <= mtu &&
    count == (total + 1023) / 1024 && 0 <= index < count &&
    length == (total - index * 1024 < 1024 ? total - index * 1024 : 1024);
*/

/* Logical message size of flight 1..4; zero for any other value. */
/*@ assigns \nothing;
    ensures \result == mesh_flight_len(flight); */
uint16_t mesh_flight_length(uint8_t flight);

/* Fixed fragment geometry shared by handshake flights and DATA messages. */
/*@ assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK <==>
      mesh_geometry_ok(total, index, count, length, mtu); */
mesh_status mesh_fragment_geometry(uint32_t total, uint32_t index, uint32_t count,
                               uint32_t length, uint32_t mtu);

/* Datagram kind (1..4) after checking size and magic; zero if unknown. */
/*@ requires \valid_read(d + (0 .. len - 1));
    assigns \nothing;
    ensures \result == 0 || (1 <= \result <= 4 && 5 <= len <= MESH_UDP_CAP &&
                             \result == d[4]); */
uint8_t mesh_datagram_kind(const uint8_t *d, uint32_t len);

/*@ requires \valid_read(d + (0 .. len - 1));
    assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> len == MESH_PROBE_SIZE && d[4] == 1 &&
      d[5] == 1 && mesh_be16(d + 6) == 4749 &&
      (\forall integer i; 88 <= i < 160 ==> d[i] == 0); */
mesh_status mesh_probe_check(const uint8_t *d, uint32_t len);

/*@ requires \valid_read(d + (0 .. len - 1));
    assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> len == MESH_PROBE_SIZE && d[4] == 2 &&
      d[5] == 1 && mesh_be16(d + 6) == 4749 &&
      (\forall integer i; 144 <= i < 160 ==> d[i] == 0); */
mesh_status mesh_cookie_check(const uint8_t *d, uint32_t len);

/*@ requires \valid(out + (0 .. 159));
    requires \valid_read(na + (0 .. 31));
    requires \valid_read(commitment + (0 .. 47));
    requires \separated(out + (0 .. 159), na + (0 .. 31));
    requires \separated(out + (0 .. 159), commitment + (0 .. 47));
    assigns out[0 .. 159];
    ensures out[4] == 1 && out[5] == 1 && mesh_be16(out + 6) == 4749;
    ensures \forall integer i; 0 <= i < 32 ==> out[8 + i] == na[i];
    ensures \forall integer i; 0 <= i < 48 ==> out[40 + i] == commitment[i];
    ensures \forall integer i; 88 <= i < 160 ==> out[i] == 0; */
void mesh_probe_encode(uint8_t *out, const uint8_t *na,
                     const uint8_t *commitment);

/*@ requires \valid(out + (0 .. 159));
    requires \valid_read(na + (0 .. 31));
    requires \valid_read(commitment + (0 .. 47));
    requires \valid_read(generation + (0 .. 7));
    requires \valid_read(tag + (0 .. 47));
    requires \separated(out + (0 .. 159), na + (0 .. 31));
    requires \separated(out + (0 .. 159), commitment + (0 .. 47));
    requires \separated(out + (0 .. 159), generation + (0 .. 7));
    requires \separated(out + (0 .. 159), tag + (0 .. 47));
    assigns out[0 .. 159];
    ensures out[4] == 2 && out[5] == 1 && mesh_be16(out + 6) == 4749;
    ensures \forall integer i; 0 <= i < 32 ==> out[8 + i] == na[i];
    ensures \forall integer i; 0 <= i < 48 ==> out[40 + i] == commitment[i];
    ensures \forall integer i; 0 <= i < 8 ==> out[88 + i] == generation[i];
    ensures \forall integer i; 0 <= i < 48 ==> out[96 + i] == tag[i];
    ensures \forall integer i; 144 <= i < 160 ==> out[i] == 0; */
void mesh_cookie_encode(uint8_t *out, const uint8_t *na,
                      const uint8_t *commitment, const uint8_t *generation,
                      const uint8_t *tag);

typedef struct {
    uint8_t flight;
    uint8_t index;
    uint8_t count;
    uint16_t total;
    uint16_t payload_len;
} mesh_fragment;

/*@
  predicate mesh_fragment_ok(mesh_fragment *f) =
    1 <= f->flight <= 4 && f->total == mesh_flight_len(f->flight) &&
    mesh_geometry_ok(f->total, f->index, f->count, f->payload_len, 8192);
*/

/* The payload is d[148 .. 148 + payload_len). Flights other than 1 must
   carry zero generation and cookie-tag fields. */
/*@ requires \valid_read(d + (0 .. len - 1));
    requires \valid(out);
    requires \separated(out, d + (0 .. len - 1));
    assigns *out;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> mesh_fragment_ok(out) &&
      len == MESH_FRAGMENT_HEADER_SIZE + out->payload_len && len <= MESH_UDP_CAP &&
      d[4] == 3 && d[5] == out->flight && d[6] == out->index &&
      d[7] == out->count && mesh_be16(d + 8) == out->total &&
      mesh_be16(d + 10) == out->payload_len;
    ensures \result == MESH_OK ==> out->flight != 1 ==>
      (\forall integer i; 92 <= i < 148 ==> d[i] == 0); */
mesh_status mesh_fragment_decode(const uint8_t *d, uint32_t len, mesh_fragment *out);

/* Writes the 148-byte header of fragment `index` of `flight`. The count,
   total and payload length follow from the fixed geometry and are returned
   in info; the caller appends exactly info->payload_len payload bytes taken
   from offset index * 1024 of the logical flight. */
/*@ requires \valid(out + (0 .. 147));
    requires \valid(info);
    requires \valid_read(na + (0 .. 31));
    requires \valid_read(commitment + (0 .. 47));
    requires \valid_read(generation + (0 .. 7));
    requires \valid_read(tag + (0 .. 47));
    requires \separated(out + (0 .. 147), na + (0 .. 31));
    requires \separated(out + (0 .. 147), commitment + (0 .. 47));
    requires \separated(out + (0 .. 147), generation + (0 .. 7));
    requires \separated(out + (0 .. 147), tag + (0 .. 47));
    requires \separated(info, out + (0 .. 147));
    requires \separated(info, na + (0 .. 31));
    requires \separated(info, commitment + (0 .. 47));
    requires \separated(info, generation + (0 .. 7));
    requires \separated(info, tag + (0 .. 47));
    assigns out[0 .. 147], *info;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      info->flight == flight && info->index == index;
    ensures \result == MESH_OK ==> 1 <= info->flight <= 4 &&
      info->total == mesh_flight_len(info->flight);
    ensures \result == MESH_OK ==>
      mesh_geometry_ok(info->total, info->index, info->count,
                       info->payload_len, 8192);
    ensures \result == MESH_OK ==>
      out[4] == 3 && out[5] == flight && out[6] == index &&
      out[7] == info->count;
    ensures \result == MESH_OK ==> mesh_be16(out + 8) == info->total &&
      mesh_be16(out + 10) == info->payload_len; */
mesh_status mesh_fragment_header_encode(uint8_t *out, uint8_t flight,
                                    uint8_t index, const uint8_t *na,
                                    const uint8_t *commitment,
                                    const uint8_t *generation,
                                    const uint8_t *tag, mesh_fragment *info);

/* ------------------------------------------------- authenticated records */

/*@
  predicate mesh_record_fields_ok(integer type, integer direction,
                                integer number, integer plen,
                                integer limit) =
    1 <= type <= 7 && (direction == 0 || direction == 1) &&
    0 <= number < limit && 0 <= plen <= 1118 &&
    (type == 1 ==> direction == 0 && plen == 0) &&
    ((type == 2 || type == 6) ==> direction == 1 && plen == 0) &&
    ((type == 4 || type == 5) ==> plen == 32) &&
    (type == 7 ==> plen == 1) &&
    (type == 3 ==> 14 < plen <= 1038);
*/

/*@ assigns \nothing;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK <==>
      mesh_record_fields_ok(type, direction, number, plaintext_len, limit); */
mesh_status mesh_record_fields_check(uint8_t type, uint8_t direction,
                                 uint64_t number, uint32_t plaintext_len,
                                 uint64_t limit);

typedef struct {
    uint8_t type;
    uint8_t direction;
    uint64_t number;
    uint16_t plaintext_len;
} mesh_record;

/* Writes the 66-byte public header, which is also the exact AEAD AAD. */
/*@ requires \valid(out + (0 .. 65));
    requires \valid_read(sid + (0 .. 47));
    requires \separated(out + (0 .. 65), sid + (0 .. 47));
    assigns out[0 .. 65];
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK <==>
      mesh_record_fields_ok(type, direction, number, plaintext_len, limit);
    ensures \result == MESH_OK ==> out[4] == 4 && out[5] == type &&
      out[6] == direction && out[7] == 0 &&
      mesh_be64(out + 56) == number && mesh_be16(out + 64) == plaintext_len;
    ensures \result == MESH_OK ==>
      \forall integer i; 0 <= i < 48 ==> out[8 + i] == sid[i]; */
mesh_status mesh_record_header_encode(uint8_t *out, uint8_t type,
                                  uint8_t direction, const uint8_t *sid,
                                  uint64_t number, uint32_t plaintext_len,
                                  uint64_t limit);

/* Syntax of a received record for one already selected session slot. The
   AAD is d[0 .. 66), the ciphertext d[66 .. 66 + plaintext_len) and the tag
   the final 16 bytes. Acceptance here is not authentication or replay. */
/*@ requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(expected_sid + (0 .. 47));
    requires \valid(out);
    requires \separated(out, d + (0 .. len - 1));
    requires \separated(out, expected_sid + (0 .. 47));
    assigns *out;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      len == MESH_RECORD_OVERHEAD + out->plaintext_len && len <= MESH_UDP_CAP &&
      out->direction == expected_direction &&
      mesh_record_fields_ok(out->type, out->direction, out->number,
                          out->plaintext_len, limit) &&
      d[4] == 4 && d[5] == out->type && d[6] == out->direction && d[7] == 0 &&
      mesh_be64(d + 56) == out->number && mesh_be16(d + 64) == out->plaintext_len;
    ensures \result == MESH_OK ==>
      \forall integer i; 0 <= i < 48 ==> d[8 + i] == expected_sid[i]; */
mesh_status mesh_record_decode(const uint8_t *d, uint32_t len,
                           const uint8_t *expected_sid,
                           uint8_t expected_direction, uint64_t limit,
                           mesh_record *out);

/* nonce = iv XOR (zero[4] || u64be(number)). */
/*@ requires \valid(out + (0 .. 11));
    requires \valid_read(iv + (0 .. 11));
    requires \separated(out + (0 .. 11), iv + (0 .. 11));
    assigns out[0 .. 11];
    ensures \forall integer i; 0 <= i < 4 ==> out[i] == iv[i]; */
void mesh_nonce(uint8_t *out, const uint8_t *iv, uint64_t number);

/* ------------------------------------------------- DATA adapter envelope */

typedef struct {
    uint64_t base;
    uint16_t total;
    uint8_t index;
    uint8_t count;
    uint16_t payload_len;
} mesh_data;

/*@
  predicate mesh_data_ok(mesh_data *f, integer limit, integer mtu) =
    mesh_geometry_ok(f->total, f->index, f->count, f->payload_len, mtu) &&
    f->base < limit && f->count <= limit - f->base;
*/

/* Decodes authenticated DATA plaintext. The outer packet number must be
   exactly base + index. The fragment bytes are pt[14 .. 14 + payload_len). */
/*@ requires \valid_read(pt + (0 .. len - 1));
    requires \valid(out);
    requires \separated(out, pt + (0 .. len - 1));
    assigns *out;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> mesh_data_ok(out, limit, mtu) &&
      len == MESH_DATA_HEADER_SIZE + out->payload_len &&
      packet_number == out->base + out->index &&
      pt[0] == 1 && pt[1] == 1 && mesh_be64(pt + 2) == out->base &&
      mesh_be16(pt + 10) == out->total && pt[12] == out->index &&
      pt[13] == out->count; */
mesh_status mesh_data_decode(const uint8_t *pt, uint32_t len,
                         uint64_t packet_number, uint64_t limit, uint32_t mtu,
                         mesh_data *out);

/* Writes the 14-byte adapter header of fragment `index` of a `total`-byte
   message whose reserved number range starts at `base`. */
/*@ requires \valid(out + (0 .. 13));
    requires \valid(info);
    requires \separated(info, out + (0 .. 13));
    assigns out[0 .. 13], *info;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> mesh_data_ok(info, limit, mtu) &&
      info->base == base && info->total == total && info->index == index &&
      out[0] == 1 && out[1] == 1 && mesh_be64(out + 2) == base &&
      mesh_be16(out + 10) == total && out[12] == index &&
      out[13] == info->count; */
mesh_status mesh_data_header_encode(uint8_t *out, uint64_t base, uint32_t total,
                                uint32_t index, uint64_t limit, uint32_t mtu,
                                mesh_data *info);

/* ------------------------------------------------------- replay window */

/* slot[n % WIDTH] holds n + 1 for the most recent accepted number n in that
   residue class, or zero. Inside the window (highest - WIDTH, highest] the
   residues are distinct, so "slot[n % WIDTH] == n + 1" is exactly "n was
   accepted"; an entry for an older number can never match a number that is
   still eligible. One object lives exactly as long as one receive key. */
typedef struct {
    uint64_t highest;
    uint64_t slot[MESH_REPLAY_WIDTH];
    uint32_t nonempty;
} mesh_replay;

/*@
  predicate mesh_replay_valid{L}(mesh_replay *s) =
    \valid(s) && (s->nonempty == 0 || s->nonempty == 1) &&
    (s->nonempty == 0 ==>
       \forall integer i; 0 <= i < MESH_REPLAY_WIDTH ==> s->slot[i] == 0) &&
    (s->nonempty == 1 ==> s->highest < 18446744073709551615 &&
       \forall integer i; 0 <= i < MESH_REPLAY_WIDTH ==>
         s->slot[i] <= s->highest + 1);

  // The abstract state: the set of accepted numbers still inside the window.
  predicate mesh_replay_seen{L}(mesh_replay *s, integer n) =
    0 <= n && s->nonempty == 1 && n <= s->highest &&
    s->highest - n < MESH_REPLAY_WIDTH &&
    s->slot[n % MESH_REPLAY_WIDTH] == n + 1;

  predicate mesh_replay_same{L1, L2}(mesh_replay *s) =
    \at(s->highest, L1) == \at(s->highest, L2) &&
    \at(s->nonempty, L1) == \at(s->nonempty, L2) &&
    (\forall integer i; 0 <= i < MESH_REPLAY_WIDTH ==>
       \at(s->slot[i], L1) == \at(s->slot[i], L2));
*/

/*@ requires \valid(s);
    assigns *s;
    ensures mesh_replay_valid(s) && s->nonempty == 0;
    ensures \forall integer n; !mesh_replay_seen(s, n); */
void mesh_replay_init(mesh_replay *s);

/* Commits one record number. Call only for a record that has already been
   authenticated and is otherwise eligible; the caller serializes access.

   The contract is the whole replay rule in terms of the abstract set:
   a number is rejected exactly when it is at or above the limit, was already
   accepted, or lies below the window; an accepted number joins the set; no
   other number joins it; and a number leaves it only by falling out of the
   window. A rejection leaves the state untouched. */
/*@ requires mesh_replay_valid(s);
    assigns *s;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures mesh_replay_valid(s);
    ensures \result == MESH_REJECT ==> mesh_replay_same{Old, Here}(s);
    ensures \result == MESH_REJECT <==>
      (number >= limit ||
       (\old(s->nonempty) == 1 &&
        (\old(s->highest) >= limit || mesh_replay_seen{Old}(s, number) ||
         (number <= \old(s->highest) &&
          \old(s->highest) - number >= MESH_REPLAY_WIDTH))));
    ensures \result == MESH_OK ==> s->nonempty == 1 &&
      mesh_replay_seen(s, number) &&
      (\old(s->nonempty) == 0 ==> s->highest == number) &&
      (\old(s->nonempty) == 1 ==>
         s->highest == (number > \old(s->highest) ? number : \old(s->highest)));
    ensures \result == MESH_OK ==>
      \forall integer m; m != number ==>
        (mesh_replay_seen(s, m) <==>
           (mesh_replay_seen{Old}(s, m) && s->highest - m < MESH_REPLAY_WIDTH)); */
mesh_status mesh_replay_commit(mesh_replay *s, uint64_t number, uint64_t limit);

/* ------------------------------------------------------- finite counters */

/* One allocator per directional traffic key, shared by control and DATA.
   Numbers are never returned: a cancelled reservation leaves a gap. */
typedef struct {
    uint64_t limit;
    uint64_t next;
} mesh_send;

/*@ predicate mesh_send_valid{L}(mesh_send *s) =
      \valid(s) && 1 <= s->limit && s->next <= s->limit; */

/*@ requires \valid(s);
    requires limit >= 1;
    assigns *s;
    ensures mesh_send_valid(s) && s->limit == limit && s->next == 0; */
void mesh_send_init(mesh_send *s, uint64_t limit);

/*@ requires mesh_send_valid(s);
    requires \valid(base);
    requires \separated(s, base);
    assigns s->next, *base;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures mesh_send_valid(s) && s->limit == \old(s->limit);
    ensures \result == MESH_OK <==>
      (1 <= count <= 8 && count <= \old(s->limit) - \old(s->next));
    ensures \result == MESH_OK ==> *base == \old(s->next) &&
      s->next == \old(s->next) + count;
    ensures \result == MESH_REJECT ==> s->next == \old(s->next); */
mesh_status mesh_send_reserve(mesh_send *s, uint32_t count, uint64_t *base);

/*@ requires mesh_send_valid(s);
    assigns \nothing;
    ensures \result == s->limit - s->next; */
uint64_t mesh_send_remaining(const mesh_send *s);

/* Attempts shared by every key inside one explicitly chosen horizon. */
typedef struct {
    uint64_t limit;
    uint64_t attempts;
} mesh_aggregate;

/* Cumulative failed-verification allowance of one receive key. Renewal,
   migration and grace never reset it. */
typedef struct {
    uint64_t limit;
    uint64_t failed;
    uint64_t pending;
} mesh_verify;

/*@
  predicate mesh_aggregate_valid{L}(mesh_aggregate *a) =
    \valid(a) && 1 <= a->limit && a->attempts <= a->limit;
  predicate mesh_verify_valid{L}(mesh_verify *v) =
    \valid(v) && 1 <= v->limit && v->failed <= v->limit &&
    v->pending <= v->limit - v->failed;
*/

/*@ requires \valid(a);
    requires limit >= 1;
    assigns *a;
    ensures mesh_aggregate_valid(a) && a->limit == limit && a->attempts == 0; */
void mesh_aggregate_init(mesh_aggregate *a, uint64_t limit);

/*@ requires \valid(v);
    requires limit >= 1;
    assigns *v;
    ensures mesh_verify_valid(v) && v->limit == limit && v->failed == 0 &&
      v->pending == 0; */
void mesh_verify_init(mesh_verify *v, uint64_t limit);

/* Reserves one possible failure and charges the aggregate before the AEAD
   call. On rejection nothing is charged and the backend must not run. */
/*@ requires mesh_verify_valid(v);
    requires mesh_aggregate_valid(a);
    requires \separated(v, a);
    assigns v->pending, a->attempts;
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures mesh_verify_valid(v) && mesh_aggregate_valid(a);
    ensures \result == MESH_OK <==>
      (\old(v->failed) + \old(v->pending) < \old(v->limit) &&
       \old(a->attempts) < \old(a->limit));
    ensures \result == MESH_OK ==> v->pending == \old(v->pending) + 1 &&
      a->attempts == \old(a->attempts) + 1;
    ensures \result == MESH_REJECT ==> v->pending == \old(v->pending) &&
      a->attempts == \old(a->attempts); */
mesh_status mesh_verify_begin(mesh_verify *v, mesh_aggregate *a);

/* Ends one started attempt. Anything but a clean success, including an
   ambiguous error, consumes the reserved failure. */
/*@ requires mesh_verify_valid(v);
    requires v->pending >= 1;
    assigns v->pending, v->failed;
    ensures mesh_verify_valid(v);
    ensures v->pending == \old(v->pending) - 1;
    ensures success != 0 ==> v->failed == \old(v->failed);
    ensures success == 0 ==> v->failed == \old(v->failed) + 1; */
void mesh_verify_end(mesh_verify *v, int success);

#ifdef __cplusplus
}
#endif

#endif
