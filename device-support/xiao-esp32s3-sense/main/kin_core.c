#include "kin_core.h"
#include <math.h>
#include <stdio.h>
#include "nc_clear.h"
#include "lamp_model.h"
#include "pb.h"

#define MODEL_ID "nc-lamp"
#define N NC_IK_MAX_DOF
#define MORE 0.1                                         // a measured position may lie this much past a joint's limit
enum { DEFAULT, NONE, SELF, SELF_AND_TABLE };            // kinematics.Avoid
enum status { CONVERGED = 1, COLLISION, NO_CONVERGENCE, NUMERIC, REJECTED, BUSY, POSE };

struct vec { double v[N]; uint32_t n; };                 // n counts all, also those that do not fit
struct command { const uint8_t *model; size_t model_len; struct vec position, quaternion, seed, start, tool, joints; int32_t avoid; };
struct kin {
    struct command c;
    enum status status;
    char error[128];
    struct vec joints;
    bool has_errors, has_angle, checked, path, has_at;
    double position_error, angle_error, at;
    uint32_t iterations;
    int a, b;                                            // the parts that touch, or -1
    nc_pose pose;
    nc_ik_options options;
    nc_clear_result found;
    nc_ik_result one;
    nc_model model, motion;
    nc_shape shape[PARTS + 1];
    double seeds[NC_CLEAR_MAX_SEEDS][N];
    nc_clear_workspace work;
};
size_t kin_size(void) { return sizeof(struct kin); }

// ---- the command

static bool doubles(const struct in *r, struct vec *o)
{
    if (r->is_bytes ? r->n % 8 != 0 : r->n != 8) return false;
    for (size_t i = 0; i < r->n; i += 8, o->n++) if (o->n < N) memcpy(&o->v[o->n], r->b + i, 8);
    return true;
}
static bool parse(const uint8_t *body, size_t len, struct command *c)
{
    memset(c, 0, sizeof *c);
    struct in r = in_of(body, len);
    while (next(&r)) {
        bool ok = r.field != 0;
        switch (r.field) {
        case 1: ok = r.is_bytes && utf8(r.b, r.n); c->model = r.b; c->model_len = r.n; break;
        case 2: ok = doubles(&r, &c->position); break;
        case 3: ok = doubles(&r, &c->quaternion); break;
        case 4: ok = doubles(&r, &c->seed); break;
        case 5: ok = doubles(&r, &c->start); break;
        case 6: ok = !r.is_bytes && r.n == 0; c->avoid = (int32_t)r.v; break;
        case 7: ok = doubles(&r, &c->tool); break;
        case 8: ok = doubles(&r, &c->joints); break;
        }
        if (!ok) return false;
    }
    return !r.bad;
}
bool kin_readable(const uint8_t *body, size_t len) { struct command c; return parse(body, len, &c); }

// ---- the calculation

static void compose(const nc_pose *a, const nc_pose *b, nc_pose *o)
{
    nc_pose x;
    for (int i = 0; i < 9; i++) x.r[i] = a->r[i / 3 * 3] * b->r[i % 3] + a->r[i / 3 * 3 + 1] * b->r[3 + i % 3] + a->r[i / 3 * 3 + 2] * b->r[6 + i % 3];
    for (int i = 0; i < 3; i++) x.p[i] = a->p[i] + (a->r[3 * i] * b->p[0] + a->r[3 * i + 1] * b->p[1] + a->r[3 * i + 2] * b->p[2]);
    *o = x;
}
static double clamp(double v, double lo, double hi) { return v < lo ? lo : v > hi ? hi : v; }

static bool pose_at(struct kin *k, const struct vec *joints)            // k->model, with limits wide enough for these joints
{
    nc_model *m = &k->motion;
    *m = k->model;
    double q[N] = {0};
    for (int i = 0; i < JOINTS; i++) {
        q[i] = joints->v[i];
        m->joints[i].lower = fmin(m->joints[i].lower, q[i]);
        m->joints[i].upper = fmax(m->joints[i].upper, q[i]);
    }
    if (!nc_fk(m, q, &k->work.kinematics)) return false;
    k->pose = k->work.kinematics.end;
    return true;
}

static void make_seeds(struct kin *k, const double first[N])             // the first one, zero, and fixed ones spread over the ranges
{
    static const uint32_t prime[N] = {2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53};
    memset(k->seeds, 0, sizeof k->seeds);
    for (uint32_t s = 0; s < NC_CLEAR_MAX_SEEDS; s++) for (int i = 0; i < JOINTS; i++) {
        const nc_joint *j = &MODEL.joints[i];
        double v = s == 0 ? first[i] : 0;
        if (s > 1) {
            double scale = 1, f = 0;
            for (uint32_t n = s - 1; n > 0; n /= prime[i]) { scale /= prime[i]; f += scale * (n % prime[i]); }
            v = (j->lower + j->upper) / 2 + (f - 0.5) * 0.6 * (j->upper - j->lower);
        }
        k->seeds[s][i] = clamp(v, j->lower, j->upper);
    }
}

#define REFUSE(...) do { snprintf(k->error, sizeof k->error, __VA_ARGS__); return false; } while (0)
static bool tool(struct kin *k)
{
    nc_pose t;
    nc_pose_identity(&t);
    for (uint32_t i = 0; i < k->c.tool.n; i++) {
        if (!(fabs(k->c.tool.v[i]) <= 1)) REFUSE("tool_offset_m must be within 1 m");
        t.p[i] = k->c.tool.v[i];
    }
    k->model = MODEL;
    compose(&MODEL.tip, &t, &k->model.tip);
    return true;
}
static bool in_range(double v, const nc_joint *j, double more) { return v >= j->lower - more && v <= j->upper + more; }

static bool forward(struct kin *k)
{
    const struct command *c = &k->c;
    if (c->position.n || c->quaternion.n || c->seed.n || c->start.n || c->avoid)
        REFUSE("joints ask for their pose: position_m, quaternion_xyzw, seed, start and avoid must be left out");
    if (c->joints.n > N) REFUSE("too many joint values");
    if (c->tool.n != 0 && c->tool.n != 3) REFUSE("tool_offset_m must have 3 values or none");
    if (!tool(k)) return false;
    if (c->joints.n != JOINTS) REFUSE("joints must have %d values", JOINTS);
    for (int i = 0; i < JOINTS; i++) if (!in_range(c->joints.v[i], &MODEL.joints[i], MORE)) REFUSE("joints are outside the limits of %s", JOINT[i]);
    if (!pose_at(k, &c->joints)) REFUSE("the pose could not be computed");
    k->joints = c->joints;
    k->status = POSE;
    return true;
}

static bool target_of(struct kin *k, nc_pose *t)
{
    const struct command *c = &k->c;
    nc_pose_identity(t);
    memcpy(t->p, c->position.v, sizeof t->p);
    if (c->quaternion.n) {
        const double *q = c->quaternion.v, norm = sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
        if (!(fabs(norm - 1) <= 1e-6)) REFUSE("quaternion must have unit length");
        double x = q[0] / norm, y = q[1] / norm, z = q[2] / norm, w = q[3] / norm;
        const double r[9] = {1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
                             2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)};
        memcpy(t->r, r, sizeof r);
    }
    if (!nc_pose_valid(t)) REFUSE("target position is outside the IK pose domain");
    return true;
}

static bool solve_free(struct kin *k, const nc_pose *target, const double first[N])    // with the collision check
{
    const struct command *c = &k->c;
    const nc_scene scene = {.shapes = k->shape, .shape_count = PARTS + 1, .pairs = PAIR, .pair_count = c->avoid == SELF ? OWN_PAIRS : PAIRS};
    memset(k->shape, 0, sizeof k->shape);
    for (int i = 0; i < PARTS; i++) k->shape[i] = (nc_shape){.kind = NC_CONVEX, .link = PART[i].link, .local = PART[i].local, .mesh = {.vertices = VERTEX + PART[i].first, .vertex_count = PART[i].count}};
    nc_shape *t = &k->shape[PARTS];
    *t = (nc_shape){.kind = NC_BOX, .link = -1, .half_extents = {5, 5, 0.5}};
    nc_pose_identity(&t->local);
    t->local.p[2] = -0.5;
    make_seeds(k, first);
    double start[N] = {0};
    const bool path = c->start.n > 0;
    if (path) {                                          // the start may lie a little outside the limits
        k->motion = MODEL;
        for (int i = 0; i < JOINTS; i++) {
            start[i] = c->start.v[i];
            k->motion.joints[i].lower = fmin(MODEL.joints[i].lower, start[i]);
            k->motion.joints[i].upper = fmax(MODEL.joints[i].upper, start[i]);
        }
    }
    // Who said where the arm stands gets the answer nearest to that when it is free; only if not, the wider search.
    nc_clear_status r = NC_CLEAR_INVALID;
    if (c->seed.n || path) r = nc_ik_solve_clear(&k->model, target, k->seeds, 1, &k->options, &scene, path ? &k->motion : NULL, path ? start : NULL, &k->work, &k->found);
    if (r != NC_CLEAR_FOUND) r = nc_ik_solve_clear(&k->model, target, k->seeds, NC_CLEAR_MAX_SEEDS, &k->options, &scene, path ? &k->motion : NULL, path ? start : NULL, &k->work, &k->found);
    if (r != NC_CLEAR_FOUND && r != NC_CLEAR_BLOCKED && r != NC_CLEAR_NO_CONVERGENCE) REFUSE("collision scene was rejected");
    k->one = k->work.results[r == NC_CLEAR_NO_CONVERGENCE ? 0 : k->found.seed];
    k->status = r == NC_CLEAR_FOUND ? CONVERGED : r == NC_CLEAR_BLOCKED ? COLLISION : NO_CONVERGENCE;
    k->has_errors = k->one.status != NC_IK_NUMERIC;
    k->checked = true;
    k->path = path;
    if (r == NC_CLEAR_BLOCKED) {
        k->has_at = path;
        k->at = k->found.fraction;
        if (k->found.pair < scene.pair_count) { k->a = (int)PAIR[k->found.pair].a; k->b = (int)PAIR[k->found.pair].b; }
    }
    return true;
}

static bool solve(struct kin *k)
{
    const struct command *c = &k->c;
    if (c->position.n != 3) REFUSE("position_m must have 3 values");
    if (c->quaternion.n != 0 && c->quaternion.n != 4) REFUSE("quaternion_xyzw must have 4 values or none");
    if (c->tool.n != 0 && c->tool.n != 3) REFUSE("tool_offset_m must have 3 values or none");
    if (c->avoid < DEFAULT || c->avoid > SELF_AND_TABLE) REFUSE("unknown avoid value %ld", (long)c->avoid);
    if (c->seed.n > N || c->start.n > N) REFUSE("too many joint values");
    nc_pose target;
    if (!target_of(k, &target) || !tool(k)) return false;
    if (c->seed.n && c->seed.n != JOINTS) REFUSE("seed must have %d values", JOINTS);
    if (c->start.n) {
        if (c->start.n != JOINTS) REFUSE("start must have %d values", JOINTS);
        for (int i = 0; i < JOINTS; i++) if (!in_range(c->start.v[i], &MODEL.joints[i], MORE)) REFUSE("start is outside the limits of %s", JOINT[i]);
        if (c->avoid == NONE) REFUSE("start requires a collision check");
    }
    double first[N] = {0};
    for (int i = 0; i < JOINTS; i++) {
        const nc_joint *j = &MODEL.joints[i];
        first[i] = c->seed.n ? c->seed.v[i] : clamp(c->start.n ? c->start.v[i] : 0, j->lower, j->upper);
        if (!in_range(first[i], j, 0)) REFUSE("seed is outside the limits of %s", JOINT[i]);
    }
    memset(&k->options, 0, sizeof k->options);
    nc_ik_options_default(&k->options);
    k->options.position_only = c->quaternion.n == 0;
    if (c->avoid == NONE) {
        nc_ik_status r = nc_ik_solve(&k->model, &target, first, &k->options, &k->work.kinematics, &k->one);
        k->status = r == NC_IK_CONVERGED ? CONVERGED : r == NC_IK_NO_CONVERGENCE ? NO_CONVERGENCE : NUMERIC;
        k->has_errors = k->status != NUMERIC;
    } else if (!solve_free(k, &target, first)) return false;
    k->has_angle = k->has_errors && c->quaternion.n;
    k->position_error = k->one.position_error;
    k->angle_error = k->one.angle_error;
    k->iterations = k->one.iterations;
    if (k->status != CONVERGED) return true;
    memcpy(k->joints.v, k->one.q, sizeof k->joints.v);
    k->joints.n = JOINTS;
    if (!pose_at(k, &k->joints)) REFUSE("the pose could not be computed");
    return true;
}

void kin_solve(struct kin *k, const uint8_t *body, size_t len)
{
    memset(k, 0, sizeof *k);
    k->a = k->b = -1;
    if (!parse(body, len, &k->c)) { k->c.model_len = 0; snprintf(k->error, sizeof k->error, "invalid kinematics command: it cannot be read"); }
    else if (k->c.model_len != strlen(MODEL_ID) || memcmp(k->c.model, MODEL_ID, k->c.model_len) != 0) snprintf(k->error, sizeof k->error, "unknown model ID");
    else if (k->c.joints.n ? forward(k) : solve(k)) return;
    k->status = REJECTED;
}

// ---- the answer

static void quaternion(const double r[9], double q[4])   // x, y, z, w with w >= 0
{
    double xx = r[0], yy = r[4], zz = r[8];
    if (xx + yy + zz > 0) { double w = sqrt(1 + xx + yy + zz) / 2; q[0] = (r[7] - r[5]) / (4 * w); q[1] = (r[2] - r[6]) / (4 * w); q[2] = (r[3] - r[1]) / (4 * w); q[3] = w; }
    else if (xx >= yy && xx >= zz) { double x = sqrt(1 + xx - yy - zz) / 2; q[0] = x; q[1] = (r[1] + r[3]) / (4 * x); q[2] = (r[2] + r[6]) / (4 * x); q[3] = (r[7] - r[5]) / (4 * x); }
    else if (yy >= zz) { double y = sqrt(1 - xx + yy - zz) / 2; q[0] = (r[1] + r[3]) / (4 * y); q[1] = y; q[2] = (r[5] + r[7]) / (4 * y); q[3] = (r[2] - r[6]) / (4 * y); }
    else { double z = sqrt(1 - xx - yy + zz) / 2; q[0] = (r[2] + r[6]) / (4 * z); q[1] = (r[5] + r[7]) / (4 * z); q[2] = z; q[3] = (r[3] - r[1]) / (4 * z); }
    double norm = sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]), sign = q[3] < 0 ? -1 : 1;
    for (int i = 0; i < 4; i++) q[i] = sign * q[i] / norm;
}
static void put_double(struct w *w, uint32_t field, double v) { varint(w, field << 3 | 1); raw(w, &v, 8); }
static void put_stamp(struct w *w, const struct st_stamp *t) { num(w, 1, t->mono_ns); num(w, 2, t->wall_ns); num(w, 3, t->app_start_id); }
static void put_head(struct w *w, const struct st_stamp *t, const uint8_t *id, size_t id_len, const uint8_t *model, size_t model_len, enum status s, const char *error)
{
    put_stamp(w, t);
    if (id_len) bytes(w, 10, id, id_len);
    if (model_len) bytes(w, 11, model, model_len);
    num(w, 12, s);
    text(w, 13, error);
}
static const char *part(int i) { return i == PARTS ? "table" : PART[i].name; }

size_t kin_result(const struct kin *k, uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *id, size_t id_len)
{
    struct w w = {out, cap, 0, false};
    put_head(&w, t, id, id_len, k->c.model, k->c.model_len, k->status, k->status == REJECTED ? k->error : NULL);
    if (k->status == REJECTED) return end(&w);
    if (k->joints.n) bytes(&w, 14, k->joints.v, JOINTS * sizeof(double));
    if (k->has_errors) put_double(&w, 15, k->position_error);
    if (k->has_angle) put_double(&w, 16, k->angle_error);
    num(&w, 17, k->iterations);
    num(&w, 18, k->checked);
    num(&w, 19, k->path);
    if (k->a >= 0) { text(&w, 20, part(k->a)); text(&w, 20, part(k->b)); }
    if (k->has_at) put_double(&w, 21, k->at);
    if (k->joints.n) {
        double q[4];
        quaternion(k->pose.r, q);
        bytes(&w, 22, k->pose.p, sizeof k->pose.p);
        bytes(&w, 23, q, sizeof q);
    }
    return end(&w);
}

size_t kin_refuse(uint8_t *out, size_t cap, const struct st_stamp *t, const uint8_t *id, size_t id_len, const uint8_t *body, size_t len, const char *error)
{
    struct command c;
    struct w w = {out, cap, 0, false};
    if (!parse(body, len, &c)) c.model_len = 0;
    put_head(&w, t, id, id_len, c.model, c.model_len, error ? REJECTED : BUSY, error);
    return end(&w);
}

size_t kin_model(uint8_t *out, size_t cap, const struct st_stamp *t)
{
    struct w o = {out, cap, 0, false}, *w = &o;
    if (t) put_stamp(w, t);
    size_t at = t ? begin(w, 11) : 0;
    text(w, 1, MODEL_ID);
    text(w, 2, MODEL_NAME);
    text(w, 3, BASE_LINK);
    text(w, 4, TIP_LINK);
    num(w, 5, 1);
    for (int i = 0; i < JOINTS; i++) {
        const nc_joint *j = &MODEL.joints[i];
        size_t a = begin(w, 6);
        text(w, 1, JOINT[i]);
        num(w, 2, j->kind == NC_REVOLUTE ? 2 : 3);
        if (j->lower != 0) put_double(w, 3, j->lower);
        if (j->upper != 0) put_double(w, 4, j->upper);
        finish(w, a);
    }
    text(w, 7, URDF);
    bytes(w, 8, TIP_POINT, sizeof TIP_POINT);
    text(w, 9, "The target point is the centre of the light, on the face of the lamp's head. The light shines along the head link's -z.");
    text(w, 10, "/devices/lamp/nc_lamp.urdf");
    text(w, 11, "/devices/lamp/nc_lamp.collision.json");
    if (t) finish(w, at);
    return end(w);
}
