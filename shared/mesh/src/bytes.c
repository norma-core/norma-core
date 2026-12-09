#include "mesh/mesh.h"

uint16_t mesh_get_u16(const uint8_t *p)
{
    return (uint16_t)((uint32_t)p[0] * 256u + p[1]);
}

uint32_t mesh_get_u32(const uint8_t *p)
{
    return (uint32_t)mesh_get_u16(p) * 65536u + mesh_get_u16(p + 2);
}

uint64_t mesh_get_u64(const uint8_t *p)
{
    return (uint64_t)mesh_get_u32(p) * UINT64_C(4294967296) + mesh_get_u32(p + 4);
}

void mesh_put_u16(uint8_t *p, uint16_t v)
{
    p[0] = (uint8_t)(v / 256u);
    p[1] = (uint8_t)(v % 256u);
}

void mesh_put_u32(uint8_t *p, uint32_t v)
{
    mesh_put_u16(p, (uint16_t)(v / 65536u));
    mesh_put_u16(p + 2, (uint16_t)(v % 65536u));
}

void mesh_put_u64(uint8_t *p, uint64_t v)
{
    mesh_put_u32(p, (uint32_t)(v / UINT64_C(4294967296)));
    mesh_put_u32(p + 4, (uint32_t)(v % UINT64_C(4294967296)));
}

int mesh_equal(const uint8_t *a, const uint8_t *b, uint32_t n)
{
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==> a[j] == b[j];
        loop assigns i;
        loop variant n - i; */
    for (uint32_t i = 0; i < n; i++) {
        if (a[i] != b[i]) {
            return 0;
        }
    }
    return 1;
}

int mesh_is_zero(const uint8_t *p, uint32_t n)
{
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==> p[j] == 0;
        loop assigns i;
        loop variant n - i; */
    for (uint32_t i = 0; i < n; i++) {
        if (p[i] != 0) {
            return 0;
        }
    }
    return 1;
}

void mesh_copy(uint8_t *dst, const uint8_t *src, uint32_t n)
{
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==> dst[j] == src[j];
        loop assigns i, dst[0 .. n - 1];
        loop variant n - i; */
    for (uint32_t i = 0; i < n; i++) {
        dst[i] = src[i];
    }
}
