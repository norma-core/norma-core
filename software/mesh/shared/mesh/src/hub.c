#include "internal.h"
#include "mesh/crypto.h"

uint32_t mesh_route(const mesh_link *links, uint32_t count, const uint8_t *d,
                    uint32_t len, const uint8_t *path, uint32_t path_len)
{
    /*@ loop invariant 0 <= i <= count;
        loop assigns i;
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        if (mesh_link_wants(&links[i], d, len, path, path_len)) {
            return i;
        }
    }
    return MESH_NO_LINK;
}

uint32_t mesh_route_m1(const mesh_link *links, uint32_t count,
                       const uint8_t *m1)
{
    const uint8_t *association =
        m1 + MESH_M1_HEADER_OFFSET + MESH_HEADER_ASSOCIATION_OFFSET;

    /*@ loop invariant 0 <= i <= count;
        loop assigns i;
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        if (links[i].local_is_a == 0 &&
            mesh_equal(links[i].pair.association, association, MESH_ID_SIZE)) {
            return i;
        }
    }
    return MESH_NO_LINK;
}

/* 1 when at least one link answers handshakes (side B). */
/*@ requires mesh_links_valid(links, count);
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_has_responder(const mesh_link *links, uint32_t count)
{
    /*@ loop invariant 0 <= i <= count;
        loop assigns i;
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        if (links[i].local_is_a == 0) {
            return 1;
        }
    }
    return 0;
}

mesh_status mesh_node_probe(mesh_node *n, const uint8_t *d, uint32_t len,
                            const uint8_t *path, uint32_t path_len,
                            uint8_t *reply, uint32_t *reply_len, uint64_t now)
{
    if (mesh_probe_check(d, len) != MESH_OK ||
        mesh_rate_bucket_take(&n->cookie_work, 1u, now) != MESH_OK ||
        mesh_cookie_keys_refresh(&n->cookies, now) != MESH_OK ||
        mesh_cookie_issue(&n->cookies, reply, d, len, n->node_id, n->boot_id,
                          path, path_len, now) != MESH_OK) {
        return MESH_REJECT;
    }
    *reply_len = MESH_PROBE_SIZE;
    return MESH_OK;
}

void mesh_pool_init(mesh_entry *pool, uint32_t count)
{
    /*@ loop invariant 0 <= i <= count;
        loop invariant \forall integer j; 0 <= j < i ==>
          mesh_entry_valid(pool + j) && pool[j].a.active == 0 &&
          pool[j].a.complete == 0 && pool[j].path_len == 0;
        loop assigns i, pool[0 .. count - 1];
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        mesh_assembly_reset(&pool[i].a);
        pool[i].path_len = 0;
    }
}

void mesh_pool_release(mesh_entry *pool, uint32_t count, uint32_t index)
{
    (void)count;
    mesh_assembly_reset(&pool[index].a);
    pool[index].path_len = 0;
}

/* 1 while a reassembly is in progress in the entry. */
/*@ requires mesh_entry_valid(e);
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_entry_live(const mesh_entry *e, uint64_t now)
{
    return e->a.active && !e->a.complete && now < e->a.deadline ? 1 : 0;
}

/*@ requires mesh_entry_valid(e);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_entry_on_path(const mesh_entry *e, const uint8_t *path,
                              uint32_t path_len)
{
    if (e->path_len != path_len) {
        return 0;
    }
    return mesh_equal(e->path, path, path_len) ? 1 : 0;
}

/* Starts a reassembly in entry `index` for the flight this fragment names. */
/*@ requires mesh_pool_valid(pool, count);
    requires index < count;
    requires MESH_FRAGMENT_HEADER_SIZE <= len;
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(pool + (0 .. count - 1), d + (0 .. len - 1));
    requires \separated(pool + (0 .. count - 1), path + (0 .. path_len - 1));
    assigns pool[index];
    ensures mesh_pool_valid(pool, count);
    ensures pool[index].a.active == 1 && pool[index].a.flight == 1; */
static void mesh_pool_claim(mesh_entry *pool, uint32_t count, uint32_t index,
                            const uint8_t *d, uint32_t len,
                            const uint8_t *path, uint32_t path_len,
                            uint64_t deadline)
{
    (void)count;
    (void)len;
    (void)mesh_assembly_start(&pool[index].a, 1, d + MESH_FRAGMENT_NA_OFFSET,
                              d + MESH_FRAGMENT_COMMITMENT_OFFSET, deadline);
    mesh_copy(pool[index].path, path, path_len);
    pool[index].path_len = path_len;
}

/*@ requires mesh_pool_valid(pool, count);
    requires at < count;
    requires \valid_read(d + (0 .. len - 1));
    requires \separated(pool + (0 .. count - 1), d + (0 .. len - 1));
    assigns pool[at];
    ensures mesh_pool_valid(pool, count);
    ensures \result == MESH_NO_ENTRY || \result == at;
    ensures \result == at ==> pool[at].a.active == 1 &&
      pool[at].a.flight == \old(pool[at].a.flight); */
static uint32_t mesh_pool_put(mesh_entry *pool, uint32_t count, uint32_t at,
                              const uint8_t *d, uint32_t len, uint64_t now)
{
    (void)count;
    return mesh_assembly_add(&pool[at].a, d, len, now) == MESH_OK
               ? at
               : MESH_NO_ENTRY;
}

uint32_t mesh_pool_add(mesh_entry *pool, uint32_t count, uint32_t per_path,
                       const uint8_t *d, uint32_t len, const uint8_t *path,
                       uint32_t path_len, uint64_t now)
{
    mesh_fragment f;
    uint32_t spare = count;
    uint32_t same = 0;

    if (mesh_fragment_decode(d, len, &f) != MESH_OK || f.flight != 1) {
        return MESH_NO_ENTRY;
    }
    /*@ loop invariant 0 <= i <= count;
        loop invariant spare <= count && same <= i;
        loop assigns i, spare, same;
        loop variant count - i; */
    for (uint32_t i = 0; i < count; i++) {
        if (!mesh_entry_live(&pool[i], now)) {
            if (spare == count) {
                spare = i;
            }
        } else if (mesh_entry_on_path(&pool[i], path, path_len)) {
            if (pool[i].a.flight == 1 &&
                mesh_equal(pool[i].a.na, d + MESH_FRAGMENT_NA_OFFSET,
                           MESH_NONCE_SIZE) &&
                mesh_equal(pool[i].a.commitment,
                           d + MESH_FRAGMENT_COMMITMENT_OFFSET,
                           MESH_HASH_SIZE)) {
                return mesh_pool_put(pool, count, i, d, len, now);
            }
            same += 1;
        }
    }
    if (spare == count || same >= per_path) {
        return MESH_NO_ENTRY;
    }
    mesh_pool_claim(pool, count, spare, d, len, path, path_len,
                    now > UINT64_MAX - MESH_ASSEMBLY_MS
                        ? UINT64_MAX
                        : now + MESH_ASSEMBLY_MS);
    if (mesh_pool_put(pool, count, spare, d, len, now) == MESH_NO_ENTRY) {
        mesh_pool_release(pool, count, spare);
        return MESH_NO_ENTRY;
    }
    return spare;
}

/* The functions below each take one step of mesh_hub_receive and carry the
   well-formedness of the node, of every link and of the pool across it.
   Named separation predicates keep per-field separated() facts intact past
   Qed simplification when framing links[i] against a modified links[k]. */

/*@
  predicate mesh_sep64(uint64_t *p, mesh_link *target, mesh_node *n) =
    \separated(p, target) && \separated(p, n) && \separated(p, &n->work) &&
    \separated(p, &n->cookie_work) && \separated(p, &n->failures);

  predicate mesh_sep32(uint32_t *p, mesh_link *target, mesh_node *n,
                       uint32_t *p1) =
    \separated(p, target) && \separated(p, n) && \separated(p, &n->work) &&
    \separated(p, &n->cookie_work) && \separated(p, p1);

  predicate mesh_sep8(uint8_t *p, mesh_link *target, uint8_t *pt, integer cap,
                      uint8_t *event) =
    \separated(p, target) && \separated(p, pt + (0 .. cap - 1)) &&
    \separated(p, event);

  predicate mesh_replay_sep(mesh_replay *r, mesh_link *target, mesh_node *n,
                            uint32_t *p1) =
    mesh_sep64(&r->highest, target, n) &&
    mesh_sep32(&r->nonempty, target, n, p1) &&
    (\forall integer m; 0 <= m < MESH_REPLAY_WIDTH ==>
       mesh_sep64(&r->slot[m], target, n));

  predicate mesh_slot_sep(mesh_slot *t, mesh_link *target, mesh_node *n) =
    mesh_sep64(&t->send.limit, target, n) &&
    mesh_sep64(&t->send.next, target, n) &&
    mesh_sep64(&t->verify.limit, target, n) &&
    mesh_sep64(&t->verify.failed, target, n) &&
    mesh_sep64(&t->verify.pending, target, n);

  predicate mesh_link_sep_head(mesh_link *l, mesh_link *target, mesh_node *n,
                               uint8_t *pt, integer cap, uint32_t *pt_len,
                               uint8_t *event) =
    mesh_sep8(&l->local_is_a, target, pt, cap, event) &&
    mesh_sep8(&l->phase, target, pt, cap, event) &&
    mesh_sep8(&l->out_flight, target, pt, cap, event) &&
    mesh_sep8(&l->out_index, target, pt, cap, event) &&
    mesh_sep8(&l->out_count, target, pt, cap, event) &&
    mesh_sep8(&l->ack_due, target, pt, cap, event) &&
    mesh_sep32(&l->path_len, target, n, pt_len);

  predicate mesh_link_sep_in(mesh_link *l, mesh_link *target, uint8_t *pt,
                             integer cap, uint8_t *event) =
    mesh_sep8(&l->in.active, target, pt, cap, event) &&
    mesh_sep8(&l->in.complete, target, pt, cap, event) &&
    mesh_sep8(&l->in.flight, target, pt, cap, event) &&
    mesh_sep8(&l->in.count, target, pt, cap, event) &&
    \separated(&l->in.total, target);

  predicate mesh_link_sep_sess(mesh_link *l, mesh_link *target, uint8_t *pt,
                               integer cap, uint8_t *event) =
    mesh_sep8(&l->session.current, target, pt, cap, event) &&
    mesh_sep8(&l->session.candidate, target, pt, cap, event) &&
    mesh_sep8(&l->session.previous, target, pt, cap, event) &&
    mesh_sep8(&l->session.local_is_a, target, pt, cap, event);

  predicate mesh_entry_sep_path(mesh_entry *e, mesh_link *target, mesh_node *n,
                                uint32_t *pt_len) =
    mesh_sep32(&e->path_len, target, n, pt_len) &&
    \separated(&e->a.total, target);

  predicate mesh_entry_sep_a(mesh_entry *e, mesh_link *target, uint8_t *pt,
                             integer cap, uint8_t *event) =
    mesh_sep8(&e->a.active, target, pt, cap, event) &&
    mesh_sep8(&e->a.complete, target, pt, cap, event) &&
    mesh_sep8(&e->a.flight, target, pt, cap, event) &&
    mesh_sep8(&e->a.count, target, pt, cap, event);
*/

/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires \valid(p);
    requires \separated(p, n, links + (0 .. count - 1),
                        pool + (0 .. pool_count - 1));
    assigns *p;
    ensures mesh_hub_valid(n, links, count, pool, pool_count) && *p == v; */
static void mesh_hub_put32(const mesh_node *n, const mesh_link *links,
                           uint32_t count, const mesh_entry *pool,
                           uint32_t pool_count, uint32_t *p, uint32_t v)
{
    (void)n;
    (void)links;
    (void)count;
    (void)pool;
    (void)pool_count;
    *p = v;
    /*@ assert \forall integer i; 0 <= i < count ==> \separated(p, links + i); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid{Pre}(&links[i].session.slot[0].replay) &&
          mesh_replay_valid{Pre}(&links[i].session.slot[1].replay) &&
          mesh_replay_valid{Pre}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay) &&
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay) &&
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[0].replay) &&
          mesh_replay_valid(&links[i].session.slot[1].replay) &&
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[0]) &&
          mesh_slot_valid(&links[i].session.slot[1]) &&
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid{Pre}(links + i); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert mesh_node_valid(n); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
}

/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires \valid(p);
    requires \separated(p, n, links + (0 .. count - 1),
                        pool + (0 .. pool_count - 1));
    assigns *p;
    ensures mesh_hub_valid(n, links, count, pool, pool_count) && *p == v; */
static void mesh_hub_put8(const mesh_node *n, const mesh_link *links,
                          uint32_t count, const mesh_entry *pool,
                          uint32_t pool_count, uint8_t *p, uint8_t v)
{
    (void)n;
    (void)links;
    (void)count;
    (void)pool;
    (void)pool_count;
    *p = v;
}

/* A handshake datagram (cookie or fragment 2..4) belongs to link k. */
/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires k < count;
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(event);
    requires \separated(event, n, links + (0 .. count - 1),
                        pool + (0 .. pool_count - 1));
    requires \separated(d + (0 .. len - 1), links + (0 .. count - 1), event);
    requires \separated(path + (0 .. path_len - 1), links + (0 .. count - 1),
                        event);
    assigns n->work, n->cookie_work.tokens, n->cookie_work.last, links[k],
            *event;
    ensures mesh_hub_valid(n, links, count, pool, pool_count);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_FLOOR ||
      *event == MESH_LINK_CONNECTED; */
static mesh_status mesh_hub_step(mesh_node *n, mesh_link *links, uint32_t count,
        mesh_entry *pool, uint32_t pool_count, uint32_t k, const uint8_t *d,
        uint32_t len, const uint8_t *path, uint32_t path_len, uint8_t *event,
        uint64_t now)
{
    (void)pool;
    (void)pool_count;
    (void)count;
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_valid(links + i) &&
          mesh_assembly_valid(&links[i].in) &&
          mesh_session_valid(&links[i].session) &&
          mesh_slot_valid(&links[i].session.slot[0]) &&
          mesh_slot_valid(&links[i].session.slot[1]) &&
          mesh_slot_valid(&links[i].session.slot[2]) &&
          mesh_replay_valid(&links[i].session.slot[0].replay) &&
          mesh_replay_valid(&links[i].session.slot[1].replay) &&
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_valid(pool + j); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[0].replay, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[1].replay, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[2].replay, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[0], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[1], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[2], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_head(links + i, links + k, n, event, 0, &n->work.capacity, event); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_in(links + i, links + k, event, 0, event); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_sess(links + i, links + k, event, 0, event); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_sep_path(pool + j, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_sep_a(pool + j, links + k, event, 0, event); */
    mesh_status result =
        mesh_link_step(n, &links[k], d, len, path, path_len, event, now);
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].in.active == \at(links[i].in.active, Pre) &&
          links[i].in.complete == \at(links[i].in.complete, Pre) &&
          links[i].in.flight == \at(links[i].in.flight, Pre) &&
          links[i].in.count == \at(links[i].in.count, Pre) &&
          links[i].in.total == \at(links[i].in.total, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].local_is_a == \at(links[i].local_is_a, Pre) &&
          links[i].phase == \at(links[i].phase, Pre) &&
          links[i].out_flight == \at(links[i].out_flight, Pre) &&
          links[i].out_index == \at(links[i].out_index, Pre) &&
          links[i].out_count == \at(links[i].out_count, Pre) &&
          links[i].ack_due == \at(links[i].ack_due, Pre) &&
          links[i].path_len == \at(links[i].path_len, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_link_valid(links + k); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_valid(pool + j); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
    /*@ assert mesh_node_valid(n); */
    return result;
}

/* A record datagram belongs to link k. */
/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires k < count;
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(pt + (0 .. cap - 1));
    requires \valid(pt_len);
    requires \valid(event);
    requires \separated(n, links + (0 .. count - 1), pool + (0 .. pool_count - 1),
                        pt + (0 .. cap - 1), pt_len, event);
    requires \separated(d + (0 .. len - 1), n, links + (0 .. count - 1),
                        pool + (0 .. pool_count - 1), pt + (0 .. cap - 1),
                        pt_len, event);
    requires \separated(path + (0 .. path_len - 1), n, links + (0 .. count - 1),
                        pool + (0 .. pool_count - 1), pt + (0 .. cap - 1),
                        pt_len, event);
    assigns n->failures, links[k], pt[0 .. cap - 1], *pt_len, *event;
    ensures mesh_hub_valid(n, links, count, pool, pool_count);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_DATA ||
      *event == MESH_LINK_CONNECTED || *event == MESH_LINK_MIGRATED ||
      *event == MESH_LINK_CLOSED;
    ensures *pt_len == \old(*pt_len) || *pt_len <= cap; */
static mesh_status mesh_hub_record(mesh_node *n, mesh_link *links,
        uint32_t count, mesh_entry *pool, uint32_t pool_count, uint32_t k,
        const uint8_t *d, uint32_t len, const uint8_t *path,
        uint32_t path_len, uint8_t *pt, uint32_t cap, uint32_t *pt_len,
        uint8_t *event, uint64_t now)
{
    (void)pool;
    (void)pool_count;
    (void)count;
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_valid(links + i) &&
          mesh_assembly_valid(&links[i].in) &&
          mesh_session_valid(&links[i].session) &&
          mesh_slot_valid(&links[i].session.slot[0]) &&
          mesh_slot_valid(&links[i].session.slot[1]) &&
          mesh_slot_valid(&links[i].session.slot[2]) &&
          mesh_replay_valid(&links[i].session.slot[0].replay) &&
          mesh_replay_valid(&links[i].session.slot[1].replay) &&
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_valid(pool + j) && mesh_assembly_valid(&pool[j].a); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[0].replay, links + k, n, pt_len); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[1].replay, links + k, n, pt_len); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[2].replay, links + k, n, pt_len); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[0], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[1], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[2], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_head(links + i, links + k, n, pt, cap, pt_len, event); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_in(links + i, links + k, pt, cap, event); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_sess(links + i, links + k, pt, cap, event); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_sep_path(pool + j, links + k, n, pt_len); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_sep_a(pool + j, links + k, pt, cap, event); */
    mesh_status result = mesh_link_record(n, &links[k], d, len, path, path_len,
                                          pt, cap, pt_len, event, now);
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.current == \at(links[i].session.current, Pre) &&
          links[i].session.candidate == \at(links[i].session.candidate, Pre) &&
          links[i].session.previous == \at(links[i].session.previous, Pre) &&
          links[i].session.local_is_a == \at(links[i].session.local_is_a, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].in.active == \at(links[i].in.active, Pre) &&
          links[i].in.complete == \at(links[i].in.complete, Pre) &&
          links[i].in.flight == \at(links[i].in.flight, Pre) &&
          links[i].in.count == \at(links[i].in.count, Pre) &&
          links[i].in.total == \at(links[i].in.total, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].local_is_a == \at(links[i].local_is_a, Pre) &&
          links[i].phase == \at(links[i].phase, Pre) &&
          links[i].out_flight == \at(links[i].out_flight, Pre) &&
          links[i].out_index == \at(links[i].out_index, Pre) &&
          links[i].out_count == \at(links[i].out_count, Pre) &&
          links[i].ack_due == \at(links[i].ack_due, Pre) &&
          links[i].path_len == \at(links[i].path_len, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_link_valid(links + k); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          pool[j].path_len == \at(pool[j].path_len, Pre) &&
          pool[j].a.active == \at(pool[j].a.active, Pre) &&
          pool[j].a.complete == \at(pool[j].a.complete, Pre) &&
          pool[j].a.flight == \at(pool[j].a.flight, Pre) &&
          pool[j].a.count == \at(pool[j].a.count, Pre) &&
          pool[j].a.total == \at(pool[j].a.total, Pre); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_valid(pool + j); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
    /*@ assert mesh_node_valid(n); */
    return result;
}

/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(reply + (0 .. 159));
    requires \valid(reply_len);
    requires \separated(reply + (0 .. 159), reply_len, n,
                        links + (0 .. count - 1), pool + (0 .. pool_count - 1));
    requires \separated(d + (0 .. len - 1), n, reply + (0 .. 159), reply_len);
    requires \separated(path + (0 .. path_len - 1), n, reply + (0 .. 159),
                        reply_len);
    assigns n->cookie_work.tokens, n->cookie_work.last, n->cookies,
            reply[0 .. 159], *reply_len;
    ensures mesh_hub_valid(n, links, count, pool, pool_count);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> *reply_len == 160;
    ensures \result == MESH_REJECT ==> *reply_len == \old(*reply_len); */
static mesh_status mesh_hub_probe(mesh_node *n, mesh_link *links, uint32_t count,
        mesh_entry *pool, uint32_t pool_count, const uint8_t *d, uint32_t len,
        const uint8_t *path, uint32_t path_len, uint8_t *reply,
        uint32_t *reply_len, uint64_t now)
{
    (void)links;
    (void)count;
    (void)pool;
    (void)pool_count;
    mesh_status result =
        mesh_node_probe(n, d, len, path, path_len, reply, reply_len, now);
    /*@ assert \forall integer i; 0 <= i < count ==>
          \separated(links + i, n, reply + (0 .. 159), reply_len); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid{Pre}(&links[i].session.slot[0]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[1]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid{Pre}(links + i); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert mesh_node_valid(n); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
    return result;
}

/* 1 when d is a syntactically valid fragment of flight 1. */
/*@ requires \valid_read(d + (0 .. len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_is_m1_fragment(const uint8_t *d, uint32_t len)
{
    mesh_fragment f;
    return mesh_fragment_decode(d, len, &f) == MESH_OK && f.flight == 1 ? 1 : 0;
}

/* Pays for and runs the cookie check of an M1 fragment using cookie_work,
   after cheap syntax validation, leaving n->work untouched. */
/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    assigns n->cookie_work.tokens, n->cookie_work.last;
    ensures mesh_hub_valid(n, links, count, pool, pool_count);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_hub_cookie(mesh_node *n, mesh_link *links, uint32_t count,
        mesh_entry *pool, uint32_t pool_count, const uint8_t *d, uint32_t len,
        const uint8_t *path, uint32_t path_len, uint64_t now)
{
    (void)links;
    (void)count;
    (void)pool;
    (void)pool_count;
    if (!mesh_is_m1_fragment(d, len) ||
        mesh_rate_bucket_take(&n->cookie_work, 1u, now) != MESH_OK) {
        /*@ assert \forall integer i; 0 <= i < count ==>
              \separated(links + i, &n->cookie_work); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_slot_valid{Pre}(&links[i].session.slot[0]) &&
              mesh_slot_valid{Pre}(&links[i].session.slot[1]) &&
              mesh_slot_valid{Pre}(&links[i].session.slot[2]); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_replay_valid(&links[i].session.slot[0].replay); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_replay_valid(&links[i].session.slot[1].replay); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_replay_valid(&links[i].session.slot[2].replay); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
              links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
              links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
              links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
              links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
              links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
              links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
              links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
              links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
              links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
              links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
              links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
              links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_slot_valid(&links[i].session.slot[0]); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_slot_valid(&links[i].session.slot[1]); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_slot_valid(&links[i].session.slot[2]); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_session_valid(&links[i].session); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_link_valid{Pre}(links + i); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_assembly_valid(&links[i].in); */
        /*@ assert \forall integer i; 0 <= i < count ==>
              mesh_link_valid(links + i); */
        /*@ assert mesh_links_valid(links, count); */
        /*@ assert mesh_node_valid(n); */
        /*@ assert mesh_pool_valid(pool, pool_count); */
        return MESH_REJECT;
    }
    mesh_status result = mesh_cookie_verify(&n->cookies, d, len, n->node_id,
                                            n->boot_id, path, path_len, now);
    /*@ assert \forall integer i; 0 <= i < count ==>
          \separated(links + i, &n->cookie_work); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid{Pre}(&links[i].session.slot[0]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[1]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid{Pre}(links + i); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert mesh_node_valid(n); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
    return result;
}

/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(d + (0 .. len - 1), pool + (0 .. pool_count - 1));
    requires \separated(path + (0 .. path_len - 1),
                        pool + (0 .. pool_count - 1));
    assigns pool[0 .. pool_count - 1];
    ensures mesh_hub_valid(n, links, count, pool, pool_count);
    ensures \result == MESH_NO_ENTRY || \result < pool_count; */
static uint32_t mesh_hub_pool(mesh_node *n, mesh_link *links, uint32_t count,
        mesh_entry *pool, uint32_t pool_count, uint32_t per_path,
        const uint8_t *d, uint32_t len, const uint8_t *path, uint32_t path_len,
        uint64_t now)
{
    (void)n;
    (void)links;
    (void)count;
    uint32_t result = mesh_pool_add(pool, pool_count, per_path, d, len, path,
                                    path_len, now);
    /*@ assert \forall integer i; 0 <= i < count ==>
          \separated(links + i, pool + (0 .. pool_count - 1)); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid{Pre}(&links[i].session.slot[0]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[1]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid{Pre}(links + i); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert mesh_node_valid(n); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
    return result;
}

/* The whole M1 in pool entry `entry` goes to link k. */
/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires k < count && entry < pool_count;
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(event);
    requires \separated(event, n, links + (0 .. count - 1),
                        pool + (0 .. pool_count - 1));
    requires \separated(path + (0 .. path_len - 1), links + (0 .. count - 1),
                        event);
    assigns n->work, n->cookie_work.tokens, n->cookie_work.last, links[k],
            *event;
    ensures mesh_hub_valid(n, links, count, pool, pool_count);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_FLOOR; */
static mesh_status mesh_hub_accept(mesh_node *n, mesh_link *links, uint32_t count,
        mesh_entry *pool, uint32_t pool_count, uint32_t k, uint32_t entry,
        const uint8_t *path, uint32_t path_len, uint8_t *event, uint64_t now)
{
    (void)count;
    (void)pool_count;
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_valid(links + i) &&
          mesh_assembly_valid(&links[i].in) &&
          mesh_session_valid(&links[i].session) &&
          mesh_slot_valid(&links[i].session.slot[0]) &&
          mesh_slot_valid(&links[i].session.slot[1]) &&
          mesh_slot_valid(&links[i].session.slot[2]) &&
          mesh_replay_valid(&links[i].session.slot[0].replay) &&
          mesh_replay_valid(&links[i].session.slot[1].replay) &&
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_valid(pool + j); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[0].replay, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[1].replay, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_sep(&links[i].session.slot[2].replay, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[0], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[1], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_sep(&links[i].session.slot[2], links + k, n); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_head(links + i, links + k, n, event, 0, &n->work.capacity, event); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_in(links + i, links + k, event, 0, event); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_sep_sess(links + i, links + k, event, 0, event); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_sep_path(pool + j, links + k, n, &n->work.capacity); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_sep_a(pool + j, links + k, event, 0, event); */
    mesh_status result = mesh_link_accept_m1(n, &links[k], pool[entry].a.data,
                                             path, path_len, event, now);
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].in.active == \at(links[i].in.active, Pre) &&
          links[i].in.complete == \at(links[i].in.complete, Pre) &&
          links[i].in.flight == \at(links[i].in.flight, Pre) &&
          links[i].in.count == \at(links[i].in.count, Pre) &&
          links[i].in.total == \at(links[i].in.total, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          links[i].local_is_a == \at(links[i].local_is_a, Pre) &&
          links[i].phase == \at(links[i].phase, Pre) &&
          links[i].out_flight == \at(links[i].out_flight, Pre) &&
          links[i].out_index == \at(links[i].out_index, Pre) &&
          links[i].out_count == \at(links[i].out_count, Pre) &&
          links[i].ack_due == \at(links[i].ack_due, Pre) &&
          links[i].path_len == \at(links[i].path_len, Pre); */
    /*@ assert \forall integer i; 0 <= i < count && i != k ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_link_valid(links + k); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert \forall integer j; 0 <= j < pool_count ==>
          mesh_entry_valid(pool + j); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
    /*@ assert mesh_node_valid(n); */
    return result;
}

/*@ requires mesh_hub_valid(n, links, count, pool, pool_count);
    requires entry < pool_count;
    assigns pool[entry];
    ensures mesh_hub_valid(n, links, count, pool, pool_count); */
static void mesh_hub_release(mesh_node *n, mesh_link *links, uint32_t count,
        mesh_entry *pool, uint32_t pool_count, uint32_t entry)
{
    (void)n;
    (void)links;
    (void)count;
    mesh_pool_release(pool, pool_count, entry);
    /*@ assert \forall integer i; 0 <= i < count ==>
          \separated(links + i, pool + entry); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid{Pre}(&links[i].session.slot[0]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[1]) &&
          mesh_slot_valid{Pre}(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_same{Pre, Here}(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[0].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[1].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_replay_valid(&links[i].session.slot[2].replay); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[0].send.limit == \at(links[i].session.slot[0].send.limit, Pre) &&
          links[i].session.slot[0].send.next == \at(links[i].session.slot[0].send.next, Pre) &&
          links[i].session.slot[0].verify.limit == \at(links[i].session.slot[0].verify.limit, Pre) &&
          links[i].session.slot[0].verify.failed == \at(links[i].session.slot[0].verify.failed, Pre) &&
          links[i].session.slot[0].verify.pending == \at(links[i].session.slot[0].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[1].send.limit == \at(links[i].session.slot[1].send.limit, Pre) &&
          links[i].session.slot[1].send.next == \at(links[i].session.slot[1].send.next, Pre) &&
          links[i].session.slot[1].verify.limit == \at(links[i].session.slot[1].verify.limit, Pre) &&
          links[i].session.slot[1].verify.failed == \at(links[i].session.slot[1].verify.failed, Pre) &&
          links[i].session.slot[1].verify.pending == \at(links[i].session.slot[1].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          links[i].session.slot[2].send.limit == \at(links[i].session.slot[2].send.limit, Pre) &&
          links[i].session.slot[2].send.next == \at(links[i].session.slot[2].send.next, Pre) &&
          links[i].session.slot[2].verify.limit == \at(links[i].session.slot[2].verify.limit, Pre) &&
          links[i].session.slot[2].verify.failed == \at(links[i].session.slot[2].verify.failed, Pre) &&
          links[i].session.slot[2].verify.pending == \at(links[i].session.slot[2].verify.pending, Pre); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[0]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[1]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_slot_valid(&links[i].session.slot[2]); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_session_valid(&links[i].session); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid{Pre}(links + i); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_assembly_valid(&links[i].in); */
    /*@ assert \forall integer i; 0 <= i < count ==>
          mesh_link_valid(links + i); */
    /*@ assert mesh_links_valid(links, count); */
    /*@ assert mesh_node_valid(n); */
    /*@ assert mesh_pool_valid(pool, pool_count); */
}

mesh_status mesh_hub_receive(mesh_node *n, mesh_link *links, uint32_t count,
                             mesh_entry *pool, uint32_t pool_count,
                             uint32_t per_path, const uint8_t *d, uint32_t len,
                             const uint8_t *path, uint32_t path_len,
                             uint8_t *pt, uint32_t cap, uint32_t *pt_len,
                             uint8_t *reply, uint32_t *reply_len,
                             uint8_t *event, uint32_t *which, uint64_t now)
{
    uint32_t k = mesh_route(links, count, d, len, path, path_len);
    uint32_t entry;
    mesh_status status = MESH_REJECT;
    uint8_t kind = mesh_datagram_kind(d, len);

    mesh_hub_put8(n, links, count, pool, pool_count, event, MESH_LINK_NONE);
    mesh_hub_put32(n, links, count, pool, pool_count, reply_len, 0);
    mesh_hub_put32(n, links, count, pool, pool_count, pt_len, 0);
    mesh_hub_put32(n, links, count, pool, pool_count, which, MESH_NO_LINK);
    if (k != MESH_NO_LINK) {
        if (kind == MESH_KIND_RECORD) {
            status = mesh_hub_record(n, links, count, pool, pool_count, k, d,
                                     len, path, path_len, pt, cap, pt_len,
                                     event, now);
        } else {
            status = mesh_hub_step(n, links, count, pool, pool_count, k, d, len,
                                   path, path_len, event, now);
        }
        mesh_hub_put32(n, links, count, pool, pool_count, which, k);
        return status;
    }
    if (!mesh_has_responder(links, count)) {
        return MESH_REJECT;
    }
    if (kind == MESH_KIND_PROBE) {
        return mesh_hub_probe(n, links, count, pool, pool_count, d, len, path,
                              path_len, reply, reply_len, now);
    }
    /* What is left can only be a fragment of an M1: it needs a cookie for
       this route before it may use the pool, and the check is paid for. */
    if (kind != MESH_KIND_FRAGMENT ||
        mesh_hub_cookie(n, links, count, pool, pool_count, d, len, path,
                        path_len, now) != MESH_OK) {
        return MESH_REJECT;
    }
    entry = mesh_hub_pool(n, links, count, pool, pool_count, per_path, d, len,
                          path, path_len, now);
    /*@ assert *reply_len == 0 && *pt_len == 0; */
    if (entry == MESH_NO_ENTRY) {
        return MESH_REJECT;
    }
    if (!pool[entry].a.complete) {
        return MESH_OK;
    }
    k = mesh_route_m1(links, count, pool[entry].a.data);
    if (k != MESH_NO_LINK) {
        status = mesh_hub_accept(n, links, count, pool, pool_count, k, entry,
                                 path, path_len, event, now);
        mesh_hub_put32(n, links, count, pool, pool_count, which, k);
    }
    /*@ assert *reply_len == 0 && *pt_len == 0; */
    mesh_hub_release(n, links, count, pool, pool_count, entry);
    /*@ assert *reply_len == 0 && *pt_len == 0; */
    return status;
}
