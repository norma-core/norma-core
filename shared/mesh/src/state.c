#include "mesh/mesh.h"

void mesh_replay_init(mesh_replay *s)
{
    s->highest = 0;
    s->nonempty = 0;
    /*@ loop invariant 0 <= i <= MESH_REPLAY_WIDTH;
        loop invariant \forall integer j; 0 <= j < i ==> s->slot[j] == 0;
        loop assigns i, s->slot[0 .. MESH_REPLAY_WIDTH - 1];
        loop variant MESH_REPLAY_WIDTH - i; */
    for (uint32_t i = 0; i < MESH_REPLAY_WIDTH; i++) {
        s->slot[i] = 0;
    }
}

mesh_status mesh_replay_commit(mesh_replay *s, uint64_t number, uint64_t limit)
{
    if (number >= limit) {
        return MESH_REJECT;
    }
    uint32_t i = (uint32_t)(number % MESH_REPLAY_WIDTH);
    if (!s->nonempty) {
        s->slot[i] = number + 1;
        s->highest = number;
        s->nonempty = 1;
        return MESH_OK;
    }
    if (s->highest >= limit) {
        return MESH_REJECT;
    }
    if (number > s->highest) {
        s->slot[i] = number + 1;
        s->highest = number;
        return MESH_OK;
    }
    if (s->highest - number >= MESH_REPLAY_WIDTH) {
        return MESH_REJECT;
    }
    if (s->slot[i] == number + 1) {
        return MESH_REJECT;
    }
    s->slot[i] = number + 1;
    return MESH_OK;
}

void mesh_send_init(mesh_send *s, uint64_t limit)
{
    s->limit = limit;
    s->next = 0;
}

mesh_status mesh_send_reserve(mesh_send *s, uint32_t count, uint64_t *base)
{
    if (count < 1 || count > MESH_MAX_FRAGMENTS || count > s->limit - s->next) {
        return MESH_REJECT;
    }
    *base = s->next;
    s->next += count;
    return MESH_OK;
}

uint64_t mesh_send_remaining(const mesh_send *s)
{
    return s->limit - s->next;
}

void mesh_aggregate_init(mesh_aggregate *a, uint64_t limit)
{
    a->limit = limit;
    a->attempts = 0;
}

void mesh_verify_init(mesh_verify *v, uint64_t limit)
{
    v->limit = limit;
    v->failed = 0;
    v->pending = 0;
}

mesh_status mesh_verify_begin(mesh_verify *v, mesh_aggregate *a)
{
    if (v->pending >= v->limit - v->failed || a->attempts >= a->limit) {
        return MESH_REJECT;
    }
    a->attempts += 1;
    v->pending += 1;
    return MESH_OK;
}

void mesh_verify_end(mesh_verify *v, int success)
{
    v->pending -= 1;
    if (!success) {
        v->failed += 1;
    }
}
