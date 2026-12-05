#include "nc_internal.h"

/* Nonnegative arithmetic with an explicit upward error allowance. No changes
 * to the process/thread rounding mode, no allocator and no hidden state. */
/*@ requires \is_finite(a) && \is_finite(b);
    requires 0 <= a <= 1e30 && 0 <= b <= 1e30;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 2.1e30;
    ensures (real)a+b <= \result;
    ensures \result <= ((real)a+b)*(1+1e-14)+1e-299;
*/
double nc_upper_add(double a, double b) {
    const double sum = a + b;
    const double margin = sum * 3.552713678800500929355621337890625e-15 + 1e-300;
    return sum + margin;
}

/*@ requires \is_finite(a) && \is_finite(b);
    requires 0 <= a <= 1e30 && 0 <= b <= 1e30;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 1.1e60;
    ensures (real)a*b <= \result;
    ensures (real)a*b+1e-301 <= \result;
    ensures \result <= (real)a*b*(1+1e-14)+1e-299;
*/
double nc_upper_mul(double a, double b) {
    const double product = a * b;
    const double margin = product * 3.552713678800500929355621337890625e-15 + 1e-300;
    return product + margin;
}

/*@ requires \is_finite(n) && 0 <= n <= 2e12;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 2.1e12;
    ensures (real)\result*\result >= (real)n*n*(1+7e-15)+1e-300;
    ensures \result <= (real)n*(1+4e-14)+1.1e-150;
*/
static double upper_norm_margin(double n) {
    double relative = 0.0, padding = 0.0, result = 0.0;
    relative = nc_upper_mul(n, 3.552713678800500929355621337890625e-15);
    padding = nc_upper_add(relative, 1e-150);
    result = nc_upper_add(n, padding);
    /*@ assert result >= (real)n*(1+3.552713678800500929355621337890625e-15)+1e-150; */
    /*@ assert result >= (real)n*(1+3.5e-15)+1e-150; */
    /*@ assert (real)result*result >=
        ((real)n*(1+3.5e-15)+1e-150)*((real)n*(1+3.5e-15)+1e-150); */
    /*@ assert ((real)n*(1+3.5e-15)+1e-150)*((real)n*(1+3.5e-15)+1e-150) >=
        (real)n*n*(1+7e-15)+1e-300; */
    /*@ assert (real)result*result >= (real)n*n*(1+7e-15)+1e-300; */
    return result;
}

/*@ requires \valid_read(v+(0..2)) && \initialized(v+(0..2));
    requires \separated(v+(..), &__fc_errno);
    requires \is_finite(v[0]) && \is_finite(v[1]) && \is_finite(v[2]);
    requires -1e12 <= v[0] <= 1e12 && -1e12 <= v[1] <= 1e12 && -1e12 <= v[2] <= 1e12;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 2.1e12;
    ensures (real)\result*\result >= (real)v[0]*v[0]+(real)v[1]*v[1]+(real)v[2]*v[2];
    ensures \result <= (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))*(1+1e-12)+2e-150;
*/
double nc_upper_norm(const double v[3]) {
    double n = 0.0;
    n = nc_norm(v);
    /*@ assert 0 <= n <= 2e12; */
    /*@ assert (real)n*n >= (1-1e-15)*
        ((real)v[0]*v[0]+(real)v[1]*v[1]+(real)v[2]*v[2])-1e-321; */
    /*@ assert (real)n*n*(1+7e-15)+1e-300 >=
        (real)v[0]*v[0]+(real)v[1]*v[1]+(real)v[2]*v[2]; */
    /*@ assert (real)v[0]*v[0]+(real)v[1]*v[1]+(real)v[2]*v[2] <=
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))*
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2])); */
    /*@ assert (real)n*n <= (1+1e-15)*
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))*
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-321; */
    /*@ assert 0 <= \abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]); */
    /*@ assert \forall real x; 0 <= x ==>
        (1+1e-15)*x*x+1e-321 <= ((1+1e-15)*x+1e-160)*((1+1e-15)*x+1e-160); */
    /*@ assert (1+1e-15)*
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))*
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-321 <=
        ((1+1e-15)*(\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-160)*
        ((1+1e-15)*(\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-160); */
    /*@ assert (real)n*n <=
        ((1+1e-15)*(\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-160)*
        ((1+1e-15)*(\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-160); */
    /*@ assert 0 <= (1+1e-15)*(\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-160; */
    /*@ assert \forall real x,y; 0 <= x && 0 <= y && x*x <= y*y ==> x <= y; */
    /*@ assert (real)n <= (1+1e-15)*
        (\abs((real)v[0])+\abs((real)v[1])+\abs((real)v[2]))+1e-160; */
    return upper_norm_margin(n);
}

/*@ requires \valid_read(a+(0..2)) && \valid_read(b+(0..2));
    requires \initialized(a+(0..2)) && \initialized(b+(0..2));
    requires \forall integer k; 0 <= k < 3 ==>
        \is_finite(a[k]) && \is_finite(b[k]) && -2 <= a[k] <= 2 && -2 <= b[k] <= 2;
    requires same == 0 || same == 1;
    requires \abs((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2]-same) <= 1.00000001e-6;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 1.01e-6;
    ensures \result >= \abs((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2]-same);
*/
static double row_error_bound(const double a[3], const double b[3], int same) {
    double dot = 0.0;
    dot = nc_dot(a, b);
    /*@ assert \abs((real)dot-((real)a[0]*b[0]+(real)a[1]*b[1]+(real)a[2]*b[2])) <= 5e-15; */
    /*@ assert -13 <= dot <= 13; */
    const double residual = dot - (same ? 1.0 : 0.0);
    /*@ assert \abs((real)residual-((real)dot-same)) <= 2e-15; */
    /*@ assert \abs((real)residual) <= 1.00000002e-6; */
    return nc_upper_add(fabs(residual), 1e-14);
}

/*@ logic real acceptance_row_inner{L}(nc_pose *p, integer i, integer j) =
        (real)p->r[3*i]*p->r[3*j] + (real)p->r[3*i+1]*p->r[3*j+1] +
        (real)p->r[3*i+2]*p->r[3*j+2];
*/

/* Frobenius distance to the closest proper rotation, for a validated pose.
 * If delta bounds every entry of A*A^T-I and delta <= 1e-3, singular-value
 * bounds give ||A-polar(A)||_F <= 4*delta. Positive determinant is checked by
 * nc_pose_valid. The extra 1e-14 covers row-dot/subtraction rounding for
 * entries bounded by 2. The exact geometric theorem is kernel-checked in
 * proof/math/PolarBound.lean; the contract below proves the IEEE Gram-entry
 * budget. Full propagation/caller integration remains incomplete. */
/*@ requires \valid_read(pose) && \initialized(pose->r+(0..8));
    requires \forall integer k; 0 <= k < 9 ==> \is_finite(pose->r[k]) && -2 <= pose->r[k] <= 2;
    requires \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        \abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 4.1e-6;
    ensures \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        \result >= 4*\abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0));
*/
static double rotation_uncertainty(const nc_pose *pose) {
    double delta = 0.0;
    uint32_t i, j;
    /*@ loop invariant 0 <= i <= 3;
        loop invariant \is_finite(delta) && 0 <= delta <= 1.01e-6;
        loop invariant \forall integer a,b; 0 <= a < i && a <= b < 3 ==>
            delta >= \abs(acceptance_row_inner(pose,a,b)-(a==b ? 1 : 0));
        loop assigns i,j,delta; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        /*@ loop invariant i <= j <= 3;
            loop invariant \is_finite(delta) && 0 <= delta <= 1.01e-6;
            loop invariant \forall integer a,b; 0 <= a < i && a <= b < 3 ==>
                delta >= \abs(acceptance_row_inner(pose,a,b)-(a==b ? 1 : 0));
            loop invariant \forall integer b; i <= b < j ==>
                delta >= \abs(acceptance_row_inner(pose,i,b)-(i==b ? 1 : 0));
            loop assigns j,delta; loop variant 3-j; */
        for (j = i; j < 3; j++) {
            double error = 0.0;
            /*@ assert \abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6; */
            error = row_error_bound(pose->r + 3u * i, pose->r + 3u * j, i == j);
            /*@ assert error >= \abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)); */
            if (error > delta)
                delta = error;
        }
    }
    /*@ assert \forall integer a,b; 0 <= a < 3 && 0 <= b < 3 ==>
        acceptance_row_inner(pose,a,b) == acceptance_row_inner(pose,b,a); */
    /*@ assert \forall integer a,b; 0 <= a < 3 && 0 <= b < 3 ==>
        delta >= \abs(acceptance_row_inner(pose,a,b)-(a==b ? 1 : 0)); */
    return nc_upper_mul(4.0, delta);
}

/*@ requires \valid_read(pose) && \initialized(pose->p+(0..2));
    requires \is_finite(pose->p[0]) && \is_finite(pose->p[1]) && \is_finite(pose->p[2]);
    requires -1e6 <= pose->p[0] <= 1e6 && -1e6 <= pose->p[1] <= 1e6 && -1e6 <= pose->p[2] <= 1e6;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 3.1e6;
    ensures \result >= \abs((real)pose->p[0])+\abs((real)pose->p[1])+\abs((real)pose->p[2]);
*/
static double translation_bound(const nc_pose *pose) {
    return nc_upper_add(nc_upper_add(fabs(pose->p[0]), fabs(pose->p[1])), fabs(pose->p[2]));
}

typedef struct {
    double rotation, position, travel;
} pose_budget;

/* Propagate Frobenius rotation and Euclidean translation error through one
 * composition. travel bounds the ideal accumulated translation's norm.
 * All budget operations round upward through the explicit helpers above.
 * 2^-46 exceeds the component rounding constants in nc_compose's contract. */
/*@ requires \valid(budget);
    requires \initialized(&budget->rotation) && \initialized(&budget->position) && \initialized(&budget->travel);
    requires \is_finite(budget->rotation) && 0 <= budget->rotation <= 1e-3;
    requires \is_finite(budget->position) && 0 <= budget->position <= 1e6;
    requires \is_finite(budget->travel) && 0 <= budget->travel <= 1e9;
    requires \is_finite(rotation) && 0 <= rotation <= 1e-5;
    requires \is_finite(position) && 0 <= position <= 1e-5;
    requires \is_finite(travel) && 0 <= travel <= 3.1e6;
    assigns *budget;
    ensures \initialized(&budget->rotation) && \initialized(&budget->position) && \initialized(&budget->travel);
    ensures \is_finite(budget->rotation) && 0 <= budget->rotation <= 0.0011;
    ensures \is_finite(budget->position) && 0 <= budget->position <= 1.1e6;
    ensures \is_finite(budget->travel) && 0 <= budget->travel <= 1.1e9;
    ensures budget->rotation <= \old((real)budget->rotation)+0.0000101;
    ensures budget->position <= \old((real)budget->position)+3101;
    ensures budget->travel <= \old((real)budget->travel)+3100001;
    ensures budget->rotation >= \old((real)budget->rotation)+(1+\old((real)budget->rotation))*rotation +
        1.42108547152020037174224853515625e-14*(1+\old((real)budget->rotation))*(1+(real)rotation);
    ensures budget->position >= \old((real)budget->position)+\old((real)budget->rotation)*travel +
        (1+\old((real)budget->rotation))*position + 1.42108547152020037174224853515625e-14*
        (1+\old((real)budget->travel)+\old((real)budget->position)+(1+\old((real)budget->rotation))*((real)travel+position));
    ensures budget->travel >= \old((real)budget->travel)+travel;
*/
static void extend_budget(pose_budget *budget, double rotation, double position, double travel) {
    double a = 0.0, b = 0.0, rotation_round = 0.0, moved = 0.0, position_round = 0.0;
    double local_extent = 0.0;
    double next_position = 0.0, next_rotation = 0.0, next_travel = 0.0;
    a = nc_upper_add(1.0, budget->rotation);
    b = nc_upper_add(1.0, rotation);
    /*@ assert (real)a*b >= (1+(real)budget->rotation)*(1+(real)rotation); */
    /*@ assert (real)a*rotation >= (1+(real)budget->rotation)*rotation; */
    /*@ assert (real)a*position >= (1+(real)budget->rotation)*position; */
    rotation_round = nc_upper_mul(1.42108547152020037174224853515625e-14, nc_upper_mul(a, b));
    /*@ assert rotation_round >= 1.42108547152020037174224853515625e-14*
        (1+(real)budget->rotation)*(1+(real)rotation); */
    local_extent = nc_upper_add(travel, position);
    /*@ assert (real)a*local_extent >= (1+(real)budget->rotation)*local_extent; */
    /*@ assert (1+(real)budget->rotation)*local_extent >=
        (1+(real)budget->rotation)*((real)travel+position); */
    /*@ assert (real)a*local_extent >= (1+(real)budget->rotation)*((real)travel+position); */
    moved = nc_upper_mul(a, local_extent);
    /*@ assert moved >= (1+(real)budget->rotation)*((real)travel+position); */
    position_round = nc_upper_mul(
        1.42108547152020037174224853515625e-14,
        nc_upper_add(1.0, nc_upper_add(nc_upper_add(budget->travel, budget->position), moved)));
    /*@ assert position_round >= 1.42108547152020037174224853515625e-14*
        (1+(real)budget->travel+budget->position+(1+(real)budget->rotation)*((real)travel+position)); */
    next_position = nc_upper_add(
        budget->position, nc_upper_add(nc_upper_mul(budget->rotation, travel),
                                       nc_upper_add(nc_upper_mul(a, position), position_round)));
    next_rotation =
        nc_upper_add(nc_upper_add(budget->rotation, nc_upper_mul(a, rotation)), rotation_round);
    next_travel = nc_upper_add(budget->travel, travel);
    /*@ assert next_rotation >= (real)budget->rotation+(1+(real)budget->rotation)*rotation +
        1.42108547152020037174224853515625e-14*(1+(real)budget->rotation)*(1+(real)rotation); */
    /*@ assert next_position >= (real)budget->position+(real)budget->rotation*travel +
        (1+(real)budget->rotation)*position + 1.42108547152020037174224853515625e-14*
        (1+(real)budget->travel+budget->position+(1+(real)budget->rotation)*((real)travel+position)); */
    budget->position = next_position;
    budget->rotation = next_rotation;
    budget->travel = next_travel;
}

/* Exact geometric angle bounds are proved in proof/math/PolarBound.lean.
 * This contract covers the executed IEEE polynomial and both branch values;
 * its constants are the exact rationals represented by the binary64 literals. */
/*@ requires \is_finite(chord) && 0 <= chord;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 3.141593;
    ensures chord > 2 ==> \result == 3537118876014221.0/1125899906842624.0;
    ensures chord <= 2 ==> \result >=
        (real)chord*(6369051672525773.0/9007199254740992.0)*
        (1+(real)chord*chord*(3002399751580331.0/72057594037927936.0));
*/
double nc_chord_angle_bound(double chord) {
    double scaled = 0.0, square = 0.0, cubic = 0.0, factor = 0.0, result = 0.0;
    if (chord > 2.0)
        return 3.141592653589794;
    scaled = nc_upper_mul(chord, 0.7071067811865476);
    square = nc_upper_mul(chord, chord);
    cubic = nc_upper_mul(square, 0.04166666666666667);
    factor = nc_upper_add(1.0, cubic);
    /*@ assert scaled >= (real)chord*(6369051672525773.0/9007199254740992.0); */
    /*@ assert square >= (real)chord*chord; */
    /*@ assert cubic >= (real)square*(3002399751580331.0/72057594037927936.0); */
    /*@ assert cubic >= (real)chord*chord*(3002399751580331.0/72057594037927936.0); */
    /*@ assert factor >= 1+(real)chord*chord*(3002399751580331.0/72057594037927936.0); */
    result = nc_upper_mul(scaled, factor);
    /*@ assert (real)scaled*factor >=
        (real)chord*(6369051672525773.0/9007199254740992.0)*factor; */
    /*@ assert (real)chord*(6369051672525773.0/9007199254740992.0)*factor >=
        (real)chord*(6369051672525773.0/9007199254740992.0)*
        (1+(real)chord*chord*(3002399751580331.0/72057594037927936.0)); */
    return result;
}

/* Precondition: validated immutable model/target, limit-valid q, and actual is
 * the matching forward() result. This is a conservative candidate bound under
 * the explicit |sin/cos error| <= 1e-14 platform contract for |q| <= 1e6.
 * atan2/tan affect the search, but are not used in final pose certification.
 * Full mathematical/IEEE propagation proofs and platform qualification remain
 * acceptance requirements; this routine is not yet a completed safety proof. */
/* Internal geometry caller uses the same Gram/polar error allowance as IK.
 * Functional linkage to the proper polar factor is tracked with the geometry
 * certificate proof; this wrapper does not change the IK calculation. */
double nc_pose_rotation_bound(const nc_pose *pose) {
    return rotation_uncertainty(pose);
}

/* Match the FK prefix ending at an attached link, then compose its local
 * shape pose. The same IEEE/motion allowances are used for IK acceptance.
 * The caller validates model/configuration and the local pose first. */
int nc_geometry_pose_budget(const nc_model *model, const double q[NC_IK_MAX_DOF], uint32_t count,
                            const nc_pose *local, double *rotation, double *position) {
    pose_budget budget = {0, 0, 0};
    uint32_t i;
    if (count == 0 || count > model->count || !nc_pose_valid(local))
        return 0;
    for (i = 0; i < count; i++) {
        extend_budget(&budget, rotation_uncertainty(&model->joints[i].origin), 0.0,
                      translation_bound(&model->joints[i].origin));
        if (model->joints[i].kind == NC_PRISMATIC)
            extend_budget(&budget, 0.0,
                          nc_upper_mul(1.42108547152020037174224853515625e-14, fabs(q[i])),
                          fabs(q[i]));
        else
            extend_budget(&budget, 9.094947017729282379150390625e-13, 0.0, 0.0);
    }
    extend_budget(&budget, rotation_uncertainty(local), 0.0, translation_bound(local));
    if (!isfinite(budget.rotation) || !isfinite(budget.position))
        return 0;
    *rotation = budget.rotation;
    *position = budget.position;
    return 1;
}

/*@ predicate acceptance_pose_domain{L}(nc_pose *p) =
        (\forall integer k; 0 <= k < 9 ==> \is_finite(p->r[k]) && -2 <= p->r[k] <= 2) &&
        (\forall integer k; 0 <= k < 3 ==> \is_finite(p->p[k]) && -1e6 <= p->p[k] <= 1e6) &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
            \abs(acceptance_row_inner(p,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6);
    predicate acceptance_actual_domain{L}(nc_pose *p) =
        (\forall integer k; 0 <= k < 9 ==> \is_finite(p->r[k]) && -2 <= p->r[k] <= 2) &&
        (\forall integer k; 0 <= k < 3 ==> \is_finite(p->p[k]) && -1e9 <= p->p[k] <= 1e9);
*/

/* The contract below covers execution, numeric ranges and rejection of an
 * out-of-domain actual pose. Connecting the outputs to ideal rigid FK remains
 * a separate, unfinished functional proof; no such relation is assumed here. */
/*@ requires \valid_read(model) && \initialized(&model->count);
    requires 1 <= model->count <= 16;
    requires \initialized(model->tip.r+(0..8)) && \initialized(model->tip.p+(0..2));
    requires acceptance_pose_domain(&model->tip);
    requires \forall integer k; 0 <= k < model->count ==>
        \initialized(&model->joints[k].kind) &&
        \initialized(model->joints[k].origin.r+(0..8)) &&
        \initialized(model->joints[k].origin.p+(0..2));
    requires \forall integer k; 0 <= k < model->count ==>
        acceptance_pose_domain(&model->joints[k].origin);
    requires \valid_read(q+(0..15)) && \initialized(q+(0..model->count-1));
    requires \forall integer k; 0 <= k < model->count ==>
        \is_finite(q[k]) && -1e6 <= q[k] <= 1e6;
    requires \valid_read(target) && \initialized(target->r+(0..8)) && \initialized(target->p+(0..2));
    requires acceptance_pose_domain(target);
    requires \valid_read(actual) && \initialized(actual->r+(0..8)) && \initialized(actual->p+(0..2));
    requires \valid(position) && \valid(angle) && \separated(position,angle);
    requires \separated(position,model) && \separated(angle,model);
    requires \separated(position,q+(0..15)) && \separated(angle,q+(0..15));
    requires \separated(position,target) && \separated(angle,target);
    requires \separated(position,actual) && \separated(angle,actual);
    requires \separated(position,&__fc_errno) && \separated(angle,&__fc_errno);
    requires \separated(model+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    requires \separated(target+(..),&__fc_errno) && \separated(actual+(..),&__fc_errno);
    assigns *position,*angle;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> \old(acceptance_actual_domain(actual));
    ensures \old(acceptance_actual_domain(actual)) ==> \result == 1;
    ensures \result == 1 ==> \initialized(position) && \initialized(angle);
    ensures \result == 1 ==> \is_finite(*position) && 0 <= *position <= 3.4e9;
    ensures \result == 1 ==> \is_finite(*angle) && 0 <= *angle <= 3.141593;
    behavior rejected_actual:
        assumes !acceptance_actual_domain(actual);
        assigns \nothing;
        ensures \result == 0;
*/
int nc_pose_error_bound(const nc_model *model, const double q[NC_IK_MAX_DOF], const nc_pose *target,
                        const nc_pose *actual, double *position, double *angle) {
    pose_budget budget = {0, 0, 0};
    double residual[3] = {0}, rows[3] = {0}, subtraction = 0.0, chord = 0.0;
    double position_norm = 0.0, position_bound = 0.0, angle_bound = 0.0;
    uint32_t i, j;
    /*@ loop invariant 0 <= i <= model->count;
        loop invariant \initialized(&budget.rotation) && \initialized(&budget.position) && \initialized(&budget.travel);
        loop invariant \is_finite(budget.rotation) && 0 <= budget.rotation <= 0.0000202*i;
        loop invariant \is_finite(budget.position) && 0 <= budget.position <= 6202*i;
        loop invariant \is_finite(budget.travel) && 0 <= budget.travel <= 6200002*i;
        loop assigns i,budget; loop variant model->count-i; */
    for (i = 0; i < model->count; i++) {
        /*@ assert acceptance_pose_domain(&model->joints[i].origin); */
        extend_budget(&budget, rotation_uncertainty(&model->joints[i].origin), 0.0,
                      translation_bound(&model->joints[i].origin));
        if (model->joints[i].kind == NC_PRISMATIC) {
            /* Normalized axis component error <= 4e-15, plus rounded q*axis. */
            extend_budget(&budget, 0.0,
                          nc_upper_mul(1.42108547152020037174224853515625e-14, fabs(q[i])),
                          fabs(q[i]));
        } else {
            /* Rodrigues, normalized axis, libm and IEEE operation errors. */
            extend_budget(&budget, 9.094947017729282379150390625e-13, 0.0, 0.0);
        }
    }
    extend_budget(&budget, rotation_uncertainty(&model->tip), 0.0, translation_bound(&model->tip));
    /*@ loop invariant 0 <= i <= 3;
        loop invariant \initialized(residual+(0..2));
        loop invariant \forall integer k; 0 <= k < i ==>
            \is_finite(actual->p[k]) && -1e9 <= actual->p[k] <= 1e9 &&
            \is_finite(residual[k]) && -1.1e9 <= residual[k] <= 1.1e9;
        loop invariant \is_finite(subtraction) && 0 <= subtraction <= 1e-5*i;
        loop assigns i,residual[0..2],subtraction; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        if (!isfinite(actual->p[i]) || fabs(actual->p[i]) > 1e9)
            return 0;
        residual[i] = actual->p[i] - target->p[i];
        subtraction = nc_upper_add(
            subtraction, nc_upper_mul(8.8817841970012523233890533447265625e-16,
                                      nc_upper_add(fabs(actual->p[i]), fabs(target->p[i]))));
    }
    /*@ assert \forall integer k; 0 <= k < 3 ==>
        \is_finite(actual->p[k]) && -1e9 <= actual->p[k] <= 1e9; */
    /*@ assert -1.1e9 <= residual[0] <= 1.1e9 && -1.1e9 <= residual[1] <= 1.1e9 &&
        -1.1e9 <= residual[2] <= 1.1e9; */
    position_norm = nc_upper_norm(residual);
    /*@ assert \is_finite(position_norm) && 0 <= position_norm <= 3.31e9; */
    position_bound = nc_upper_add(position_norm, nc_upper_add(budget.position, subtraction));
    /*@ assert \is_finite(position_bound) && 0 <= position_bound <= 3.4e9; */
    subtraction = 0.0;
    /*@ loop invariant 0 <= i <= 3;
        loop invariant \initialized(rows+(0..2)) && \initialized(residual+(0..2));
        loop invariant \forall integer k; 0 <= k < i ==> \is_finite(rows[k]) && 0 <= rows[k] <= 13;
        loop invariant \forall integer k; 0 <= k < 3*i ==>
            \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2;
        loop invariant \is_finite(subtraction) && 0 <= subtraction <= 3e-12*i;
        loop assigns i,j,residual[0..2],rows[0..2],subtraction; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        double row_norm = 0.0;
        /*@ loop invariant 0 <= j <= 3;
            loop invariant \initialized(residual+(0..2));
            loop invariant \forall integer k; 0 <= k < j ==>
                \is_finite(residual[k]) && -4 <= residual[k] <= 4;
            loop invariant \forall integer k; 0 <= k < 3*i+j ==>
                \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2;
            loop invariant \is_finite(subtraction) && 0 <= subtraction <= 1e-12*(3*i+j);
            loop assigns j,residual[0..2],subtraction; loop variant 3-j; */
        for (j = 0; j < 3; j++) {
            const uint32_t k = 3u * i + j;
            if (!isfinite(actual->r[k]) || fabs(actual->r[k]) > 2.0)
                return 0;
            /*@ assert \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2; */
            /*@ assert \is_finite(target->r[k]) && -2 <= target->r[k] <= 2; */
            residual[j] = actual->r[k] - target->r[k];
            /*@ assert \is_finite(residual[j]) && -4 <= residual[j] <= 4; */
            subtraction = nc_upper_add(
                subtraction, nc_upper_mul(8.8817841970012523233890533447265625e-16,
                                          nc_upper_add(fabs(actual->r[k]), fabs(target->r[k]))));
        }
        /*@ assert -4 <= residual[0] <= 4 && -4 <= residual[1] <= 4 && -4 <= residual[2] <= 4; */
        row_norm = nc_upper_norm(residual);
        rows[i] = row_norm;
    }
    /*@ assert acceptance_actual_domain(actual); */
    chord = nc_upper_add(
        nc_upper_norm(rows),
        nc_upper_add(subtraction, nc_upper_add(budget.rotation, rotation_uncertainty(target))));
    angle_bound = nc_chord_angle_bound(chord);
    /*@ assert \is_finite(angle_bound) && 0 <= angle_bound <= 3.141593; */
    /* Publish both budgets only after every input and calculation succeeds. */
    *position = position_bound;
    *angle = angle_bound;
    return isfinite(*position) && isfinite(*angle);
}
