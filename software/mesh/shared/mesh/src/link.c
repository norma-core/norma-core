#include "internal.h"
#include "mesh/crypto.h"

/*@ assigns \nothing;
    ensures \result >= now; */
static uint64_t mesh_after(uint64_t now, uint64_t ms)
{
    return now > UINT64_MAX - ms ? UINT64_MAX : now + ms;
}

void mesh_node_init(mesh_node *n, const uint8_t *local_pk,
                    const uint8_t *boot_id, uint32_t work_capacity,
                    uint64_t work_interval_ms, uint64_t failure_limit,
                    uint64_t now)
{
    mesh_identity(n->node_id, local_pk);
    mesh_copy(n->boot_id, boot_id, MESH_BOOT_ID_SIZE);
    mesh_cookie_keys_init(&n->cookies);
    mesh_bucket_init(&n->work, work_capacity, work_interval_ms, now);
    mesh_rate_bucket_init(&n->cookie_work, MESH_DEFAULT_COOKIE_CAP,
                          MESH_DEFAULT_COOKIE_PER_MS, now);
    mesh_aggregate_init(&n->failures, failure_limit);
}

void mesh_node_set_cookie_limits(mesh_node *n, uint32_t capacity,
                                 uint32_t refill_per_ms, uint64_t now)
{
    mesh_rate_bucket_init(&n->cookie_work, capacity, refill_per_ms, now);
}

/* The helpers below each do one thing to a link that is well-formed and
   leave it well-formed. They exist so that the larger functions are chains
   of calls whose contracts carry that fact. */

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \valid(p);
    requires \separated(p, n) && \separated(p, l);
    assigns *p;
    ensures mesh_node_valid(n) && mesh_link_valid(l) && *p == v; */
static void mesh_link_put8(const mesh_node *n, const mesh_link *l, uint8_t *p,
                           uint8_t v)
{
    (void)n;
    (void)l;
    *p = v;
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \valid(p);
    requires \separated(p, n) && \separated(p, l);
    assigns *p;
    ensures mesh_node_valid(n) && mesh_link_valid(l) && *p == v; */
static void mesh_link_put32(const mesh_node *n, const mesh_link *l,
                            uint32_t *p, uint32_t v)
{
    (void)n;
    (void)l;
    *p = v;
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \valid(p);
    requires \separated(p, n) && \separated(p, l);
    assigns *p;
    ensures mesh_node_valid(n) && mesh_link_valid(l) && *p == v; */
static void mesh_link_put64(const mesh_node *n, const mesh_link *l,
                            uint64_t *p, uint64_t v)
{
    (void)n;
    (void)l;
    *p = v;
}

/*@ requires mesh_link_valid(l) && \valid(p) && \separated(p, l);
    assigns *p;
    ensures mesh_link_valid(l) && *p == v; */
static void mesh_link_written(const mesh_link *l, uint32_t *p, uint32_t v)
{
    (void)l;
    *p = v;
}

/* Takes one unit of post-quantum handshake work. */
/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    assigns n->work;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_pay(mesh_node *n, const mesh_link *l, uint64_t now)
{
    (void)l;
    return mesh_bucket_take(&n->work, now);
}

/* Takes one unit from the dedicated cookie HMAC bucket, leaving n->work intact. */
/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    assigns n->cookie_work.tokens, n->cookie_work.last;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_pay_cookie(mesh_node *n, const mesh_link *l,
                                        uint64_t now)
{
    (void)l;
    return mesh_rate_bucket_take(&n->cookie_work, 1u, now);
}

/*@ requires mesh_link_valid(l);
    assigns l->timer;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_timer_due(mesh_link *l, uint64_t now)
{
    return mesh_retry_due(&l->timer, now);
}

/*@ requires mesh_link_valid(l);
    assigns l->ready;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_ready_due(mesh_link *l, uint64_t now)
{
    return mesh_retry_due(&l->ready, now);
}

/*@ requires mesh_link_valid(l);
    assigns l->probe;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_probe_due(mesh_link *l, uint64_t now)
{
    return mesh_retry_due(&l->probe, now);
}

/*@ requires mesh_link_valid(l);
    assigns l->rekey_req;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_rekey_due(mesh_link *l, uint64_t now)
{
    return mesh_retry_due(&l->rekey_req, now);
}

/*@ requires mesh_link_valid(l) && v <= 1;
    assigns l->ack_due;
    ensures mesh_link_valid(l) && l->ack_due == v; */
static void mesh_link_owe_ack(mesh_link *l, uint8_t v)
{
    l->ack_due = v;
}

/*@ requires mesh_link_valid(l) && v <= 1;
    assigns l->response_due;
    ensures mesh_link_valid(l) && l->response_due == v; */
static void mesh_link_owe_response(mesh_link *l, uint8_t v)
{
    l->response_due = v;
}

/*@ requires mesh_link_valid(l);
    assigns l->rekey_requested;
    ensures mesh_link_valid(l) && l->rekey_requested == 0; */
static void mesh_link_clear_rekey(mesh_link *l)
{
    l->rekey_requested = 0;
}

/*@ requires mesh_link_valid(l) && route <= 4;
    assigns l->tx_route;
    ensures mesh_link_valid(l) && l->tx_route == route; */
static void mesh_link_set_tx(mesh_link *l, uint8_t route)
{
    l->tx_route = route;
}

/* Sends the flight being sent once more from its first fragment. */
/*@ requires mesh_link_valid(l);
    assigns l->out_index;
    ensures mesh_link_valid(l) && l->out_index == 0; */
static void mesh_link_rewind(mesh_link *l)
{
    l->out_index = 0;
}

/*@ requires mesh_link_valid(l);
    assigns l->in;
    ensures mesh_link_valid(l) && l->in.active == 0; */
static void mesh_link_clear_in(mesh_link *l)
{
    mesh_assembly_reset(&l->in);
}

/* Records when and under which sequence the pending attempt began. */
/*@ requires mesh_link_valid(l) && phase <= 2;
    assigns l->seq, l->floor, l->started, l->deadline, l->phase;
    ensures mesh_link_valid(l) && l->phase == phase; */
static void mesh_link_begin(mesh_link *l, uint64_t seq, uint64_t floor,
                            uint8_t phase, uint64_t now)
{
    l->seq = seq;
    l->floor = floor;
    l->started = now;
    l->deadline = mesh_after(now, MESH_ATTEMPT_MS);
    l->phase = phase;
}

/* A control record with no payload on the current session. */
/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->session, out[0 .. MESH_UDP_CAP - 1], *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> *written == MESH_RECORD_OVERHEAD; */
static mesh_status mesh_link_seal(mesh_link *l, uint8_t *out, uint32_t *written,
                                  uint8_t type, uint64_t now)
{
    uint8_t none[1] = {0};

    return mesh_session_seal(&l->session, out, MESH_UDP_CAP, written, type,
                             none, 0, now);
}

/* A 32-byte path validation control record on the current session. */
/*@ requires mesh_link_valid(l);
    requires type == MESH_RECORD_PATH_CHALLENGE ||
             type == MESH_RECORD_PATH_RESPONSE;
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->session, out[0 .. MESH_UDP_CAP - 1], *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      *written == MESH_RECORD_OVERHEAD + MESH_NONCE_SIZE; */
static mesh_status mesh_link_seal_token(mesh_link *l, uint8_t *out,
                                        uint32_t *written, uint8_t type,
                                        int use_probe, uint64_t now)
{
    mesh_status status;

    if (use_probe) {
        status = mesh_session_seal(&l->session, out, MESH_UDP_CAP, written,
                                   type, l->probe_token, MESH_NONCE_SIZE, now);
    } else {
        status = mesh_session_seal(&l->session, out, MESH_UDP_CAP, written,
                                   type, l->response_token, MESH_NONCE_SIZE,
                                   now);
    }
    /*@ assert mesh_assembly_valid(&l->in); */
    return status;
}

/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_PROBE_SIZE - 1));
    requires \separated(l, out + (0 .. MESH_PROBE_SIZE - 1));
    assigns out[0 .. MESH_PROBE_SIZE - 1];
    ensures mesh_link_valid(l); */
static void mesh_link_probe(const mesh_link *l, uint8_t *out)
{
    mesh_probe_encode(out, l->init.na, l->out_commitment);
}

/* Ends the pending attempt, if any. Sessions are not touched. */
/*@ requires mesh_link_valid(l);
    assigns l->init, l->resp, l->in, l->phase, l->out_flight, l->out_index,
            l->out_count, l->generation[0 .. 7], l->tag[0 .. 47];
    ensures mesh_link_valid(l) && l->phase == 0 && l->out_flight == 0;
    ensures l->init.state == MESH_HS_IDLE && l->resp.state == MESH_HS_IDLE; */
static void mesh_link_abandon(mesh_link *l)
{
    mesh_initiator_wipe(&l->init);
    mesh_responder_wipe(&l->resp);
    mesh_assembly_reset(&l->in);
    mesh_crypto_wipe(l->generation, MESH_GENERATION_SIZE);
    mesh_crypto_wipe(l->tag, MESH_HASH_SIZE);
    l->phase = MESH_LINK_IDLE;
    l->out_flight = 0;
    l->out_index = 0;
    l->out_count = 0;
}

/*@ requires mesh_link_valid(l);
    assigns l->probing, l->response_due, l->tx_route, l->cand_path_len,
            l->active_path_len, l->probe_path_len, l->response_path_len,
            l->active_num;
    ensures mesh_link_valid(l); */
static void mesh_link_reset_paths(mesh_link *l)
{
    l->probing = 0;
    l->response_due = 0;
    l->tx_route = 0;
    l->cand_path_len = 0;
    l->active_path_len = 0;
    l->probe_path_len = 0;
    l->response_path_len = 0;
    l->active_num = 0;
}

/*@ requires mesh_link_valid(l);
    assigns l->response_token[0 .. 31];
    ensures mesh_link_valid(l); */
static void mesh_link_wipe_response_token(mesh_link *l)
{
    mesh_crypto_wipe(l->response_token, MESH_NONCE_SIZE);
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

mesh_status mesh_link_init(mesh_link *l, const uint8_t *seed,
                           const uint8_t *local_pk, const uint8_t *peer_pk,
                           uint64_t floor)
{
    if (mesh_pair_init(&l->pair, local_pk, peer_pk) != MESH_OK) {
        return MESH_REJECT;
    }
    l->local_is_a = l->pair.local_is_a;
    mesh_copy(l->seed, seed, MESH_SEED_SIZE);
    mesh_copy(l->peer_pk, peer_pk, MESH_PK_SIZE);
    l->ack_due = 0;
    l->rekey_requested = 0;
    l->rekey_req_active = 0;
    l->path_len = 0;
    l->seq = 0;
    l->floor = floor;
    l->started = 0;
    l->deadline = 0;
    l->out_index = 0;
    l->out_count = 0;
    mesh_retry_start(&l->timer, 0, 1, 0);
    mesh_retry_start(&l->ready, 0, 1, 0);
    mesh_retry_start(&l->probe, 0, 1, 0);
    mesh_retry_start(&l->rekey_req, 0, 1, 0);
    mesh_assembly_reset(&l->in);
    mesh_session_init(&l->session, l->local_is_a);
    l->phase = MESH_LINK_IDLE;
    l->out_flight = 0;
    /*@ assert mesh_link_valid(l); */
    mesh_link_abandon(l);
    mesh_link_reset_paths(l);
    return MESH_OK;
}

void mesh_link_wipe(mesh_link *l)
{
    mesh_link_abandon(l);
    mesh_crypto_wipe(l->seed, MESH_SEED_SIZE);
    mesh_session_init(&l->session, l->local_is_a);
    l->ack_due = 0;
    l->rekey_requested = 0;
    l->rekey_req_active = 0;
    l->path_len = 0;
    /*@ assert mesh_assembly_valid(&l->in) && mesh_link_valid(l); */
    mesh_crypto_wipe(l->probe_token, MESH_NONCE_SIZE);
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    mesh_link_wipe_response_token(l);
    mesh_link_reset_paths(l);
}

/* Tears down every active/candidate/previous session, pending attempt and
   path state while keeping identity keys, side B's sequence floor and
   session.activated intact. */
/*@ requires mesh_link_valid(l);
    assigns *l;
    ensures mesh_link_valid(l) && l->phase == 0 && l->session.current == 3; */
static void mesh_link_teardown(mesh_link *l)
{
    mesh_link_abandon(l);
    mesh_session_close(&l->session);
    l->ack_due = 0;
    l->rekey_requested = 0;
    l->rekey_req_active = 0;
    /*@ assert mesh_assembly_valid(&l->in) && mesh_link_valid(l); */
    mesh_crypto_wipe(l->probe_token, MESH_NONCE_SIZE);
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    mesh_link_wipe_response_token(l);
    mesh_link_reset_paths(l);
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    assigns *l;
    ensures mesh_node_valid(n) && mesh_link_valid(l) &&
      l->phase == 0 && l->session.current == 3; */
static void mesh_link_teardown_beside(const mesh_node *n, mesh_link *l)
{
    mesh_link_teardown(l);
    /*@ assert mesh_bucket_valid(&n->work) && mesh_rate_bucket_valid(&n->cookie_work) && mesh_aggregate_valid(&n->failures); */
    (void)n;
}

/* Remembers the route of the pending attempt. */
/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    assigns l->path[0 .. MESH_PATH_MAX_SIZE - 1], l->path_len;
    ensures mesh_link_valid(l); */
static void mesh_link_set_path(mesh_link *l, const uint8_t *path,
                               uint32_t path_len)
{
    mesh_copy(l->path, path, path_len);
    l->path_len = path_len;
}

/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_link_same_path(const mesh_link *l, const uint8_t *path,
                               uint32_t path_len)
{
    if (path_len != l->path_len) {
        return 0;
    }
    return mesh_equal(path, l->path, path_len) ? 1 : 0;
}

/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_link_same_active_path(const mesh_link *l, const uint8_t *path,
                                      uint32_t path_len)
{
    if (path_len != l->active_path_len) {
        return 0;
    }
    return mesh_equal(path, l->active_path, path_len) ? 1 : 0;
}

/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_link_same_probe_path(const mesh_link *l, const uint8_t *path,
                                     uint32_t path_len)
{
    if (path_len != l->probe_path_len) {
        return 0;
    }
    return mesh_equal(path, l->probe_path, path_len) ? 1 : 0;
}

/*@ requires mesh_link_valid(l);
    assigns l->probing, l->probe_path_len, l->probe_token[0 .. 31];
    ensures mesh_link_valid(l) && l->probing == 0 && l->probe_path_len == 0; */
static void mesh_link_stop_probe(mesh_link *l)
{
    mesh_crypto_wipe(l->probe_token, MESH_NONCE_SIZE);
    l->probing = 0;
    l->probe_path_len = 0;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

/*@ requires mesh_link_valid(l);
    assigns l->cand_path[0 .. MESH_PATH_MAX_SIZE - 1], l->cand_path_len;
    ensures mesh_link_valid(l); */
static void mesh_link_save_cand_path(mesh_link *l)
{
    mesh_copy(l->cand_path, l->path, l->path_len);
    l->cand_path_len = l->path_len;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

/*@ requires mesh_link_valid(l);
    assigns l->active_path[0 .. MESH_PATH_MAX_SIZE - 1], l->active_path_len,
            l->active_num, l->probing, l->probe_path_len,
            l->probe_token[0 .. 31];
    ensures mesh_link_valid(l); */
static void mesh_link_activate_handshake_path(mesh_link *l)
{
    mesh_copy(l->active_path, l->path, l->path_len);
    l->active_path_len = l->path_len;
    l->active_num = 0;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    mesh_link_stop_probe(l);
}

/*@ requires mesh_link_valid(l);
    requires 1 <= fallback_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(fallback + (0 .. fallback_len - 1));
    requires \separated(l, fallback + (0 .. fallback_len - 1));
    assigns l->active_path[0 .. MESH_PATH_MAX_SIZE - 1], l->active_path_len,
            l->cand_path_len, l->active_num, l->probing, l->probe_path_len,
            l->probe_token[0 .. 31];
    ensures mesh_link_valid(l) && 1 <= l->active_path_len <= MESH_PATH_MAX_SIZE; */
static void mesh_link_activate_cand_path(mesh_link *l, const uint8_t *fallback,
                                         uint32_t fallback_len, uint64_t num)
{
    if (l->cand_path_len >= 1 && l->cand_path_len <= MESH_PATH_MAX_SIZE) {
        uint32_t len = l->cand_path_len;
        mesh_copy(l->active_path, l->cand_path, len);
        l->active_path_len = len;
        l->cand_path_len = 0;
    } else {
        mesh_copy(l->active_path, fallback, fallback_len);
        l->active_path_len = fallback_len;
        l->cand_path_len = 0;
    }
    l->active_num = num;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    mesh_link_stop_probe(l);
}

/* Starts a bounded PATH_CHALLENGE to `path` with a fresh 32-byte token. */
/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    assigns l->probing, l->probe_token[0 .. 31],
            l->probe_path[0 .. MESH_PATH_MAX_SIZE - 1], l->probe_path_len,
            l->probe;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_start_probe(mesh_link *l, const uint8_t *path,
                                         uint32_t path_len, uint64_t now)
{
    if (mesh_crypto_random(l->probe_token, MESH_NONCE_SIZE) != MESH_OK) {
        /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
        mesh_link_stop_probe(l);
        return MESH_REJECT;
    }
    mesh_copy(l->probe_path, path, path_len);
    l->probe_path_len = path_len;
    mesh_retry_start(&l->probe, now, MESH_PATH_WAIT_MS,
                     mesh_after(now, MESH_PATH_MS));
    l->probing = 1;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    return MESH_OK;
}

/* Makes `flight` the one being sent, starting with its first fragment. */
/*@ requires mesh_link_valid(l);
    requires 1 <= flight <= 4;
    assigns l->out_commitment[0 .. 47], l->out_flight, l->out_index,
            l->out_count;
    ensures mesh_link_valid(l) && l->out_flight == flight; */
static void mesh_link_out(mesh_link *l, uint8_t flight)
{
    uint8_t count;

    if (flight == 1) {
        mesh_flight_commitment(l->out_commitment, 1, l->init.m1, MESH_M1_SIZE);
        count = 5;
    } else if (flight == 2) {
        mesh_flight_commitment(l->out_commitment, 2, l->resp.m2, MESH_M2_SIZE);
        count = 5;
    } else if (flight == 3) {
        mesh_flight_commitment(l->out_commitment, 3, l->init.m3, MESH_M3_SIZE);
        count = 4;
    } else {
        mesh_flight_commitment(l->out_commitment, 4, l->resp.m4, MESH_M4_SIZE);
        count = 1;
    }
    l->out_flight = flight;
    l->out_count = count;
    l->out_index = 0;
}

/* Side A: arms the resend timer for the flight just queued. The first send
   is the one that happens now. */
/*@ requires mesh_link_valid(l);
    assigns l->timer;
    ensures mesh_link_valid(l); */
static void mesh_link_arm(mesh_link *l, uint64_t now)
{
    mesh_retry_start(&l->timer, now, MESH_FLIGHT_WAIT_MS, l->deadline);
    (void)mesh_retry_due(&l->timer, now);
}

mesh_status mesh_link_connect(mesh_link *l, uint64_t seq, const uint8_t *path,
                              uint32_t path_len, uint64_t now)
{
    if (l->local_is_a != 1) {
        return MESH_REJECT;
    }
    mesh_link_abandon(l);
    if (mesh_initiator_start(&l->init, &l->pair, l->seed, seq) != MESH_OK) {
        /*@ assert mesh_session_valid(&l->session); */
        /*@ assert mesh_assembly_valid(&l->in); */
        /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
        return MESH_REJECT;
    }
    /*@ assert mesh_link_valid(l); */
    mesh_link_set_path(l, path, path_len);
    mesh_link_begin(l, seq, l->floor, MESH_LINK_PROBING, now);
    mesh_link_clear_rekey(l);
    mesh_flight_commitment(l->out_commitment, 1, l->init.m1, MESH_M1_SIZE);
    mesh_retry_start(&l->timer, now, MESH_FLIGHT_WAIT_MS, l->deadline);
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
    return MESH_OK;
}

int mesh_link_connect_due(const mesh_link *l, uint64_t now)
{
    if (l->local_is_a != 1 || l->phase != MESH_LINK_IDLE) {
        return 0;
    }
    if (l->rekey_requested) {
        return 1;
    }
    return mesh_session_rekey_due(&l->session, now);
}

/* Writes fragment out_index of the flight being sent and moves on. */
/*@ requires mesh_link_valid(l);
    requires 1 <= l->out_flight <= 4 && l->out_index < l->out_count;
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->out_index, out[0 .. MESH_UDP_CAP - 1], *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP; */
static mesh_status mesh_link_emit(mesh_link *l, uint8_t *out,
                                  uint32_t *written)
{
    mesh_status status;
    uint8_t index = l->out_index;

    if (l->out_flight == 1) {
        status = mesh_fragment_encode(out, written, 1, index, l->init.m1,
                                      MESH_M1_SIZE, l->init.na,
                                      l->out_commitment, l->generation, l->tag);
    } else if (l->out_flight == 2) {
        status = mesh_fragment_encode(out, written, 2, index, l->resp.m2,
                                      MESH_M2_SIZE, l->resp.na,
                                      l->out_commitment, l->generation, l->tag);
    } else if (l->out_flight == 3) {
        status = mesh_fragment_encode(out, written, 3, index, l->init.m3,
                                      MESH_M3_SIZE, l->init.na,
                                      l->out_commitment, l->generation, l->tag);
    } else {
        status = mesh_fragment_encode(out, written, 4, index, l->resp.m4,
                                      MESH_M4_SIZE, l->resp.na,
                                      l->out_commitment, l->generation, l->tag);
    }
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
    l->out_index = (uint8_t)(index + 1);
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
    return status;
}

/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->ack_due, l->tx_route, l->session, out[0 .. MESH_UDP_CAP - 1],
            *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP &&
      l->tx_route == 2 && 1 <= l->active_path_len <= MESH_PATH_MAX_SIZE; */
static mesh_status mesh_link_ctrl_ack(mesh_link *l, uint8_t *out,
                                      uint32_t *written, uint64_t now)
{
    uint32_t alen = l->active_path_len;

    if (!l->ack_due) {
        return MESH_REJECT;
    }
    mesh_link_owe_ack(l, 0);
    if (alen == 0 || alen > MESH_PATH_MAX_SIZE ||
        mesh_link_seal(l, out, written, MESH_RECORD_READY_ACK, now) !=
            MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert l->active_path_len == alen; */
    mesh_link_set_tx(l, 2);
    return MESH_OK;
}

/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->ready, l->tx_route, l->session, out[0 .. MESH_UDP_CAP - 1],
            *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP &&
      l->tx_route == 2 && 1 <= l->active_path_len <= MESH_PATH_MAX_SIZE; */
static mesh_status mesh_link_ctrl_ready(mesh_link *l, uint8_t *out,
                                        uint32_t *written, uint64_t now)
{
    uint32_t alen = l->active_path_len;

    if (l->local_is_a != 1 || l->session.current >= MESH_NO_SLOT ||
        l->session.confirmed != 0 || alen == 0 || alen > MESH_PATH_MAX_SIZE ||
        mesh_link_ready_due(l, now) != MESH_OK ||
        mesh_link_seal(l, out, written, MESH_RECORD_READY, now) != MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert l->active_path_len == alen; */
    mesh_link_set_tx(l, 2);
    return MESH_OK;
}

/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->response_due, l->tx_route, l->session,
            out[0 .. MESH_UDP_CAP - 1], *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP &&
      l->tx_route == 4 && 1 <= l->response_path_len <= MESH_PATH_MAX_SIZE; */
static mesh_status mesh_link_ctrl_response(mesh_link *l, uint8_t *out,
                                           uint32_t *written, uint64_t now)
{
    uint32_t rlen = l->response_path_len;

    if (!l->response_due) {
        return MESH_REJECT;
    }
    mesh_link_owe_response(l, 0);
    if (rlen == 0 || rlen > MESH_PATH_MAX_SIZE ||
        mesh_link_seal_token(l, out, written, MESH_RECORD_PATH_RESPONSE, 0,
                             now) != MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert l->response_path_len == rlen; */
    mesh_link_set_tx(l, 4);
    return MESH_OK;
}

/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->probe, l->tx_route, l->session, out[0 .. MESH_UDP_CAP - 1],
            *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP &&
      l->tx_route == 3 && 1 <= l->probe_path_len <= MESH_PATH_MAX_SIZE; */
static mesh_status mesh_link_ctrl_challenge(mesh_link *l, uint8_t *out,
                                            uint32_t *written, uint64_t now)
{
    uint32_t plen = l->probe_path_len;

    if (!l->probing || plen == 0 || plen > MESH_PATH_MAX_SIZE ||
        mesh_link_probe_due(l, now) != MESH_OK ||
        mesh_link_seal_token(l, out, written, MESH_RECORD_PATH_CHALLENGE, 1,
                             now) != MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert l->probe_path_len == plen; */
    mesh_link_set_tx(l, 3);
    return MESH_OK;
}

/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->rekey_req_active, l->rekey_req, l->tx_route, l->session,
            out[0 .. MESH_UDP_CAP - 1], *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP &&
      l->tx_route == 2 && 1 <= l->active_path_len <= MESH_PATH_MAX_SIZE; */
static mesh_status mesh_link_ctrl_rekey(mesh_link *l, uint8_t *out,
                                        uint32_t *written, uint64_t now)
{
    uint32_t alen = l->active_path_len;

    if (l->local_is_a != 0 || l->session.current >= MESH_NO_SLOT ||
        l->session.candidate < MESH_NO_SLOT || alen == 0 ||
        alen > MESH_PATH_MAX_SIZE || !mesh_session_rekey_due(&l->session, now)) {
        return MESH_REJECT;
    }
    if (!l->rekey_req_active) {
        mesh_retry_start(&l->rekey_req, now, MESH_REKEY_WAIT_MS,
                         l->session.slot[l->session.current].deadline);
        l->rekey_req_active = 1;
    }
    if (mesh_link_rekey_due(l, now) != MESH_OK ||
        mesh_link_seal(l, out, written, MESH_RECORD_REKEY_REQUEST, now) !=
            MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert l->active_path_len == alen; */
    mesh_link_set_tx(l, 2);
    return MESH_OK;
}

/* Control records on the current session: READY_ACK, READY, PATH_RESPONSE,
   PATH_CHALLENGE, REKEY_REQUEST. READY comes before PATH_* so side A never
   tries to seal another record before its first READY. */
/*@ requires mesh_link_valid(l);
    requires \valid(out + (0 .. MESH_UDP_CAP - 1));
    requires \valid(written);
    requires \separated(l, out + (0 .. MESH_UDP_CAP - 1));
    requires \separated(l, written);
    requires \separated(written, out + (0 .. MESH_UDP_CAP - 1));
    assigns l->ack_due, l->ready, l->response_due, l->probe,
            l->rekey_req_active, l->rekey_req, l->tx_route,
            l->session, out[0 .. MESH_UDP_CAP - 1], *written;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *written <= MESH_UDP_CAP &&
      ((l->tx_route == 2 && 1 <= l->active_path_len <= MESH_PATH_MAX_SIZE) ||
       (l->tx_route == 3 && 1 <= l->probe_path_len <= MESH_PATH_MAX_SIZE) ||
       (l->tx_route == 4 && 1 <= l->response_path_len <= MESH_PATH_MAX_SIZE)); */
static mesh_status mesh_link_control(mesh_link *l, uint8_t *out,
                                     uint32_t *written, uint64_t now)
{
    if (mesh_link_ctrl_ack(l, out, written, now) == MESH_OK) {
        return MESH_OK;
    }
    if (mesh_link_ctrl_ready(l, out, written, now) == MESH_OK) {
        return MESH_OK;
    }
    if (mesh_link_ctrl_response(l, out, written, now) == MESH_OK) {
        return MESH_OK;
    }
    if (mesh_link_ctrl_challenge(l, out, written, now) == MESH_OK) {
        return MESH_OK;
    }
    return mesh_link_ctrl_rekey(l, out, written, now);
}

/*@ requires mesh_link_valid(l);
    assigns l->session;
    ensures mesh_link_valid(l); */
static void mesh_link_tick_session(mesh_link *l, uint64_t now)
{
    mesh_session_tick(&l->session, now);
    /*@ assert mesh_assembly_valid(&l->in); */
}

/*@ requires mesh_link_valid(l);
    assigns l->cand_path_len, l->active_path_len, l->active_num,
            l->response_due, l->response_path_len, l->probing,
            l->probe_path_len, l->probe_token[0 .. 31],
            l->rekey_requested, l->rekey_req_active;
    ensures mesh_link_valid(l); */
static void mesh_link_expire_paths(mesh_link *l, uint64_t now)
{
    if (l->session.candidate >= MESH_NO_SLOT) {
        l->cand_path_len = 0;
    }
    if (l->session.current >= MESH_NO_SLOT) {
        l->active_path_len = 0;
        l->active_num = 0;
        l->response_due = 0;
        l->response_path_len = 0;
        l->rekey_requested = 0;
        l->rekey_req_active = 0;
        mesh_link_stop_probe(l);
    } else if (l->probing && mesh_retry_expired(&l->probe, now)) {
        mesh_link_stop_probe(l);
    }
}

/* Ends an attempt or path probe whose time is up and drops expired sessions. */
/*@ requires mesh_link_valid(l);
    assigns *l;
    ensures mesh_link_valid(l); */
static void mesh_link_expire(mesh_link *l, uint64_t now)
{
    if (l->phase != MESH_LINK_IDLE && now >= l->deadline) {
        mesh_link_abandon(l);
    }
    mesh_link_tick_session(l, now);
    mesh_link_expire_paths(l, now);
}

mesh_status mesh_link_poll(mesh_link *l, uint8_t *out, uint32_t *written,
                           uint64_t now)
{
    mesh_link_expire(l, now);
    if (mesh_link_control(l, out, written, now) == MESH_OK) {
        return MESH_OK;
    }
    if (l->phase == MESH_LINK_PROBING) {
        if (l->path_len == 0 || mesh_link_timer_due(l, now) != MESH_OK) {
            return MESH_REJECT;
        }
        mesh_link_probe(l, out);
        mesh_link_written(l, written, MESH_PROBE_SIZE);
        mesh_link_set_tx(l, 1);
        return MESH_OK;
    }
    if (l->out_flight == 0 || l->path_len == 0) {
        return MESH_REJECT;
    }
    if (l->out_index >= l->out_count) {
        if (l->local_is_a != 1 || l->out_count == 0 ||
            mesh_link_timer_due(l, now) != MESH_OK) {
            return MESH_REJECT;
        }
        mesh_link_rewind(l);
    }
    if (mesh_link_emit(l, out, written) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_link_set_tx(l, 1);
    return MESH_OK;
}

/*@ requires mesh_link_valid(l);
    requires 1 <= n <= MESH_PATH_MAX_SIZE;
    requires \valid(dst + (0 .. MESH_PATH_MAX_SIZE - 1));
    requires \valid(dst_len);
    requires \valid_read(src + (0 .. n - 1));
    requires \separated(l, dst + (0 .. MESH_PATH_MAX_SIZE - 1), dst_len);
    requires \separated(dst + (0 .. MESH_PATH_MAX_SIZE - 1), src + (0 .. n - 1));
    assigns dst[0 .. MESH_PATH_MAX_SIZE - 1], *dst_len;
    ensures mesh_link_valid(l) && 1 <= *dst_len <= MESH_PATH_MAX_SIZE; */
static void mesh_link_copy_out(const mesh_link *l, uint8_t *dst,
                               uint32_t *dst_len, const uint8_t *src,
                               uint32_t n)
{
    (void)l;
    mesh_copy(dst, src, n);
    *dst_len = n;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

mesh_status mesh_link_poll_to(mesh_link *l, uint8_t *out, uint32_t *written,
                              uint8_t *path, uint32_t *path_len, uint64_t now)
{
    if (mesh_link_poll(l, out, written, now) != MESH_OK) {
        return MESH_REJECT;
    }
    if (l->tx_route == 1) {
        mesh_link_copy_out(l, path, path_len, l->path, l->path_len);
    } else if (l->tx_route == 2) {
        mesh_link_copy_out(l, path, path_len, l->active_path,
                           l->active_path_len);
    } else if (l->tx_route == 3) {
        mesh_link_copy_out(l, path, path_len, l->probe_path, l->probe_path_len);
    } else {
        mesh_link_copy_out(l, path, path_len, l->response_path,
                           l->response_path_len);
    }
    return MESH_OK;
}

mesh_status mesh_link_route(const mesh_link *l, uint8_t *path,
                            uint32_t *path_len)
{
    if (l->session.current >= MESH_NO_SLOT || l->active_path_len == 0 ||
        l->active_path_len > MESH_PATH_MAX_SIZE) {
        return MESH_REJECT;
    }
    mesh_copy(path, l->active_path, l->active_path_len);
    *path_len = l->active_path_len;
    return MESH_OK;
}

mesh_status mesh_link_probe_path(mesh_link *l, const uint8_t *path,
                                 uint32_t path_len, uint64_t now)
{
    if (l->session.current >= MESH_NO_SLOT ||
        now >= l->session.slot[l->session.current].deadline ||
        mesh_link_same_active_path(l, path, path_len)) {
        return MESH_REJECT;
    }
    return mesh_link_start_probe(l, path, path_len, now);
}

mesh_status mesh_link_send(mesh_link *l, uint8_t *out, uint32_t cap,
                           uint32_t *written, const uint8_t *pt,
                           uint32_t pt_len, uint64_t now)
{
    return mesh_session_seal(&l->session, out, cap, written, MESH_RECORD_DATA,
                             pt, pt_len, now);
}

mesh_status mesh_link_close(mesh_link *l, uint8_t reason, uint8_t *out,
                            uint32_t cap, uint32_t *written, uint64_t now)
{
    uint8_t body[1];

    body[0] = reason;
    if (mesh_session_seal(&l->session, out, cap, written, MESH_RECORD_CLOSE,
                          body, 1, now) != MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert mesh_assembly_valid(&l->in) && mesh_link_valid(l); */
    mesh_link_teardown(l);
    return MESH_OK;
}

/* Rotates the cookie secrets if due and writes the cookie for a probe. */
/*@ requires mesh_node_valid(n) && mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(reply + (0 .. 159));
    requires \separated(n, l);
    requires \separated(n, reply + (0 .. 159));
    requires \separated(l, reply + (0 .. 159));
    requires \separated(reply + (0 .. 159), d + (0 .. len - 1));
    assigns n->cookies, reply[0 .. 159];
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_cookie(mesh_node *n, const mesh_link *l,
                                    const uint8_t *d, uint32_t len,
                                    const uint8_t *path, uint32_t path_len,
                                    uint8_t *reply, uint64_t now)
{
    (void)l;
    if (mesh_cookie_keys_refresh(&n->cookies, now) != MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert mesh_node_valid(n); */
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_link_valid(l); */
    return mesh_cookie_issue(&n->cookies, reply, d, len, n->node_id, n->boot_id,
                             path, path_len, now);
}

/* Side B answers a probe with a cookie and keeps nothing. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(reply + (0 .. 159));
    requires \valid(reply_len);
    requires \separated(n, reply + (0 .. 159));
    requires \separated(n, reply_len);
    requires \separated(reply + (0 .. 159), d + (0 .. len - 1));
    requires \separated(reply + (0 .. 159), reply_len);
    requires \separated(n, l);
    requires \separated(l, reply + (0 .. 159));
    requires \separated(l, reply_len);
    assigns n->cookie_work.tokens, n->cookie_work.last, n->cookies,
            reply[0 .. 159], *reply_len;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *reply_len == \old(*reply_len) || *reply_len == 160; */
static mesh_status mesh_link_on_probe(mesh_node *n, const mesh_link *l,
                                      const uint8_t *d, uint32_t len,
                                      const uint8_t *path, uint32_t path_len,
                                      uint8_t *reply, uint32_t *reply_len,
                                      uint64_t now)
{
    if (l->local_is_a != 0 || mesh_probe_check(d, len) != MESH_OK ||
        mesh_link_pay_cookie(n, l, now) != MESH_OK ||
        mesh_link_cookie(n, l, d, len, path, path_len, reply, now) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_link_put32(n, l, reply_len, MESH_PROBE_SIZE);
    return MESH_OK;
}

/* Side A got the cookie for its probe: start sending M1. */
/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(l, d + (0 .. len - 1));
    assigns *l;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_on_cookie(mesh_link *l, const uint8_t *d,
                                       uint32_t len, const uint8_t *path,
                                       uint32_t path_len, uint64_t now)
{
    if (l->local_is_a != 1 || l->phase != MESH_LINK_PROBING ||
        now >= l->deadline || mesh_cookie_check(d, len) != MESH_OK ||
        !mesh_link_same_path(l, path, path_len) ||
        !mesh_equal(d + MESH_PROBE_NA_OFFSET, l->init.na, MESH_NONCE_SIZE) ||
        !mesh_equal(d + MESH_PROBE_COMMITMENT_OFFSET, l->out_commitment,
                    MESH_HASH_SIZE)) {
        return MESH_REJECT;
    }
    mesh_copy(l->generation, d + MESH_COOKIE_GENERATION_OFFSET,
              MESH_GENERATION_SIZE);
    mesh_copy(l->tag, d + MESH_COOKIE_TAG_OFFSET, MESH_HASH_SIZE);
    l->phase = MESH_LINK_HANDSHAKE;
    /*@ assert mesh_link_valid(l); */
    mesh_link_out(l, 1);
    mesh_link_arm(l, now);
    return MESH_OK;
}

/* Adds a fragment that passed admission to the one reassembly of the link,
   starting it when none is in progress for that flight. */
/*@ requires mesh_link_valid(l);
    requires 1 <= flight <= 4;
    requires MESH_FRAGMENT_HEADER_SIZE <= len;
    requires \valid_read(d + (0 .. len - 1));
    requires \separated(l, d + (0 .. len - 1));
    assigns l->in;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> l->in.active == 1 && l->in.flight == flight; */
static mesh_status mesh_link_admit(mesh_link *l, const uint8_t *d, uint32_t len,
                                   uint8_t flight, uint64_t deadline,
                                   uint64_t now)
{
    int fresh = !l->in.active || l->in.complete || now >= l->in.deadline ||
                l->in.flight != flight;
    mesh_status status;

    if (fresh) {
        /* Cannot fail: the flight number is one of the four. */
        (void)mesh_assembly_start(&l->in, flight, d + MESH_FRAGMENT_NA_OFFSET,
                                  d + MESH_FRAGMENT_COMMITMENT_OFFSET,
                                  deadline);
    }
    status = mesh_assembly_add(&l->in, d, len, now);
    if (status != MESH_OK && fresh) {
        mesh_assembly_reset(&l->in);
    }
    return status;
}

/* Side B, a whole M1 that is an exact copy of the one already answered:
   send the same M2 again. Must arrive on the pending attempt's route before
   its deadline; leaves l->in untouched. */
/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(m1 + (0 .. MESH_M1_SIZE - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(&l->resp, m1 + (0 .. MESH_M1_SIZE - 1));
    assigns l->resp.repeats, l->out_index;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_m1_repeat(mesh_link *l, const uint8_t *m1,
                                       const uint8_t *path, uint32_t path_len,
                                       uint64_t now)
{
    uint8_t reply = 0;

    if (l->phase != MESH_LINK_HANDSHAKE || now >= l->deadline ||
        l->out_flight != 2 || !mesh_link_same_path(l, path, path_len) ||
        mesh_responder_repeat(&l->resp, m1, MESH_M1_SIZE, &reply) != MESH_OK) {
        return MESH_REJECT;
    }
    mesh_link_rewind(l);
    return MESH_OK;
}

/* Side B, a whole new M1. On success l->floor has moved and must be stored
   before M2 leaves. An unauthenticated or stale M1 leaves any active attempt
   and any in-progress M3 reassembly untouched. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(m1 + (0 .. MESH_M1_SIZE - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(n, l);
    requires \separated(&l->resp, m1 + (0 .. MESH_M1_SIZE - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    assigns n->work, *l;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_m1_fresh(mesh_node *n, mesh_link *l,
                                      const uint8_t *m1, const uint8_t *path,
                                      uint32_t path_len, uint64_t now)
{
    uint64_t seq = 0;

    if (mesh_link_pay(n, l, now) != MESH_OK) {
        return MESH_REJECT;
    }
    if (mesh_responder_m1(&l->resp, &l->pair, l->seed, l->peer_pk, m1,
                          MESH_M1_SIZE, l->floor, &seq) != MESH_OK) {
        /*@ assert mesh_link_valid(l); */
        if (l->phase != MESH_LINK_IDLE && l->resp.state == MESH_HS_IDLE) {
            mesh_link_abandon(l);
        }
        return MESH_REJECT;
    }
    /*@ assert mesh_link_valid(l); */
    mesh_link_clear_in(l);
    mesh_link_set_path(l, path, path_len);
    mesh_link_begin(l, seq, seq + 1, MESH_LINK_HANDSHAKE, now);
    mesh_link_out(l, 2);
    return MESH_OK;
}

/* Side A, a whole M2. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires \separated(n, l);
    assigns n->work, *l;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_m2(mesh_node *n, mesh_link *l, uint64_t now)
{
    if (mesh_link_pay(n, l, now) != MESH_OK ||
        mesh_initiator_m2(&l->init, l->seed, l->peer_pk, l->in.data,
                          MESH_M2_SIZE) != MESH_OK) {
        /*@ assert mesh_session_valid(&l->session); */
        /*@ assert mesh_assembly_valid(&l->in); */
        /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
        /*@ assert mesh_bucket_valid(&n->work); */
        /*@ assert mesh_rate_bucket_valid(&n->cookie_work); */
        /*@ assert mesh_aggregate_valid(&n->failures); */
        return MESH_REJECT;
    }
    /*@ assert mesh_link_valid(l); */
    mesh_crypto_wipe(l->generation, MESH_GENERATION_SIZE);
    mesh_crypto_wipe(l->tag, MESH_HASH_SIZE);
    mesh_link_out(l, 3);
    mesh_link_arm(l, now);
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
    /*@ assert mesh_bucket_valid(&n->work); */
    /*@ assert mesh_rate_bucket_valid(&n->cookie_work); */
    /*@ assert mesh_aggregate_valid(&n->failures); */
    return MESH_OK;
}

/* Side B, a whole M3. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires \separated(n, l);
    assigns n->work, *l;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_m3(mesh_node *n, mesh_link *l, uint64_t now)
{
    uint8_t reply = 0;

    if (l->out_flight == 4 &&
        mesh_responder_repeat(&l->resp, l->in.data, MESH_M3_SIZE, &reply) ==
            MESH_OK) {
        mesh_link_rewind(l);
        /*@ assert mesh_bucket_valid(&n->work) && mesh_rate_bucket_valid(&n->cookie_work) && mesh_aggregate_valid(&n->failures); */
        return MESH_OK;
    }
    if (l->resp.state != MESH_HS_WAIT_M3 || mesh_link_pay(n, l, now) != MESH_OK ||
        mesh_responder_m3(&l->resp, l->peer_pk, l->in.data, MESH_M3_SIZE) !=
            MESH_OK) {
        /*@ assert mesh_session_valid(&l->session); */
        /*@ assert mesh_assembly_valid(&l->in); */
        /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
        /*@ assert mesh_bucket_valid(&n->work); */
        /*@ assert mesh_rate_bucket_valid(&n->cookie_work); */
        /*@ assert mesh_aggregate_valid(&n->failures); */
        return MESH_REJECT;
    }
    /*@ assert mesh_link_valid(l); */
    if (mesh_session_install(&l->session, l->resp.sid, l->resp.root, l->seq,
                             l->started, now) != MESH_OK) {
        /*@ assert mesh_link_valid(l); */
        mesh_link_abandon(l);
        /*@ assert mesh_session_valid(&l->session); */
        /*@ assert mesh_assembly_valid(&l->in); */
        /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
        /*@ assert mesh_bucket_valid(&n->work); */
        /*@ assert mesh_rate_bucket_valid(&n->cookie_work); */
        /*@ assert mesh_aggregate_valid(&n->failures); */
        return MESH_REJECT;
    }
    /*@ assert mesh_link_valid(l); */
    mesh_link_save_cand_path(l);
    /*@ assert mesh_bucket_valid(&n->work) && mesh_rate_bucket_valid(&n->cookie_work) && mesh_aggregate_valid(&n->failures); */
    mesh_link_out(l, 4);
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_retry_valid(&l->timer) && mesh_retry_valid(&l->ready); */
    /*@ assert mesh_bucket_valid(&n->work); */
    /*@ assert mesh_rate_bucket_valid(&n->cookie_work); */
    /*@ assert mesh_aggregate_valid(&n->failures); */
    return MESH_OK;
}

/*@ requires mesh_link_valid(l);
    assigns l->ready;
    ensures mesh_link_valid(l); */
static void mesh_link_arm_ready(mesh_link *l, uint64_t now)
{
    mesh_retry_start(&l->ready, now, MESH_READY_WAIT_MS,
                     mesh_after(now, MESH_ATTEMPT_MS));
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

/* Side A, a whole M4: with it the attempt ends, whether or not the session
   could be installed. */
/*@ requires mesh_link_valid(l);
    assigns *l;
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_m4(mesh_link *l, uint64_t now)
{
    mesh_status status;

    if (mesh_initiator_m4(&l->init, l->in.data, MESH_M4_SIZE) != MESH_OK) {
        return MESH_REJECT;
    }
    /*@ assert mesh_link_valid(l); */
    status = mesh_session_install(&l->session, l->init.sid, l->init.root,
                                  l->seq, l->started, now);
    /*@ assert mesh_link_valid(l); */
    if (status == MESH_OK) {
        mesh_link_clear_rekey(l);
        mesh_link_activate_handshake_path(l);
        mesh_link_arm_ready(l, now);
    }
    /*@ assert mesh_link_valid(l); */
    mesh_link_abandon(l);
    return status;
}

/* 1 when a fragment of `flight` is what the pending attempt waits for. */
/*@ requires mesh_link_valid(l);
    requires 2 <= flight <= 4;
    requires MESH_FRAGMENT_HEADER_SIZE <= len;
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_link_expects(const mesh_link *l, uint8_t flight,
                             const uint8_t *d, uint32_t len,
                             const uint8_t *path, uint32_t path_len)
{
    (void)len;
    if (l->phase != MESH_LINK_HANDSHAKE ||
        !mesh_link_same_path(l, path, path_len)) {
        return 0;
    }
    if (flight == 3) {
        return l->local_is_a == 0 && l->resp.state != MESH_HS_IDLE &&
               mesh_equal(d + MESH_FRAGMENT_NA_OFFSET, l->resp.na,
                          MESH_NONCE_SIZE)
                   ? 1
                   : 0;
    }
    if (l->local_is_a != 1 ||
        l->init.state != (flight == 2 ? MESH_HS_WAIT_M2 : MESH_HS_WAIT_M4)) {
        return 0;
    }
    return mesh_equal(d + MESH_FRAGMENT_NA_OFFSET, l->init.na, MESH_NONCE_SIZE)
               ? 1
               : 0;
}

/* A whole flight has been reassembled: run the step it belongs to. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= flight <= 4;
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(event);
    requires \separated(n, l);
    requires \separated(n, event);
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, event);
    assigns n->work, *l, *event;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_FLOOR ||
      *event == MESH_LINK_CONNECTED; */
static mesh_status mesh_link_complete(mesh_node *n, mesh_link *l,
                                      uint8_t flight, const uint8_t *path,
                                      uint32_t path_len, uint8_t *event,
                                      uint64_t now)
{
    mesh_status status;

    if (flight == 1) {
        status = mesh_link_m1_repeat(l, l->in.data, path, path_len, now);
        if (status != MESH_OK) {
            status =
                mesh_link_m1_fresh(n, l, l->in.data, path, path_len, now);
            if (status == MESH_OK) {
                mesh_link_put8(n, l, event, MESH_LINK_FLOOR);
            }
        }
    } else if (flight == 2) {
        status = mesh_link_m2(n, l, now);
    } else if (flight == 3) {
        status = mesh_link_m3(n, l, now);
    } else {
        status = mesh_link_m4(l, now);
        if (status == MESH_OK) {
            mesh_link_put8(n, l, event, MESH_LINK_CONNECTED);
        }
    }
    mesh_link_clear_in(l);
    return status;
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    assigns l->init, l->resp, l->in, l->phase, l->out_flight, l->out_index,
            l->out_count, l->generation[0 .. 7], l->tag[0 .. 47];
    ensures mesh_node_valid(n) && mesh_link_valid(l); */
static void mesh_link_abandon_beside(const mesh_node *n, mesh_link *l)
{
    (void)n;
    mesh_link_abandon(l);
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    assigns l->ack_due;
    ensures mesh_node_valid(n) && mesh_link_valid(l); */
static void mesh_link_owe_ack_beside(const mesh_node *n, mesh_link *l)
{
    (void)n;
    mesh_link_owe_ack(l, 1);
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    requires 1 <= flight <= 4;
    requires MESH_FRAGMENT_HEADER_SIZE <= len;
    requires \valid_read(d + (0 .. len - 1));
    requires \separated(l, d + (0 .. len - 1));
    assigns l->in;
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT; */
static mesh_status mesh_link_admit_beside(const mesh_node *n, mesh_link *l,
                                          const uint8_t *d, uint32_t len,
                                          uint8_t flight, uint64_t deadline,
                                          uint64_t now)
{
    (void)n;
    return mesh_link_admit(l, d, len, flight, deadline, now);
}

/* 1 when d is a syntactically valid fragment of flight 1. */
/*@ requires \valid_read(d + (0 .. len - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_link_m1_fragment(const uint8_t *d, uint32_t len)
{
    mesh_fragment f;
    return mesh_fragment_decode(d, len, &f) == MESH_OK && f.flight == 1 ? 1 : 0;
}

/* Decides whether a fragment may enter the reassembly: an M1 needs a cookie
   for this route, any other flight a pending attempt that waits for it.
   Gives the flight number and the deadline its reassembly would get. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(flight);
    requires \valid(deadline);
    requires \separated(n, l);
    requires \separated(n, flight);
    requires \separated(n, deadline);
    requires \separated(l, flight);
    requires \separated(l, deadline);
    requires \separated(flight, deadline);
    assigns n->cookie_work.tokens, n->cookie_work.last, *flight, *deadline;
    ensures mesh_node_valid(n);
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==>
      1 <= *flight <= 4 && MESH_FRAGMENT_HEADER_SIZE <= len; */
static mesh_status mesh_link_gate(mesh_node *n, const mesh_link *l,
                                  const uint8_t *d, uint32_t len,
                                  const uint8_t *path, uint32_t path_len,
                                  uint8_t *flight, uint64_t *deadline,
                                  uint64_t now)
{
    uint8_t number;

    /* Only the flight number is read here; the reassembly checks the whole
       header before it uses a byte of the fragment. */
    if (len < MESH_FRAGMENT_HEADER_SIZE || d[5] < 1 || d[5] > 4) {
        return MESH_REJECT;
    }
    number = d[5];
    mesh_link_put8(n, l, flight, number);
    if (number == 1) {
        /* The cookie HMAC check uses cookie_work, keeping n->work reserved for
           post-quantum flights after a valid cookie reassembles. */
        mesh_link_put64(n, l, deadline, mesh_after(now, MESH_ASSEMBLY_MS));
        if (l->local_is_a != 0 || !mesh_link_m1_fragment(d, len) ||
            mesh_link_pay_cookie(n, l, now) != MESH_OK) {
            return MESH_REJECT;
        }
        return mesh_cookie_verify(&n->cookies, d, len, n->node_id, n->boot_id,
                                  path, path_len, now);
    }
    {
        uint64_t cap = mesh_after(now, MESH_ASSEMBLY_MS);
        mesh_link_put64(n, l, deadline, cap < l->deadline ? cap : l->deadline);
    }
    return mesh_link_expects(l, number, d, len, path, path_len) ? MESH_OK
                                                                : MESH_REJECT;
}

/* Gate, then the reassembly. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(flight);
    requires \separated(n, l);
    requires \separated(n, flight);
    requires \separated(l, flight);
    requires \separated(l, d + (0 .. len - 1));
    assigns n->cookie_work.tokens, n->cookie_work.last, l->in, *flight;
    ensures mesh_node_valid(n);
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures \result == MESH_OK ==> 1 <= *flight <= 4; */
static mesh_status mesh_link_take(mesh_node *n, mesh_link *l, const uint8_t *d,
                                  uint32_t len, const uint8_t *path,
                                  uint32_t path_len, uint8_t *flight,
                                  uint64_t now)
{
    uint64_t deadline = 0;

    if (mesh_link_gate(n, l, d, len, path, path_len, flight, &deadline, now) !=
        MESH_OK) {
        return MESH_REJECT;
    }
    return mesh_link_admit_beside(n, l, d, len, *flight, deadline, now);
}

/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(event);
    requires \separated(n, l);
    requires \separated(n, event);
    requires \separated(l, d + (0 .. len - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, event);
    assigns n->work, n->cookie_work.tokens, n->cookie_work.last, *l, *event;
    ensures mesh_node_valid(n);
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_FLOOR ||
      *event == MESH_LINK_CONNECTED; */
static mesh_status mesh_link_on_fragment(mesh_node *n, mesh_link *l,
                                         const uint8_t *d, uint32_t len,
                                         const uint8_t *path, uint32_t path_len,
                                         uint8_t *event, uint64_t now)
{
    uint8_t flight = 0;

    if (mesh_link_take(n, l, d, len, path, path_len, &flight, now) != MESH_OK) {
        return MESH_REJECT;
    }
    if (!l->in.complete) {
        return MESH_OK;
    }
    return mesh_link_complete(n, l, flight, path, path_len, event, now);
}

/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid_read(pt + (0 .. 31));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, pt + (0 .. 31));
    assigns l->response_token[0 .. 31],
            l->response_path[0 .. MESH_PATH_MAX_SIZE - 1],
            l->response_path_len, l->response_due;
    ensures mesh_link_valid(l); */
static void mesh_link_queue_response(mesh_link *l, const uint8_t *path,
                                     uint32_t path_len, const uint8_t *pt)
{
    mesh_copy(l->response_token, pt, MESH_NONCE_SIZE);
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    mesh_copy(l->response_path, path, path_len);
    l->response_path_len = path_len;
    l->response_due = 1;
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

/*@ requires mesh_link_valid(l);
    requires n <= cap;
    requires \valid(pt + (0 .. cap - 1));
    requires \separated(l, pt + (0 .. cap - 1));
    assigns pt[0 .. cap - 1];
    ensures mesh_link_valid(l); */
static void mesh_link_wipe_buf(const mesh_link *l, uint8_t *pt, uint32_t n,
                               uint32_t cap)
{
    (void)l;
    (void)cap;
    mesh_crypto_wipe(pt, n);
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    assigns l->active_path[0 .. MESH_PATH_MAX_SIZE - 1], l->active_path_len,
            l->active_num, l->probing, l->probe_token[0 .. 31],
            l->probe_path[0 .. MESH_PATH_MAX_SIZE - 1], l->probe_path_len,
            l->probe;
    ensures mesh_link_valid(l); */
static void mesh_link_touch_active(mesh_link *l, uint64_t number,
                                   const uint8_t *path, uint32_t path_len,
                                   uint64_t now)
{
    if (l->active_path_len == 0) {
        mesh_copy(l->active_path, path, path_len);
        l->active_path_len = path_len;
        l->active_num = number;
        /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    } else if (mesh_link_same_active_path(l, path, path_len)) {
        if (number > l->active_num) {
            l->active_num = number;
        }
        /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    } else if (!l->probing && number >= l->active_num) {
        (void)mesh_link_start_probe(l, path, path_len, now);
    }
}

/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid_read(pt + (0 .. 31));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, pt + (0 .. 31));
    assigns l->active_path[0 .. MESH_PATH_MAX_SIZE - 1], l->active_path_len,
            l->active_num, l->probing, l->probe_path_len,
            l->probe_token[0 .. 31];
    ensures mesh_link_valid(l);
    ensures \result == 0 || \result == 1; */
static int mesh_link_check_response(mesh_link *l, uint64_t number,
                                    const uint8_t *path, uint32_t path_len,
                                    const uint8_t *pt, uint64_t now)
{
    if (!l->probing || mesh_retry_expired(&l->probe, now) ||
        !mesh_link_same_probe_path(l, path, path_len) ||
        mesh_crypto_equal(pt, l->probe_token, MESH_NONCE_SIZE) != 1) {
        return 0;
    }
    mesh_copy(l->active_path, path, path_len);
    l->active_path_len = path_len;
    if (number > l->active_num) {
        l->active_num = number;
    }
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
    mesh_link_stop_probe(l);
    return 1;
}

/* Updates active/probed/response route state for an accepted record on the
   current session. Returns 1 when a PATH_RESPONSE promoted probe_path. */
/*@ requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires what <= 2 && plaintext_len <= cap;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(pt + (0 .. cap - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, pt + (0 .. cap - 1));
    assigns l->active_path[0 .. MESH_PATH_MAX_SIZE - 1], l->active_path_len,
            l->cand_path_len, l->active_num, l->probing,
            l->probe_token[0 .. 31],
            l->probe_path[0 .. MESH_PATH_MAX_SIZE - 1], l->probe_path_len,
            l->probe, l->response_due, l->response_token[0 .. 31],
            l->response_path[0 .. MESH_PATH_MAX_SIZE - 1],
            l->response_path_len, pt[0 .. cap - 1];
    ensures mesh_link_valid(l);
    ensures \result == 0 || \result == 1; */
static int mesh_link_observe_path(mesh_link *l, uint8_t what, uint8_t type,
                                  uint64_t number, const uint8_t *path,
                                  uint32_t path_len, uint8_t *pt,
                                  uint32_t plaintext_len, uint32_t cap,
                                  uint64_t now)
{
    if (l->probing && mesh_retry_expired(&l->probe, now)) {
        mesh_link_stop_probe(l);
    }
    if (what == MESH_EVENT_ACTIVATED) {
        mesh_link_activate_cand_path(l, path, path_len, number);
        if (!mesh_link_same_active_path(l, path, path_len)) {
            (void)mesh_link_start_probe(l, path, path_len, now);
        }
        return 0;
    }
    if (type == MESH_RECORD_PATH_CHALLENGE &&
        plaintext_len == MESH_NONCE_SIZE) {
        mesh_link_queue_response(l, path, path_len, pt);
        mesh_link_wipe_buf(l, pt, MESH_NONCE_SIZE, cap);
        mesh_link_touch_active(l, number, path, path_len, now);
        return 0;
    }
    if (type == MESH_RECORD_PATH_RESPONSE &&
        plaintext_len == MESH_NONCE_SIZE) {
        int migrated =
            mesh_link_check_response(l, number, path, path_len, pt, now);
        mesh_link_wipe_buf(l, pt, MESH_NONCE_SIZE, cap);
        return migrated;
    }
    mesh_link_touch_active(l, number, path, path_len, now);
    return 0;
}

/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires what <= 2 && plaintext_len <= cap;
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(pt + (0 .. cap - 1));
    requires \separated(n, l);
    requires \separated(n, pt + (0 .. cap - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, pt + (0 .. cap - 1));
    assigns l->active_path[0 .. MESH_PATH_MAX_SIZE - 1], l->active_path_len,
            l->cand_path_len, l->active_num, l->probing,
            l->probe_token[0 .. 31],
            l->probe_path[0 .. MESH_PATH_MAX_SIZE - 1], l->probe_path_len,
            l->probe, l->response_due, l->response_token[0 .. 31],
            l->response_path[0 .. MESH_PATH_MAX_SIZE - 1],
            l->response_path_len, pt[0 .. cap - 1];
    ensures mesh_node_valid(n) && mesh_link_valid(l);
    ensures \result == 0 || \result == 1; */
static int mesh_link_observe_beside(const mesh_node *n, mesh_link *l,
                                    uint8_t what, uint8_t type, uint64_t number,
                                    const uint8_t *path, uint32_t path_len,
                                    uint8_t *pt, uint32_t plaintext_len,
                                    uint32_t cap, uint64_t now)
{
    int r = mesh_link_observe_path(l, what, type, number, path, path_len, pt,
                                   plaintext_len, cap, now);
    /*@ assert mesh_bucket_valid(&n->work) && mesh_rate_bucket_valid(&n->cookie_work) && mesh_aggregate_valid(&n->failures); */
    (void)n;
    return r;
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l);
    requires plaintext_len <= cap;
    requires \valid(pt + (0 .. cap - 1));
    requires \separated(n, pt + (0 .. cap - 1));
    requires \separated(l, pt + (0 .. cap - 1));
    assigns pt[0 .. cap - 1];
    ensures mesh_node_valid(n) && mesh_link_valid(l); */
static void mesh_link_wipe_pt_beside(const mesh_node *n, const mesh_link *l,
                                     uint8_t *pt, uint32_t plaintext_len,
                                     uint32_t cap)
{
    (void)n;
    (void)l;
    (void)cap;
    mesh_crypto_wipe(pt, plaintext_len);
    /*@ assert mesh_session_valid(&l->session) && mesh_assembly_valid(&l->in); */
}

/* What an accepted record means for the link and for the caller. */
/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires what <= 2 && plaintext_len <= cap && migrated <= 1;
    requires \valid(pt_len);
    requires \valid(event);
    requires \separated(n, l);
    requires \separated(n, pt_len);
    requires \separated(n, event);
    requires \separated(l, pt_len);
    requires \separated(l, event);
    requires \separated(pt_len, event);
    assigns *l, *pt_len, *event;
    ensures mesh_node_valid(n);
    ensures mesh_link_valid(l);
    ensures *event == \old(*event) || *event == MESH_LINK_DATA ||
      *event == MESH_LINK_CONNECTED || *event == MESH_LINK_MIGRATED;
    ensures *pt_len == \old(*pt_len) || *pt_len <= cap; */
static void mesh_link_accepted(const mesh_node *n, mesh_link *l, uint8_t what,
                               uint8_t type, uint32_t plaintext_len,
                               uint32_t cap, int migrated, uint32_t *pt_len,
                               uint8_t *event)
{
    (void)cap;
    if (migrated) {
        mesh_link_put8(n, l, event, MESH_LINK_MIGRATED);
    } else if (what == MESH_EVENT_ACTIVATED) {
        /* The peer has M4 and uses the session: end that attempt, not a
           newer one. */
        mesh_link_put8(n, l, event, MESH_LINK_CONNECTED);
        mesh_link_owe_ack(l, 1);
        l->rekey_req_active = 0;
        if (l->phase != MESH_LINK_IDLE && l->seq <= l->session.activated) {
            mesh_link_abandon_beside(n, l);
        }
    } else if (what == MESH_EVENT_READY) {
        mesh_link_owe_ack_beside(n, l);
    } else if (type == MESH_RECORD_DATA) {
        mesh_link_put32(n, l, pt_len, plaintext_len);
        mesh_link_put8(n, l, event, MESH_LINK_DATA);
    }
}

/* 1 when session slot k is in use and has this id. */
/*@ requires mesh_link_valid(l) && k <= 3;
    requires \valid_read(sid + (0 .. MESH_SID_SIZE - 1));
    assigns \nothing;
    ensures \result == 0 || \result == 1; */
static int mesh_link_has_sid(const mesh_link *l, uint8_t k, const uint8_t *sid)
{
    if (k >= MESH_NO_SLOT) {
        return 0;
    }
    return mesh_equal(l->session.slot[k].sid, sid, MESH_SID_SIZE) ? 1 : 0;
}

/*@ requires mesh_node_valid(n) && mesh_link_valid(l) && \separated(n, l);
    assigns l->rekey_requested;
    ensures mesh_node_valid(n) && mesh_link_valid(l); */
static void mesh_link_mark_rekey_beside(const mesh_node *n, mesh_link *l)
{
    if (l->local_is_a == 1) {
        l->rekey_requested = 1;
    }
    /*@ assert mesh_bucket_valid(&n->work) && mesh_rate_bucket_valid(&n->cookie_work) && mesh_aggregate_valid(&n->failures); */
    (void)n;
}

/*@ requires mesh_node_valid(n);
    requires mesh_link_valid(l);
    requires 1 <= path_len <= MESH_PATH_MAX_SIZE;
    requires \valid_read(d + (0 .. len - 1));
    requires \valid_read(path + (0 .. path_len - 1));
    requires \valid(pt + (0 .. cap - 1));
    requires \valid(pt_len);
    requires \valid(event);
    requires \separated(n, l);
    requires \separated(n, pt + (0 .. cap - 1));
    requires \separated(n, pt_len);
    requires \separated(n, event);
    requires \separated(l, d + (0 .. len - 1));
    requires \separated(l, path + (0 .. path_len - 1));
    requires \separated(l, pt + (0 .. cap - 1));
    requires \separated(l, pt_len);
    requires \separated(l, event);
    requires \separated(pt + (0 .. cap - 1), d + (0 .. len - 1));
    requires \separated(pt + (0 .. cap - 1), path + (0 .. path_len - 1));
    requires \separated(pt + (0 .. cap - 1), pt_len);
    requires \separated(pt + (0 .. cap - 1), event);
    requires \separated(pt_len, event);
    assigns n->failures, *l, pt[0 .. cap - 1], *pt_len, *event;
    ensures mesh_node_valid(n);
    ensures mesh_link_valid(l);
    ensures \result == MESH_OK || \result == MESH_REJECT;
    ensures *event == \old(*event) || *event == MESH_LINK_DATA ||
      *event == MESH_LINK_CONNECTED || *event == MESH_LINK_MIGRATED ||
      *event == MESH_LINK_CLOSED;
    ensures *pt_len == \old(*pt_len) || *pt_len <= cap; */
static mesh_status mesh_link_on_record(mesh_node *n, mesh_link *l,
                                       const uint8_t *d, uint32_t len,
                                       const uint8_t *path, uint32_t path_len,
                                       uint8_t *pt, uint32_t cap,
                                       uint32_t *pt_len, uint8_t *event,
                                       uint64_t now)
{
    mesh_record rec;
    uint8_t what = 0;
    uint8_t prev_event = *event;
    uint32_t prev_pt_len = *pt_len;
    int on_current;
    int migrated = 0;
    mesh_status status = mesh_session_open(&l->session, &n->failures, pt, cap,
                                           &rec, &what, d, len, now);
    /*@ assert mesh_session_valid(&l->session); */
    /*@ assert mesh_assembly_valid(&l->in); */
    /*@ assert mesh_link_valid(l); */
    /*@ assert mesh_bucket_valid(&n->work); */
    /*@ assert mesh_rate_bucket_valid(&n->cookie_work); */
    /*@ assert mesh_node_valid(n); */
    /*@ assert *event == prev_event && *pt_len == prev_pt_len; */
    if (status != MESH_OK) {
        return MESH_REJECT;
    }
    on_current = (what == MESH_EVENT_ACTIVATED) ||
                 mesh_link_has_sid(l, l->session.current,
                                   d + MESH_RECORD_SID_OFFSET);
    if (on_current && rec.type == MESH_RECORD_CLOSE) {
        mesh_link_teardown_beside(n, l);
        mesh_link_put32(n, l, pt_len, rec.plaintext_len);
        mesh_link_put8(n, l, event, MESH_LINK_CLOSED);
        return MESH_OK;
    }
    if (on_current) {
        if (rec.type == MESH_RECORD_REKEY_REQUEST) {
            mesh_link_mark_rekey_beside(n, l);
        }
        migrated = mesh_link_observe_beside(n, l, what, rec.type, rec.number,
                                            path, path_len, pt,
                                            rec.plaintext_len, cap, now);
    } else if (rec.type != MESH_RECORD_DATA && rec.plaintext_len > 0) {
        mesh_link_wipe_pt_beside(n, l, pt, rec.plaintext_len, cap);
    }
    mesh_link_put8(n, l, event, prev_event);
    mesh_link_put32(n, l, pt_len, prev_pt_len);
    mesh_link_accepted(n, l, what, rec.type, rec.plaintext_len, cap, migrated,
                       pt_len, event);
    return MESH_OK;
}

mesh_status mesh_link_receive(mesh_node *n, mesh_link *l, const uint8_t *d,
                              uint32_t len, const uint8_t *path,
                              uint32_t path_len, uint8_t *pt, uint32_t cap,
                              uint32_t *pt_len, uint8_t *reply,
                              uint32_t *reply_len, uint8_t *event,
                              uint64_t now)
{
    uint8_t kind = mesh_datagram_kind(d, len);

    mesh_link_put8(n, l, event, MESH_LINK_NONE);
    mesh_link_put32(n, l, reply_len, 0);
    mesh_link_put32(n, l, pt_len, 0);
    if (kind == MESH_KIND_PROBE) {
        return mesh_link_on_probe(n, l, d, len, path, path_len, reply,
                                  reply_len, now);
    }
    if (kind == MESH_KIND_COOKIE) {
        return mesh_link_on_cookie(l, d, len, path, path_len, now);
    }
    if (kind == MESH_KIND_FRAGMENT) {
        return mesh_link_on_fragment(n, l, d, len, path, path_len, event, now);
    }
    if (kind == MESH_KIND_RECORD) {
        return mesh_link_on_record(n, l, d, len, path, path_len, pt, cap,
                                   pt_len, event, now);
    }
    return MESH_REJECT;
}

int mesh_link_wants(const mesh_link *l, const uint8_t *d, uint32_t len,
                    const uint8_t *path, uint32_t path_len)
{
    uint8_t kind = mesh_datagram_kind(d, len);

    if (kind == MESH_KIND_RECORD) {
        const uint8_t *sid;

        if (len < MESH_RECORD_HEADER_SIZE) {
            return 0;
        }
        sid = d + MESH_RECORD_SID_OFFSET;
        return mesh_link_has_sid(l, l->session.current, sid) ||
               mesh_link_has_sid(l, l->session.candidate, sid) ||
               mesh_link_has_sid(l, l->session.previous, sid)
                   ? 1
                   : 0;
    }
    if (kind == MESH_KIND_COOKIE) {
        return len == MESH_PROBE_SIZE && l->local_is_a == 1 &&
               l->phase == MESH_LINK_PROBING &&
               mesh_link_same_path(l, path, path_len) &&
               mesh_equal(d + MESH_PROBE_NA_OFFSET, l->init.na,
                          MESH_NONCE_SIZE) &&
               mesh_equal(d + MESH_PROBE_COMMITMENT_OFFSET, l->out_commitment,
                          MESH_HASH_SIZE)
                   ? 1
                   : 0;
    }
    if (kind != MESH_KIND_FRAGMENT || len < MESH_FRAGMENT_HEADER_SIZE ||
        d[5] < 2 || d[5] > 4) {
        return 0;
    }
    return mesh_link_expects(l, d[5], d, len, path, path_len);
}

mesh_status mesh_link_accept_m1(mesh_node *n, mesh_link *l, const uint8_t *m1,
                                const uint8_t *path, uint32_t path_len,
                                uint8_t *event, uint64_t now)
{
    mesh_status status;

    if (l->local_is_a != 0) {
        return MESH_REJECT;
    }
    status = mesh_link_m1_repeat(l, m1, path, path_len, now);
    if (status == MESH_OK) {
        return MESH_OK;
    }
    status = mesh_link_m1_fresh(n, l, m1, path, path_len, now);
    if (status == MESH_OK) {
        mesh_link_put8(n, l, event, MESH_LINK_FLOOR);
    }
    return status;
}

mesh_status mesh_link_step(mesh_node *n, mesh_link *l, const uint8_t *d,
                           uint32_t len, const uint8_t *path, uint32_t path_len,
                           uint8_t *event, uint64_t now)
{
    uint8_t kind = mesh_datagram_kind(d, len);

    if (kind == MESH_KIND_COOKIE) {
        return mesh_link_on_cookie(l, d, len, path, path_len, now);
    }
    if (kind == MESH_KIND_FRAGMENT) {
        return mesh_link_on_fragment(n, l, d, len, path, path_len, event, now);
    }
    return MESH_REJECT;
}

mesh_status mesh_link_record(mesh_node *n, mesh_link *l, const uint8_t *d,
                             uint32_t len, const uint8_t *path,
                             uint32_t path_len, uint8_t *pt, uint32_t cap,
                             uint32_t *pt_len, uint8_t *event, uint64_t now)
{
    if (mesh_datagram_kind(d, len) != MESH_KIND_RECORD) {
        return MESH_REJECT;
    }
    return mesh_link_on_record(n, l, d, len, path, path_len, pt, cap, pt_len,
                               event, now);
}
