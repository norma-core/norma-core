#include "mesh/mesh.h"

int mesh_stream_has_magic(const uint8_t *d, uint32_t len)
{
    if (len < MESH_STREAM_HEADER_SIZE) {
        return 0;
    }
    return d[0] == 0x4d && d[1] == 0x53 && d[2] == 0x54 && d[3] == 0x31;
}

/*@ assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 <==>
      mesh_stream_fields_valid(flags, port, seq, ack_next, sack_bits,
                               rwnd_segs, payload_len); */
static int mesh_stream_check_fields(uint8_t flags, uint16_t port, uint32_t seq,
                                    uint32_t ack_next, uint64_t sack_bits,
                                    uint32_t rwnd_segs, uint32_t payload_len)
{
    if (flags == MESH_STREAM_FLAG_RST) {
        return port == 0 && seq == 0 && ack_next == 0 && sack_bits == 0 &&
               rwnd_segs == 0 && payload_len == 0;
    }
    if (flags == MESH_STREAM_FLAG_SYN) {
        return port >= 1 && seq == 0 && ack_next == 0 && sack_bits == 0 &&
               rwnd_segs <= MESH_STREAM_MAX_WINDOW && payload_len == 0;
    }
    if (flags == (MESH_STREAM_FLAG_SYN_ACK | MESH_STREAM_FLAG_ACK)) {
        return port >= 1 && seq == 0 && ack_next == 1 && sack_bits == 0 &&
               rwnd_segs <= MESH_STREAM_MAX_WINDOW && payload_len == 0;
    }
    if (flags == MESH_STREAM_FLAG_ACK) {
        return port == 0 && seq <= MESH_STREAM_MAX_SEGS &&
               ack_next <= MESH_STREAM_MAX_SEGS &&
               rwnd_segs <= MESH_STREAM_MAX_WINDOW && payload_len == 0;
    }
    if (flags == (MESH_STREAM_FLAG_ACK | MESH_STREAM_FLAG_WIN_PROBE)) {
        return port == 0 && seq <= MESH_STREAM_MAX_SEGS &&
               ack_next <= MESH_STREAM_MAX_SEGS &&
               rwnd_segs <= MESH_STREAM_MAX_WINDOW && payload_len == 0;
    }
    if (flags == (MESH_STREAM_FLAG_FIN | MESH_STREAM_FLAG_ACK)) {
        return port == 0 && seq >= 1 && seq < MESH_STREAM_MAX_SEGS &&
               ack_next <= MESH_STREAM_MAX_SEGS &&
               rwnd_segs <= MESH_STREAM_MAX_WINDOW && payload_len == 0;
    }
    if (flags == (MESH_STREAM_FLAG_DATA | MESH_STREAM_FLAG_ACK)) {
        return port == 0 && seq >= 1 && seq < MESH_STREAM_MAX_SEGS &&
               ack_next <= MESH_STREAM_MAX_SEGS &&
               rwnd_segs <= MESH_STREAM_MAX_WINDOW && payload_len >= 1 &&
               payload_len <= MESH_STREAM_MAX_PAYLOAD;
    }
    return 0;
}

int mesh_stream_header_check(const mesh_stream_header *h)
{
    if (h->stream_id == 0) {
        return 0;
    }
    return mesh_stream_check_fields(h->flags, h->port, h->seq, h->ack_next,
                                    h->sack_bits, h->rwnd_segs, h->payload_len);
}

mesh_status mesh_stream_header_encode(uint8_t *out,
                                      const mesh_stream_header *h)
{
    if (!mesh_stream_header_check(h)) {
        return MESH_REJECT;
    }
    out[0] = 0x4d;
    out[1] = 0x53;
    out[2] = 0x54;
    out[3] = 0x31;
    out[4] = h->flags;
    out[5] = 0;
    mesh_put_u16(out + 6, h->port);
    mesh_put_u64(out + 8, h->stream_id);
    mesh_put_u32(out + 16, h->seq);
    mesh_put_u32(out + 20, h->ack_next);
    mesh_put_u64(out + 24, h->sack_bits);
    mesh_put_u32(out + 32, h->rwnd_segs);
    return MESH_OK;
}

mesh_status mesh_stream_header_decode(const uint8_t *d, uint32_t len,
                                      mesh_stream_header *h)
{
    uint8_t flags;
    uint16_t port;
    uint64_t stream_id;
    uint32_t seq;
    uint32_t ack_next;
    uint64_t sack_bits;
    uint32_t rwnd_segs;
    uint32_t payload_len;

    if (len < MESH_STREAM_HEADER_SIZE || len > MESH_CHUNK) {
        return MESH_REJECT;
    }
    if (d[0] != 0x4d || d[1] != 0x53 || d[2] != 0x54 || d[3] != 0x31 ||
        d[5] != 0) {
        return MESH_REJECT;
    }
    flags = d[4];
    port = mesh_get_u16(d + 6);
    stream_id = mesh_get_u64(d + 8);
    seq = mesh_get_u32(d + 16);
    ack_next = mesh_get_u32(d + 20);
    sack_bits = mesh_get_u64(d + 24);
    rwnd_segs = mesh_get_u32(d + 32);
    payload_len = len - MESH_STREAM_HEADER_SIZE;

    if (stream_id == 0 ||
        !mesh_stream_check_fields(flags, port, seq, ack_next, sack_bits,
                                  rwnd_segs, payload_len)) {
        return MESH_REJECT;
    }

    h->flags = flags;
    h->port = port;
    h->stream_id = stream_id;
    h->seq = seq;
    h->ack_next = ack_next;
    h->sack_bits = sack_bits;
    h->rwnd_segs = rwnd_segs;
    h->payload_len = payload_len;
    return MESH_OK;
}

int mesh_stream_id_remote_ok(const uint8_t *local_id, const uint8_t *peer_id,
                             uint64_t stream_id)
{
    uint64_t is_odd;

    if (stream_id == 0) {
        return 0;
    }
    is_odd = stream_id & UINT64_C(1);

    /*@ loop invariant 0 <= i <= MESH_ID_SIZE;
        loop invariant \forall integer j; 0 <= j < i ==> local_id[j] == peer_id[j];
        loop assigns i;
        loop variant MESH_ID_SIZE - i; */
    for (uint32_t i = 0; i < MESH_ID_SIZE; i++) {
        if (local_id[i] < peer_id[i]) {
            /* Local is Side A (owns odd stream IDs); remote must use even IDs. */
            return is_odd == 0;
        }
        if (local_id[i] > peer_id[i]) {
            /* Local is Side B (owns even stream IDs); remote must use odd IDs. */
            return is_odd == 1;
        }
    }
    return 0;
}

int mesh_stream_rx_in_window(uint32_t rcv_nxt, uint32_t seq)
{
    if (rcv_nxt < 1 || rcv_nxt > MESH_STREAM_MAX_SEGS) {
        return 0;
    }
    if (seq < 1 || seq >= MESH_STREAM_MAX_SEGS || seq < rcv_nxt) {
        return 0;
    }
    return (seq - rcv_nxt) < MESH_STREAM_MAX_WINDOW;
}

uint32_t mesh_stream_sack_seq(uint32_t ack_next, uint32_t bit_index,
                              uint32_t snd_nxt)
{
    uint32_t target;

    if (ack_next > MESH_STREAM_MAX_SEGS || snd_nxt > MESH_STREAM_MAX_SEGS ||
        bit_index >= 64u) {
        return 0;
    }
    target = ack_next + 1u + bit_index;
    if (target >= snd_nxt || target > MESH_STREAM_MAX_SEGS) {
        return 0;
    }
    return target;
}
