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

/* The target allowance is kept as one proposition across input-frame changes. */
/*@ predicate acceptance_target_bound{L}(nc_pose *p, real bound) =
      \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        4*\abs(acceptance_row_inner(p,i,j)-(i==j ? 1 : 0)) <= bound;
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
    ensures target_allowance: acceptance_target_bound((nc_pose*)pose,(real)\result);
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

/*@ check lemma budget_trace_chain_retarget{A,B}:
      \forall nc_model *model, double *source, double *result, integer n;
        0 <= n <= 16 && budget_trace_inputs_match{A,B}(model,source,result) ==>
        budget_trace_prefix_matches{A,B}(model,source,result,n);
*/

/*@ check lemma budget_trace_origin_frame{A,B}:
      \forall nc_pose *p, pose_budget before,after;
        fk_pose_numeric_equal{A,B}(p) && budget_trace_origin{A}(p,before,after) ==>
        budget_trace_origin{B}(p,before,after);
*/

/*@ check lemma budget_trace_complete_retarget{A,B}:
      \forall nc_model *model, double *source, double *result, integer n,
              nc_pose *local, real rotation,position;
        0 <= n <= 16 && budget_trace_inputs_match{A,B}(model,source,result) &&
        fk_pose_numeric_equal{A,B}(local) &&
        budget_trace_complete{A}(model,source,n,local,rotation,position) ==>
        budget_trace_complete{B}(model,result,n,local,rotation,position);
*/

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
    ensures budget_trace_transition:
      budget_trace_step(\old(*budget),(real)rotation,(real)position,(real)travel,*budget);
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

/*@ lemma geometry_row_inner_equivalence{L}: \forall nc_pose *p, integer i,j;
      acceptance_row_inner(p,i,j) == pose_row_inner(p,i,j);
*/

/*@ check lemma validated_pose_in_acceptance_domain{L}: \forall nc_pose *p;
      pose_quality(p) ==> acceptance_pose_domain(p);
*/

/*@ check lemma validated_model_in_acceptance_domain{L}: \forall nc_model *m;
      model_quality(m) ==> acceptance_pose_domain(&m->tip) &&
        (\forall integer k; 0 <= k < m->count ==>
          acceptance_pose_domain(&m->joints[k].origin));
*/

/* Isolate the exact definition equivalence from the model/budget context. */
/*@ ghost
/@ requires pose_quality(pose);
   terminates \true; exits \false; assigns \nothing;
   ensures geometry_domain_bridge: acceptance_pose_domain(pose);
@/
static void geometry_pose_domain(nc_pose *pose) {}
*/

/* The Gram-entry bound is proved here; the proper-polar interpretation is
 * supplied by the separate mathematical certificate and its integration audit. */
/*@ requires \valid_read(pose) && \initialized(pose->r+(0..8));
    requires \forall integer k; 0 <= k < 9 ==> \is_finite(pose->r[k]) && -2 <= pose->r[k] <= 2;
    requires \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        \abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6;
    terminates \true; exits \false; assigns \nothing;
    ensures rotation_bound_range: \is_finite(\result) && 0 <= \result <= 4.1e-6;
    ensures rotation_gram_budget: \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        \result >= 4*\abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0));
*/
double nc_pose_rotation_bound(const nc_pose *pose) {
    return rotation_uncertainty(pose);
}

/* Match the FK prefix ending at an attached link, then compose its local
 * shape pose. The same IEEE/motion allowances are used for IK acceptance.
 * The caller validates model/configuration and the local pose first. */
/* Declared execution/status contract. Linking these budgets to each actual
 * FK composition is a separate required proof; it is not assumed by this contract. */
/*@ requires \valid_read(model) && \initialized(&model->count);
    requires 1 <= model->count <= 16;
    requires geometry_origins_ready: \forall integer k; 0 <= k < model->count ==>
        \initialized(&model->joints[k].kind) &&
        \initialized(model->joints[k].origin.r+(0..8)) &&
        \initialized(model->joints[k].origin.p+(0..2)) &&
        acceptance_pose_domain(&model->joints[k].origin);
    requires \valid_read(q+(0..15)) && \initialized(q+(0..model->count-1));
    requires \forall integer k; 0 <= k < model->count ==>
        \is_finite(q[k]) && -1e6 <= q[k] <= 1e6;
    requires local == \null || (\valid_read(local) && \initialized(local));
    requires \valid(rotation) && \valid(position) && \separated(rotation,position);
    requires \separated(rotation,model) && \separated(position,model);
    requires \separated(rotation,q+(0..15)) && \separated(position,q+(0..15));
    requires \separated(rotation,local) && \separated(position,local);
    requires \separated(rotation,&__fc_errno) && \separated(position,&__fc_errno);
    requires \separated(model+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    requires \separated(local+(..),&__fc_errno);
    terminates \true; exits \false; assigns *rotation,*position;
    ensures geometry_status: \result == 0 || \result == 1;
    ensures geometry_success_domain: \result == 1 ==>
        1 <= count <= \old(model->count) && local != \null && \old(pose_quality(local));
    ensures geometry_rotation_range: \result == 1 ==>
        \initialized(rotation) && \is_finite(*rotation) && 0 <= *rotation <= 0.0011;
    ensures geometry_budget_trace: \result == 1 ==>
        budget_trace_complete{Pre}((nc_model*)model,(double*)q,count,(nc_pose*)local,
                                   (real)*rotation,(real)*position);
    ensures geometry_position_range: \result == 1 ==>
        \initialized(position) && \is_finite(*position) && 0 <= *position <= 1.1e6;
    behavior invalid_count:
        assumes count == 0 || count > model->count;
        assigns \nothing;
        ensures \result == 0;
    behavior null_local:
        assumes local == \null;
        assigns \nothing;
        ensures \result == 0;
*/
int nc_geometry_pose_budget(const nc_model *model, const double q[NC_IK_MAX_DOF], uint32_t count,
                            const nc_pose *local, double *rotation, double *position) {
    pose_budget budget = {0, 0, 0};
    uint32_t i;
    if (count == 0 || count > model->count || !nc_pose_valid(local))
        return 0;
    /*@ ghost geometry_pose_domain((nc_pose*)local); */
    /*@ assert geometry_local_domain: acceptance_pose_domain((nc_pose*)local); */
    /*@ loop invariant geometry_index: 0 <= i <= count;
        loop invariant geometry_chain_trace:
          budget_trace_chain{Pre}((nc_model*)model,(double*)q,i,budget);
        loop invariant geometry_local_valid: local != \null && pose_quality((nc_pose*)local);
        loop invariant geometry_local_domain: acceptance_pose_domain((nc_pose*)local);
        loop invariant geometry_local_initialized: \initialized(local);
        loop invariant \initialized(&budget.rotation) && \initialized(&budget.position) && \initialized(&budget.travel);
        loop invariant geometry_rotation_budget: \is_finite(budget.rotation) && 0 <= budget.rotation <= 0.0000202*i;
        loop invariant geometry_position_budget: \is_finite(budget.position) && 0 <= budget.position <= 6202*i;
        loop invariant geometry_travel_budget: \is_finite(budget.travel) && 0 <= budget.travel <= 6200002*i;
        loop assigns i,budget; loop variant count-i;
    */
    for (i = 0; i < count; i++) {
        /*@ assert geometry_origin_domain: acceptance_pose_domain(&model->joints[i].origin); */
        extend_budget(&budget, rotation_uncertainty(&model->joints[i].origin), 0.0,
                      translation_bound(&model->joints[i].origin));
        /*@ assert geometry_origin_trace:
              budget_trace_origin{Pre}((nc_pose*)&model->joints[i].origin,
                                       \at(budget,LoopCurrent),budget); */
        /*@ ghost BudgetAfterOrigin: ; */
        if (model->joints[i].kind == NC_PRISMATIC)
            extend_budget(&budget, 0.0,
                          nc_upper_mul(1.42108547152020037174224853515625e-14, fabs(q[i])),
                          fabs(q[i]));
        else
            extend_budget(&budget, 9.094947017729282379150390625e-13, 0.0, 0.0);
        /*@ assert geometry_motion_trace:
              budget_trace_motion(model->joints[i].kind,(real)q[i],
                                  \at(budget,BudgetAfterOrigin),budget); */
        /*@ assert geometry_chain_extended:
              budget_trace_chain{Pre}((nc_model*)model,(double*)q,i+1,budget); */
    }
    /*@ ghost BudgetBeforeLocal: ; */
    extend_budget(&budget, rotation_uncertainty(local), 0.0, translation_bound(local));
    /*@ assert geometry_local_trace:
          budget_trace_origin{Pre}((nc_pose*)local,\at(budget,BudgetBeforeLocal),budget); */
    /*@ assert geometry_complete_trace:
          budget_trace_complete{Pre}((nc_model*)model,(double*)q,count,(nc_pose*)local,
                                     (real)budget.rotation,(real)budget.position); */
    if (!isfinite(budget.rotation) || !isfinite(budget.position))
        return 0;
    *rotation = budget.rotation;
    *position = budget.position;
    return 1;
}

/*@ predicate acceptance_position_prefix{L}(nc_pose *p,integer n) =
      0 <= n <= 3 && (\forall integer k; 0 <= k < n ==>
        \is_finite(p->p[k]) && -1e9 <= p->p[k] <= 1e9);
    predicate acceptance_rotation_prefix{L}(nc_pose *p,integer n) =
      0 <= n <= 9 && (\forall integer k; 0 <= k < n ==>
        \is_finite(p->r[k]) && -2 <= p->r[k] <= 2);
*/
/*@ lemma acceptance_position_prefix_frame{A,B}: \forall nc_pose *p,integer n;
      fk_pose_numeric_equal{A,B}(p) && acceptance_position_prefix{A}(p,n) ==>
      acceptance_position_prefix{B}(p,n);
*/
/*@ lemma acceptance_rotation_prefix_frame{A,B}: \forall nc_pose *p,integer n;
      fk_pose_numeric_equal{A,B}(p) && acceptance_rotation_prefix{A}(p,n) ==>
      acceptance_rotation_prefix{B}(p,n);
*/
/*@ lemma acceptance_pose_frame_transitive{A,B,C}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && fk_pose_numeric_equal{B,C}(p) ==>
      fk_pose_numeric_equal{A,C}(p);
*/
/*@ lemma acceptance_target_bound_frame{A,B}: \forall nc_pose *p,real bound;
      fk_pose_numeric_equal{B,A}(p) && acceptance_target_bound{A}(p,bound) ==>
      acceptance_target_bound{B}(p,bound);
*/
/*@ lemma acceptance_row_inner_frame{A,B}: \forall nc_pose *p,integer i,j;
      fk_pose_numeric_equal{A,B}(p) && 0 <= i < 3 && 0 <= j < 3 ==>
      acceptance_row_inner{A}(p,i,j) == acceptance_row_inner{B}(p,i,j);
*/
/*@ lemma acceptance_actual_domain_frame{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==>
      (acceptance_actual_domain{A}(p) <==> acceptance_actual_domain{B}(p));
*/
/* One direction at a time: WP's tactics cannot reach the predicates under the
 * equivalence of acceptance_pose_domain_frame. */
/*@ check lemma acceptance_pose_domain_transport{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && acceptance_pose_domain{A}(p) ==>
      acceptance_pose_domain{B}(p);
*/
/*@ lemma acceptance_pose_domain_frame{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==>
      (acceptance_pose_domain{A}(p) <==> acceptance_pose_domain{B}(p));
*/
/*@ lemma acceptance_position_square_frame{A,B}: \forall nc_pose *a,nc_pose *t;
      fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_position_square{A}(a,t) == acceptance_position_square{B}(a,t);
*/
/*@ lemma acceptance_position_l1_successor{L}: \forall double *r,nc_pose *a,nc_pose *t,integer n;
      0 <= n < 3 ==>
      acceptance_position_l1(r,a,t,n+1) == acceptance_position_l1(r,a,t,n) +
        \abs((real)r[n]-((real)a->p[n]-t->p[n]));
*/
/*@ lemma acceptance_position_l1_frame{A,B}: \forall double *r,nc_pose *a,nc_pose *t,integer n;
      0 <= n <= 3 && fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) &&
      (\forall integer k; 0 <= k < n ==> \at((real)r[k],A) == \at((real)r[k],B)) ==>
      acceptance_position_l1{A}(r,a,t,n) == acceptance_position_l1{B}(r,a,t,n);
*/

/* The rounded value is the real value of an IEEE binary64 RNE
 * subtraction, not an ideal-real replacement of the executed operation. */
/*@ logic real acceptance_rotation_rounded{L}(nc_pose *a,nc_pose *t,integer k) =
      (real)\round_double(\NearestEven,(real)a->r[k]-t->r[k]);
    logic real acceptance_rotation_l1{L}(nc_pose *a,nc_pose *t,integer n) =
      (n > 0 ? \abs(acceptance_rotation_rounded(a,t,0)-((real)a->r[0]-t->r[0])) : 0) +
      (n > 1 ? \abs(acceptance_rotation_rounded(a,t,1)-((real)a->r[1]-t->r[1])) : 0) +
      (n > 2 ? \abs(acceptance_rotation_rounded(a,t,2)-((real)a->r[2]-t->r[2])) : 0) +
      (n > 3 ? \abs(acceptance_rotation_rounded(a,t,3)-((real)a->r[3]-t->r[3])) : 0) +
      (n > 4 ? \abs(acceptance_rotation_rounded(a,t,4)-((real)a->r[4]-t->r[4])) : 0) +
      (n > 5 ? \abs(acceptance_rotation_rounded(a,t,5)-((real)a->r[5]-t->r[5])) : 0) +
      (n > 6 ? \abs(acceptance_rotation_rounded(a,t,6)-((real)a->r[6]-t->r[6])) : 0) +
      (n > 7 ? \abs(acceptance_rotation_rounded(a,t,7)-((real)a->r[7]-t->r[7])) : 0) +
      (n > 8 ? \abs(acceptance_rotation_rounded(a,t,8)-((real)a->r[8]-t->r[8])) : 0);
*/
/*@ lemma acceptance_rotation_l1_successor{L}: \forall nc_pose *a,nc_pose *t,integer n;
      0 <= n < 9 ==>
      acceptance_rotation_l1(a,t,n+1) == acceptance_rotation_l1(a,t,n) +
        \abs(acceptance_rotation_rounded(a,t,n)-((real)a->r[n]-t->r[n]));
*/
/*@ lemma acceptance_rotation_rounded_frame{A,B}: \forall nc_pose *a,nc_pose *t,integer k;
      0 <= k < 9 && fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_rounded{A}(a,t,k) == acceptance_rotation_rounded{B}(a,t,k);
*/
/* The nine-term frame is out of reach of the provers in one piece, so the
 * sum is cut into three blocks whose frames are proved separately. */
/*@ logic real acceptance_rotation_l1_block{L}(nc_pose *a,nc_pose *t,integer n,integer k) =
      (n > k ? \abs(acceptance_rotation_rounded(a,t,k)-((real)a->r[k]-t->r[k])) : 0) +
      (n > k+1 ? \abs(acceptance_rotation_rounded(a,t,k+1)-((real)a->r[k+1]-t->r[k+1])) : 0) +
      (n > k+2 ? \abs(acceptance_rotation_rounded(a,t,k+2)-((real)a->r[k+2]-t->r[k+2])) : 0);
*/
/*@ logic real acceptance_rotation_l1_blocked{L}(nc_pose *a,nc_pose *t,integer n) =
      acceptance_rotation_l1_block(a,t,n,0) + acceptance_rotation_l1_block(a,t,n,3) +
      acceptance_rotation_l1_block(a,t,n,6);
*/
/*@ lemma acceptance_rotation_l1_block_sum{L}: \forall nc_pose *a,nc_pose *t,integer n;
      acceptance_rotation_l1(a,t,n) ==
        acceptance_rotation_l1_block(a,t,n,0) + acceptance_rotation_l1_block(a,t,n,3) +
        acceptance_rotation_l1_block(a,t,n,6);
*/
/*@ lemma acceptance_rotation_l1_blocks{L}: \forall nc_pose *a,nc_pose *t,integer n;
      acceptance_rotation_l1(a,t,n) == acceptance_rotation_l1_blocked(a,t,n);
*/
/*@ lemma acceptance_rotation_l1_block_frame{A,B}: \forall nc_pose *a,nc_pose *t,integer n,integer k;
      0 <= k <= 6 && fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_l1_block{A}(a,t,n,k) == acceptance_rotation_l1_block{B}(a,t,n,k);
*/
/*@ lemma acceptance_rotation_l1_blocked_frame{A,B}: \forall nc_pose *a,nc_pose *t,integer n;
      fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_l1_blocked{A}(a,t,n) == acceptance_rotation_l1_blocked{B}(a,t,n);
*/
/*@ lemma acceptance_rotation_l1_frame{A,B}: \forall nc_pose *a,nc_pose *t,integer n;
      0 <= n <= 9 && fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_l1{A}(a,t,n) == acceptance_rotation_l1{B}(a,t,n);
*/

/*@ logic real acceptance_rotation_square{L}(nc_pose *a,nc_pose *t) =
      ((real)a->r[0]-t->r[0])*((real)a->r[0]-t->r[0]) +
      ((real)a->r[1]-t->r[1])*((real)a->r[1]-t->r[1]) +
      ((real)a->r[2]-t->r[2])*((real)a->r[2]-t->r[2]) +
      ((real)a->r[3]-t->r[3])*((real)a->r[3]-t->r[3]) +
      ((real)a->r[4]-t->r[4])*((real)a->r[4]-t->r[4]) +
      ((real)a->r[5]-t->r[5])*((real)a->r[5]-t->r[5]) +
      ((real)a->r[6]-t->r[6])*((real)a->r[6]-t->r[6]) +
      ((real)a->r[7]-t->r[7])*((real)a->r[7]-t->r[7]) +
      ((real)a->r[8]-t->r[8])*((real)a->r[8]-t->r[8]);
*/

/*@ logic real acceptance_rotation_row_square{L}(nc_pose *a,nc_pose *t,integer i) =
      acceptance_rotation_rounded(a,t,3*i)*acceptance_rotation_rounded(a,t,3*i) +
      acceptance_rotation_rounded(a,t,3*i+1)*acceptance_rotation_rounded(a,t,3*i+1) +
      acceptance_rotation_rounded(a,t,3*i+2)*acceptance_rotation_rounded(a,t,3*i+2);
*/
/*@ lemma acceptance_rotation_square_frame{A,B}: \forall nc_pose *a,nc_pose *t;
      fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_square{A}(a,t) == acceptance_rotation_square{B}(a,t);
*/

/* The result keeps the actual executed chain budget, represented residual
 * margins, target rotation allowance and the executed angle-helper contract.
 * The interpretation as ideal pose error is established by separate math. */
/*@ predicate acceptance_result_trace{L}(nc_model *model, double *q,
      nc_pose *target, nc_pose *actual, real chain_rotation, real chain_position,
      real target_rotation, real chord, real position, real angle) =
      budget_trace_complete{L}(model,q,model->count,&model->tip,chain_rotation,chain_position) &&
      0 <= chain_rotation && 0 <= chain_position && 0 <= target_rotation &&
      acceptance_target_bound(target,target_rotation) &&
      0 <= position-chain_position &&
      acceptance_position_square(actual,target) <=
        (position-chain_position)*(position-chain_position) &&
      0 <= chord-chain_rotation-target_rotation &&
      acceptance_rotation_square(actual,target) <=
        (chord-chain_rotation-target_rotation)*(chord-chain_rotation-target_rotation) &&
      (chord <= 2 ==> chord*(6369051672525773.0/9007199254740992.0)*
        (1+chord*chord*(3002399751580331.0/72057594037927936.0)) <= angle) &&
      (chord > 2 ==> angle == 3537118876014221.0/1125899906842624.0);
*/

/*@ check lemma acceptance_result_trace_retarget{A,B}:
      \forall nc_model *model, double *source, double *result,
              nc_pose *target, nc_pose *actual,
              real cr, cp, tr, chord, pos, angle;
        1 <= \at(model->count,A) <= 16 &&
        budget_trace_inputs_match{A,B}(model,source,result) &&
        fk_pose_numeric_equal{A,B}(\at(&model->tip,A)) &&
        fk_pose_numeric_equal{A,B}(target) && fk_pose_numeric_equal{B,A}(target) &&
        fk_pose_numeric_equal{A,B}(actual) &&
        acceptance_result_trace{A}(model,source,target,actual,cr,cp,tr,chord,pos,angle) ==>
        acceptance_result_trace{B}(model,result,target,actual,cr,cp,tr,chord,pos,angle);
*/

/* The certificate with the measured pose read as a value, which is how the
 * converged trace states it. */
/*@ check lemma acceptance_result_bridge{L}:
      \forall nc_model *model, double *q, nc_pose *target, nc_pose *actual,
              real cr, cp, tr, chord, pos, angle;
        acceptance_result_trace(model,q,target,actual,cr,cp,tr,chord,pos,angle) ==>
        acceptance_result_value(model,q,target,*actual,cr,cp,tr,chord,pos,angle);
*/
/* The converged pose fact from an FK endpoint trace and the acceptance
 * certificate of nc_pose_error_bound. */
/*@ check lemma solve_converged_trace_intro{L}: \forall nc_model *m,double *q,nc_pose *t,
        nc_pose *e,real cr,cp,tr,ch,position,angle;
      fk_endpoint_trace(m,q,e) && acceptance_result_trace(m,q,t,e,cr,cp,tr,ch,position,angle) ==>
      solve_converged_trace(m,q,t,position,angle);
*/

/* The value forms read only the target through memory. */
/*@ check lemma acceptance_position_value_frame{A,B}: \forall nc_pose a,nc_pose *t;
      fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_position_value{A}(a,t) == acceptance_position_value{B}(a,t);
*/
/*@ check lemma acceptance_rotation_value_frame{A,B}: \forall nc_pose a,nc_pose *t;
      fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_value{A}(a,t) == acceptance_rotation_value{B}(a,t);
*/
/*@ check lemma acceptance_target_value_bound{L}: \forall nc_pose *p,real bound;
      acceptance_target_value(p,bound) <==> acceptance_target_bound(p,bound);
*/

/*@ lemma acceptance_rotation_row_square_frame{A,B}: \forall nc_pose *a,nc_pose *t,integer i;
      0 <= i < 3 && fk_pose_numeric_equal{A,B}(a) && fk_pose_numeric_equal{A,B}(t) ==>
      acceptance_rotation_row_square{A}(a,t,i) == acceptance_rotation_row_square{B}(a,t,i);
*/

/*@ ghost
/@ requires \is_finite(a) && \is_finite(b) && \is_finite(r);
   requires -1e9 <= a <= 1e9 && -1e6 <= b <= 1e6;
   requires r == \sub_double(a,b);
   terminates \true; exits \false; assigns \nothing;
   ensures subtraction_error_bound:
     \abs((real)r-((real)a-b)) <=
       8.8817841970012523233890533447265625e-16*(\abs((real)a)+\abs((real)b))+1e-301;
@/
static void acceptance_subtraction_error(double a, double b, double r) {
  /@ assert relative_subtraction_rounding:
        \abs((real)r-((real)a-b)) <= 1.12e-16*\abs((real)a-b)+1e-323; @/
  /@ assert exact_difference_triangle: \abs((real)a-b) <= \abs((real)a)+\abs((real)b); @/
}
*/

/*@ ghost
/@ requires \is_finite(r) && \is_finite(n);
   requires 0 <= n;
   requires (real)r*r <= (real)n*n;
   terminates \true; exits \false; assigns \nothing;
   ensures norm_component_absolute: \abs((real)r) <= n;
@/
static void acceptance_norm_component(double r, double n) {
}
*/

/*@ ghost
/@ requires \is_finite(r) && \is_finite(a) && \is_finite(t) && \is_finite(n);
   requires 0 <= n && \abs((real)r) <= n;
   terminates \true; exits \false; assigns \nothing;
   ensures residual_product: (real)r*(((real)a-t)-r) <= (real)n*\abs((real)r-((real)a-t));
@/
static void acceptance_residual_product(double r, double a, double t, double n) {
  /@ assert residual_absolute_symmetry: \abs(((real)a-t)-r) == \abs((real)r-((real)a-t)); @/
  /@ assert absolute_product: \abs((real)r*(((real)a-t)-r)) == \abs((real)r)*\abs(((real)a-t)-r); @/
  /@ assert product_upper: (real)r*(((real)a-t)-r) <= \abs((real)r*(((real)a-t)-r)); @/
  /@ assert bounded_absolute_product: \abs((real)r)*\abs(((real)a-t)-r) <= (real)n*\abs(((real)a-t)-r); @/
}
*/

/*@ ghost
/@ requires \is_finite(r0) && \is_finite(r1) && \is_finite(r2) && \is_finite(a0) && \is_finite(a1) && \is_finite(a2) && \is_finite(t0) && \is_finite(t1) && \is_finite(t2) && \is_finite(n) && \is_finite(s);
   requires -1e10 <= r0 <= 1e10 && -1e10 <= r1 <= 1e10 && -1e10 <= r2 <= 1e10 && -1e10 <= a0 <= 1e10 && -1e10 <= a1 <= 1e10 && -1e10 <= a2 <= 1e10 && -1e10 <= t0 <= 1e10 && -1e10 <= t1 <= 1e10 && -1e10 <= t2 <= 1e10;
   requires 0 <= n <= 1e10 && 0 <= s <= 1;
   requires (real)r0*r0+(real)r1*r1+(real)r2*r2 <= (real)n*n;
   requires (\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))) <= s;
   terminates \true; exits \false; assigns \nothing;
   ensures residual_join: ((real)a0-t0)*((real)a0-t0)+((real)a1-t1)*((real)a1-t1)+((real)a2-t2)*((real)a2-t2) <= ((real)n+s)*((real)n+s);
@/
static void acceptance_residual_join(double r0, double r1, double r2, double a0, double a1, double a2, double t0, double t1, double t2, double n, double s) {
  /@ assert norm_component_square_0: (real)r0*r0 <= (real)n*n; @/
  acceptance_norm_component(r0,n);
  /@ assert norm_component_abs_0: \abs((real)r0) <= n; @/
  /@ assert error_component_nonnegative_0: 0 <= \abs((real)r0-((real)a0-t0)); @/
  /@ assert error_component_bound_0: \abs((real)r0-((real)a0-t0)) <= s; @/
  acceptance_residual_product(r0,a0,t0,n);
  /@ assert error_component_product_0: (real)r0*(((real)a0-t0)-r0) <= (real)n*\abs((real)r0-((real)a0-t0)); @/
  /@ assert error_component_square_0: (((real)a0-t0)-r0)*(((real)a0-t0)-r0) == \abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0)); @/
  /@ assert difference_square_identity_0: ((real)a0-t0)*((real)a0-t0) == (real)r0*r0+2*(real)r0*(((real)a0-t0)-r0)+(((real)a0-t0)-r0)*(((real)a0-t0)-r0); @/
  /@ assert difference_square_bound_0: ((real)a0-t0)*((real)a0-t0) <= (real)r0*r0+2*(real)n*\abs((real)r0-((real)a0-t0))+\abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0)); @/
  /@ assert norm_component_square_1: (real)r1*r1 <= (real)n*n; @/
  acceptance_norm_component(r1,n);
  /@ assert norm_component_abs_1: \abs((real)r1) <= n; @/
  /@ assert error_component_nonnegative_1: 0 <= \abs((real)r1-((real)a1-t1)); @/
  /@ assert error_component_bound_1: \abs((real)r1-((real)a1-t1)) <= s; @/
  acceptance_residual_product(r1,a1,t1,n);
  /@ assert error_component_product_1: (real)r1*(((real)a1-t1)-r1) <= (real)n*\abs((real)r1-((real)a1-t1)); @/
  /@ assert error_component_square_1: (((real)a1-t1)-r1)*(((real)a1-t1)-r1) == \abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1)); @/
  /@ assert difference_square_identity_1: ((real)a1-t1)*((real)a1-t1) == (real)r1*r1+2*(real)r1*(((real)a1-t1)-r1)+(((real)a1-t1)-r1)*(((real)a1-t1)-r1); @/
  /@ assert difference_square_bound_1: ((real)a1-t1)*((real)a1-t1) <= (real)r1*r1+2*(real)n*\abs((real)r1-((real)a1-t1))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1)); @/
  /@ assert norm_component_square_2: (real)r2*r2 <= (real)n*n; @/
  acceptance_norm_component(r2,n);
  /@ assert norm_component_abs_2: \abs((real)r2) <= n; @/
  /@ assert error_component_nonnegative_2: 0 <= \abs((real)r2-((real)a2-t2)); @/
  /@ assert error_component_bound_2: \abs((real)r2-((real)a2-t2)) <= s; @/
  acceptance_residual_product(r2,a2,t2,n);
  /@ assert error_component_product_2: (real)r2*(((real)a2-t2)-r2) <= (real)n*\abs((real)r2-((real)a2-t2)); @/
  /@ assert error_component_square_2: (((real)a2-t2)-r2)*(((real)a2-t2)-r2) == \abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)); @/
  /@ assert difference_square_identity_2: ((real)a2-t2)*((real)a2-t2) == (real)r2*r2+2*(real)r2*(((real)a2-t2)-r2)+(((real)a2-t2)-r2)*(((real)a2-t2)-r2); @/
  /@ assert difference_square_bound_2: ((real)a2-t2)*((real)a2-t2) <= (real)r2*r2+2*(real)n*\abs((real)r2-((real)a2-t2))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)); @/
  /@ assert error_pair_nonnegative_01: 0 <= \abs((real)r0-((real)a0-t0))*\abs((real)r1-((real)a1-t1)); @/
  /@ assert error_pair_nonnegative_02: 0 <= \abs((real)r0-((real)a0-t0))*\abs((real)r2-((real)a2-t2)); @/
  /@ assert error_pair_nonnegative_12: 0 <= \abs((real)r1-((real)a1-t1))*\abs((real)r2-((real)a2-t2)); @/
  /@ assert error_l1_nonnegative: 0 <= (\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))); @/
  /@ assert error_l1_square: (\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2)))*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))) <= (real)s*s; @/
  /@ assert error_l2_from_l1: \abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)) <= (\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2)))*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))); @/
  /@ assert error_square_sum: \abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)) <= (real)s*s; @/
  /@ assert error_transport_sum: (real)n*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))) <= (real)n*s; @/
  /@ assert difference_square_sum: ((real)a0-t0)*((real)a0-t0)+((real)a1-t1)*((real)a1-t1)+((real)a2-t2)*((real)a2-t2) <= (real)r0*r0+(real)r1*r1+(real)r2*r2+2*(real)n*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2)))+\abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)); @/
  /@ assert difference_square_total: ((real)a0-t0)*((real)a0-t0)+((real)a1-t1)*((real)a1-t1)+((real)a2-t2)*((real)a2-t2) <= (real)n*n+2*(real)n*s+(real)s*s; @/
}
*/

/*@ ghost
/@ requires \is_finite(n) && \is_finite(s) && \is_finite(e) && \is_finite(b);
   requires 0 <= n <= 1e10 && 0 <= s <= 1e10 && 0 <= e <= 1e10 && 0 <= b <= 1e10;
   requires (real)n+s+e <= b;
   terminates \true; exits \false; assigns \nothing;
   ensures residual_margin_square: ((real)n+s)*((real)n+s) <= ((real)b-e)*((real)b-e);
   ensures budget_margin_square: ((real)b-e)*((real)b-e) <= (real)b*b;
@/
static void acceptance_squared_margin(double n, double s, double e, double b) {
  /@ assert margin_order: 0 <= (real)n+s <= (real)b-e <= b; @/
  /@ assert first_factor_nonnegative: 0 <= (((real)b-e)-((real)n+s))*(((real)b-e)+((real)n+s)); @/
  /@ assert first_square_identity: ((real)b-e)*((real)b-e)-((real)n+s)*((real)n+s) == (((real)b-e)-((real)n+s))*(((real)b-e)+((real)n+s)); @/
  /@ assert second_factor_nonnegative: 0 <= (real)e*((real)b+((real)b-e)); @/
  /@ assert second_square_identity: (real)b*b-((real)b-e)*((real)b-e) == (real)e*((real)b+((real)b-e)); @/
}
*/

/*@ ghost
/@ requires \is_finite(r) && \is_finite(a) && \is_finite(t) && \is_finite(s);
   requires 0 <= s <= 1;
   requires \abs((real)r-((real)a-t)) <= s;
   terminates \true; exits \false; assigns \nothing;
   ensures error_square_bound:
     \abs((real)r-((real)a-t))*\abs((real)r-((real)a-t)) <=
       (real)s*\abs((real)r-((real)a-t));
@/
static void acceptance_error_square(double r, double a, double t, double s) {
  /@ assert error_nonnegative: 0 <= \abs((real)r-((real)a-t)); @/
  /@ assert slack_nonnegative: 0 <= (real)s-\abs((real)r-((real)a-t)); @/
  /@ assert error_product_nonnegative:
       0 <= \abs((real)r-((real)a-t))*((real)s-\abs((real)r-((real)a-t))); @/
}
*/

/*@ ghost
/@ requires \is_finite(r0) && \is_finite(r1) && \is_finite(r2) && \is_finite(r3) && \is_finite(r4) && \is_finite(r5) && \is_finite(r6) && \is_finite(r7) && \is_finite(r8) && \is_finite(a0) && \is_finite(a1) && \is_finite(a2) && \is_finite(a3) && \is_finite(a4) && \is_finite(a5) && \is_finite(a6) && \is_finite(a7) && \is_finite(a8) && \is_finite(t0) && \is_finite(t1) && \is_finite(t2) && \is_finite(t3) && \is_finite(t4) && \is_finite(t5) && \is_finite(t6) && \is_finite(t7) && \is_finite(t8) && \is_finite(n) && \is_finite(s);
   requires -1e10 <= r0 <= 1e10 && -1e10 <= r1 <= 1e10 && -1e10 <= r2 <= 1e10 && -1e10 <= r3 <= 1e10 && -1e10 <= r4 <= 1e10 && -1e10 <= r5 <= 1e10 && -1e10 <= r6 <= 1e10 && -1e10 <= r7 <= 1e10 && -1e10 <= r8 <= 1e10 && -1e10 <= a0 <= 1e10 && -1e10 <= a1 <= 1e10 && -1e10 <= a2 <= 1e10 && -1e10 <= a3 <= 1e10 && -1e10 <= a4 <= 1e10 && -1e10 <= a5 <= 1e10 && -1e10 <= a6 <= 1e10 && -1e10 <= a7 <= 1e10 && -1e10 <= a8 <= 1e10 && -1e10 <= t0 <= 1e10 && -1e10 <= t1 <= 1e10 && -1e10 <= t2 <= 1e10 && -1e10 <= t3 <= 1e10 && -1e10 <= t4 <= 1e10 && -1e10 <= t5 <= 1e10 && -1e10 <= t6 <= 1e10 && -1e10 <= t7 <= 1e10 && -1e10 <= t8 <= 1e10;
   requires 0 <= n <= 1e10 && 0 <= s <= 1;
   requires (real)r0*r0+(real)r1*r1+(real)r2*r2+(real)r3*r3+(real)r4*r4+(real)r5*r5+(real)r6*r6+(real)r7*r7+(real)r8*r8 <= (real)n*n;
   requires (\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))) <= s;
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_residual_join: ((real)a0-t0)*((real)a0-t0)+((real)a1-t1)*((real)a1-t1)+((real)a2-t2)*((real)a2-t2)+((real)a3-t3)*((real)a3-t3)+((real)a4-t4)*((real)a4-t4)+((real)a5-t5)*((real)a5-t5)+((real)a6-t6)*((real)a6-t6)+((real)a7-t7)*((real)a7-t7)+((real)a8-t8)*((real)a8-t8) <= ((real)n+s)*((real)n+s);
@/
static void acceptance_rotation_join(double r0, double r1, double r2, double r3, double r4, double r5, double r6, double r7, double r8, double a0, double a1, double a2, double a3, double a4, double a5, double a6, double a7, double a8, double t0, double t1, double t2, double t3, double t4, double t5, double t6, double t7, double t8, double n, double s) {
  /@ assert rotation_error_nonnegative_0: 0 <= \abs((real)r0-((real)a0-t0)); @/
  /@ assert rotation_error_nonnegative_1: 0 <= \abs((real)r1-((real)a1-t1)); @/
  /@ assert rotation_error_nonnegative_2: 0 <= \abs((real)r2-((real)a2-t2)); @/
  /@ assert rotation_error_nonnegative_3: 0 <= \abs((real)r3-((real)a3-t3)); @/
  /@ assert rotation_error_nonnegative_4: 0 <= \abs((real)r4-((real)a4-t4)); @/
  /@ assert rotation_error_nonnegative_5: 0 <= \abs((real)r5-((real)a5-t5)); @/
  /@ assert rotation_error_nonnegative_6: 0 <= \abs((real)r6-((real)a6-t6)); @/
  /@ assert rotation_error_nonnegative_7: 0 <= \abs((real)r7-((real)a7-t7)); @/
  /@ assert rotation_error_nonnegative_8: 0 <= \abs((real)r8-((real)a8-t8)); @/
  /@ assert rotation_error_bound_0: \abs((real)r0-((real)a0-t0)) <= s; @/
  /@ assert rotation_error_bound_1: \abs((real)r1-((real)a1-t1)) <= s; @/
  /@ assert rotation_error_bound_2: \abs((real)r2-((real)a2-t2)) <= s; @/
  /@ assert rotation_error_bound_3: \abs((real)r3-((real)a3-t3)) <= s; @/
  /@ assert rotation_error_bound_4: \abs((real)r4-((real)a4-t4)) <= s; @/
  /@ assert rotation_error_bound_5: \abs((real)r5-((real)a5-t5)) <= s; @/
  /@ assert rotation_error_bound_6: \abs((real)r6-((real)a6-t6)) <= s; @/
  /@ assert rotation_error_bound_7: \abs((real)r7-((real)a7-t7)) <= s; @/
  /@ assert rotation_error_bound_8: \abs((real)r8-((real)a8-t8)) <= s; @/
  /@ assert rotation_norm_square_0: (real)r0*r0 <= (real)n*n; @/
  acceptance_norm_component(r0,n);
  acceptance_residual_product(r0,a0,t0,n);
  /@ assert rotation_error_square_identity_0: (((real)a0-t0)-r0)*(((real)a0-t0)-r0) == \abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0)); @/
  acceptance_error_square(r0,a0,t0,s);
  /@ assert rotation_error_square_bound_0: \abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0)) <= (real)s*\abs((real)r0-((real)a0-t0)); @/
  /@ assert rotation_difference_square_identity_0: ((real)a0-t0)*((real)a0-t0) == (real)r0*r0+2*(real)r0*(((real)a0-t0)-r0)+(((real)a0-t0)-r0)*(((real)a0-t0)-r0); @/
  /@ assert rotation_difference_square_bound_0: ((real)a0-t0)*((real)a0-t0) <= (real)r0*r0+2*(real)n*\abs((real)r0-((real)a0-t0))+\abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0)); @/
  /@ assert rotation_norm_square_1: (real)r1*r1 <= (real)n*n; @/
  acceptance_norm_component(r1,n);
  acceptance_residual_product(r1,a1,t1,n);
  /@ assert rotation_error_square_identity_1: (((real)a1-t1)-r1)*(((real)a1-t1)-r1) == \abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1)); @/
  acceptance_error_square(r1,a1,t1,s);
  /@ assert rotation_error_square_bound_1: \abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1)) <= (real)s*\abs((real)r1-((real)a1-t1)); @/
  /@ assert rotation_difference_square_identity_1: ((real)a1-t1)*((real)a1-t1) == (real)r1*r1+2*(real)r1*(((real)a1-t1)-r1)+(((real)a1-t1)-r1)*(((real)a1-t1)-r1); @/
  /@ assert rotation_difference_square_bound_1: ((real)a1-t1)*((real)a1-t1) <= (real)r1*r1+2*(real)n*\abs((real)r1-((real)a1-t1))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1)); @/
  /@ assert rotation_norm_square_2: (real)r2*r2 <= (real)n*n; @/
  acceptance_norm_component(r2,n);
  acceptance_residual_product(r2,a2,t2,n);
  /@ assert rotation_error_square_identity_2: (((real)a2-t2)-r2)*(((real)a2-t2)-r2) == \abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)); @/
  acceptance_error_square(r2,a2,t2,s);
  /@ assert rotation_error_square_bound_2: \abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)) <= (real)s*\abs((real)r2-((real)a2-t2)); @/
  /@ assert rotation_difference_square_identity_2: ((real)a2-t2)*((real)a2-t2) == (real)r2*r2+2*(real)r2*(((real)a2-t2)-r2)+(((real)a2-t2)-r2)*(((real)a2-t2)-r2); @/
  /@ assert rotation_difference_square_bound_2: ((real)a2-t2)*((real)a2-t2) <= (real)r2*r2+2*(real)n*\abs((real)r2-((real)a2-t2))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2)); @/
  /@ assert rotation_norm_square_3: (real)r3*r3 <= (real)n*n; @/
  acceptance_norm_component(r3,n);
  acceptance_residual_product(r3,a3,t3,n);
  /@ assert rotation_error_square_identity_3: (((real)a3-t3)-r3)*(((real)a3-t3)-r3) == \abs((real)r3-((real)a3-t3))*\abs((real)r3-((real)a3-t3)); @/
  acceptance_error_square(r3,a3,t3,s);
  /@ assert rotation_error_square_bound_3: \abs((real)r3-((real)a3-t3))*\abs((real)r3-((real)a3-t3)) <= (real)s*\abs((real)r3-((real)a3-t3)); @/
  /@ assert rotation_difference_square_identity_3: ((real)a3-t3)*((real)a3-t3) == (real)r3*r3+2*(real)r3*(((real)a3-t3)-r3)+(((real)a3-t3)-r3)*(((real)a3-t3)-r3); @/
  /@ assert rotation_difference_square_bound_3: ((real)a3-t3)*((real)a3-t3) <= (real)r3*r3+2*(real)n*\abs((real)r3-((real)a3-t3))+\abs((real)r3-((real)a3-t3))*\abs((real)r3-((real)a3-t3)); @/
  /@ assert rotation_norm_square_4: (real)r4*r4 <= (real)n*n; @/
  acceptance_norm_component(r4,n);
  acceptance_residual_product(r4,a4,t4,n);
  /@ assert rotation_error_square_identity_4: (((real)a4-t4)-r4)*(((real)a4-t4)-r4) == \abs((real)r4-((real)a4-t4))*\abs((real)r4-((real)a4-t4)); @/
  acceptance_error_square(r4,a4,t4,s);
  /@ assert rotation_error_square_bound_4: \abs((real)r4-((real)a4-t4))*\abs((real)r4-((real)a4-t4)) <= (real)s*\abs((real)r4-((real)a4-t4)); @/
  /@ assert rotation_difference_square_identity_4: ((real)a4-t4)*((real)a4-t4) == (real)r4*r4+2*(real)r4*(((real)a4-t4)-r4)+(((real)a4-t4)-r4)*(((real)a4-t4)-r4); @/
  /@ assert rotation_difference_square_bound_4: ((real)a4-t4)*((real)a4-t4) <= (real)r4*r4+2*(real)n*\abs((real)r4-((real)a4-t4))+\abs((real)r4-((real)a4-t4))*\abs((real)r4-((real)a4-t4)); @/
  /@ assert rotation_norm_square_5: (real)r5*r5 <= (real)n*n; @/
  acceptance_norm_component(r5,n);
  acceptance_residual_product(r5,a5,t5,n);
  /@ assert rotation_error_square_identity_5: (((real)a5-t5)-r5)*(((real)a5-t5)-r5) == \abs((real)r5-((real)a5-t5))*\abs((real)r5-((real)a5-t5)); @/
  acceptance_error_square(r5,a5,t5,s);
  /@ assert rotation_error_square_bound_5: \abs((real)r5-((real)a5-t5))*\abs((real)r5-((real)a5-t5)) <= (real)s*\abs((real)r5-((real)a5-t5)); @/
  /@ assert rotation_difference_square_identity_5: ((real)a5-t5)*((real)a5-t5) == (real)r5*r5+2*(real)r5*(((real)a5-t5)-r5)+(((real)a5-t5)-r5)*(((real)a5-t5)-r5); @/
  /@ assert rotation_difference_square_bound_5: ((real)a5-t5)*((real)a5-t5) <= (real)r5*r5+2*(real)n*\abs((real)r5-((real)a5-t5))+\abs((real)r5-((real)a5-t5))*\abs((real)r5-((real)a5-t5)); @/
  /@ assert rotation_norm_square_6: (real)r6*r6 <= (real)n*n; @/
  acceptance_norm_component(r6,n);
  acceptance_residual_product(r6,a6,t6,n);
  /@ assert rotation_error_square_identity_6: (((real)a6-t6)-r6)*(((real)a6-t6)-r6) == \abs((real)r6-((real)a6-t6))*\abs((real)r6-((real)a6-t6)); @/
  acceptance_error_square(r6,a6,t6,s);
  /@ assert rotation_error_square_bound_6: \abs((real)r6-((real)a6-t6))*\abs((real)r6-((real)a6-t6)) <= (real)s*\abs((real)r6-((real)a6-t6)); @/
  /@ assert rotation_difference_square_identity_6: ((real)a6-t6)*((real)a6-t6) == (real)r6*r6+2*(real)r6*(((real)a6-t6)-r6)+(((real)a6-t6)-r6)*(((real)a6-t6)-r6); @/
  /@ assert rotation_difference_square_bound_6: ((real)a6-t6)*((real)a6-t6) <= (real)r6*r6+2*(real)n*\abs((real)r6-((real)a6-t6))+\abs((real)r6-((real)a6-t6))*\abs((real)r6-((real)a6-t6)); @/
  /@ assert rotation_norm_square_7: (real)r7*r7 <= (real)n*n; @/
  acceptance_norm_component(r7,n);
  acceptance_residual_product(r7,a7,t7,n);
  /@ assert rotation_error_square_identity_7: (((real)a7-t7)-r7)*(((real)a7-t7)-r7) == \abs((real)r7-((real)a7-t7))*\abs((real)r7-((real)a7-t7)); @/
  acceptance_error_square(r7,a7,t7,s);
  /@ assert rotation_error_square_bound_7: \abs((real)r7-((real)a7-t7))*\abs((real)r7-((real)a7-t7)) <= (real)s*\abs((real)r7-((real)a7-t7)); @/
  /@ assert rotation_difference_square_identity_7: ((real)a7-t7)*((real)a7-t7) == (real)r7*r7+2*(real)r7*(((real)a7-t7)-r7)+(((real)a7-t7)-r7)*(((real)a7-t7)-r7); @/
  /@ assert rotation_difference_square_bound_7: ((real)a7-t7)*((real)a7-t7) <= (real)r7*r7+2*(real)n*\abs((real)r7-((real)a7-t7))+\abs((real)r7-((real)a7-t7))*\abs((real)r7-((real)a7-t7)); @/
  /@ assert rotation_norm_square_8: (real)r8*r8 <= (real)n*n; @/
  acceptance_norm_component(r8,n);
  acceptance_residual_product(r8,a8,t8,n);
  /@ assert rotation_error_square_identity_8: (((real)a8-t8)-r8)*(((real)a8-t8)-r8) == \abs((real)r8-((real)a8-t8))*\abs((real)r8-((real)a8-t8)); @/
  acceptance_error_square(r8,a8,t8,s);
  /@ assert rotation_error_square_bound_8: \abs((real)r8-((real)a8-t8))*\abs((real)r8-((real)a8-t8)) <= (real)s*\abs((real)r8-((real)a8-t8)); @/
  /@ assert rotation_difference_square_identity_8: ((real)a8-t8)*((real)a8-t8) == (real)r8*r8+2*(real)r8*(((real)a8-t8)-r8)+(((real)a8-t8)-r8)*(((real)a8-t8)-r8); @/
  /@ assert rotation_difference_square_bound_8: ((real)a8-t8)*((real)a8-t8) <= (real)r8*r8+2*(real)n*\abs((real)r8-((real)a8-t8))+\abs((real)r8-((real)a8-t8))*\abs((real)r8-((real)a8-t8)); @/
  /@ assert rotation_error_sum_nonnegative: 0 <= (\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))); @/
  /@ assert rotation_error_square_sum: \abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))*\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))*\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))*\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))*\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))*\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))*\abs((real)r8-((real)a8-t8)) <= (real)s*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))); @/
  /@ assert rotation_error_square_total: (real)s*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))) <= (real)s*s; @/
  /@ assert rotation_error_transport_total: (real)n*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))) <= (real)n*s; @/
  /@ assert rotation_difference_square_sum: ((real)a0-t0)*((real)a0-t0)+((real)a1-t1)*((real)a1-t1)+((real)a2-t2)*((real)a2-t2)+((real)a3-t3)*((real)a3-t3)+((real)a4-t4)*((real)a4-t4)+((real)a5-t5)*((real)a5-t5)+((real)a6-t6)*((real)a6-t6)+((real)a7-t7)*((real)a7-t7)+((real)a8-t8)*((real)a8-t8) <= (real)r0*r0+(real)r1*r1+(real)r2*r2+(real)r3*r3+(real)r4*r4+(real)r5*r5+(real)r6*r6+(real)r7*r7+(real)r8*r8+2*(real)n*(\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8)))+\abs((real)r0-((real)a0-t0))*\abs((real)r0-((real)a0-t0))+\abs((real)r1-((real)a1-t1))*\abs((real)r1-((real)a1-t1))+\abs((real)r2-((real)a2-t2))*\abs((real)r2-((real)a2-t2))+\abs((real)r3-((real)a3-t3))*\abs((real)r3-((real)a3-t3))+\abs((real)r4-((real)a4-t4))*\abs((real)r4-((real)a4-t4))+\abs((real)r5-((real)a5-t5))*\abs((real)r5-((real)a5-t5))+\abs((real)r6-((real)a6-t6))*\abs((real)r6-((real)a6-t6))+\abs((real)r7-((real)a7-t7))*\abs((real)r7-((real)a7-t7))+\abs((real)r8-((real)a8-t8))*\abs((real)r8-((real)a8-t8)); @/
  /@ assert rotation_difference_square_total: ((real)a0-t0)*((real)a0-t0)+((real)a1-t1)*((real)a1-t1)+((real)a2-t2)*((real)a2-t2)+((real)a3-t3)*((real)a3-t3)+((real)a4-t4)*((real)a4-t4)+((real)a5-t5)*((real)a5-t5)+((real)a6-t6)*((real)a6-t6)+((real)a7-t7)*((real)a7-t7)+((real)a8-t8)*((real)a8-t8) <= (real)n*n+2*(real)n*s+(real)s*s; @/
}
*/

/*@ ghost
/@ requires \is_finite(a) && \is_finite(b) && \is_finite(r);
   requires -2 <= a <= 2 && -2 <= b <= 2;
   requires r == \sub_double(a,b);
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_subtraction_represented:
     (real)r == (real)\round_double(\NearestEven,(real)a-b);
   ensures rotation_subtraction_roundoff:
     \abs((real)r-((real)a-b)) <=
       8.8817841970012523233890533447265625e-16*(\abs((real)a)+\abs((real)b))+1e-301;
@/
static void acceptance_rotation_subtraction(double a, double b, double r) {
  acceptance_subtraction_error(a,b,r);
}
*/

/*@ ghost
/@ requires \is_finite(n) && \is_finite(s) && \is_finite(e1) && \is_finite(e2) && \is_finite(b);
   requires 0 <= n <= 1e10 && 0 <= s <= 1e10 && 0 <= e1 <= 1e10 && 0 <= e2 <= 1e10 && 0 <= b <= 1e10;
   requires (real)n+s+e1+e2 <= b;
   terminates \true; exits \false; assigns \nothing;
   ensures two_margin_nonnegative: 0 <= (real)b-e1-e2;
   ensures two_margin_square: ((real)n+s)*((real)n+s) <= ((real)b-e1-e2)*((real)b-e1-e2);
@/
static void acceptance_two_margins(double n, double s, double e1, double e2, double b) {
  /@ assert two_margin_order: 0 <= (real)n+s <= (real)b-e1-e2; @/
  /@ assert two_margin_factor_nonnegative:
        0 <= (((real)b-e1-e2)-((real)n+s))*(((real)b-e1-e2)+((real)n+s)); @/
  /@ assert two_margin_difference_identity:
        ((real)b-e1-e2)*((real)b-e1-e2)-((real)n+s)*((real)n+s) ==
        (((real)b-e1-e2)-((real)n+s))*(((real)b-e1-e2)+((real)n+s)); @/
}
*/

/*@ ghost
/@ requires \is_finite(a) && \is_finite(b);
   requires -2 <= a <= 2 && -2 <= b <= 2;
   terminates \true; exits \false; assigns \nothing;
   ensures \is_finite(\result) && -4 <= \result <= 4;
   ensures difference_ieee: \result == \sub_double(a,b);
   ensures difference_operation_finite: \is_finite(\sub_double(a,b));
   ensures difference_represented: (real)\result == (real)\round_double(\NearestEven,(real)a-b);
   ensures difference_roundoff: \abs((real)\result-((real)a-b)) <=
     8.8817841970012523233890533447265625e-16*(\abs((real)a)+\abs((real)b))+1e-301;
@/
static double acceptance_rotation_difference(double a, double b) {
    double result = 0.0;
    result = a - b;
    acceptance_rotation_subtraction(a,b,result);
    return result;
}
*/

/*@ ghost
/@ requires \valid_read(actual) && \valid_read(target);
   requires \initialized(actual->r+(0..8)) && \initialized(target->r+(0..8));
   requires \forall integer k; 0 <= k < 9 ==>
     \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2 &&
     \is_finite(target->r[k]) && -2 <= target->r[k] <= 2;
   requires \is_finite(row0) && \is_finite(row1) && \is_finite(row2);
   requires 0 <= row0 <= 13 && 0 <= row1 <= 13 && 0 <= row2 <= 13;
   requires \is_finite(rotation_norm) && 0 <= rotation_norm <= 40;
   requires \is_finite(subtraction) && 0 <= subtraction <= 1;
   requires \is_finite(chain_rotation) && 0 <= chain_rotation <= 1;
   requires \is_finite(target_rotation_error) && 0 <= target_rotation_error <= 1;
   requires \is_finite(chord) && 0 <= chord <= 41;
   requires acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,0) <= (real)row0*row0;
   requires acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,1) <= (real)row1*row1;
   requires acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,2) <= (real)row2*row2;
   requires (real)row0*row0+(real)row1*row1+(real)row2*row2 <= (real)rotation_norm*rotation_norm;
   requires acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,9) <= subtraction;
   requires (real)rotation_norm+subtraction+chain_rotation+target_rotation_error <= chord;
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_residual_budget_margin:
     acceptance_rotation_square((nc_pose*)actual,(nc_pose*)target) <=
       ((real)chord-chain_rotation-target_rotation_error)*((real)chord-chain_rotation-target_rotation_error);
@/
static void acceptance_rotation_certificate(const nc_pose *actual, const nc_pose *target,
    double row0, double row1, double row2, double rotation_norm, double subtraction,
    double chain_rotation, double target_rotation_error, double chord) {
    double rotation_r0 = 0.0;
    rotation_r0 = acceptance_rotation_difference(actual->r[0],target->r[0]);

    /@ assert rotation_representation_0: (real)rotation_r0 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,0); @/
    double rotation_r1 = 0.0;
    rotation_r1 = acceptance_rotation_difference(actual->r[1],target->r[1]);

    /@ assert rotation_representation_1: (real)rotation_r1 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,1); @/
    double rotation_r2 = 0.0;
    rotation_r2 = acceptance_rotation_difference(actual->r[2],target->r[2]);

    /@ assert rotation_representation_2: (real)rotation_r2 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,2); @/
    double rotation_r3 = 0.0;
    rotation_r3 = acceptance_rotation_difference(actual->r[3],target->r[3]);

    /@ assert rotation_representation_3: (real)rotation_r3 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,3); @/
    double rotation_r4 = 0.0;
    rotation_r4 = acceptance_rotation_difference(actual->r[4],target->r[4]);

    /@ assert rotation_representation_4: (real)rotation_r4 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,4); @/
    double rotation_r5 = 0.0;
    rotation_r5 = acceptance_rotation_difference(actual->r[5],target->r[5]);

    /@ assert rotation_representation_5: (real)rotation_r5 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,5); @/
    double rotation_r6 = 0.0;
    rotation_r6 = acceptance_rotation_difference(actual->r[6],target->r[6]);

    /@ assert rotation_representation_6: (real)rotation_r6 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,6); @/
    double rotation_r7 = 0.0;
    rotation_r7 = acceptance_rotation_difference(actual->r[7],target->r[7]);

    /@ assert rotation_representation_7: (real)rotation_r7 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,7); @/
    double rotation_r8 = 0.0;
    rotation_r8 = acceptance_rotation_difference(actual->r[8],target->r[8]);

    /@ assert rotation_representation_8: (real)rotation_r8 == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,8); @/
    /@ assert rotation_rows_combined: acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,0)+acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,1)+acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,2) <= (real)row0*row0+(real)row1*row1+(real)row2*row2; @/
    /@ assert rotation_rounded_vector_rows: (real)rotation_r0*rotation_r0+(real)rotation_r1*rotation_r1+(real)rotation_r2*rotation_r2+(real)rotation_r3*rotation_r3+(real)rotation_r4*rotation_r4+(real)rotation_r5*rotation_r5+(real)rotation_r6*rotation_r6+(real)rotation_r7*rotation_r7+(real)rotation_r8*rotation_r8 == acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,0)+acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,1)+acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,2); @/
    /@ assert rotation_rounded_vector_norm: (real)rotation_r0*rotation_r0+(real)rotation_r1*rotation_r1+(real)rotation_r2*rotation_r2+(real)rotation_r3*rotation_r3+(real)rotation_r4*rotation_r4+(real)rotation_r5*rotation_r5+(real)rotation_r6*rotation_r6+(real)rotation_r7*rotation_r7+(real)rotation_r8*rotation_r8 <= (real)rotation_norm*rotation_norm; @/
    /@ assert rotation_subtraction_vector: \abs((real)rotation_r0-((real)actual->r[0]-target->r[0]))+\abs((real)rotation_r1-((real)actual->r[1]-target->r[1]))+\abs((real)rotation_r2-((real)actual->r[2]-target->r[2]))+\abs((real)rotation_r3-((real)actual->r[3]-target->r[3]))+\abs((real)rotation_r4-((real)actual->r[4]-target->r[4]))+\abs((real)rotation_r5-((real)actual->r[5]-target->r[5]))+\abs((real)rotation_r6-((real)actual->r[6]-target->r[6]))+\abs((real)rotation_r7-((real)actual->r[7]-target->r[7]))+\abs((real)rotation_r8-((real)actual->r[8]-target->r[8])) <= subtraction; @/
    acceptance_rotation_join(rotation_r0,rotation_r1,rotation_r2,rotation_r3,rotation_r4,rotation_r5,rotation_r6,rotation_r7,rotation_r8,actual->r[0],actual->r[1],actual->r[2],actual->r[3],actual->r[4],actual->r[5],actual->r[6],actual->r[7],actual->r[8],target->r[0],target->r[1],target->r[2],target->r[3],target->r[4],target->r[5],target->r[6],target->r[7],target->r[8],rotation_norm,subtraction);
    /@ assert rotation_residual_joined:
          acceptance_rotation_square((nc_pose*)actual,(nc_pose*)target) <=
          ((real)rotation_norm+subtraction)*((real)rotation_norm+subtraction); @/
    acceptance_two_margins(rotation_norm,subtraction,chain_rotation,target_rotation_error,chord);
    /@ assert rotation_residual_budget_margin:
          acceptance_rotation_square((nc_pose*)actual,(nc_pose*)target) <=
          ((real)chord-chain_rotation-target_rotation_error)*((real)chord-chain_rotation-target_rotation_error); @/
}
*/

/* Accumulate the error allowance for one represented subtraction. Keep the
 * scalar calculation separate from array-frame reasoning in the caller. */
/*@ requires \is_finite(previous) && 0 <= previous <= 1;
    requires \is_finite(a) && -1e9 <= a <= 1e9;
    requires \is_finite(b) && -1e6 <= b <= 1e6;
    assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 1.000001;
    ensures subtraction_step_lower: \result >= (real)previous +
      8.8817841970012523233890533447265625e-16*(\abs((real)a)+\abs((real)b))+1e-301;
    ensures subtraction_step_upper: \result <= (real)previous+1e-6;
    ensures subtraction_rotation_step: previous <= 1e-10 && -2 <= a <= 2 && -2 <= b <= 2 ==>
      \result <= (real)previous+1e-13;
*/
static inline double acceptance_subtraction_step(double previous, double a, double b) {
    return nc_upper_add(previous, nc_upper_mul(8.8817841970012523233890533447265625e-16,
                                               nc_upper_add(fabs(a), fabs(b))));
}

/* The accumulator bounds are scalar implications. Keep their proof free of
 * the caller's unrelated pose-memory and rounded-prefix hypotheses. */
/*@ ghost
/@ requires count <= 8;
   requires \is_finite(previous) && 0 <= previous <= 1e-12*count;
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_accumulator_call_bound: previous <= 1e-10;
@/
static void acceptance_rotation_accumulator_range(double previous, uint32_t count) {
}
/@ requires count <= 8;
   requires \is_finite(previous) && 0 <= previous <= 1e-12*count;
   requires \is_finite(next) && 0 <= next;
   requires next <= (real)previous+1e-13;
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_accumulator_next_bound: next <= 1e-12*(count+1);
@/
static void acceptance_rotation_accumulator_advance(double previous, double next, uint32_t count) {
}
*/

/*@ ghost
/@ requires \is_finite(a) && \is_finite(b) && \is_finite(c) && \is_finite(norm);
   requires 0 <= a <= 13 && 0 <= b <= 13 && 0 <= c <= 13;
   requires 0 <= norm;
   requires norm <= (\abs((real)a)+\abs((real)b)+\abs((real)c))*(1+1e-12)+2e-150;
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_norm_range: norm <= 40;
@/
static void acceptance_rotation_norm_range(double a, double b, double c, double norm) {
}
/@ requires \is_finite(chain) && \is_finite(target) && \is_finite(sum);
   requires 0 <= chain <= 1e-3 && 0 <= target <= 4.1e-6;
   requires 0 <= sum;
   requires sum <= ((real)chain+target)*(1+1e-14)+1e-299;
   terminates \true; exits \false; assigns \nothing;
   ensures rotation_allowance_range: sum <= 0.01;
@/
static void acceptance_rotation_allowance_range(double chain, double target, double sum) {
}
*/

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
    requires \valid(budget) && \separated(budget,model) && \separated(budget,q+(0..15));
    requires \separated(budget,&__fc_errno);
    requires \separated(model+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    terminates \true; exits \false;
    assigns *budget;
    ensures budget_initialized:
        \initialized(&budget->rotation) && \initialized(&budget->position) && \initialized(&budget->travel);
    ensures budget_rotation_range: \is_finite(budget->rotation) && 0 <= budget->rotation <= 0.00034;
    ensures budget_position_range: \is_finite(budget->position) && 0 <= budget->position <= 1.1e6;
    ensures budget_complete_trace:
        budget_trace_complete{Pre}((nc_model*)model,(double*)q,model->count,(nc_pose*)&model->tip,
                                  (real)budget->rotation,(real)budget->position);
*/
static void acceptance_budget(const nc_model *model, const double q[NC_IK_MAX_DOF],
                              pose_budget *budget) {
    pose_budget chain = {0, 0, 0};
    uint32_t i;
    /*@ loop invariant budget_chain_trace:
          budget_trace_chain{Pre}((nc_model*)model,(double*)q,i,chain);
        loop invariant 0 <= i <= model->count;
        loop invariant \initialized(&chain.rotation) && \initialized(&chain.position) && \initialized(&chain.travel);
        loop invariant \is_finite(chain.rotation) && 0 <= chain.rotation <= 0.0000202*i;
        loop invariant \is_finite(chain.position) && 0 <= chain.position <= 6202*i;
        loop invariant \is_finite(chain.travel) && 0 <= chain.travel <= 6200002*i;
        loop assigns i,chain; loop variant model->count-i; */
    for (i = 0; i < model->count; i++) {
        /*@ assert acceptance_pose_domain(&model->joints[i].origin); */
        extend_budget(&chain, rotation_uncertainty(&model->joints[i].origin), 0.0,
                      translation_bound(&model->joints[i].origin));
        /*@ assert acceptance_origin_trace:
              budget_trace_origin{Pre}((nc_pose*)&model->joints[i].origin,
                                       \at(chain,LoopCurrent),chain); */
        /*@ ghost AcceptanceAfterOrigin: ; */
        if (model->joints[i].kind == NC_PRISMATIC) {
            /* Normalized axis component error <= 4e-15, plus rounded q*axis.
             * The named product is the witness of the motion trace below. */
            const double moved = nc_upper_mul(1.42108547152020037174224853515625e-14, fabs(q[i]));
            /*@ assert acceptance_motion_witness:
                  (1/70368744177664.0)*\abs((real)q[i])+1e-301 <= moved; */
            extend_budget(&chain, 0.0, moved, fabs(q[i]));
            /*@ assert acceptance_motion_step:
                  budget_trace_step(\at(chain,AcceptanceAfterOrigin),0,moved,\abs((real)q[i]),chain); */
            /*@ assert acceptance_motion_prismatic:
                  budget_trace_motion(model->joints[i].kind,(real)q[i],
                                      \at(chain,AcceptanceAfterOrigin),chain); */
        } else {
            /* Rodrigues, normalized axis, libm and IEEE operation errors. */
            extend_budget(&chain, 9.094947017729282379150390625e-13, 0.0, 0.0);
            /*@ assert acceptance_motion_revolute:
                  budget_trace_motion(model->joints[i].kind,(real)q[i],
                                      \at(chain,AcceptanceAfterOrigin),chain); */
        }
        /*@ assert acceptance_motion_trace:
              budget_trace_motion(model->joints[i].kind,(real)q[i],
                                  \at(chain,AcceptanceAfterOrigin),chain); */
        /*@ assert acceptance_chain_extended:
              budget_trace_chain{Pre}((nc_model*)model,(double*)q,i+1,chain); */
    }
    /*@ ghost AcceptanceBeforeTip: ; */
    extend_budget(&chain, rotation_uncertainty(&model->tip), 0.0, translation_bound(&model->tip));
    /*@ assert acceptance_tip_trace:
          budget_trace_origin{Pre}((nc_pose*)&model->tip,\at(chain,AcceptanceBeforeTip),chain); */
    /*@ assert acceptance_complete_trace:
          budget_trace_complete{Pre}((nc_model*)model,(double*)q,model->count,(nc_pose*)&model->tip,
                                    (real)chain.rotation,(real)chain.position); */
    *budget = chain;
}

/* The position phase of nc_pose_error_bound, on its own so that its goals do
 * not carry the budget loop's context. */
/*@
    requires \valid_read(actual) && \initialized(actual->r+(0..8)) && \initialized(actual->p+(0..2));
    requires \valid_read(target) && \initialized(target->r+(0..8)) && \initialized(target->p+(0..2));
    requires acceptance_pose_domain(target);
    requires \separated(actual+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \valid(norm) && \valid(sub) && \separated(norm,sub);
    requires \separated(norm,actual) && \separated(norm,target);
    requires \separated(sub,actual) && \separated(sub,target);
    requires \separated(norm,&__fc_errno) && \separated(sub,&__fc_errno);
    terminates \true; exits \false;
    assigns *norm,*sub;
    ensures position_status: \result == 0 || \result == 1;
    ensures position_rejected: \result == 0 ==> !\old(acceptance_actual_domain((nc_pose*)actual));
    ensures position_checked: \result == 1 ==> acceptance_position_prefix((nc_pose*)actual,3);
    ensures position_norm_range: \result == 1 ==>
        \initialized(norm) && \is_finite(*norm) && 0 <= *norm <= 3.31e9;
    ensures position_subtraction_range: \result == 1 ==>
        \initialized(sub) && \is_finite(*sub) && 0 <= *sub <= 3e-5;
    ensures position_join: \result == 1 ==>
        acceptance_position_square(actual,target) <= ((real)*norm+*sub)*((real)*norm+*sub);
*/
static int acceptance_position(const nc_pose *actual, const nc_pose *target, double *norm,
                               double *sub) {
    double residual[3] = {0}, subtraction = 0.0, position_norm = 0.0;
    uint32_t i;
    /*@ assert position_local_separation:
          \separated(actual,&residual[0]+(0..2)) && \separated(target,&residual[0]+(0..2)); */
    /*@ loop invariant position_actual_numeric_frame: fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual);
        loop invariant position_target_numeric_frame: fk_pose_numeric_equal{Pre,Here}((nc_pose*)target);
        loop invariant position_input_initialization: \initialized(actual->p+(0..2)) && \initialized(actual->r+(0..8)) && \initialized(target->p+(0..2)) && \initialized(target->r+(0..8));
        loop invariant position_target_domain: acceptance_pose_domain((nc_pose*)target);
        loop invariant 0 <= i <= 3;
        loop invariant \initialized(&residual[0]) && \initialized(&residual[1]) && \initialized(&residual[2]);
        loop invariant position_checked_prefix: acceptance_position_prefix((nc_pose*)actual,i);
        loop invariant position_residual_prefix: \forall integer k; 0 <= k < i ==>
            \is_finite(residual[k]) && -1.1e9 <= residual[k] <= 1.1e9;
        loop invariant position_subtraction_bound: \is_finite(subtraction) && 0 <= subtraction <= 1e-5*i;
        loop invariant \separated(actual,&residual[0]+(0..2));
        loop invariant \separated(target,&residual[0]+(0..2));
        loop invariant position_subtraction_l1:
            acceptance_position_l1(&residual[0],actual,target,i) <= subtraction;

        loop assigns i,residual[0..2],subtraction; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        /*@ assert valid_actual_position_component:
              acceptance_actual_domain{Pre}((nc_pose*)actual) ==>
              \is_finite(actual->p[i]) && -1e9 <= actual->p[i] <= 1e9; */
        if (!isfinite(actual->p[i]) || fabs(actual->p[i]) > 1e9)
            return 0;
        /*@ assert actual_position_component: \is_finite(actual->p[i]) && -1e9 <= actual->p[i] <= 1e9; */
        /*@ assert target_position_component: \is_finite(target->p[i]) && -1e6 <= target->p[i] <= 1e6; */
        /*@ assert position_checked_before_store: acceptance_position_prefix((nc_pose*)actual,i+1); */
        /*@ ghost PositionStoreBefore: ; */
        residual[i] = actual->p[i] - target->p[i];
        /*@ assert position_current_input_frame:
              fk_pose_numeric_equal{LoopCurrent,Here}((nc_pose*)actual) &&
              fk_pose_numeric_equal{LoopCurrent,Here}((nc_pose*)target); */
        /*@ assert position_store_pose_frame:
              fk_pose_numeric_equal{PositionStoreBefore,Here}((nc_pose*)actual) &&
              fk_pose_numeric_equal{PositionStoreBefore,Here}((nc_pose*)target); */
        /*@ assert position_checked_after_store: acceptance_position_prefix((nc_pose*)actual,i+1); */
        /*@ assert position_operands_after_store:
              \is_finite(actual->p[i]) && -1e9 <= actual->p[i] <= 1e9 &&
              \is_finite(target->p[i]) && -1e6 <= target->p[i] <= 1e6; */
        /*@ assert position_prefix_frame:
              acceptance_position_l1{LoopCurrent}(&residual[0],actual,target,i) ==
              acceptance_position_l1(&residual[0],actual,target,i); */
        /*@ assert position_prefix_bound:
              acceptance_position_l1(&residual[0],actual,target,i) <= subtraction; */
        /*@ assert position_next_l1:
              acceptance_position_l1(&residual[0],actual,target,i+1) ==
              acceptance_position_l1(&residual[0],actual,target,i) +
              \abs((real)residual[i]-((real)actual->p[i]-target->p[i])); */
        /*@ ghost acceptance_subtraction_error(actual->p[i],target->p[i],residual[i]); */
        /*@ assert position_subtraction_rounding:
            \abs((real)residual[i]-((real)actual->p[i]-target->p[i])) <=
            8.8817841970012523233890533447265625e-16 *
              (\abs((real)actual->p[i])+\abs((real)target->p[i]))+1e-301; */

        subtraction = acceptance_subtraction_step(subtraction, actual->p[i], target->p[i]);
    }
    /*@ assert \forall integer k; 0 <= k < 3 ==>
        \is_finite(actual->p[k]) && -1e9 <= actual->p[k] <= 1e9; */
    /*@ assert -1.1e9 <= residual[0] <= 1.1e9 && -1.1e9 <= residual[1] <= 1.1e9 &&
        -1.1e9 <= residual[2] <= 1.1e9; */

    /*@ assert position_subtraction_complete:
        acceptance_position_l1(&residual[0],actual,target,3) <= subtraction; */
    position_norm = nc_upper_norm(residual);
    /*@ assert position_residual_norm:
        (real)residual[0]*residual[0]+(real)residual[1]*residual[1]+
        (real)residual[2]*residual[2] <= (real)position_norm*position_norm; */
    /*@ assert \is_finite(position_norm) && 0 <= position_norm <= 3.31e9; */
    /*@ assert position_subtraction_expanded:
          \abs((real)residual[0]-((real)actual->p[0]-target->p[0]))+
          \abs((real)residual[1]-((real)actual->p[1]-target->p[1]))+
          \abs((real)residual[2]-((real)actual->p[2]-target->p[2])) <= subtraction; */
    /*@ assert position_residual_initialized_for_join:
          \initialized(&residual[0]) && \initialized(&residual[1]) && \initialized(&residual[2]); */
    /*@ ghost acceptance_residual_join(residual[0],residual[1],residual[2],actual->p[0],actual->p[1],actual->p[2],target->p[0],target->p[1],target->p[2],position_norm,subtraction); */
    /*@ assert position_residual_join:
        acceptance_position_square(actual,target) <=
        ((real)position_norm+subtraction)*((real)position_norm+subtraction); */
    /*@ ghost PositionPublish: ; */
    *norm = position_norm;
    *sub = subtraction;
    /*@ assert position_publish_frame:
          fk_pose_numeric_equal{PositionPublish,Here}((nc_pose*)actual) &&
          fk_pose_numeric_equal{PositionPublish,Here}((nc_pose*)target); */
    /*@ assert position_publish_checked: acceptance_position_prefix((nc_pose*)actual,3); */
    /*@ assert position_publish_square:
          acceptance_position_square{PositionPublish}(actual,target) ==
          acceptance_position_square(actual,target); */
    return 1;
}

/* The rotation phase of nc_pose_error_bound, for the same reason. */
/*@
    requires \valid_read(actual) && \initialized(actual->r+(0..8)) && \initialized(actual->p+(0..2));
    requires \valid_read(target) && \initialized(target->r+(0..8)) && \initialized(target->p+(0..2));
    requires acceptance_pose_domain(target);
    requires \separated(actual+(..),&__fc_errno) && \separated(target+(..),&__fc_errno);
    requires \valid(rows+(0..2)) && \initialized(rows+(0..2)) && \valid(sub);
    requires \separated(rows+(0..2),sub);
    requires \separated(rows+(0..2),actual) && \separated(rows+(0..2),target);
    requires \separated(sub,actual) && \separated(sub,target);
    requires \separated(rows+(..),&__fc_errno) && \separated(sub,&__fc_errno);
    terminates \true; exits \false;
    assigns rows[0..2],*sub;
    ensures rotation_status: \result == 0 || \result == 1;
    ensures rotation_rejected: \result == 0 ==> !\old(acceptance_actual_domain((nc_pose*)actual));
    ensures rotation_checked: \result == 1 ==> acceptance_rotation_prefix((nc_pose*)actual,9);
    ensures rotation_rows_initialized:
        \initialized(&rows[0]) && \initialized(&rows[1]) && \initialized(&rows[2]);
    ensures rotation_rows_bound: \result == 1 ==>
        \forall integer k; 0 <= k < 3 ==> \is_finite(rows[k]) && 0 <= rows[k] <= 13;
    ensures rotation_rows_certified: \result == 1 ==> \forall integer row; 0 <= row < 3 ==>
        acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row];
    ensures rotation_subtraction_range: \result == 1 ==>
        \initialized(sub) && \is_finite(*sub) && 0 <= *sub <= 9e-12;
    ensures rotation_subtraction_l1: \result == 1 ==>
        acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,9) <= *sub;
*/
static int acceptance_rotation(const nc_pose *actual, const nc_pose *target, double rows[3],
                               double *sub) {
    double residual[3] = {0}, subtraction = 0.0;
    uint32_t i, j;
    /*@ assert rotation_local_separation:
          \separated(actual,&residual[0]+(0..2)) && \separated(target,&residual[0]+(0..2)); */
    /*@ loop invariant rotation_actual_numeric_frame: fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual);
        loop invariant rotation_target_numeric_frame: fk_pose_numeric_equal{Pre,Here}((nc_pose*)target);
        loop invariant rotation_input_initialization: \initialized(actual->p+(0..2)) && \initialized(actual->r+(0..8)) && \initialized(target->p+(0..2)) && \initialized(target->r+(0..8));
        loop invariant rotation_target_domain: acceptance_pose_domain((nc_pose*)target);
        loop invariant 0 <= i <= 3;
        loop invariant \initialized(&rows[0]) && \initialized(&rows[1]) && \initialized(&rows[2]) && \initialized(&residual[0]) && \initialized(&residual[1]) && \initialized(&residual[2]);
        loop invariant rotation_rows_certificate: \forall integer row; 0 <= row < i ==>
            acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row];
        loop invariant rotation_rows_bound: \forall integer k; 0 <= k < i ==> \is_finite(rows[k]) && 0 <= rows[k] <= 13;
        loop invariant rotation_checked_prefix: acceptance_rotation_prefix((nc_pose*)actual,3*i);
        loop invariant rotation_subtraction_l1: acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,3*i) <= subtraction;
        loop invariant rotation_subtraction_bound: \is_finite(subtraction) && 0 <= subtraction <= 3e-12*i;
        loop assigns i,j,residual[0..2],rows[0..2],subtraction; loop variant 3-i; */
    for (i = 0; i < 3; i++) {
        double row_norm = 0.0;
        /*@ loop invariant row_actual_numeric_frame: fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual);
            loop invariant row_target_numeric_frame: fk_pose_numeric_equal{Pre,Here}((nc_pose*)target);
            loop invariant row_input_initialization: \initialized(actual->p+(0..2)) && \initialized(actual->r+(0..8)) && \initialized(target->p+(0..2)) && \initialized(target->r+(0..8));
            loop invariant row_target_domain: acceptance_pose_domain((nc_pose*)target);
            loop invariant 0 <= j <= 3;
            loop invariant \initialized(&residual[0]) && \initialized(&residual[1]) && \initialized(&residual[2]);
            loop invariant \forall integer k; 0 <= k < j ==>
                \is_finite(residual[k]) && -4 <= residual[k] <= 4;
            loop invariant row_previous_rows_certificate: \forall integer row; 0 <= row < i ==>
                acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row];
            loop invariant row_rounded_values: \forall integer column; 0 <= column < j ==>
                (real)residual[column] == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,3*i+column);
            loop invariant row_checked_prefix: acceptance_rotation_prefix((nc_pose*)actual,3*i+j);
            loop invariant row_subtraction_l1: acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,3*i+j) <= subtraction;
            loop invariant row_subtraction_bound: \is_finite(subtraction) && 0 <= subtraction <= 1e-12*(3*i+j);
            loop assigns j,residual[0],residual[1],residual[2],subtraction; loop variant 3-j; */
        for (j = 0; j < 3; j++) {
            const uint32_t k = 3u * i + j;
            /*@ assert valid_actual_rotation_component:
                  acceptance_actual_domain{Pre}((nc_pose*)actual) ==>
                  \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2; */
            if (!isfinite(actual->r[k]) || fabs(actual->r[k]) > 2.0)
                return 0;
            /*@ assert \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2; */
            /*@ assert row_target_component: \is_finite(target->r[k]) && -2 <= target->r[k] <= 2; */
            /*@ assert row_checked_before_store: acceptance_rotation_prefix((nc_pose*)actual,k+1); */
            /*@ ghost RotationStoreBefore: ; */
            /*@ ghost double rotation_difference_witness = 0.0;
                rotation_difference_witness = acceptance_rotation_difference(actual->r[k],target->r[k]); */
            /*@ assert row_subtraction_finite_witness:
                  \is_finite(\sub_double(actual->r[k],target->r[k])); */
            residual[j] = actual->r[k] - target->r[k];
            /*@ assert row_current_input_frame:
                  fk_pose_numeric_equal{LoopCurrent,Here}((nc_pose*)actual) &&
                  fk_pose_numeric_equal{LoopCurrent,Here}((nc_pose*)target); */
            /*@ assert row_store_pose_frame:
                  fk_pose_numeric_equal{RotationStoreBefore,Here}((nc_pose*)actual) &&
                  fk_pose_numeric_equal{RotationStoreBefore,Here}((nc_pose*)target); */
            /*@ assert row_checked_after_store: acceptance_rotation_prefix((nc_pose*)actual,k+1); */
            /*@ assert row_operands_after_store:
                  \is_finite(actual->r[k]) && -2 <= actual->r[k] <= 2 &&
                  \is_finite(target->r[k]) && -2 <= target->r[k] <= 2; */
            /*@ assert row_accumulated_input_frame:
                  fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual) &&
                  fk_pose_numeric_equal{Pre,Here}((nc_pose*)target); */
            /*@ assert \is_finite(residual[j]) && -4 <= residual[j] <= 4; */
            /*@ ghost acceptance_rotation_subtraction(actual->r[k],target->r[k],residual[j]); */
            /*@ assert row_subtraction_represented:
                  (real)residual[j] == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,k); */
            /*@ assert row_subtraction_index_bound: 0 <= k < 9; */
            /*@ assert row_rounded_prefix_frame: \forall integer column; 0 <= column < j ==>
                  (real)residual[column] == \at((real)residual[column],LoopCurrent); */
            /*@ assert row_rounded_input_frame: \forall integer column; 0 <= column <= j ==>
                  acceptance_rotation_rounded{LoopCurrent}((nc_pose*)actual,(nc_pose*)target,3*i+column) ==
                  acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,3*i+column); */
            /*@ assert row_rounded_values_step: \forall integer column; 0 <= column <= j ==>
                  (real)residual[column] == acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,3*i+column); */
            /*@ assert row_subtraction_l1_prefix_frame:
                  acceptance_rotation_l1{LoopCurrent}((nc_pose*)actual,(nc_pose*)target,k) ==
                  acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,k); */
            /*@ assert row_subtraction_l1_before_step:
                  acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,k) <= subtraction; */
            /*@ assert row_subtraction_l1_successor_step:
                  acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,k+1) ==
                    acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,k) +
                    \abs(acceptance_rotation_rounded((nc_pose*)actual,(nc_pose*)target,k)-
                      ((real)actual->r[k]-target->r[k])); */
            /*@ assert row_subtraction_l1_next:
                  acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,k+1) <=
                    (real)subtraction + 8.8817841970012523233890533447265625e-16 *
                      (\abs((real)actual->r[k])+\abs((real)target->r[k]))+1e-301; */
            /*@ ghost acceptance_rotation_accumulator_range(subtraction,k); */
            /*@ assert row_subtraction_call_range:
                  \is_finite(subtraction) && 0 <= subtraction <= 1e-10 &&
                  -2 <= actual->r[k] <= 2 && -2 <= target->r[k] <= 2; */
            /*@ ghost double previous_subtraction = subtraction; */
            subtraction = acceptance_subtraction_step(subtraction, actual->r[k], target->r[k]);
            /*@ assert row_subtraction_increment:
                  subtraction <= (real)previous_subtraction+1e-13; */
            /*@ ghost acceptance_rotation_accumulator_advance(previous_subtraction,subtraction,k); */
            /*@ assert row_subtraction_next_bound:
                  \is_finite(subtraction) && 0 <= subtraction <= 1e-12*(k+1); */
        }
        /*@ assert row_residual_complete:
              \is_finite(residual[0]) && \is_finite(residual[1]) && \is_finite(residual[2]) &&
              -4 <= residual[0] <= 4 && -4 <= residual[1] <= 4 && -4 <= residual[2] <= 4; */
        /*@ assert row_rounded_norm_inputs:
              acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,i) ==
                (real)residual[0]*residual[0]+(real)residual[1]*residual[1]+(real)residual[2]*residual[2]; */
        row_norm = nc_upper_norm(residual);
        /*@ assert row_norm_certificate:
              acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,i) <= (real)row_norm*row_norm; */
        /*@ ghost RotationRowStoreBefore: ; */
        rows[i] = row_norm;
        /*@ assert rotation_row_store_pose_frame:
              fk_pose_numeric_equal{RotationRowStoreBefore,Here}((nc_pose*)actual) &&
              fk_pose_numeric_equal{RotationRowStoreBefore,Here}((nc_pose*)target); */
        /*@ assert rotation_prior_rows_frame: \forall integer row; 0 <= row < i ==>
              (real)rows[row] == \at((real)rows[row],RotationRowStoreBefore); */
        /*@ assert rotation_prior_rows_certificate: \forall integer row; 0 <= row < i ==>
              acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row]; */
        /*@ assert rotation_current_row_certificate:
              acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,i) <= (real)rows[i]*rows[i]; */
        /*@ assert rotation_rows_certificate_step: \forall integer row; 0 <= row <= i ==>
              acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row]; */
    }
    /*@ assert rotation_rows_complete: \forall integer row; 0 <= row < 3 ==>
          acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row]; */
    /*@ ghost RotationPublish: ; */
    *sub = subtraction;
    /*@ assert rotation_publish_frame:
          fk_pose_numeric_equal{RotationPublish,Here}((nc_pose*)actual) &&
          fk_pose_numeric_equal{RotationPublish,Here}((nc_pose*)target); */
    /*@ assert rotation_publish_rows_frame: \forall integer row; 0 <= row < 3 ==>
          (real)rows[row] == \at((real)rows[row],RotationPublish); */
    /*@ assert rotation_publish_square_frame: \forall integer row; 0 <= row < 3 ==>
          acceptance_rotation_row_square{RotationPublish}((nc_pose*)actual,(nc_pose*)target,row) ==
          acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row); */
    /*@ assert rotation_publish_rows_certified: \forall integer row; 0 <= row < 3 ==>
          acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row]; */
    /*@ assert rotation_publish_checked: acceptance_rotation_prefix((nc_pose*)actual,9); */
    /*@ assert rotation_publish_l1:
          acceptance_rotation_l1{RotationPublish}((nc_pose*)actual,(nc_pose*)target,9) ==
          acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,9); */
    return 1;
}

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
    ensures valid_actual_succeeds: \old(acceptance_actual_domain(actual)) ==> \result == 1;
    ensures \result == 1 ==> \initialized(position) && \initialized(angle);
    ensures \result == 1 ==> \is_finite(*position) && 0 <= *position <= 3.4e9;
    ensures position_residual_certificate: \result == 1 ==>
        acceptance_position_square(actual,target) <= (real)*position * *position;

    ensures \result == 1 ==> \is_finite(*angle) && 0 <= *angle <= 3.141593;

    ensures result_initialization_preserved: \forall nc_ik_result *r; \valid_read{Pre}(r) &&
        \separated(r,position) && \separated(r,angle) && control_out_init{Pre}(r) ==> control_out_init(r);
    ensures acceptance_trace_certificate: \result == 1 ==>
        \exists real cr,cp,tr,ch;
          acceptance_result_trace{Pre}((nc_model*)model,(double*)q,(nc_pose*)target,(nc_pose*)actual,
            cr,cp,tr,ch,(real)*position,(real)*angle);
    behavior rejected_actual:
        assumes !acceptance_actual_domain(actual);
        assigns \nothing;
        ensures \result == 0;
*/
int nc_pose_error_bound(const nc_model *model, const double q[NC_IK_MAX_DOF], const nc_pose *target,
                        const nc_pose *actual, double *position, double *angle) {
    pose_budget budget = {0, 0, 0};
    double rows[3] = {0}, subtraction = 0.0, chord = 0.0;
    double position_norm = 0.0, position_bound = 0.0, angle_bound = 0.0;
    double rotation_norm = 0.0, target_rotation_error = 0.0;
    /*@ assert actual_local_separation: \separated(actual,&budget,&rows[0]+(0..2),&subtraction,&position_norm); */
    /*@ assert target_local_separation: \separated(target,&budget,&rows[0]+(0..2),&subtraction,&position_norm); */
    acceptance_budget(model, q, &budget);
    /*@ assert budget_input_frame:
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual) &&
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)target); */
    /*@ assert acceptance_complete_trace:
          budget_trace_complete{Pre}((nc_model*)model,(double*)q,model->count,(nc_pose*)&model->tip,
                                    (real)budget.rotation,(real)budget.position); */
    if (!acceptance_position(actual, target, &position_norm, &subtraction))
        return 0;
    /*@ ghost PositionChecked: ; */
    /*@ assert position_results_ready:
          acceptance_position_prefix((nc_pose*)actual,3) &&
          \is_finite(position_norm) && 0 <= position_norm <= 3.31e9 &&
          \is_finite(subtraction) && 0 <= subtraction <= 3e-5; */
    /*@ assert position_input_frame:
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual) &&
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)target); */
    /*@ assert position_residual_join:
        acceptance_position_square(actual,target) <=
        ((real)position_norm+subtraction)*((real)position_norm+subtraction); */

    position_bound = nc_upper_add(position_norm, nc_upper_add(budget.position, subtraction));
    /*@ assert \is_finite(position_bound) && 0 <= position_bound <= 3.4e9; */
    /*@ assert position_budget_lower:
        (real)position_norm+subtraction+budget.position <= position_bound; */
    /*@ ghost acceptance_squared_margin(position_norm,subtraction,budget.position,position_bound); */
    /*@ assert position_budget_margin_nonnegative:
        0 <= (real)position_bound-budget.position; */
    /*@ assert position_budget_margin_square:
        acceptance_position_square(actual,target) <=
        ((real)position_bound-budget.position)*((real)position_bound-budget.position); */
    /*@ assert position_residual_covered:
        acceptance_position_square(actual,target) <= (real)position_bound*position_bound; */

    /*@ assert acceptance_position_margin_pre:
          0 <= (real)position_bound-budget.position &&
          acceptance_position_square{Pre}((nc_pose*)actual,(nc_pose*)target) <=
            ((real)position_bound-budget.position)*((real)position_bound-budget.position); */
    if (!acceptance_rotation(actual, target, rows, &subtraction))
        return 0;
    /*@ assert rotation_input_frame:
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)actual) &&
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)target); */
    /*@ assert rotation_results_ready:
          acceptance_rotation_prefix((nc_pose*)actual,9) &&
          \is_finite(subtraction) && 0 <= subtraction <= 9e-12; */
    /*@ assert rotation_position_frame:
          fk_pose_numeric_equal{PositionChecked,Here}((nc_pose*)actual); */
    /*@ assert rotation_position_checked: acceptance_position_prefix((nc_pose*)actual,3); */
    /*@ assert rotation_all_rows_certificate: \forall integer row; 0 <= row < 3 ==>
          acceptance_rotation_row_square((nc_pose*)actual,(nc_pose*)target,row) <= (real)rows[row]*rows[row]; */
    /*@ assert rotation_subtraction_complete:
          acceptance_rotation_l1((nc_pose*)actual,(nc_pose*)target,9) <= subtraction; */
    /*@ assert actual_validation_complete: acceptance_actual_domain(actual); */
    /*@ assert target_rotation_certificate_inputs:
          \forall integer a,b; 0 <= a < 3 && 0 <= b < 3 ==>
            \abs(acceptance_row_inner((nc_pose*)target,a,b)-(a==b ? 1 : 0)) <= 1.00000001e-6; */
    rotation_norm = nc_upper_norm(rows);
    target_rotation_error = rotation_uncertainty(target);
    /* Expose the intermediate scalar ranges before reusing them as add inputs. */
    double rotation_allowance = 0.0, rotation_padding = 0.0;
    /*@ ghost acceptance_rotation_norm_range(rows[0],rows[1],rows[2],rotation_norm); */
    /*@ assert rotation_norm_add_range:
          \is_finite(rotation_norm) && 0 <= rotation_norm <= 40; */
    rotation_allowance = nc_upper_add(budget.rotation, target_rotation_error);
    /*@ ghost acceptance_rotation_allowance_range(budget.rotation,target_rotation_error,rotation_allowance); */
    /*@ assert rotation_allowance_add_range:
          \is_finite(rotation_allowance) && 0 <= rotation_allowance <= 0.01; */
    rotation_padding = nc_upper_add(subtraction, rotation_allowance);
    /*@ assert rotation_padding_add_range:
          \is_finite(rotation_padding) && 0 <= rotation_padding <= 0.1; */
    chord = nc_upper_add(rotation_norm, rotation_padding);
    /*@ assert rotation_chord_lower:
          (real)rotation_norm+subtraction+budget.rotation+target_rotation_error <= chord; */
    /*@ assert rotation_chord_ranges:
          \is_finite(rotation_norm) && 0 <= rotation_norm <= 40 &&
          \is_finite(target_rotation_error) && 0 <= target_rotation_error <= 4.1e-6 &&
          \is_finite(chord) && 0 <= chord <= 41; */
    /*@ ghost acceptance_rotation_certificate(actual,target,rows[0],rows[1],rows[2],
          rotation_norm,subtraction,budget.rotation,target_rotation_error,chord); */
    /*@ assert rotation_residual_budget_margin:
          acceptance_rotation_square((nc_pose*)actual,(nc_pose*)target) <=
          ((real)chord-budget.rotation-target_rotation_error)*((real)chord-budget.rotation-target_rotation_error); */
    angle_bound = nc_chord_angle_bound(chord);
    /*@ assert \is_finite(angle_bound) && 0 <= angle_bound <= 3.141593; */
    /*@ assert position_certificate_before_store: acceptance_position_square((nc_pose*)actual,(nc_pose*)target) <= (real)position_bound*position_bound; */
    /*@ assert acceptance_current_target_rotation_bound:
          acceptance_target_bound((nc_pose*)target,(real)target_rotation_error); */
    /*@ assert acceptance_target_rotation_trace:
          acceptance_target_bound{Pre}((nc_pose*)target,(real)target_rotation_error); */
    /*@ assert acceptance_rotation_margin_pre:
          0 <= (real)chord-budget.rotation-target_rotation_error &&
          acceptance_rotation_square{Pre}((nc_pose*)actual,(nc_pose*)target) <=
            ((real)chord-budget.rotation-target_rotation_error)*((real)chord-budget.rotation-target_rotation_error); */
    /*@ assert acceptance_final_witness:
          acceptance_result_trace{Pre}((nc_model*)model,(double*)q,(nc_pose*)target,(nc_pose*)actual,
            (real)budget.rotation,(real)budget.position,(real)target_rotation_error,(real)chord,
            (real)position_bound,(real)angle_bound); */
    /* Publish both budgets only after every input and calculation succeeds. */
    /*@ assert result_initialization_before_publish:
          \forall nc_ik_result *r; \valid_read{Pre}(r) &&
          \separated(r,position) && \separated(r,angle) &&
          control_out_init{Pre}(r) ==> control_out_init(r); */
    /*@ ghost AcceptancePublishBefore: ; */
    *position = position_bound;
    *angle = angle_bound;
    /*@ assert publication_result_initialization:
          \forall nc_ik_result *r; \valid_read{Pre}(r) &&
          \separated(r,position) && \separated(r,angle) &&
          control_out_init{AcceptancePublishBefore}(r) ==> control_out_init(r); */
    /*@ assert publication_input_frame:
          fk_pose_numeric_equal{AcceptancePublishBefore,Here}((nc_pose*)actual) &&
          fk_pose_numeric_equal{AcceptancePublishBefore,Here}((nc_pose*)target); */
    /*@ assert publication_position_square:
          acceptance_position_square{AcceptancePublishBefore}(actual,target) ==
          acceptance_position_square(actual,target); */
    /*@ assert publication_position_value:
          \is_finite(*position) && (real)*position == (real)position_bound; */
    /*@ assert publication_position_certificate:
          acceptance_position_square(actual,target) <= (real)*position * *position; */
    /*@ assert acceptance_publication_witness:
          acceptance_result_trace{Pre}((nc_model*)model,(double*)q,(nc_pose*)target,(nc_pose*)actual,
            (real)budget.rotation,(real)budget.position,(real)target_rotation_error,(real)chord,
            (real)*position,(real)*angle); */
    return isfinite(*position) && isfinite(*angle);
}
