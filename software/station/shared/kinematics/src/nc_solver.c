#include "nc_internal.h"
#include <float.h>

/*@ requires o == \null || \valid(o);
    assigns *o;
    ensures o != \null ==> o->max_iterations == 256 && o->position_only == 0;
    ensures o != \null ==> o->position_tolerance == (double)0.003;
    ensures o != \null ==> o->angle_tolerance == (double)0.03490658503988659;
    ensures o != \null ==> o->orientation_scale == (double)0.08594366926962348;
    ensures o != \null ==> o->damping == (double)1e-4;
    ensures o != \null ==> (\forall integer j; 0 <= j < 16 ==>
        o->max_step[j] == 0.25);
*/
void nc_ik_options_default(nc_ik_options *o) {
    uint32_t i;
    if (!o)
        return;
    *o = (nc_ik_options){0};
    o->max_iterations = 256;
    o->position_tolerance = 0.003;
    o->angle_tolerance = 0.03490658503988659;
    o->orientation_scale = 0.08594366926962348;
    o->damping = 1e-4;
    /*@ loop invariant 0 <= i <= 16;
        loop invariant \forall integer j; 0 <= j < i ==> o->max_step[j] == 0.25;
        loop assigns i, o->max_step[0..15];
        loop variant 16-i; */
    for (i = 0; i < NC_IK_MAX_DOF; i++)
        o->max_step[i] = 0.25;
}

/* Execution is related to the actual library results. The geometric proof
 * composes their explicit accuracy premise with the IEEE polynomial bound.
 * The private caller supplies the normalized axis, whose components are <=1.01. */
/*@ requires kind == NC_REVOLUTE || kind == NC_PRISMATIC;
    requires \valid_read(axis+(0..2)) && \initialized(axis+(0..2));
    requires \valid(t) && \separated(axis+(0..2),t);
    requires \separated(axis+(..), t, &__fc_errno);
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(axis[k]) && -1.01 <= axis[k] <= 1.01;
    requires \is_finite(q) && -1e6 <= q <= 1e6;
    assigns *t;
    ensures \initialized(t->r+(0..8)) && \initialized(t->p+(0..2));
    behavior prismatic:
      assumes kind == NC_PRISMATIC;
      ensures rotation_bounded(t,3.1);
      ensures \forall integer k; 0 <= k < 3 ==> \is_finite(t->p[k]) && -1.1e6 <= t->p[k] <= 1.1e6;
      ensures (\forall integer k; 0 <= k < 9 ==> t->r[k] == (k % 4 == 0 ? 1.0 : 0.0));
      ensures \abs((real)t->p[0]-\at((real)axis[0]*q,Pre)) <= 3e-16*\abs((real)q)+1e-323;
      ensures \abs((real)t->p[1]-\at((real)axis[1]*q,Pre)) <= 3e-16*\abs((real)q)+1e-323;
      ensures \abs((real)t->p[2]-\at((real)axis[2]*q,Pre)) <= 3e-16*\abs((real)q)+1e-323;
    behavior revolute:
      assumes kind == NC_REVOLUTE;
      ensures -1 <= nc_libm_cos((real)q) <= 1 && -1 <= nc_libm_sin((real)q) <= 1;
      ensures \abs(nc_libm_cos((real)q)-nc_ideal_cos((real)q)) <= 1e-14;
      ensures \abs(nc_libm_sin((real)q)-nc_ideal_sin((real)q)) <= 1e-14;
      ensures rotation_bounded(t,3.1);
      ensures \abs((real)t->r[0]-\at(nc_libm_cos((real)q)+((real)axis[0])*((real)axis[0])*(1-nc_libm_cos((real)q)),Pre)) <= 8e-15;
      ensures \abs((real)t->r[1]-\at(((real)axis[0])*((real)axis[1])*(1-nc_libm_cos((real)q))-((real)axis[2])*nc_libm_sin((real)q),Pre)) <= 8e-15;
      ensures \abs((real)t->r[2]-\at(((real)axis[0])*((real)axis[2])*(1-nc_libm_cos((real)q))+((real)axis[1])*nc_libm_sin((real)q),Pre)) <= 8e-15;
      ensures \abs((real)t->r[3]-\at(((real)axis[1])*((real)axis[0])*(1-nc_libm_cos((real)q))+((real)axis[2])*nc_libm_sin((real)q),Pre)) <= 8e-15;
      ensures \abs((real)t->r[4]-\at(nc_libm_cos((real)q)+((real)axis[1])*((real)axis[1])*(1-nc_libm_cos((real)q)),Pre)) <= 8e-15;
      ensures \abs((real)t->r[5]-\at(((real)axis[1])*((real)axis[2])*(1-nc_libm_cos((real)q))-((real)axis[0])*nc_libm_sin((real)q),Pre)) <= 8e-15;
      ensures \abs((real)t->r[6]-\at(((real)axis[2])*((real)axis[0])*(1-nc_libm_cos((real)q))-((real)axis[1])*nc_libm_sin((real)q),Pre)) <= 8e-15;
      ensures \abs((real)t->r[7]-\at(((real)axis[2])*((real)axis[1])*(1-nc_libm_cos((real)q))+((real)axis[0])*nc_libm_sin((real)q),Pre)) <= 8e-15;
      ensures \abs((real)t->r[8]-\at(nc_libm_cos((real)q)+((real)axis[2])*((real)axis[2])*(1-nc_libm_cos((real)q)),Pre)) <= 8e-15;
      ensures \is_finite(t->p[0]) && t->p[0] == 0.0;
      ensures \is_finite(t->p[1]) && t->p[1] == 0.0;
      ensures \is_finite(t->p[2]) && t->p[2] == 0.0;
    complete behaviors;
    disjoint behaviors;
*/
static void motion(nc_joint_kind kind, const double axis[3], double q, nc_pose *t) {
    const double x = axis[0], y = axis[1], z = axis[2];
    /*@ assert \is_finite(x) && -1.01 <= x <= 1.01; */
    /*@ assert \is_finite(y) && -1.01 <= y <= 1.01; */
    /*@ assert \is_finite(z) && -1.01 <= z <= 1.01; */
    if (kind == NC_PRISMATIC) {
        nc_pose_identity(t);
        t->p[0] = x * q;
        t->p[1] = y * q;
        t->p[2] = z * q;
    } else {
        double c = 0.0, s = 0.0;
        c = cos(q);
        /*@ assert -1 <= nc_libm_cos((real)q) <= 1; */
        /*@ assert \abs(nc_libm_cos((real)q)-nc_ideal_cos((real)q)) <= 1e-14; */
        s = sin(q);
        /*@ assert -1 <= nc_libm_sin((real)q) <= 1; */
        /*@ assert \abs(nc_libm_sin((real)q)-nc_ideal_sin((real)q)) <= 1e-14; */
        nc_rodrigues(axis, c, s, t);
    }
}

/* A proof-only finite envelope for at most 16 joint compositions.
 * Its factor covers validated origins and the conservative motion range. */
/*@ logic real fk_scale(integer n) =
      n == 0 ? 1 :
      n == 1 ? 29 :
      n == 2 ? 841 :
      n == 3 ? 24389 :
      n == 4 ? 707281 :
      n == 5 ? 20511149 :
      n == 6 ? 594823321 :
      n == 7 ? 17249876309 :
      n == 8 ? 500246412961 :
      n == 9 ? 14507145975869 :
      n == 10 ? 420707233300201 :
      n == 11 ? 12200509765705829 :
      n == 12 ? 353814783205469041 :
      n == 13 ? 10260628712958602189 :
      n == 14 ? 297558232675799463481 :
      n == 15 ? 8629188747598184440949 :
      250246473680347348787521;
*/
/*@ requires \valid_read(m) && \valid_read(q+(0..15)) && \valid(w);
    requires \initialized(&m->count) && 1 <= m->count <= 16;
    requires \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires \forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2));
    requires \initialized(q+(0..m->count-1));
    requires model_quality(m);
    requires \forall integer j; 0 <= j < m->count ==> \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno);
    requires \separated(q+(0..15),w->links+(0..15));
    requires \separated(q+(0..15),&w->end);
    requires \separated(q+(0..15),w->axes[0..15]+(0..2));
    requires \separated(q+(0..15),w->origins[0..15]+(0..2));
    assigns w->links[0..m->count-1],w->end,w->axes[0..m->count-1][0..2],
        w->origins[0..m->count-1][0..2];
    ensures \initialized(&w->end);
    ensures fk_cache_initialized(w,m->count);
    ensures \forall integer k; 0 <= k < 9 ==> \is_finite(w->end.r[k]) && -1e30 <= w->end.r[k] <= 1e30;
    ensures \forall integer k; 0 <= k < 3 ==> \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30;
    ensures \forall integer j,k; 0 <= j < m->count && 0 <= k < 9 ==>
        \is_finite(w->links[j].r[k]) && -1e30 <= w->links[j].r[k] <= 1e30;
    ensures \forall integer j,k; 0 <= j < m->count && 0 <= k < 3 ==>
        \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
        \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
        \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
*/
static void forward(const nc_model *m, const double *q, nc_ik_workspace *w) {
    nc_pose t, d;
    double axis[3];
    uint32_t i;
    nc_pose_identity(&t);
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant \valid_read(m) && \valid(w) && \valid_read(q+(0..15));
        loop invariant \initialized(&m->count) && \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
        loop invariant model_quality(m);
        loop invariant \initialized(q+(0..m->count-1));
        loop invariant \forall integer j; 0 <= j < m->count ==>
            \initialized(m->joints[j].axis+(0..2)) && \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
        loop invariant \initialized(&t);
        loop invariant \forall integer k; 0 <= k < 9 ==> \is_finite(t.r[k]) && -fk_scale(i) <= t.r[k] <= fk_scale(i);
        loop invariant \forall integer k; 0 <= k < 3 ==> \is_finite(t.p[k]) && -500000*fk_scale(i) <= t.p[k] <= 500000*fk_scale(i);
        loop invariant fk_cache_initialized(w,i);
        loop invariant \forall integer j,k; 0 <= j < i && 0 <= k < 9 ==>
            \is_finite(w->links[j].r[k]) && -1e30 <= w->links[j].r[k] <= 1e30;
        loop invariant \forall integer j,k; 0 <= j < i && 0 <= k < 3 ==>
            \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
            \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
            \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
        loop assigns i,t,d,axis[0..2],w->links[0..m->count-1],w->axes[0..m->count-1][0..2],w->origins[0..m->count-1][0..2];
        loop variant m->count-i; */
    for (i = 0; i < m->count; i++) {
        /*@ assert 1 <= fk_scale(i) <= 1e22; */
        /*@ assert fk_scale(i+1) == 29*fk_scale(i); */
        nc_normalize_axis(m->joints[i].axis, axis);
        nc_compose(&t, &m->joints[i].origin, &t);
        /*@ assert \forall integer k; 0 <= k < 9 ==> -3.1*fk_scale(i) <= t.r[k] <= 3.1*fk_scale(i); */
        /*@ assert \forall integer k; 0 <= k < 3 ==> -3.6e6*fk_scale(i) <= t.p[k] <= 3.6e6*fk_scale(i); */
        nc_rotate(&t, axis, w->axes[i]);
        /*@ assert \forall integer k; 0 <= k < 3 ==> \is_finite(w->axes[i][k]) && -1e30 <= w->axes[i][k] <= 1e30; */
        w->origins[i][0] = t.p[0];
        w->origins[i][1] = t.p[1];
        w->origins[i][2] = t.p[2];
        motion(m->joints[i].kind, axis, q[i], &d);
        nc_compose(&t, &d, &t);
        w->links[i] = t;
    }
    /*@ assert 1 <= fk_scale(m->count) <= 2.6e23; */
    nc_compose(&t, &m->tip, &w->end);
}

/*@ requires m == \null || \valid_read(m);
    requires m == \null || \initialized(&m->count);
    requires m != \null && 1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1));
    requires m != \null && 1 <= m->count <= 16 ==>
        (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2)));
    requires q == \null || \valid_read(q+(0..15));
    requires m != \null && q != \null && 1 <= m->count <= 16 ==> \initialized(q+(0..m->count-1));
    requires w == \null || \valid(w);
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno);
    requires w != \null ==> \separated(q+(0..15),w->links+(0..15));
    requires w != \null ==> \separated(q+(0..15),&w->end);
    requires w != \null ==> \separated(q+(0..15),w->axes[0..15]+(0..2));
    requires w != \null ==> \separated(q+(0..15),w->origins[0..15]+(0..2));
    assigns w->links[0..15],w->end,w->axes[0..15][0..2],w->origins[0..15][0..2];
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> m != \null && q != \null && w != \null && \at(model_quality(m),Pre);
    ensures \result == 1 ==> (\forall integer j; 0 <= j < \at(m->count,Pre) ==>
        \at(\is_finite(q[j]) && m->joints[j].lower <= q[j] <= m->joints[j].upper,Pre));
    ensures \result == 1 ==> \initialized(&w->end);
    ensures \result == 1 ==> fk_cache_initialized(w,\at(m->count,Pre));
    ensures \result == 1 ==> (\forall integer k; 0 <= k < 9 ==>
        \is_finite(w->end.r[k]) && -1e6 <= w->end.r[k] <= 1e6);
    ensures \result == 1 ==> (\forall integer k; 0 <= k < 3 ==>
        \is_finite(w->end.p[k]) && -1e6 <= w->end.p[k] <= 1e6);
*/
int nc_fk(const nc_model *m, const double q[NC_IK_MAX_DOF], nc_ik_workspace *w) {
    if (!w || !nc_model_valid(m) || !nc_configuration_valid(m, q))
        return 0;
    forward(m, q, w);
    /*@ assert fk_cache_initialized(w,\at(m->count,Pre)); */
    return nc_vector_finite(w->end.p, 3) && nc_vector_finite(w->end.r, 9);
}

/* SO(3) logarithm via a stable quaternion extraction, including rotations
 * around pi. The Jacobian below uses its right-Jacobian inverse.
 */
static int rotation_error(const nc_pose *target, const nc_pose *actual, double e[3]) {
    double r[9], v[3] = {0, 0, 0}, qw, s, n, angle;
    uint32_t i, j, k;
    for (i = 0; i < 3; i++)
        for (j = 0; j < 3; j++)
            r[3 * i + j] = target->r[3 * i] * actual->r[3 * j] +
                           target->r[3 * i + 1] * actual->r[3 * j + 1] +
                           target->r[3 * i + 2] * actual->r[3 * j + 2];
    if (r[0] + r[4] + r[8] > 0.0) {
        s = 2.0 * sqrt(fmax(0.0, 1.0 + r[0] + r[4] + r[8]));
        if (!(s > 1e-15))
            return 0;
        qw = 0.25 * s;
        v[0] = (r[7] - r[5]) / s;
        v[1] = (r[2] - r[6]) / s;
        v[2] = (r[3] - r[1]) / s;
    } else {
        i = r[0] > r[4] ? 0u : 1u;
        if (r[8] > r[3 * i + i])
            i = 2u;
        j = (i + 1u) % 3u;
        k = (i + 2u) % 3u;
        s = 2.0 * sqrt(fmax(0.0, 1.0 + r[3 * i + i] - r[3 * j + j] - r[3 * k + k]));
        if (!(s > 1e-15))
            return 0;
        v[i] = 0.25 * s;
        v[j] = (r[3 * i + j] + r[3 * j + i]) / s;
        v[k] = (r[3 * i + k] + r[3 * k + i]) / s;
        qw = (r[3 * k + j] - r[3 * j + k]) / s;
    }
    if (qw < 0.0) {
        qw = -qw;
        for (i = 0; i < 3; i++)
            v[i] = -v[i];
    }
    n = nc_norm(v);
    angle = 2.0 * atan2(n, qw);
    s = n > 1e-12 ? angle / n : 2.0;
    for (i = 0; i < 3; i++)
        e[i] = s * v[i];
    return nc_vector_finite(e, 3);
}

static int evaluate(const nc_model *m, const nc_pose *target, const double *q,
                    const nc_ik_options *o, nc_ik_workspace *w, double *position, double *angle,
                    double *cost) {
    double rot[3];
    uint32_t k;
    forward(m, q, w);
    if (!rotation_error(target, &w->end, rot))
        return 0;
    for (k = 0; k < 3; k++) {
        w->error[k] = target->p[k] - w->end.p[k];
        w->error[k + 3] = rot[k];
    }
    *position = nc_norm(w->error);
    *angle = nc_norm(rot);
    *cost = (*position) * (*position) +
            (o->position_only ? 0.0
                              : o->orientation_scale * o->orientation_scale * (*angle) * (*angle));
    return isfinite(*cost);
}

static void linearize(const nc_model *m, const nc_ik_options *o, nc_ik_workspace *w,
                      double damping) {
    uint32_t i, j, k;
    double theta = nc_norm(w->error + 3), a = 1.0 / 12.0,
           scale = o->position_only ? 0.0 : o->orientation_scale;
    if (theta > 1e-4)
        a = (1.0 - 0.5 * theta / tan(0.5 * theta)) / (theta * theta);
    for (i = 0; i < m->count; i++) {
        double d[3], v[3], c[3], cc[3];
        for (k = 0; k < 3; k++)
            d[k] = w->end.p[k] - w->origins[i][k];
        if (m->joints[i].kind == NC_REVOLUTE) {
            nc_cross(w->axes[i], d, v);
            nc_cross(w->error + 3, w->axes[i], c);
            nc_cross(w->error + 3, c, cc);
            for (k = 0; k < 3; k++) {
                w->jacobian[k][i] = v[k];
                w->jacobian[k + 3][i] = scale * (w->axes[i][k] + 0.5 * c[k] + a * cc[k]);
            }
        } else {
            for (k = 0; k < 3; k++) {
                w->jacobian[k][i] = w->axes[i][k];
                w->jacobian[k + 3][i] = 0.0;
            }
        }
        w->low[i] = fmax(m->joints[i].lower - w->q[i], -o->max_step[i]);
        w->high[i] = fmin(m->joints[i].upper - w->q[i], o->max_step[i]);
    }
    for (i = 0; i < m->count; i++) {
        w->rhs[i] = 0.0;
        for (k = 0; k < 6; k++)
            w->rhs[i] += w->jacobian[k][i] * w->error[k] * (k < 3 ? 1.0 : scale);
        for (j = 0; j < m->count; j++) {
            w->h[i][j] = (i == j) ? damping : 0.0;
            for (k = 0; k < 6; k++)
                w->h[i][j] += w->jacobian[k][i] * w->jacobian[k][j];
        }
    }
}

/*@ requires n <= 16;
    requires o == \null || \valid_read(o);
    requires o == \null || (\initialized(&o->max_iterations) &&
        \initialized(&o->position_tolerance) && \initialized(&o->angle_tolerance) &&
        \initialized(&o->orientation_scale) && \initialized(&o->damping) &&
        \initialized(&o->position_only) && \initialized(o->max_step+(0..n-1)));
    assigns \nothing;
    ensures \result == 0 || \result == 1;
    ensures (\result == 1) <==> (o != \null &&
        1 <= o->max_iterations <= NC_IK_MAX_ITERATIONS &&
        \is_finite(o->position_tolerance) && 0.0 < o->position_tolerance <= 1.0 &&
        \is_finite(o->angle_tolerance) && 0.0 < o->angle_tolerance <= (double)3.141592653589794 &&
        \is_finite(o->orientation_scale) && 0.0 < o->orientation_scale <= 1e6 &&
        \is_finite(o->damping) && (double)1e-12 <= o->damping <= 1e12 &&
        (o->position_only == 0 || o->position_only == 1) &&
        (\forall integer j; 0 <= j < n ==>
            \is_finite(o->max_step[j]) && 0.0 < o->max_step[j] <= 1e6));
*/
static int options_valid(const nc_ik_options *o, uint32_t n) {
    uint32_t i;
    if (!o || o->max_iterations == 0 || o->max_iterations > NC_IK_MAX_ITERATIONS ||
        !(o->position_tolerance > 0.0 && o->position_tolerance <= 1.0) ||
        !(o->angle_tolerance > 0.0 && o->angle_tolerance <= 3.141592653589794) ||
        !(o->orientation_scale > 0.0 && o->orientation_scale <= 1e6) ||
        !(o->damping >= 1e-12 && o->damping <= 1e12) ||
        (o->position_only != 0 && o->position_only != 1))
        return 0;
    /*@ loop invariant 0 <= i <= n;
        loop invariant \forall integer j; 0 <= j < i ==>
            \is_finite(o->max_step[j]) && 0.0 < o->max_step[j] <= 1e6;
        loop assigns i;
        loop variant n-i; */
    for (i = 0; i < n; i++)
        if (!(o->max_step[i] > 0.0 && o->max_step[i] <= 1e6))
            return 0;
    return 1;
}

nc_ik_status nc_ik_solve(const nc_model *m, const nc_pose *target, const double seed[NC_IK_MAX_DOF],
                         const nc_ik_options *o, nc_ik_workspace *w, nc_ik_result *out) {
    uint32_t i, iteration;
    int evaluate_current = 1;
    double damping, position, angle, cost, best = DBL_MAX;
    if (!out)
        return NC_IK_INVALID;
    *out = (nc_ik_result){0};
    out->status = NC_IK_INVALID;
    if (!w || !seed || !nc_model_valid(m) || !nc_pose_valid(target) || !options_valid(o, m->count))
        return out->status;
    for (i = 0; i < m->count; i++) {
        if (!isfinite(seed[i]))
            return out->status;
        w->q[i] = nc_clamp(seed[i], m->joints[i].lower, m->joints[i].upper);
    }
    damping = o->damping;
    out->status = NC_IK_NO_CONVERGENCE;
    for (iteration = 0; iteration <= o->max_iterations; iteration++) {
        out->iterations = iteration;
        /* Accepted trials already left matching FK/error data in the workspace.
         * Rejected trials overwrite it, so they require a fresh current-state
         * evaluation. No pose evaluation or acceptance check is omitted. */
        if (evaluate_current && !evaluate(m, target, w->q, o, w, &position, &angle, &cost)) {
            out->status = NC_IK_NUMERIC;
            return out->status;
        }
        if (cost < best) {
            best = cost;
            out->position_error = position;
            out->angle_error = angle;
            for (i = 0; i < m->count; i++)
                out->q[i] = w->q[i];
        }
        if (position <= o->position_tolerance &&
            (o->position_only || angle <= o->angle_tolerance) && nc_configuration_valid(m, w->q)) {
            double position_bound, angle_bound;
            if (nc_pose_error_bound(m, w->q, target, &w->end, &position_bound, &angle_bound) &&
                position_bound <= o->position_tolerance &&
                (o->position_only || angle_bound <= o->angle_tolerance)) {
                for (i = 0; i < m->count; i++)
                    out->q[i] = w->q[i];
                out->position_error = position_bound;
                out->angle_error = angle_bound;
                out->status = NC_IK_CONVERGED;
                return out->status;
            }
        }
        if (iteration == o->max_iterations)
            break;
        linearize(m, o, w, damping);
        if (!nc_box_step(m->count, w)) {
            out->status = NC_IK_NUMERIC;
            return out->status;
        }
        for (i = 0; i < m->count; i++)
            w->trial[i] = nc_clamp(w->q[i] + w->step[i], m->joints[i].lower, m->joints[i].upper);
        {
            double trial_position, trial_angle, trial_cost;
            if (evaluate(m, target, w->trial, o, w, &trial_position, &trial_angle, &trial_cost) &&
                trial_cost < cost) {
                for (i = 0; i < m->count; i++)
                    w->q[i] = w->trial[i];
                position = trial_position;
                angle = trial_angle;
                cost = trial_cost;
                evaluate_current = 0;
                damping = fmax(1e-12, damping * 0.5);
            } else {
                evaluate_current = 1;
                damping = fmin(1e12, damping * 4.0);
                if (damping >= 1e12)
                    break;
            }
        }
    }
    return out->status;
}
