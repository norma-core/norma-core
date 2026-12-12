#include "mesh/crypto.h"
#include "mesh/mesh.h"

/* The code is layered so that each proof stays local: functions on one slot,
   then the same functions addressed by slot index inside a session, then the
   interface, which only moves the three roles between slots. */

#define MESH_ROLE_CURRENT 0u
#define MESH_ROLE_CANDIDATE 1u
#define MESH_ROLE_PREVIOUS 2u

/* ------------------------------------------------------------- one slot */

/* Empties a slot: no keys, fresh counters. */
/*@ requires \valid(t);
    assigns *t;
    ensures mesh_slot_valid(t); */
static void mesh_slot_reset(mesh_slot *t)
{
    mesh_crypto_wipe(t->keys.key[0], MESH_KEY_SIZE);
    mesh_crypto_wipe(t->keys.key[1], MESH_KEY_SIZE);
    mesh_crypto_wipe(t->keys.iv[0], MESH_AEAD_NONCE_SIZE);
    mesh_crypto_wipe(t->keys.iv[1], MESH_AEAD_NONCE_SIZE);
    t->created = 0;
    t->deadline = 0;
    t->seq = 0;
    mesh_send_init(&t->send, MESH_SESSION_RECORDS);
    mesh_verify_init(&t->verify, MESH_SESSION_VERIFY_FAILURES);
    mesh_replay_init(&t->replay);
}

/*@ requires \valid(t);
    requires \valid_read(sid + (0 .. 47));
    requires \valid_read(root + (0 .. 47));
    requires \separated(t, sid + (0 .. 47));
    requires \separated(t, root + (0 .. 47));
    requires created <= 18446744073709551615 - MESH_SESSION_HARD_MS;
    assigns *t;
    ensures mesh_slot_valid(t) && t->seq == seq; */
static void mesh_slot_fill(mesh_slot *t, const uint8_t *sid,
                           const uint8_t *root, uint64_t seq, uint64_t created)
{
    mesh_copy(t->sid, sid, MESH_SID_SIZE);
    mesh_traffic_derive(&t->keys, root, sid);
    t->created = created;
    t->deadline = created + MESH_SESSION_HARD_MS;
    t->seq = seq;
    mesh_send_init(&t->send, MESH_SESSION_RECORDS);
    mesh_verify_init(&t->verify, MESH_SESSION_VERIFY_FAILURES);
    mesh_replay_init(&t->replay);
}

/* A session that stops sending keeps receiving for the grace period, or
   until its own deadline if that comes first. */
/*@ requires \valid(t) && mesh_slot_valid(t);
    assigns t->deadline;
    ensures mesh_slot_valid(t); */
static void mesh_slot_shorten(mesh_slot *t, uint64_t now)
{
    if (now <= UINT64_MAX - MESH_SESSION_GRACE_MS &&
        now + MESH_SESSION_GRACE_MS < t->deadline) {
        t->deadline = now + MESH_SESSION_GRACE_MS;
    }
}

/*@ requires \valid(t) && mesh_slot_valid(t);
    requires direction == 0 || direction == 1;
    requires \valid(out + (0 .. cap - 1));
    requires \valid(written);
    requires \valid_read(pt + (0 .. pt_len - 1));
    requires \separated(t, out + (0 .. cap - 1));
    requires \separated(t, written);
    requires \separated(out + (0 .. cap - 1), pt + (0 .. pt_len - 1));
    requires \separated(written, out + (0 .. cap - 1));
    assigns t->send, out[0 .. cap - 1], *written;
    ensures mesh_slot_valid(t);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      *written == MESH_RECORD_OVERHEAD + pt_len && *written <= cap; */
static mesh_status mesh_slot_seal(mesh_slot *t, uint8_t *out, uint32_t cap,
                                  uint32_t *written, uint8_t type,
                                  uint8_t direction, const uint8_t *pt,
                                  uint32_t pt_len, uint64_t now)
{
    uint64_t number = 0;

    if (now >= t->deadline) {
        return MESH_REJECT;
    }
    /* Refuse a malformed request before it can cost a record number. */
    if (mesh_record_fields_check(type, direction, 0, pt_len,
                                 MESH_SESSION_RECORDS) != MESH_OK ||
        cap < MESH_RECORD_OVERHEAD + pt_len) {
        return MESH_REJECT;
    }
    if (mesh_send_reserve(&t->send, 1, &number) != MESH_OK) {
        return MESH_REJECT;
    }
    return mesh_record_seal(out, cap, written, t->keys.key[direction],
                            t->keys.iv[direction], t->sid, type, direction,
                            number, pt, pt_len, MESH_SESSION_RECORDS);
}

/* Receives one record on one slot. Which types the slot may accept depends
   on its role: a candidate only READY, a previous session anything but the
   two activation records. */
/*@ requires \valid(t) && mesh_slot_valid(t);
    requires mesh_aggregate_valid(aggregate);
    requires direction == 0 || direction == 1;
    requires role <= 2;
    requires \valid(pt + (0 .. cap - 1));
    requires \valid(rec);
    requires \valid_read(d + (0 .. len - 1));
    requires \separated(t, aggregate);
    requires \separated(t, pt + (0 .. cap - 1));
    requires \separated(t, rec);
    requires \separated(t, d + (0 .. len - 1));
    requires \separated(aggregate, pt + (0 .. cap - 1));
    requires \separated(aggregate, rec);
    requires \separated(pt + (0 .. cap - 1), d + (0 .. len - 1));
    requires \separated(pt + (0 .. cap - 1), rec);
    requires \separated(rec, d + (0 .. len - 1));
    assigns t->verify, t->replay, *aggregate, pt[0 .. cap - 1], *rec;
    ensures mesh_slot_valid(t);
    ensures mesh_aggregate_valid(aggregate);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> rec->plaintext_len <= cap &&
      len == MESH_RECORD_OVERHEAD + rec->plaintext_len &&
      1 <= rec->type <= 7;
    ensures \result == MESH_OK ==> role == MESH_ROLE_CANDIDATE ==>
      rec->type == MESH_RECORD_READY; */
static mesh_status mesh_slot_open(mesh_slot *t, mesh_aggregate *aggregate,
                                  uint8_t *pt, uint32_t cap, mesh_record *rec,
                                  const uint8_t *d, uint32_t len, uint64_t now,
                                  uint8_t direction, uint8_t role)
{
    mesh_status status;

    /* Everything cheap comes before the budget and the AEAD. */
    if (now >= t->deadline ||
        mesh_record_decode(d, len, t->sid, direction, MESH_SESSION_RECORDS,
                           rec) != MESH_OK ||
        cap < rec->plaintext_len) {
        return MESH_REJECT;
    }
    if (mesh_verify_begin(&t->verify, aggregate) != MESH_OK) {
        /*@ assert mesh_send_valid(&t->send) && mesh_replay_valid(&t->replay); */
        /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
        return MESH_REJECT;
    }
    /*@ assert mesh_send_valid(&t->send); */
    /*@ assert mesh_replay_valid(&t->replay); */
    /*@ assert mesh_aggregate_valid(aggregate); */
    status = mesh_record_open(pt, cap, rec, d, len, t->keys.key[direction],
                              t->keys.iv[direction], t->sid, direction,
                              MESH_SESSION_RECORDS);
    /*@ assert mesh_send_valid(&t->send); */
    /*@ assert mesh_replay_valid(&t->replay); */
    /*@ assert mesh_verify_valid(&t->verify) && t->verify.pending == 1; */
    /*@ assert mesh_aggregate_valid(aggregate); */
    mesh_verify_end(&t->verify, status == MESH_OK);
    /*@ assert mesh_send_valid(&t->send); */
    /*@ assert mesh_replay_valid(&t->replay); */
    /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
    if (status != MESH_OK) {
        return MESH_REJECT;
    }
    if (role == MESH_ROLE_CANDIDATE
            ? rec->type != MESH_RECORD_READY
            : (role == MESH_ROLE_PREVIOUS &&
               (rec->type == MESH_RECORD_READY ||
                rec->type == MESH_RECORD_READY_ACK))) {
        mesh_crypto_wipe(pt, rec->plaintext_len);
        /*@ assert mesh_send_valid(&t->send) && mesh_replay_valid(&t->replay); */
        /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
        return MESH_REJECT;
    }
    /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
    if (mesh_replay_commit(&t->replay, rec->number, MESH_SESSION_RECORDS) !=
        MESH_OK) {
        /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
        mesh_crypto_wipe(pt, rec->plaintext_len);
        /*@ assert mesh_send_valid(&t->send) && mesh_replay_valid(&t->replay); */
        /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
        return MESH_REJECT;
    }
    /*@ assert mesh_send_valid(&t->send); */
    /*@ assert mesh_verify_valid(&t->verify) && t->verify.pending == 0; */
    /*@ assert mesh_slot_valid(t) && mesh_aggregate_valid(aggregate); */
    return MESH_OK;
}

/* ---------------------------------------------- a slot inside a session */

/*@ requires mesh_session_valid(s);
    requires k < 3;
    assigns s->slot[k];
    ensures mesh_session_valid(s); */
static void mesh_session_reset_slot(mesh_session *s, uint8_t k)
{
    mesh_slot_reset(&s->slot[k]);
}

/*@ requires mesh_session_valid(s);
    requires k < 3;
    requires \valid_read(sid + (0 .. 47));
    requires \valid_read(root + (0 .. 47));
    requires \separated(s, sid + (0 .. 47));
    requires \separated(s, root + (0 .. 47));
    requires created <= 18446744073709551615 - MESH_SESSION_HARD_MS;
    assigns s->slot[k];
    ensures mesh_session_valid(s) && s->slot[k].seq == seq; */
static void mesh_session_fill_slot(mesh_session *s, uint8_t k,
                                   const uint8_t *sid, const uint8_t *root,
                                   uint64_t seq, uint64_t created)
{
    mesh_slot_fill(&s->slot[k], sid, root, seq, created);
}

/*@ requires mesh_session_valid(s);
    requires k < 3;
    assigns s->slot[k].deadline;
    ensures mesh_session_valid(s); */
static void mesh_session_shorten_slot(mesh_session *s, uint8_t k, uint64_t now)
{
    mesh_slot_shorten(&s->slot[k], now);
}

/*@ requires mesh_session_valid(s);
    requires k < 3;
    requires direction == 0 || direction == 1;
    requires \valid(out + (0 .. cap - 1));
    requires \valid(written);
    requires \valid_read(pt + (0 .. pt_len - 1));
    requires \separated(s, out + (0 .. cap - 1));
    requires \separated(s, written);
    requires \separated(out + (0 .. cap - 1), pt + (0 .. pt_len - 1));
    requires \separated(written, out + (0 .. cap - 1));
    assigns s->slot[k].send, out[0 .. cap - 1], *written;
    ensures mesh_session_valid(s);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      *written == MESH_RECORD_OVERHEAD + pt_len && *written <= cap; */
static mesh_status mesh_session_seal_slot(mesh_session *s, uint8_t k,
                                          uint8_t *out, uint32_t cap,
                                          uint32_t *written, uint8_t type,
                                          uint8_t direction, const uint8_t *pt,
                                          uint32_t pt_len, uint64_t now)
{
    return mesh_slot_seal(&s->slot[k], out, cap, written, type, direction, pt,
                          pt_len, now);
}

/*@ requires mesh_session_valid(s);
    requires mesh_aggregate_valid(aggregate);
    requires k < 3;
    requires direction == 0 || direction == 1;
    requires role <= 2;
    requires \valid(pt + (0 .. cap - 1));
    requires \valid(rec);
    requires \valid_read(d + (0 .. len - 1));
    requires \separated(s, aggregate);
    requires \separated(s, pt + (0 .. cap - 1));
    requires \separated(s, rec);
    requires \separated(s, d + (0 .. len - 1));
    requires \separated(aggregate, pt + (0 .. cap - 1));
    requires \separated(aggregate, rec);
    requires \separated(pt + (0 .. cap - 1), d + (0 .. len - 1));
    requires \separated(pt + (0 .. cap - 1), rec);
    requires \separated(rec, d + (0 .. len - 1));
    assigns s->slot[k], *aggregate, pt[0 .. cap - 1], *rec;
    ensures mesh_session_valid(s);
    ensures mesh_aggregate_valid(aggregate);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> rec->plaintext_len <= cap &&
      len == MESH_RECORD_OVERHEAD + rec->plaintext_len &&
      1 <= rec->type <= 7;
    ensures \result == MESH_OK ==> role == MESH_ROLE_CANDIDATE ==>
      rec->type == MESH_RECORD_READY; */
static mesh_status mesh_session_open_slot(mesh_session *s, uint8_t k,
                                          mesh_aggregate *aggregate,
                                          uint8_t *pt, uint32_t cap,
                                          mesh_record *rec, const uint8_t *d,
                                          uint32_t len, uint64_t now,
                                          uint8_t direction, uint8_t role)
{
    mesh_status status;

    /* One call per constant index: the other two slots are then plainly
       untouched, which the provers otherwise have to find out. */
    if (k == 0) {
        status = mesh_slot_open(&s->slot[0], aggregate, pt, cap, rec, d, len,
                                now, direction, role);
        /*@ assert mesh_slot_valid(&s->slot[1]); */
        /*@ assert mesh_slot_valid(&s->slot[2]); */
    } else if (k == 1) {
        status = mesh_slot_open(&s->slot[1], aggregate, pt, cap, rec, d, len,
                                now, direction, role);
        /*@ assert mesh_slot_valid(&s->slot[0]); */
        /*@ assert mesh_slot_valid(&s->slot[2]); */
    } else {
        status = mesh_slot_open(&s->slot[2], aggregate, pt, cap, rec, d, len,
                                now, direction, role);
        /*@ assert mesh_slot_valid(&s->slot[0]); */
        /*@ assert mesh_slot_valid(&s->slot[1]); */
    }
    /*@ assert mesh_slot_valid(&s->slot[0]) && mesh_slot_valid(&s->slot[1]) &&
               mesh_slot_valid(&s->slot[2]); */
    /*@ assert s->current == \at(s->current, Pre) &&
               s->candidate == \at(s->candidate, Pre) &&
               s->previous == \at(s->previous, Pre) &&
               s->local_is_a == \at(s->local_is_a, Pre); */
    /*@ assert mesh_session_valid(s); */
    return status;
}

/* A slot no role is using, or MESH_NO_SLOT when all three are in use. */
/*@ requires mesh_session_valid(s);
    assigns \nothing;
    ensures \result <= 3;
    ensures \result < 3 ==> \result != s->current &&
      \result != s->candidate && \result != s->previous;
    ensures (s->current == 3 || s->candidate == 3 || s->previous == 3) ==>
      \result < 3; */
static uint8_t mesh_session_free_slot(const mesh_session *s)
{
    if (s->current != 0 && s->candidate != 0 && s->previous != 0) {
        return 0;
    }
    if (s->current != 1 && s->candidate != 1 && s->previous != 1) {
        return 1;
    }
    if (s->current != 2 && s->candidate != 2 && s->previous != 2) {
        return 2;
    }
    return MESH_NO_SLOT;
}

/* The current session becomes the previous one; an older previous session
   is discarded first. */
/*@ requires mesh_session_valid(s);
    assigns *s;
    ensures mesh_session_valid(s);
    ensures s->current == 3 && s->candidate == \old(s->candidate);
    ensures s->previous == \old(s->current);
    ensures s->local_is_a == \old(s->local_is_a) &&
      s->activated == \old(s->activated); */
static void mesh_session_retire_current(mesh_session *s, uint64_t now)
{
    if (s->previous < MESH_NO_SLOT) {
        mesh_session_reset_slot(s, s->previous);
        s->previous = MESH_NO_SLOT;
    }
    if (s->current < MESH_NO_SLOT) {
        mesh_session_shorten_slot(s, s->current, now);
        s->previous = s->current;
        s->current = MESH_NO_SLOT;
    }
}

/* The slot whose session id is at d[8 .. 56), or MESH_NO_SLOT. */
/*@ requires mesh_session_valid(s);
    requires \valid_read(d + (0 .. 65));
    assigns \nothing;
    ensures \result <= 3;
    ensures \result < 3 ==> (\result == s->current ||
      \result == s->candidate || \result == s->previous); */
static uint8_t mesh_session_find(const mesh_session *s, const uint8_t *d)
{
    if (s->current < MESH_NO_SLOT &&
        mesh_equal(d + MESH_RECORD_SID_OFFSET, s->slot[s->current].sid,
                   MESH_SID_SIZE)) {
        return s->current;
    }
    if (s->candidate < MESH_NO_SLOT &&
        mesh_equal(d + MESH_RECORD_SID_OFFSET, s->slot[s->candidate].sid,
                   MESH_SID_SIZE)) {
        return s->candidate;
    }
    if (s->previous < MESH_NO_SLOT &&
        mesh_equal(d + MESH_RECORD_SID_OFFSET, s->slot[s->previous].sid,
                   MESH_SID_SIZE)) {
        return s->previous;
    }
    return MESH_NO_SLOT;
}

/* ------------------------------------------------------------ interface */

void mesh_session_init(mesh_session *s, uint8_t local_is_a)
{
    mesh_slot_reset(&s->slot[0]);
    mesh_slot_reset(&s->slot[1]);
    mesh_slot_reset(&s->slot[2]);
    s->current = MESH_NO_SLOT;
    s->candidate = MESH_NO_SLOT;
    s->previous = MESH_NO_SLOT;
    s->local_is_a = local_is_a;
    s->ready_left = 0;
    s->ready_sent = 0;
    s->confirmed = 0;
    s->activated = 0;
}

mesh_status mesh_session_install(mesh_session *s, const uint8_t *sid,
                                 const uint8_t *root, uint64_t seq,
                                 uint64_t created, uint64_t now)
{
    uint8_t i;

    if (seq <= s->activated || now < created ||
        now - created >= MESH_SESSION_HARD_MS ||
        created > UINT64_MAX - MESH_SESSION_HARD_MS) {
        return MESH_REJECT;
    }
    if (s->local_is_a) {
        mesh_session_retire_current(s, now);
        i = mesh_session_free_slot(s);
        mesh_session_fill_slot(s, i, sid, root, seq, created);
        s->current = i;
        s->activated = seq;
        s->ready_left = MESH_READY_SENDS;
        s->ready_sent = 0;
        s->confirmed = 0;
        return MESH_OK;
    }
    if (s->candidate < MESH_NO_SLOT) {
        if (seq <= s->slot[s->candidate].seq) {
            return MESH_REJECT;
        }
        i = s->candidate;
    } else {
        i = mesh_session_free_slot(s);
    }
    mesh_session_fill_slot(s, i, sid, root, seq, created);
    s->candidate = i;
    return MESH_OK;
}

void mesh_session_tick(mesh_session *s, uint64_t now)
{
    if (s->current < MESH_NO_SLOT && now >= s->slot[s->current].deadline) {
        mesh_session_reset_slot(s, s->current);
        s->current = MESH_NO_SLOT;
    }
    if (s->candidate < MESH_NO_SLOT && now >= s->slot[s->candidate].deadline) {
        mesh_session_reset_slot(s, s->candidate);
        s->candidate = MESH_NO_SLOT;
    }
    if (s->previous < MESH_NO_SLOT && now >= s->slot[s->previous].deadline) {
        mesh_session_reset_slot(s, s->previous);
        s->previous = MESH_NO_SLOT;
    }
}

void mesh_session_close(mesh_session *s)
{
    mesh_slot_reset(&s->slot[0]);
    mesh_slot_reset(&s->slot[1]);
    mesh_slot_reset(&s->slot[2]);
    s->current = MESH_NO_SLOT;
    s->candidate = MESH_NO_SLOT;
    s->previous = MESH_NO_SLOT;
    s->ready_left = 0;
    s->ready_sent = 0;
    s->confirmed = 0;
}

/*@ ensures \result == 1 <==>
      (s->current >= MESH_NO_SLOT ||
       now < s->slot[s->current].created ||
       now - s->slot[s->current].created >= MESH_SESSION_SOFT_MS ||
       s->slot[s->current].send.next >= MESH_SESSION_SOFT_RECORDS ||
       s->slot[s->current].verify.failed >=
         (MESH_SESSION_VERIFY_FAILURES / 2u)); */
int mesh_session_rekey_due(const mesh_session *s, uint64_t now)
{
    const mesh_slot *t;

    if (s->current >= MESH_NO_SLOT) {
        return 1;
    }
    t = &s->slot[s->current];
    if (now < t->created || now - t->created >= MESH_SESSION_SOFT_MS) {
        return 1;
    }
    if (t->send.next >= MESH_SESSION_SOFT_RECORDS) {
        return 1;
    }
    return t->verify.failed >= (MESH_SESSION_VERIFY_FAILURES / 2u) ? 1 : 0;
}

mesh_status mesh_session_seal(mesh_session *s, uint8_t *out, uint32_t cap,
                              uint32_t *written, uint8_t type,
                              const uint8_t *pt, uint32_t pt_len,
                              uint64_t now)
{
    uint8_t direction = s->local_is_a ? 0 : 1;

    if (s->current >= MESH_NO_SLOT) {
        return MESH_REJECT;
    }
    if (s->local_is_a) {
        if (type == MESH_RECORD_READY ? s->ready_left == 0 : !s->ready_sent) {
            return MESH_REJECT;
        }
    }
    if (mesh_session_seal_slot(s, s->current, out, cap, written, type,
                               direction, pt, pt_len, now) != MESH_OK) {
        return MESH_REJECT;
    }
    if (s->local_is_a && type == MESH_RECORD_READY) {
        s->ready_left = (uint8_t)(s->ready_left - 1);
        s->ready_sent = 1;
    }
    return MESH_OK;
}

mesh_status mesh_session_open(mesh_session *s, mesh_aggregate *aggregate,
                              uint8_t *pt, uint32_t cap, mesh_record *rec,
                              uint8_t *event, const uint8_t *d, uint32_t len,
                              uint64_t now)
{
    uint8_t direction = s->local_is_a ? 1 : 0;
    uint8_t role;
    uint8_t i;

    if (len < MESH_RECORD_OVERHEAD) {
        return MESH_REJECT;
    }
    i = mesh_session_find(s, d);
    if (i >= MESH_NO_SLOT) {
        return MESH_REJECT;
    }
    role = i == s->candidate  ? MESH_ROLE_CANDIDATE
           : i == s->previous ? MESH_ROLE_PREVIOUS
                              : MESH_ROLE_CURRENT;
    if (mesh_session_open_slot(s, i, aggregate, pt, cap, rec, d, len, now,
                               direction, role) != MESH_OK) {
        return MESH_REJECT;
    }

    /* Authentic, fresh and allowed in that role: now it takes effect. */
    *event = MESH_EVENT_RECORD;
    if (role == MESH_ROLE_CANDIDATE) {
        uint64_t seq = s->slot[i].seq;
        s->candidate = MESH_NO_SLOT;
        /*@ assert mesh_session_valid(s); */
        mesh_session_retire_current(s, now);
        /*@ assert i != s->previous && s->candidate == 3; */
        s->current = i;
        /*@ assert mesh_session_valid(s); */
        if (seq > s->activated) {
            s->activated = seq;
        }
        /*@ assert mesh_session_valid(s); */
        *event = MESH_EVENT_ACTIVATED;
    } else if (role == MESH_ROLE_CURRENT) {
        if (s->local_is_a) {
            s->confirmed = 1;
            s->ready_left = 0;
            /*@ assert mesh_session_valid(s); */
        } else if (rec->type == MESH_RECORD_READY) {
            *event = MESH_EVENT_READY;
        }
    }
    return MESH_OK;
}
