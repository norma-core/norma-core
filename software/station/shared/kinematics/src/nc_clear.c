#include "nc_clear.h"
#include "nc_scene.h"

/*@ predicate clear_limits{L}(nc_model *m) =
      \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16 &&
      (\forall integer j; 0 <= j < m->count ==>
        \initialized(&m->joints[j].lower) && \initialized(&m->joints[j].upper) &&
        \is_finite(m->joints[j].lower) && \is_finite(m->joints[j].upper) &&
        -1e6 <= m->joints[j].lower <= m->joints[j].upper <= 1e6);
    predicate clear_configuration{L}(nc_model *m,double *q) =
      \valid_read(q+(0..15)) &&
      (\forall integer j; 0 <= j < m->count ==> \initialized(&q[j]) && \is_finite(q[j]) &&
        m->joints[j].lower <= q[j] <= m->joints[j].upper);
    predicate clear_seed{L}(nc_model *m,double *q) = \valid_read(q+(0..15)) &&
      (\forall integer j; 0 <= j < m->count ==> \initialized(&q[j]) && \is_finite(q[j]));
*/
/* The ranking as computed. A distance can overflow to infinity, but it is never NaN. */
/*@ logic double clear_least(double a,double b) = b < a ? b : a;
    logic double clear_room(double q,double lower,double upper) =
      \div_double(clear_least(\sub_double(q,lower),\sub_double(upper,q)),\sub_double(upper,lower));
    logic double clear_margin{L}(nc_model *m,double *q,integer n) = n <= 0 ? (double)0.1 :
      (0.0 < \sub_double(m->joints[n-1].upper,m->joints[n-1].lower) ?
        clear_least(clear_margin(m,q,n-1),
          clear_room(q[n-1],m->joints[n-1].lower,m->joints[n-1].upper)) :
        clear_margin(m,q,n-1));
    logic double clear_square(double x) = \mul_double(x,x);
    logic double clear_change(double q,double seed,double range) =
      clear_square(\div_double(\sub_double(q,seed),range));
    logic double clear_distance{L}(nc_model *m,double *q,double *seed,integer n) =
      n <= 0 ? (double)0.0 :
      (0.0 < \sub_double(m->joints[n-1].upper,m->joints[n-1].lower) ?
        \add_double(clear_distance(m,q,seed,n-1),clear_change(q[n-1],seed[n-1],
          \sub_double(m->joints[n-1].upper,m->joints[n-1].lower))) :
        clear_distance(m,q,seed,n-1));
*/
/*@ axiomatic ClearSum {
    predicate clear_sum(double a,double b) = !\is_NaN(\add_double(a,b));
    lemma clear_sum_equal: \forall double a,b,c,d; \eq_double(a,b) && \eq_double(c,d) &&
      clear_sum(a,c) ==> \eq_double(\add_double(a,c),\add_double(b,d));
    }
*/

/*@ requires \is_finite(part) && \is_finite(whole) && 0 <= part <= whole && 0 < whole;
    terminates \true; exits \false; assigns \nothing;
    ensures fraction_range: \is_finite(\result) && 0 <= \result <= 1;
    ensures fraction_value: \eq_double(\result,\div_double(part,whole));
*/
static double unit_fraction(double part, double whole) {
    return part / whole;
}

/* Distance to the nearer limit as a fraction of the joint's range. */
/*@ requires \is_finite(q) && \is_finite(lower) && \is_finite(upper);
    requires -1e6 <= lower <= q <= upper <= 1e6 && 0 < \sub_double(upper,lower);
    terminates \true; exits \false; assigns \nothing;
    ensures room_range: \is_finite(\result) && 0 <= \result <= 1;
    ensures room_value: \eq_double(\result,clear_room(q,lower,upper));
*/
static double joint_room(double q, double lower, double upper) {
    const double below = q - lower, above = upper - q, range = upper - lower;
    /*@ assert room_below: 0 <= below <= range; */
    /*@ assert room_above: 0 <= above <= range; */
    return unit_fraction(above < below ? above : below, range);
}

/* Smallest distance to a joint limit as a fraction of that joint's range, at most 0.1. */
/*@ requires clear_limits((nc_model*)m) && clear_configuration((nc_model*)m,(double*)q);
    terminates \true; exits \false; assigns \nothing;
    ensures margin_range: \is_finite(\result) && 0 <= \result <= (double)0.1;
    ensures margin_value: \eq_double(\result,clear_margin((nc_model*)m,(double*)q,m->count));
*/
static double limit_margin(const nc_model *m, const double q[NC_IK_MAX_DOF]) {
    double margin = 0.1;
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant margin_bounded: \is_finite(margin) && 0 <= margin <= (double)0.1;
        loop invariant margin_prefix: \eq_double(margin,clear_margin((nc_model*)m,(double*)q,i));
        loop assigns i,margin;
        loop variant m->count - i;
    */
    for (uint32_t i = 0; i < m->count; i++) {
        const double lower = m->joints[i].lower, upper = m->joints[i].upper;
        /*@ assert margin_finite: \is_finite(\sub_double(upper,lower)); */
        if (upper - lower > 0.0) {
            double room = 0.0;
            room = joint_room(q[i], lower, upper);
            if (room < margin)
                margin = room;
        }
    }
    return margin;
}

/* The squared change of one joint as a fraction of its range. */
/*@ requires \is_finite(q) && \is_finite(seed) && \is_finite(range) && 0 < range;
    terminates \true; exits \false; assigns \nothing;
    ensures change_range: !\is_NaN(\result) && \le_double((double)0.0,\result);
    ensures change_value: \eq_double(\result,clear_change(q,seed,range));
*/
static double squared_change(double q, double seed, double range) {
    const double change = (q - seed) / range;
    return change * change;
}

/*@ requires clear_limits((nc_model*)m) && clear_configuration((nc_model*)m,(double*)q);
    requires clear_seed((nc_model*)m,(double*)seed);
    terminates \true; exits \false; assigns \nothing;
    ensures distance_range: !\is_NaN(\result) && \le_double((double)0.0,\result);
    ensures distance_value:
        \eq_double(\result,clear_distance((nc_model*)m,(double*)q,(double*)seed,m->count));
*/
static double seed_distance(const nc_model *m, const double q[NC_IK_MAX_DOF],
                            const double seed[NC_IK_MAX_DOF]) {
    double sum = 0.0;
    /*@ loop invariant 0 <= i <= m->count;
        loop invariant distance_bounded: !\is_NaN(sum) && \le_double((double)0.0,sum);
        loop invariant distance_prefix:
            \eq_double(sum,clear_distance((nc_model*)m,(double*)q,(double*)seed,i));
        loop assigns i,sum;
        loop variant m->count - i;
    */
    for (uint32_t i = 0; i < m->count; i++) {
        const double range = m->joints[i].upper - m->joints[i].lower;
        /*@ assert distance_finite: \is_finite(range); */
        if (range > 0.0) {
            double change = 0.0;
            change = squared_change(q[i], seed[i], range);
            /*@ assert distance_sum: clear_sum(sum,change); */
            sum += change;
        }
    }
    return sum;
}

/* Seeds are numbered from 0. Bit s of a mask says that the solution of seed s was rejected. */
/*@ axiomatic ClearMask {
    predicate clear_bit(integer mask,integer s) = (mask & (1 << s)) != 0;
    logic integer clear_bits(integer mask,integer n) =
      n <= 0 ? 0 : clear_bits(mask,n-1) + ((mask & (1 << (n-1))) != 0 ? 1 : 0);
    logic integer clear_converged{L}(nc_ik_result *results,integer n) =
      n <= 0 ? 0 : clear_converged(results,n-1) + (results[n-1].status == NC_IK_CONVERGED ? 1 : 0);
    lemma clear_bit_empty: \forall integer s; 0 <= s < 32 ==> !clear_bit(0,s);
    lemma clear_bit_added: \forall integer mask,s,t; 0 <= mask && 0 <= s < 32 && 0 <= t < 32 ==>
      (clear_bit(mask | (1 << s),t) <==> t == s || clear_bit(mask,t));
    lemma clear_mask_bit: \forall integer s; 0 <= s < 32 ==> 1 <= (1 << s);
    lemma clear_mask_sum: \forall integer a,b; (a & b) == 0 ==> a+b == (a | b);
    lemma clear_mask_grows: \forall integer mask,s; 0 <= mask && 0 <= s < 32 && !clear_bit(mask,s) ==>
      mask < (mask | (1 << s));
    lemma clear_bits_empty: \forall integer n; 0 <= n <= 32 ==> clear_bits(0,n) == 0;
    lemma clear_bits_added: \forall integer mask,s,n; 0 <= mask && 0 <= s < 32 && 0 <= n <= 32 &&
      !clear_bit(mask,s) ==> clear_bits(mask | (1 << s),n) == clear_bits(mask,n) + (s < n ? 1 : 0);
    lemma clear_bits_bounded: \forall integer mask,n; 0 <= n <= 32 ==> 0 <= clear_bits(mask,n) <= n;
    lemma clear_bits_converged{L}: \forall nc_ik_result *results, integer mask,n; 0 <= n <= 32 &&
      (\forall integer s; 0 <= s < n ==>
        (clear_bit(mask,s) <==> results[s].status == NC_IK_CONVERGED)) ==>
      clear_converged(results,n) == clear_bits(mask,n);
    lemma clear_bits_below{L}: \forall nc_ik_result *results, integer mask,n; 0 <= n <= 32 &&
      (\forall integer s; 0 <= s < n && clear_bit(mask,s) ==>
        results[s].status == NC_IK_CONVERGED) ==>
      clear_bits(mask,n) <= clear_converged(results,n);
    lemma clear_converged_bounded{L}: \forall nc_ik_result *results, integer n; 0 <= n <= 32 ==>
      clear_converged(results,n) <= n;
    lemma clear_converged_kept{A,B}: \forall nc_ik_result *results, integer n; 0 <= n <= 32 &&
      (\forall integer s; 0 <= s < n ==>
        \at(results[s].status,A) == \at(results[s].status,B)) ==>
      clear_converged{A}(results,n) == clear_converged{B}(results,n);
    lemma clear_converged_none{L}: \forall nc_ik_result *results, integer n; 0 <= n <= 32 ==>
      0 <= clear_converged(results,n) &&
      (clear_converged(results,n) == 0 ==>
        (\forall integer s; 0 <= s < n ==> results[s].status != NC_IK_CONVERGED));
    }
*/
/*@ predicate clear_results{L}(nc_model *m,nc_ik_result *results,integer count) =
      \valid_read(results+(0..count-1)) &&
      (\forall integer s; 0 <= s < count ==> \initialized(&results[s].status) &&
        (results[s].status == NC_IK_CONVERGED ==> clear_configuration(m,&results[s].q[0])));
*/
/*@ axiomatic ClearOrder {
    predicate clear_candidate{L}(nc_ik_result *results,integer count,integer rejected,integer s) =
      0 <= s < count && results[s].status == NC_IK_CONVERGED && !clear_bit(rejected,s);
    predicate clear_better(double margin,double distance,double best_margin,double best_distance) =
      \lt_double(best_margin,margin) ||
      (\eq_double(margin,best_margin) && \lt_double(distance,best_distance));
    predicate clear_preferred{L}(nc_model *m,nc_ik_result *results,double *first,integer s,integer t) =
      clear_better(clear_margin(m,&results[s].q[0],m->count),
        clear_distance(m,&results[s].q[0],first,m->count),
        clear_margin(m,&results[t].q[0],m->count),
        clear_distance(m,&results[t].q[0],first,m->count));
    predicate clear_best{L}(nc_model *m,nc_ik_result *results,integer count,integer rejected,
        double *first,integer best) =
      clear_candidate(results,count,rejected,best) &&
      (\forall integer s; clear_candidate(results,count,rejected,s) ==>
        !clear_preferred(m,results,first,s,best));
    lemma clear_better_order: \forall double a,b,c,d,e,f;
      !clear_better(a,b,c,d) && clear_better(e,f,c,d) ==> !clear_better(a,b,e,f);
    lemma clear_better_self: \forall double a,b; !clear_better(a,b,a,b);
    lemma clear_better_equal: \forall double a,b,c,d,e,f,g,h; \eq_double(a,e) && \eq_double(b,f) &&
      \eq_double(c,g) && \eq_double(d,h) ==> (clear_better(a,b,c,d) <==> clear_better(e,f,g,h));
    predicate clear_exhausted{L}(nc_ik_result *results,integer count,integer rejected) =
      \forall integer s; 0 <= s < count ==>
        (clear_bit(rejected,s) <==> results[s].status == NC_IK_CONVERGED);
    lemma clear_exhausted_left{L}: \forall nc_ik_result *results, integer count,rejected;
      (\forall integer s; !clear_candidate(results,count,rejected,s)) &&
      (\forall integer s; 0 <= s < count && clear_bit(rejected,s) ==>
        results[s].status == NC_IK_CONVERGED) ==> clear_exhausted(results,count,rejected);
    lemma clear_exhausted_count{L}: \forall nc_ik_result *results, integer count,rejected;
      0 <= count <= 32 && clear_exhausted(results,count,rejected) ==>
      clear_converged(results,count) == clear_bits(rejected,count);
    lemma clear_candidate_next{L}: \forall nc_ik_result *results, integer rejected,s,t; 0 <= s ==>
      (clear_candidate(results,s+1,rejected,t) <==> clear_candidate(results,s,rejected,t) ||
        (t == s && clear_candidate(results,s+1,rejected,s)));
    lemma clear_best_started{L}: \forall nc_model *m, nc_ik_result *results, double *first,
        integer rejected,s; 0 <= s && clear_candidate(results,s+1,rejected,s) &&
      (\forall integer t; !clear_candidate(results,s,rejected,t)) ==>
      clear_best(m,results,s+1,rejected,first,s);
    lemma clear_best_kept{L}: \forall nc_model *m, nc_ik_result *results, double *first,
        integer rejected,s,best; 0 <= s && clear_best(m,results,s,rejected,first,best) &&
      (clear_candidate(results,s+1,rejected,s) ==> !clear_preferred(m,results,first,s,best)) ==>
      clear_best(m,results,s+1,rejected,first,best);
    lemma clear_best_replaced{L}: \forall nc_model *m, nc_ik_result *results, double *first,
        integer rejected,s,best; 0 <= s && clear_best(m,results,s,rejected,first,best) &&
      clear_candidate(results,s+1,rejected,s) && clear_preferred(m,results,first,s,best) ==>
      clear_best(m,results,s+1,rejected,first,s);
    }
*/

/* Best converged solution outside the rejected set, or UINT32_MAX. */
/*@ requires clear_limits((nc_model*)m) && clear_seed((nc_model*)m,(double*)first);
    requires count <= 11 && clear_results((nc_model*)m,(nc_ik_result*)results,count);
    terminates \true; exits \false; assigns \nothing;
    ensures best_none: \result == UINT32_MAX ==> (\forall integer s;
        !clear_candidate((nc_ik_result*)results,count,rejected,s));
    ensures best_ranked: \result != UINT32_MAX ==> clear_best((nc_model*)m,(nc_ik_result*)results,
        count,rejected,(double*)first,\result);
*/
static uint32_t best_solution(const nc_model *m, const nc_ik_result *results, uint32_t count,
                              uint32_t rejected, const double first[NC_IK_MAX_DOF]) {
    uint32_t best = UINT32_MAX;
    double best_margin = 0.0, best_distance = 0.0;
    /*@ loop invariant 0 <= s <= count;
        loop invariant scan_none: best == UINT32_MAX ==> (\forall integer t;
            !clear_candidate((nc_ik_result*)results,s,rejected,t));
        loop invariant scan_candidate: best != UINT32_MAX ==>
            clear_candidate((nc_ik_result*)results,s,rejected,best) && best < s;
        loop invariant scan_values: best != UINT32_MAX ==>
            \is_finite(best_margin) && !\is_NaN(best_distance) &&
            \eq_double(best_margin,
              clear_margin((nc_model*)m,(double*)&results[best].q[0],m->count)) &&
            \eq_double(best_distance,
              clear_distance((nc_model*)m,(double*)&results[best].q[0],(double*)first,m->count));
        loop invariant scan_ranked: best != UINT32_MAX ==> clear_best((nc_model*)m,
            (nc_ik_result*)results,s,rejected,(double*)first,best);
        loop assigns s,best,best_margin,best_distance;
        loop variant count - s;
    */
    for (uint32_t s = 0; s < count; s++) {
        double margin = 0.0, distance = 0.0;
        if (results[s].status != NC_IK_CONVERGED || (rejected & (UINT32_C(1) << s))) {
            /*@ assert scan_skipped: !clear_candidate((nc_ik_result*)results,s+1,rejected,s); */
            continue;
        }
        /*@ assert scan_eligible: clear_candidate((nc_ik_result*)results,s+1,rejected,s); */
        margin = limit_margin(m, results[s].q);
        distance = seed_distance(m, results[s].q, first);
        /*@ assert scan_compared: best != UINT32_MAX ==> (clear_preferred((nc_model*)m,
            (nc_ik_result*)results,(double*)first,s,best) <==>
            clear_better(margin,distance,best_margin,best_distance)); */
        if (best == UINT32_MAX || margin > best_margin ||
            (margin == best_margin && distance < best_distance)) {
            best = s;
            best_margin = margin;
            best_distance = distance;
        }
    }
    return best;
}

/* Store one check. The first solution stays recorded until a clear one replaces it.
 * Returns 1 when the search is finished. */
/*@ requires \valid(out) && \initialized(&out->checked) && \initialized(&out->status);
    requires out->checked < 11;
    terminates \true; exits \false;
    assigns out->status,out->seed,out->collision,out->pair,out->checked;
    ensures record_result: \result == 0 || \result == 1;
    ensures record_continues: \result == 0 <==>
        collision != NC_COLLISION_INVALID && collision != NC_COLLISION_CLEAR;
    ensures record_invalid: collision == NC_COLLISION_INVALID ==>
        out->status == \old(out->status) && out->seed == UINT32_MAX &&
        out->collision == collision && out->pair == pair && out->checked == \old(out->checked);
    ensures record_checked: collision != NC_COLLISION_INVALID ==>
        out->checked == \old(out->checked)+1 &&
        out->status == (collision == NC_COLLISION_CLEAR ? NC_CLEAR_FOUND : \old(out->status));
    ensures record_stored: collision == NC_COLLISION_CLEAR ||
        (collision != NC_COLLISION_INVALID && \old(out->checked) == 0) ==>
        out->seed == s && out->collision == collision && out->pair == pair;
    ensures record_kept: collision != NC_COLLISION_CLEAR && collision != NC_COLLISION_INVALID &&
        \old(out->checked) != 0 ==> out->seed == \old(out->seed) &&
        out->collision == \old(out->collision) && out->pair == \old(out->pair);
    ensures record_ready: \forall char *p; \initialized{Pre}(p) ==> \initialized(p);
*/
static int record_check(nc_clear_result *out, uint32_t s, nc_collision_status collision,
                        uint32_t pair) {
    if (collision == NC_COLLISION_INVALID) {
        out->seed = UINT32_MAX;
        out->collision = collision;
        out->pair = pair;
        return 1;
    }
    if (collision == NC_COLLISION_CLEAR || out->checked == 0) {
        out->seed = s;
        out->collision = collision;
        out->pair = pair;
    }
    out->checked++;
    if (collision != NC_COLLISION_CLEAR)
        return 0;
    out->status = NC_CLEAR_FOUND;
    return 1;
}

/* Each check overwrites only the two workspaces and the integer fields of the result. The lemmas
   carry the inputs of the next check, and the evidence of a clear one, across these writes. */
/*@ axiomatic ClearFrame {
    predicate clear_model{L}(nc_model *m) =
      \valid_read(m) && control_model_init(m) && model_quality(m);
    predicate clear_shape_apart{L}(nc_shape *s,nc_clear_workspace *w) = \separated(s,w) &&
      (s->kind == NC_CONVEX ==> (\forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(s->mesh.vertices[j]+(0..2),w)));
    predicate clear_scene{L}(nc_scene *scene,nc_clear_workspace *w,nc_clear_result *out) =
      \valid_read(scene) && \initialized(scene) && (scene_sizes(scene) ==>
        scene_layout(scene,&w->geometry) &&
        (\forall integer j; 0 <= j < scene->shape_count ==>
          clear_shape_apart(&scene->shapes[j],w) && \separated(&scene->shapes[j],out)) &&
        (\forall integer j; 0 <= j < scene->pair_count ==>
          \separated(&scene->pairs[j],w) && \separated(&scene->pairs[j],out)));
    lemma clear_shape_part{L}: \forall nc_shape *s, nc_clear_workspace *w, uint32_t *index;
      clear_shape_apart(s,w) && \separated(s,index) ==> scene_shape_apart(s,&w->kinematics,index);
    lemma clear_model_limits{L}: \forall nc_model *m; clear_model(m) ==> clear_limits(m);
    predicate clear_outside_kept{A,B}(nc_clear_workspace *w) =
      (\forall double *p; \separated(p,w) ==> (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) &&
        \at((real)*p,A) == \at((real)*p,B)) &&
      (\forall char *p; \separated(p,w) ==> \initialized{A}(p) ==> \initialized{B}(p));
    predicate clear_results_kept{A,B}(nc_clear_workspace *w) =
      \forall integer s; 0 <= s < 11 ==>
        \at(w->results[s].status,A) == \at(w->results[s].status,B) &&
        (\initialized{A}(\at(&w->results[s].status,A)) ==>
          \initialized{B}(\at(&w->results[s].status,A))) &&
        (\valid_read{A}(\at(&w->results[s].q[0]+(0..15),A)) ==>
          \valid_read{B}(\at(&w->results[s].q[0]+(0..15),A))) &&
        (\forall integer j; 0 <= j < 16 ==>
          (\at(\is_finite(w->results[s].q[j]),A) <==> \at(\is_finite(w->results[s].q[j]),B)) &&
          \at((real)w->results[s].q[j],A) == \at((real)w->results[s].q[j],B) &&
          (\initialized{A}(\at(&w->results[s].q[j],A)) ==>
            \initialized{B}(\at(&w->results[s].q[j],A))));
    predicate clear_model_layout{A,B}(nc_model *m) =
      \at(m->count,A) == \at(m->count,B) && (\valid_read{A}(m) ==> \valid_read{B}(m)) &&
      (\forall integer k; 0 <= k < 16 ==> \at(m->joints[k].kind,A) == \at(m->joints[k].kind,B));
    predicate clear_shape_layout{A,B}(nc_shape *s) =
      \at(s->link,A) == \at(s->link,B) && \at(s->kind,A) == \at(s->kind,B) &&
      \at(s->mesh.vertices,A) == \at(s->mesh.vertices,B) &&
      \at(s->mesh.vertex_count,A) == \at(s->mesh.vertex_count,B) &&
      (\valid_read{A}(s) ==> \valid_read{B}(s)) &&
      (\forall integer j; \valid_read{A}(\at(s->mesh.vertices[j]+(0..2),A)) ==>
        \valid_read{B}(\at(s->mesh.vertices[j]+(0..2),A)));
    predicate clear_scene_layout{A,B}(nc_scene *scene) =
      \at(scene->shapes,A) == \at(scene->shapes,B) && \at(scene->pairs,A) == \at(scene->pairs,B) &&
      \at(scene->shape_count,A) == \at(scene->shape_count,B) &&
      \at(scene->pair_count,A) == \at(scene->pair_count,B) &&
      (scene_sizes{A}(scene) ==>
        (\valid_read{A}(\at(scene->shapes+(0..scene->shape_count-1),A)) ==>
          \valid_read{B}(\at(scene->shapes+(0..scene->shape_count-1),A))) &&
        (\valid_read{A}(\at(scene->pairs+(0..scene->pair_count-1),A)) ==>
          \valid_read{B}(\at(scene->pairs+(0..scene->pair_count-1),A))) &&
        (\forall integer j; 0 <= j < \at(scene->pair_count,A) ==>
          \at(scene->pairs[j].a,A) == \at(scene->pairs[j].a,B) &&
          \at(scene->pairs[j].b,A) == \at(scene->pairs[j].b,B)) &&
        (\forall integer j; 0 <= j < \at(scene->shape_count,A) ==>
          clear_shape_layout{A,B}(\at(&scene->shapes[j],A))));
    lemma clear_frame_pose{A,B}: \forall nc_pose *p, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(p,w) ==> fk_pose_numeric_equal{A,B}(p);
    lemma clear_frame_origin{A,B}: \forall nc_pose *p, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(p,w) && pose_quality{A}(p) ==> pose_quality{B}(p);
    lemma clear_frame_joint{A,B}: \forall nc_joint *j, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(j,w) && \at(j->kind,A) == \at(j->kind,B) &&
      joint_quality{A}(j) ==> joint_quality{B}(j);
    lemma clear_frame_pose_ready{A,B}: \forall nc_pose *p, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(p,w) && \initialized{A}(p) ==> \initialized{B}(p);
    lemma clear_frame_joint_ready{A,B}: \forall nc_joint *j, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(j,w) && \initialized{A}(j) ==> \initialized{B}(j);
    lemma clear_frame_quality{A,B}: \forall nc_model *m, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(m,w) && clear_model_layout{A,B}(m) &&
      model_quality{A}(m) ==> model_quality{B}(m);
    lemma clear_frame_inputs{A,B}: \forall nc_model *m, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(m,w) && clear_model_layout{A,B}(m) &&
      control_model_init{A}(m) ==> control_model_init{B}(m);
    lemma clear_frame_model{A,B}: \forall nc_model *m, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(m,w) && clear_model_layout{A,B}(m) &&
      clear_model{A}(m) ==> clear_model{B}(m);
    lemma clear_frame_seed{A,B}: \forall nc_model *m, double *q, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && \separated(q+(0..15),w) && clear_model{A}(m) &&
      \at(m->count,A) == \at(m->count,B) &&
      (\valid_read{A}(q+(0..15)) ==> \valid_read{B}(q+(0..15))) && clear_seed{A}(m,q) ==>
      clear_seed{B}(m,q);
    lemma clear_frame_limits{A,B}: \forall nc_model *m, nc_clear_workspace *w, integer k;
      clear_outside_kept{A,B}(w) && \separated(m,w) && 0 <= k < 16 ==>
      \at((real)m->joints[k].lower,A) == \at((real)m->joints[k].lower,B) &&
      \at((real)m->joints[k].upper,A) == \at((real)m->joints[k].upper,B);
    lemma clear_frame_solution{A,B}: \forall nc_model *m, nc_clear_workspace *w, integer s;
      clear_outside_kept{A,B}(w) && \separated(m,w) && 1 <= \at(m->count,A) <= 16 &&
      \at(m->count,A) == \at(m->count,B) && clear_results_kept{A,B}(w) && 0 <= s < 11 &&
      clear_configuration{A}(m,\at(&w->results[s].q[0],A)) ==>
      clear_configuration{B}(m,\at(&w->results[s].q[0],A));
    lemma clear_frame_results{A,B}: \forall nc_model *m, nc_clear_workspace *w, integer count;
      clear_outside_kept{A,B}(w) && \separated(m,w) && clear_model{A}(m) && clear_model_layout{A,B}(m) &&
      clear_results_kept{A,B}(w) && 0 <= count <= 11 && \valid_read{B}(w) &&
      clear_results{A}(m,\at(&w->results[0],A),count) ==> clear_results{B}(m,\at(&w->results[0],A),count);
    lemma clear_frame_total{A,B}: \forall nc_clear_workspace *w, integer n;
      clear_results_kept{A,B}(w) && 0 <= n <= 11 ==>
      clear_converged{A}(\at(&w->results[0],A),n) == clear_converged{B}(\at(&w->results[0],A),n);
    lemma clear_frame_operand{A,B}: \forall nc_shape *s, nc_clear_workspace *w;
      clear_outside_kept{A,B}(w) && clear_shape_layout{A,B}(s) && clear_shape_apart{A}(s,w) &&
      scene_operand{A}(s,\at(&w->geometry,A)) ==> scene_operand{B}(s,\at(&w->geometry,A));
    lemma clear_frame_scene{A,B}: \forall nc_scene *scene, nc_clear_workspace *w, nc_clear_result *out;
      clear_outside_kept{A,B}(w) && \separated(scene,w) &&
      (\valid_read{A}(scene) ==> \valid_read{B}(scene)) && clear_scene_layout{A,B}(scene) &&
      clear_scene{A}(scene,w,out) ==> clear_scene{B}(scene,w,out);
    }
*/
/* Recording a check writes only integers of the result. A certificate does not depend on them. */
/*@ axiomatic ClearEvidence {
    predicate clear_certified{L}(nc_model *m,double *q,nc_ik_workspace *w,nc_scene *scene) =
      fk_trace_prefix(m,q,w,m->count) &&
      (\forall integer j; 0 <= j < scene->pair_count ==> scene_pair_certified(m,q,w,scene,j));
    predicate clear_doubles_kept{A,B} =
      (\forall double *p; (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) &&
        \at((real)*p,A) == \at((real)*p,B)) &&
      (\forall char *p; \initialized{A}(p) ==> \initialized{B}(p));
    lemma clear_links_kept{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w;
      clear_doubles_kept{A,B} && clear_model_layout{A,B}(m) && 1 <= \at(m->count,A) <= 16 &&
      fk_trace_prefix{A}(m,q,w,\at(m->count,A)) ==> fk_trace_prefix{B}(m,q,w,\at(m->count,B));
    lemma clear_shapes_kept{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w, nc_shape *a,*b;
      clear_doubles_kept{A,B} && clear_model_layout{A,B}(m) && 1 <= \at(m->count,A) <= 16 &&
      clear_shape_layout{A,B}(a) && clear_shape_layout{A,B}(b) && shapes_certified{A}(m,q,w,a,b) ==>
      shapes_certified{B}(m,q,w,a,b);
    lemma clear_pair_kept{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w, nc_scene *scene,
        integer j;
      clear_doubles_kept{A,B} && clear_model_layout{A,B}(m) && 1 <= \at(m->count,A) <= 16 &&
      scene_sizes{A}(scene) && clear_scene_layout{A,B}(scene) && 0 <= j < \at(scene->pair_count,A) &&
      scene_pair_certified{A}(m,q,w,scene,j) ==> scene_pair_certified{B}(m,q,w,scene,j);
    lemma clear_certified_kept{A,B}: \forall nc_model *m, double *q, nc_ik_workspace *w,
        nc_scene *scene;
      clear_doubles_kept{A,B} && clear_model_layout{A,B}(m) && 1 <= \at(m->count,A) <= 16 &&
      scene_sizes{A}(scene) && clear_scene_layout{A,B}(scene) &&
      clear_certified{A}(m,q,w,scene) ==> clear_certified{B}(m,q,w,scene);
    }
*/

/* Check solution s and store the result. Returns 1 when the search is finished. */
/*@ requires step_model: clear_model((nc_model*)m);
    requires step_outputs: \valid(w) && \valid(out) && \separated(w,out) &&
        \separated(w+(..),&__fc_errno) && \separated(m+(..),&__fc_errno);
    requires step_apart: \separated(m,w) && \separated(m,out) && \separated(scene,w) &&
        \separated(scene,out);
    requires step_scene: clear_scene((nc_scene*)scene,w,out);
    requires step_solution: s < 11 && clear_configuration((nc_model*)m,&w->results[s].q[0]);
    requires step_ready: \initialized(&out->checked) && \initialized(&out->status) &&
        out->checked < 11;
    terminates \true; exits \false;
    assigns out->status,out->seed,out->collision,out->pair,out->checked,w->kinematics,w->geometry;
    ensures step_result: \result == 0 || \result == 1;
    ensures step_continues: \result == 0 ==> out->status == \old(out->status) &&
        out->checked == \old(out->checked)+1 &&
        (\old(out->checked) == 0 ==> out->seed == s && (out->collision == NC_COLLISION_HIT ||
          out->collision == NC_COLLISION_UNSUPPORTED ||
          out->collision == NC_COLLISION_INDETERMINATE)) &&
        (\old(out->checked) != 0 ==> out->seed == \old(out->seed) &&
          out->collision == \old(out->collision));
    ensures step_finished: \result == 1 ==>
        (out->collision == NC_COLLISION_CLEAR && out->status == NC_CLEAR_FOUND && out->seed == s &&
          out->checked == \old(out->checked)+1) ||
        (out->collision == NC_COLLISION_INVALID && out->status == \old(out->status) &&
          out->seed == UINT32_MAX && out->checked == \old(out->checked));
    ensures step_certified: \result == 1 && out->collision == NC_COLLISION_CLEAR ==>
        clear_certified((nc_model*)m,&w->results[s].q[0],&w->kinematics,(nc_scene*)scene);
    ensures step_stored: \initialized(&out->checked) && \initialized(&out->status);
    ensures step_outside_kept: clear_outside_kept{Pre,Post}(w);
    ensures step_results_kept: clear_results_kept{Pre,Post}(w);
    ensures step_model_kept: clear_model_layout{Pre,Post}((nc_model*)m);
    ensures step_scene_kept: clear_scene_layout{Pre,Post}((nc_scene*)scene);
*/
static int check_solution(const nc_model *m, const nc_scene *scene, uint32_t s,
                          nc_clear_workspace *w, nc_clear_result *out) {
    uint32_t pair = UINT32_MAX;
    nc_collision_status collision = NC_COLLISION_INVALID;
    int finished = 0;
    /*@ assert start_outside: clear_outside_kept{Pre,Here}(w); */
    /*@ assert start_scene_kept: clear_scene_layout{Pre,Here}((nc_scene*)scene); */
    /*@ assert start_scene: clear_scene((nc_scene*)scene,w,out); */
    /*@ assert goal_layout: scene_sizes((nc_scene*)scene) ==>
        scene_layout((nc_scene*)scene,&w->geometry); */
    /*@ assert goal_apart: scene_sizes((nc_scene*)scene) ==>
        scene_apart((nc_scene*)scene,&w->kinematics,&pair); */
    /*@ assert goal_inputs: control_model_init((nc_model*)m) && 1 <= m->count <= 16; */
    collision = nc_scene_check(m, scene, w->results[s].q, &w->kinematics, &w->geometry, &pair);
    /*@ assert goal_clear: collision == NC_COLLISION_CLEAR ==> clear_certified((nc_model*)m,
        &w->results[s].q[0],&w->kinematics,(nc_scene*)scene); */
    /*@ assert goal_sizes: collision == NC_COLLISION_CLEAR ==>
        scene_sizes((nc_scene*)scene) && 1 <= m->count <= 16; */
    /*@ ghost Checked: ; */
    finished = record_check(out, s, collision, pair);
    /*@ assert record_doubles: clear_doubles_kept{Checked,Here}; */
    /*@ assert record_model: clear_model_layout{Checked,Here}((nc_model*)m); */
    /*@ assert record_scene: clear_scene_layout{Checked,Here}((nc_scene*)scene); */
    /*@ assert goal_certified: collision == NC_COLLISION_CLEAR ==>
        clear_certified((nc_model*)m,&w->results[s].q[0],&w->kinematics,(nc_scene*)scene); */
    return finished;
}

/* Check the goals only, in ranked order. */
/*@ requires choose_model: clear_model((nc_model*)m);
    requires choose_outputs: \valid(w) && \valid(out) && \separated(w,out) &&
        \separated(w+(..),&__fc_errno) && \separated(out,&__fc_errno);
    requires choose_apart: \separated(m,w) && \separated(m,out) && \separated(scene,w) &&
        \separated(scene,out) && \separated(first+(0..15),w) && \separated(first+(0..15),out) &&
        \separated(m+(..),&__fc_errno);
    requires choose_scene: clear_scene((nc_scene*)scene,w,out);
    requires choose_seed: clear_seed((nc_model*)m,(double*)first);
    requires choose_results: 1 <= count <= 11 && clear_results((nc_model*)m,&w->results[0],count);
    requires choose_empty: \initialized(out) && out->status == NC_CLEAR_INVALID &&
        out->seed == UINT32_MAX && out->checked == 0;
    requires choose_converged: out->converged == clear_converged(&w->results[0],count);
    terminates \true; exits \false;
    assigns out->status,out->seed,out->collision,out->pair,out->checked,w->kinematics,w->geometry;
    ensures choose_status: \result == out->status && (\result == NC_CLEAR_FOUND ||
        \result == NC_CLEAR_BLOCKED || \result == NC_CLEAR_NO_CONVERGENCE ||
        \result == NC_CLEAR_INVALID);
    ensures choose_found: \result == NC_CLEAR_FOUND ==> out->seed < count &&
        w->results[out->seed].status == NC_IK_CONVERGED &&
        out->collision == NC_COLLISION_CLEAR && 1 <= out->checked <= out->converged;
    ensures choose_certified: \result == NC_CLEAR_FOUND ==> clear_certified((nc_model*)m,
        &w->results[out->seed].q[0],&w->kinematics,(nc_scene*)scene);
    ensures choose_blocked: \result == NC_CLEAR_BLOCKED ==>
        1 <= out->converged && out->checked == out->converged &&
        (out->collision == NC_COLLISION_HIT || out->collision == NC_COLLISION_UNSUPPORTED ||
          out->collision == NC_COLLISION_INDETERMINATE);
    ensures choose_blocked_seed: \result == NC_CLEAR_BLOCKED ==>
        clear_best{Pre}((nc_model*)m,&w->results[0],count,0,(double*)first,\at(out->seed,Post));
    ensures choose_unsolved: \result == NC_CLEAR_NO_CONVERGENCE ==> out->seed == UINT32_MAX &&
        out->converged == 0 && out->checked == 0 &&
        (\forall integer s; 0 <= s < count ==> w->results[s].status != NC_IK_CONVERGED);
    ensures choose_invalid: \result == NC_CLEAR_INVALID ==> out->seed == UINT32_MAX &&
        out->collision == NC_COLLISION_INVALID && out->checked < out->converged;
*/
static nc_clear_status choose_clear_goal(const nc_model *m, const double first[NC_IK_MAX_DOF],
                                         uint32_t count, const nc_scene *scene,
                                         nc_clear_workspace *w, nc_clear_result *out) {
    uint32_t rejected = 0, s = UINT32_MAX;
    int finished = 0;
    s = best_solution(m, w->results, count, rejected, first);
    /*@ loop invariant goal_none: s == UINT32_MAX ==>
            (\forall integer t; !clear_candidate(&w->results[0],count,rejected,t));
        loop invariant goal_candidate: s != UINT32_MAX ==>
            clear_candidate(&w->results[0],count,rejected,s);
        loop invariant goal_rejected: \forall integer t; 0 <= t < count && clear_bit(rejected,t) ==>
            w->results[t].status == NC_IK_CONVERGED;
        loop invariant goal_counted: out->checked == clear_bits(rejected,count);
        loop invariant goal_total: out->converged == clear_converged(&w->results[0],count);
        loop invariant goal_status: out->status == NC_CLEAR_INVALID && \initialized(&out->status) &&
            \initialized(&out->checked);
        loop invariant goal_first: out->checked == 0 ==> out->seed == UINT32_MAX &&
            (s != UINT32_MAX ==>
              clear_best{Pre}((nc_model*)m,&w->results[0],count,0,(double*)first,\at(s,Here)));
        loop invariant goal_recorded: out->checked != 0 ==>
            (out->collision == NC_COLLISION_HIT || out->collision == NC_COLLISION_UNSUPPORTED ||
              out->collision == NC_COLLISION_INDETERMINATE) &&
            clear_best{Pre}((nc_model*)m,&w->results[0],count,0,(double*)first,\at(out->seed,Here));
        loop invariant goal_model: clear_model((nc_model*)m);
        loop invariant goal_scene: clear_scene((nc_scene*)scene,w,out);
        loop invariant goal_seed: clear_seed((nc_model*)m,(double*)first);
        loop invariant goal_results: clear_results((nc_model*)m,&w->results[0],count);
        loop assigns s,rejected,finished,out->status,out->seed,out->collision,out->pair,
            out->checked,w->kinematics,w->geometry;
        loop variant UINT32_MAX - rejected;
    */
    while (s != UINT32_MAX) {
        /*@ ghost Ranked: ; */
        /*@ assert goal_index: s < count && w->results[s].status == NC_IK_CONVERGED; */
        /*@ assert goal_solution: clear_configuration((nc_model*)m,&w->results[s].q[0]); */
        /*@ assert goal_more: \forall integer t; 0 <= t < count &&
            clear_bit(rejected | (1 << s),t) ==> w->results[t].status == NC_IK_CONVERGED; */
        /*@ assert goal_more_counted: clear_bits(rejected | (1 << s),count) == out->checked+1; */
        /*@ assert goal_room: out->checked < out->converged <= count; */
        finished = check_solution(m, scene, s, w, out);
        /*@ assert goal_kept: \forall integer t; 0 <= t < count ==>
            w->results[t].status == \at(w->results[t].status,Ranked); */
        /*@ assert goal_total_kept: out->converged == clear_converged(&w->results[0],count); */
        if (finished)
            return out->status;
        /*@ assert goal_bit: (1 << s) <= UINT32_MAX; */
        rejected |= UINT32_C(1) << s;
        /*@ assert next_model: clear_model((nc_model*)m); */
        /*@ assert next_scene: clear_scene((nc_scene*)scene,w,out); */
        /*@ assert next_seed: clear_seed((nc_model*)m,(double*)first); */
        /*@ assert next_results: clear_results((nc_model*)m,&w->results[0],count); */
        s = best_solution(m, w->results, count, rejected, first);
    }
    /*@ assert all_exhausted: clear_exhausted(&w->results[0],count,rejected); */
    /*@ assert all_counted: out->checked == out->converged; */
    /*@ assert all_none: out->converged == 0 ==> (\forall integer t; 0 <= t < count ==>
        w->results[t].status != NC_IK_CONVERGED); */
    out->status = out->converged ? NC_CLEAR_BLOCKED : NC_CLEAR_NO_CONVERGENCE;
    return out->status;
}

/* Check the goals and the motions towards them, in ranked order. */
static nc_clear_status choose_clear_motion(const nc_model *m, const double first[NC_IK_MAX_DOF],
                                           uint32_t count, const nc_scene *scene,
                                           const nc_model *motion_model, const double *start,
                                           nc_clear_workspace *w, nc_clear_result *out) {
    uint32_t rejected = 0;
    uint32_t s = best_solution(m, w->results, count, rejected, first);
    while (s != UINT32_MAX) {
        nc_motion_result motion;
        const nc_motion_status status = nc_motion_check(motion_model, scene, start, w->results[s].q,
                                                        &w->kinematics, &w->geometry, &motion);
        const int finished = record_check(
            out, s, status == NC_MOTION_INVALID ? NC_COLLISION_INVALID : motion.collision,
            motion.pair);
        if (out->seed == s)
            out->fraction = motion.fraction;
        if (finished)
            return out->status;
        rejected |= UINT32_C(1) << s;
        s = best_solution(m, w->results, count, rejected, first);
    }
    out->status = out->converged ? NC_CLEAR_BLOCKED : NC_CLEAR_NO_CONVERGENCE;
    return out->status;
}

nc_clear_status nc_ik_solve_clear(const nc_model *m, const nc_pose *target,
                                  const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                  const nc_ik_options *o, const nc_scene *scene,
                                  const nc_model *motion_model, const double *start,
                                  nc_clear_workspace *w, nc_clear_result *out) {
    if (!out)
        return NC_CLEAR_INVALID;
    *out = (nc_clear_result){
        NC_CLEAR_INVALID, UINT32_MAX, NC_COLLISION_INVALID, UINT32_MAX, 1.0, 0, 0};
    if (!w || !seeds || !scene || count == 0 || count > NC_CLEAR_MAX_SEEDS ||
        !motion_model != !start)
        return out->status;
    for (uint32_t s = 0; s < count; s++) {
        const nc_ik_status status =
            nc_ik_solve(m, target, seeds[s], o, &w->kinematics, &w->results[s]);
        if (status == NC_IK_INVALID)
            return out->status;
        out->converged += status == NC_IK_CONVERGED;
    }
    if (start)
        return choose_clear_motion(m, seeds[0], count, scene, motion_model, start, w, out);
    return choose_clear_goal(m, seeds[0], count, scene, w, out);
}
