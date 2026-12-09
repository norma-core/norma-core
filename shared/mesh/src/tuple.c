#include "mesh/mesh.h"

mesh_status mesh_tuple_decode(const uint8_t *data, uint32_t len,
                          const mesh_field_spec *schema, uint32_t count,
                          mesh_span *out)
{
    if (len < 2 || len > MESH_FLIGHT_CAP) {
        return MESH_REJECT;
    }
    if (mesh_get_u16(data) != count) {
        return MESH_REJECT;
    }
    uint32_t off = 2;
    /*@ loop invariant 0 <= i <= count;
        loop invariant 2 <= off <= len;
        loop invariant i == 0 ==> off == 2;
        loop invariant i > 0 ==> off == out[i - 1].off + out[i - 1].len;
        loop invariant i > 0 ==> out[0].off == 6;
        loop invariant \forall integer j; 0 <= j < count ==>
          schema[j].min == \at(schema[j].min, Pre);
        loop invariant \forall integer j; 0 <= j < count ==>
          schema[j].max == \at(schema[j].max, Pre);
        loop invariant \forall integer j; 0 <= j < i ==>
          6 <= out[j].off && out[j].off + out[j].len <= len;
        loop invariant \forall integer j; 0 <= j < i ==>
          schema[j].min <= out[j].len <= schema[j].max;
        loop invariant \forall integer j; 0 <= j < i ==>
          mesh_be32(data + (out[j].off - 4)) == out[j].len;
        loop invariant \forall integer j; 0 <= j < i ==>
          schema[j].literal != \null ==>
            \forall integer k; 0 <= k < out[j].len ==>
              data[out[j].off + k] == schema[j].literal[k];
        loop invariant \forall integer j; 0 < j < i ==>
          out[j].off == out[j - 1].off + out[j - 1].len + 4;
        loop assigns i, off, out[0 .. count - 1];
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        if (len - off < 4) {
            return MESH_REJECT;
        }
        uint32_t size = mesh_get_u32(data + off);
        off += 4;
        if (size < schema[i].min || size > schema[i].max || size > len - off) {
            return MESH_REJECT;
        }
        if (schema[i].literal != 0 &&
            !mesh_equal(data + off, schema[i].literal, size)) {
            return MESH_REJECT;
        }
        out[i].off = off;
        out[i].len = size;
        /*@ assert schema_kept: \forall integer j; 0 <= j < count ==>
              schema[j].min == \at(schema[j].min, Pre) &&
              schema[j].max == \at(schema[j].max, Pre); */
        off += size;
    }
    if (off != len) {
        return MESH_REJECT;
    }
    return MESH_OK;
}

mesh_status mesh_tuple_encode(uint8_t *out, uint32_t cap, const mesh_slice *fields,
                          uint32_t count, uint32_t limit, uint32_t *written)
{
    uint32_t bound = limit < cap ? limit : cap;
    if (count > 0xffffu || bound < 2) {
        return MESH_REJECT;
    }
    mesh_put_u16(out, (uint16_t)count);
    uint32_t off = 2;
    /*@ loop invariant 0 <= i <= count;
        loop invariant 2 <= off <= bound;
        loop invariant mesh_be16(out) == count;
        loop assigns i, off, out[2 .. cap - 1];
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        uint32_t n = fields[i].len;
        if (bound - off < 4 || n > bound - off - 4) {
            return MESH_REJECT;
        }
        mesh_put_u32(out + off, n);
        off += 4;
        mesh_copy(out + off, fields[i].ptr, n);
        off += n;
    }
    *written = off;
    return MESH_OK;
}
