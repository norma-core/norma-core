#include "nc_motion.h"
#include "nc_scene.h"
#include <float.h>

#define SEARCH_STEPS 16
#define MAX_HALVINGS 4
/* From contact: distance between samples, and the growth of the overlap that a sample may
 * show. With NC_MOTION_START_OVERLAP and rounding they add up to NC_MOTION_MAX_OVERLAP. */
#define CONTACT_STEP 0.001
#define CONTACT_GROWTH 0.0005
#define CONTACT_LIMIT (NC_MOTION_START_OVERLAP + CONTACT_GROWTH + 1.01 * CONTACT_STEP)
/* Relative part of path_slack; nc_upper_mul supplies its 1e-301. */
#define SAMPLE_ERROR 1e-15

typedef struct {
    const nc_shape *shape;
    nc_pose world;
    double allowance[2]; /* rotation and position error of the pose */
} placed_shape;

/* Motion of one pair. `low` is on the link nearer to the base. */
typedef struct {
    const nc_shape *low, *high;
    /* Size of `high`, travel relative to `low` over the whole path, and displacement caused
     * by the rounding of the joint values. All are upper bounds. */
    double radius, rate, drift;
} pair_motion;

/*@ requires \is_finite(a) && \is_finite(b) && -1e6 <= a <= 1e6 && -1e6 <= b <= 1e6;
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result) && 0 <= \result <= 2.0000001e6;
    ensures gap_covers: \abs((real)a-b) <= \result;
    ensures gap_tight: \result <= \abs((real)a-b)*(1+1e-14)+1e-299;
*/
static double upper_gap(double a, double b) {
    double size = 0.0;
    size = fabs(a - b);
    /* nc_upper_add(size, 0.0), whose contract leaves out the margin this bound needs. */
    return size + (size * 3.552713678800500929355621337890625e-15 + 1e-300);
}

/*@ lemma path_product: \forall real x, y; 0 <= x && 0 <= y ==> 0 <= x*y;
    lemma path_monotonic: \forall real a, b, c; 0 <= c && a <= b ==> a*c <= b*c;
*/

/*@ requires \is_finite(a) && \is_finite(b) && -4e6 <= a <= 4e6 && -4e6 <= b <= 4e6;
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result);
    ensures sum_rounding: \abs(\result-((real)a+b)) <= 1.12e-16*\abs((real)a+b)+5e-324;
*/
static double path_add(double a, double b) {
    return a + b;
}

/*@ requires \is_finite(start) && \is_finite(goal) && -1e6 <= start <= 1e6 && -1e6 <= goal <= 1e6;
    requires \is_finite(s) && 0 <= s <= 1;
    terminates \true; exits \false; assigns \nothing;
    ensures path_finite: \is_finite(\result);
    ensures path_between: \min((real)start,(real)goal) <= \result <= \max((real)start,(real)goal);
    ensures path_error: \abs(path_point(start,goal,s)-\result) <= path_slack(start,goal);
*/
static double path_value(double start, double goal, double s) {
    const double change = goal - start;
    /*@ assert change_rounding: \abs(change-((real)goal-start)) <= 1.12e-16*\abs((real)goal-start)+5e-324; */
    const double step = change * s;
    /*@ assert step_rounding: \abs(step-(real)change*s) <= 1.12e-16*\abs((real)change*s)+5e-324; */
    /*@ assert change_error: \abs(change-((real)goal-start)) <= 2.24e-16*path_size(start,goal)+5e-324; */
    /*@ assert change_factor: ((real)change-((real)goal-start))*s <= 2.24e-16*path_size(start,goal)+5e-324 &&
          -(2.24e-16*path_size(start,goal)+5e-324) <= ((real)change-((real)goal-start))*s; */
    /*@ assert change_scaled: \abs((real)change*s-((real)goal-start)*s) <= 2.24e-16*path_size(start,goal)+5e-324; */
    /*@ assert change_abs: \abs((real)change) <= (2.0000001*path_size(start,goal)+5e-324); */
    /*@ assert change_upper: 0 <= ((2.0000001*path_size(start,goal)+5e-324)-change)*s; */
    /*@ assert change_lower: 0 <= ((2.0000001*path_size(start,goal)+5e-324)+change)*s; */
    /*@ assert change_rest: 0 <= (2.0000001*path_size(start,goal)+5e-324)*(1-(real)s); */
    /*@ assert change_size: \abs((real)change*s) <= 2.0000001*path_size(start,goal)+5e-324; */
    /*@ assert step_error: \abs(step-(real)change*s) <= 2.3e-16*path_size(start,goal)+1e-323; */
    /*@ assert step_range: -2.1e6 <= step <= 2.1e6; */
    /*@ assert exact_mix: (real)start+((real)goal-start)*s == (1-(real)s)*start+(real)s*goal; */
    /*@ assert size_bounds: \abs((real)start) <= path_size(start,goal) && \abs((real)goal) <= path_size(start,goal); */
    /*@ assert start_part: -path_size(start,goal)*(1-(real)s) <= (real)start*(1-(real)s) <=
          path_size(start,goal)*(1-(real)s); */
    /*@ assert goal_low: 0 <= ((real)goal+path_size(start,goal))*s; */
    /*@ assert goal_part: -path_size(start,goal)*s <= (real)goal*s <= path_size(start,goal)*s; */
    /*@ assert exact_between: \abs((real)start+((real)goal-start)*s) <= path_size(start,goal); */
    /*@ assert sum_error: \abs(((real)start+step)-path_point(start,goal,s)) <= 4.6e-16*path_size(start,goal)+2e-323; */
    /*@ assert sum_range: -3.1e6 <= (real)start+step <= 3.1e6; */
    double x = 0.0;
    x = path_add(start, step);
    /*@ assert point_error: \abs(x-((real)start+step)) <= 1.13e-16*path_size(start,goal)+1e-323; */
    const double low = start < goal ? start : goal, high = start < goal ? goal : start;
    /*@ assert span_low: 0 <= ((real)high-low)*s; */
    /*@ assert span_high: 0 <= ((real)high-low)*(1-(real)s); */
    /*@ assert exact_inside: low <= path_point(start,goal,s) <= high; */
    /*@ assert path_rounding: \abs(path_point(start,goal,s)-x) <= path_slack(start,goal); */
    return x < low ? low : (x > high ? high : x);
}

/*@ requires sample_in_1: count <= 16;
    requires sample_in_2: \valid_read(start+(0..count-1)) && \initialized(start+(0..count-1));
    requires sample_in_3: \valid_read(goal+(0..count-1)) && \initialized(goal+(0..count-1));
    requires sample_in_4: \forall integer i; 0 <= i < count ==> \is_finite(start[i]) && \is_finite(goal[i]) &&
      -1e6 <= start[i] <= 1e6 && -1e6 <= goal[i] <= 1e6;
    requires sample_in_5: \is_finite(s) && 0 <= s <= 1;
    requires sample_in_6: \valid(q+(0..15));
    requires sample_in_7: \separated(q+(0..15),start+(0..count-1)) &&
      \separated(q+(0..15),goal+(0..count-1));
    terminates \true; exits \false;
    assigns q[0..15];
    ensures path_sampled: \forall integer i; 0 <= i < count ==> \is_finite(q[i]) &&
      \min((real)start[i],(real)goal[i]) <= q[i] <= \max((real)start[i],(real)goal[i]) &&
      \abs(path_point(start[i],goal[i],s)-q[i]) <= path_slack(start[i],goal[i]);
    ensures path_unused: \forall integer i; count <= i < 16 ==> q[i] == 0;
*/
static void sample_path(uint32_t count, const double *start, const double *goal, double s,
                        double q[NC_IK_MAX_DOF]) {
    /*@ loop invariant 0 <= i <= 16;
        loop invariant sampled: \forall integer k; 0 <= k < i && k < count ==> \is_finite(q[k]) &&
          \min((real)\at(start[k],Pre),(real)\at(goal[k],Pre)) <= q[k] <= \max((real)\at(start[k],Pre),(real)\at(goal[k],Pre)) &&
          \abs(path_point(\at(start[k],Pre),\at(goal[k],Pre),s)-q[k]) <= path_slack(\at(start[k],Pre),\at(goal[k],Pre));
        loop invariant \forall integer k; count <= k < i ==> q[k] == 0;
        loop assigns i, q[0..15];
        loop variant 16 - i; */
    for (uint32_t i = 0; i < NC_IK_MAX_DOF; i++) {
        double value = 0.0;
        if (i < count)
            value = path_value(start[i], goal[i], s);
        q[i] = value;
    }
}

/*@ requires \valid_read(pair) && \initialized(&pair->low) && \initialized(&pair->high);
    requires \valid_read(pair->low) && \valid_read(pair->high);
    requires \initialized(&pair->low->link) && \initialized(&pair->high->link);
    requires -1 <= pair->low->link <= pair->high->link < 16;
    requires \valid_read(start+(0..15)) && \valid_read(goal+(0..15));
    requires \forall integer j; pair->low->link < j <= pair->high->link ==>
      \initialized(start+j) && \initialized(goal+j) && \is_finite(start[j]) &&
      \is_finite(goal[j]);
    terminates \true; exits \false; assigns \nothing;
    ensures still: \result == 0 ==> \forall integer j; pair->low->link < j <= pair->high->link ==>
      (real)start[j] == goal[j];
    ensures moved: \result != 0 ==> pair->low->link < pair->high->link;
*/
/* Only the joints between the two links move the shapes relative to each other. */
static int moves(const pair_motion *pair, const double *start, const double *goal) {
    /*@ loop invariant pair->low->link <= j <= pair->high->link;
        loop invariant unmoved: \forall integer i; j < i <= pair->high->link ==>
          (real)start[i] == goal[i];
        loop assigns j;
        loop variant j;
    */
    for (int32_t j = pair->high->link; j > pair->low->link; j--)
        if (start[j] != goal[j])
            return 1;
    return 0;
}

/* The joints between the two links readable and bounded: one predicate, so that the
 * precondition at the call matches the caller's restatement of it as a whole. */
/*@ predicate travel_joints{L}(nc_model *m, integer low, integer high) =
      \forall integer j; low < j <= high ==>
        \initialized(&m->joints[j].kind) && \initialized(m->joints[j].origin.p+(0..2)) &&
        translation_bounded(&m->joints[j].origin,1e6);
*/
/* The first n joints of the model readable and bounded, from its quality and
 * initialization. It names no link and reads no count, so check_pair carries it from the
 * iteration head to the call with n fixed there. */
/*@ predicate path_ready{L}(double *s, double *g, integer n) =
      \forall integer j; 0 <= j < n ==>
        \initialized(s+j) && \initialized(g+j) && \is_finite(s[j]) && \is_finite(g[j]) &&
        -1e6 <= s[j] <= 1e6 && -1e6 <= g[j] <= 1e6;
    predicate joints_ready{L}(nc_model *m, integer n) =
      \initialized(&m->count) &&
      \forall integer j; 0 <= j < n ==>
        \initialized(&m->joints[j].kind) && \initialized(m->joints[j].origin.p+(0..2)) &&
        translation_bounded(&m->joints[j].origin,1e6);
    lemma joints_ready_from{L}: \forall nc_model *m, integer n;
      model_quality(m) && \initialized(&m->count) &&
      \initialized(m->joints+(0..m->count-1)) && n == m->count ==>
      joints_ready(m,n);
    lemma travel_joints_within{L}: \forall nc_model *m, integer n, low, high;
      joints_ready(m,n) && -1 <= low && high < n ==> travel_joints(m,low,high);
*/
/* joints_ready in a context of its own, so that the call matches the caller's facts as
 * written. */
/*@ ghost
  /@ requires joints_in: model_quality(m) && \initialized(&m->count) &&
       \initialized(m->joints+(0..m->count-1));
     assigns \nothing;
     ensures joints_out: joints_ready(m,m->count); @/
  void joints_from(nc_model *m) {
  }
*/
/*@ requires travel_in_1: \valid(pair) && \valid_read(pair->low) && \valid_read(pair->high);
    requires travel_in_2: \initialized(&pair->low) && \initialized(&pair->high) && \initialized(&pair->radius);
    requires travel_in_3: \initialized(&pair->low->link) && \initialized(&pair->high->link);
    requires travel_in_4: \initialized(pair->high->local.p+(0..2));
    requires travel_in_5: \valid_read(m) && \initialized(&m->count) && m->count <= 16;
    requires travel_in_6: -1 <= pair->low->link < pair->high->link < m->count;
    requires travel_in_7: \is_finite(pair->radius) && 0 <= pair->radius <= 5e6;
    requires travel_in_8: translation_bounded(&pair->high->local,1e6);
    requires travel_in_9: travel_joints((nc_model*)m,pair->low->link,pair->high->link);
    requires travel_in_10: \valid_read(start+(0..15)) && \valid_read(goal+(0..15));
    requires travel_in_11: \forall integer j; pair->low->link < j <= pair->high->link ==>
      \initialized(start+j) && \initialized(goal+j) && \is_finite(start[j]) &&
      \is_finite(goal[j]) && -1e6 <= start[j] <= 1e6 && -1e6 <= goal[j] <= 1e6;
    requires travel_in_12: \separated(pair,m) && \separated(pair,pair->low) && \separated(pair,pair->high) &&
      \separated(pair,start+(0..15)) && \separated(pair,goal+(0..15));
    requires travel_in_13: \separated(m->joints+(0..15), &__fc_errno) &&
      \separated(&pair->high->local, &__fc_errno);
    terminates \true; exits \false;
    assigns pair->rate, pair->drift;
    ensures travel_bounds: \initialized(&pair->rate) && \initialized(&pair->drift) &&
      \is_finite(pair->rate) && 1e-301 <= pair->rate <= 4e15 &&
      \is_finite(pair->drift) && 0 <= pair->drift <= 2;
    ensures travel_traced: \exists real seed, n, reach;
      travel_norm(pair->high->local.p[0],pair->high->local.p[1],pair->high->local.p[2],n) &&
      pair->radius+n <= seed &&
      travel_trace{Pre}((nc_model*)m,(double*)start,(double*)goal,pair->high->link+1,seed,
        pair->low->link+1,reach,pair->rate,pair->drift);
*/
static void bound_travel(const nc_model *m, const double *start, const double *goal,
                         pair_motion *pair) {
    /*@ assert travel_open_9: \forall integer j; pair->low->link < j <= pair->high->link ==>
          \initialized(&m->joints[j].kind) && \initialized(m->joints[j].origin.p+(0..2)) &&
          translation_bounded(&m->joints[j].origin,1e6); */
    double origin = 0.0, reach = 0.0, rate = 0.0, drift = 0.0;
    origin = nc_upper_norm(pair->high->local.p);
    reach = nc_upper_add(pair->radius, origin);
    /*@ ghost const double seed = reach; */
    /*@ assert travel_seed: travel_norm(pair->high->local.p[0],pair->high->local.p[1],
          pair->high->local.p[2],origin) && pair->radius+origin <= seed; */
    /*@ loop invariant pair->low->link <= j <= pair->high->link;
        loop invariant travel_range: \is_finite(reach) &&
          0 <= reach <= 1e7+5e6*(pair->high->link-j) &&
          \is_finite(rate) && 0 <= rate <= 2e14*(pair->high->link-j) &&
          \is_finite(drift) && 0 <= drift <= 0.1*(pair->high->link-j);
        loop invariant travel_moving: j < pair->high->link ==> 1e-301 <= rate;
        loop invariant travel_loop: travel_trace{Pre}((nc_model*)m,(double*)start,(double*)goal,
          pair->high->link+1,seed,j+1,reach,rate,drift);
        loop assigns j, reach, rate, drift;
        loop variant j - pair->low->link; */
    for (int32_t j = pair->high->link; j > pair->low->link; j--) {
        const double previous = reach;
        const int slides = m->joints[j].kind == NC_PRISMATIC;
        double lower = 0.0, upper = 0.0, size = 0.0, lever = 0.0, change = 0.0, offset = 0.0;
        double scaled = 0.0, moved = 0.0, shifted = 0.0;
        offset = nc_upper_norm(m->joints[j].origin.p);
        /*@ assert origin_bounds: -1e6 <= m->joints[j].origin.p[0] <= 1e6 &&
              -1e6 <= m->joints[j].origin.p[1] <= 1e6 && -1e6 <= m->joints[j].origin.p[2] <= 1e6; */
        /*@ assert offset_norm: travel_norm(m->joints[j].origin.p[0],m->joints[j].origin.p[1],
              m->joints[j].origin.p[2],offset) && offset <= 3.0000001e6; */
        lower = fabs(start[j]);
        upper = fabs(goal[j]);
        size = lower > upper ? lower : upper;
        lever = slides ? 1.0 : previous;
        change = upper_gap(goal[j], start[j]);
        /*@ assert travel_size: size == path_size(start[j],goal[j]); */
        /*@ assert travel_lever: lever == travel_lever(m->joints[j].kind,previous); */
        /*@ assert lever_range: 0 <= lever <= 8.5e7; */
        /*@ assert rate_term: (real)change*lever <= 2.0000001e6*lever; */
        scaled = nc_upper_mul(SAMPLE_ERROR, size);
        /*@ assert slack_covered: path_slack(start[j],goal[j]) <= scaled <= 1.0000001e-9; */
        /*@ assert drift_term: (real)scaled*lever <= 1.0000001e-9*lever; */
        /*@ assert slack_term: path_slack(start[j],goal[j])*lever <= (real)scaled*lever; */
        /*@ assert gap_term: \abs((real)goal[j]-start[j])*lever <= (real)change*lever; */
        moved = nc_upper_mul(change, lever);
        /*@ assert moved_range: (real)change*lever <= moved <= 1.71e14; */
        shifted = nc_upper_mul(scaled, lever);
        /*@ assert shifted_range: (real)scaled*lever <= shifted <= 0.086; */
        rate = nc_upper_add(rate, moved);
        drift = nc_upper_add(drift, shifted);
        /*@ assert rate_next: rate <= 2e14*(pair->high->link-j+1); */
        /*@ assert drift_next: drift <= 0.1*(pair->high->link-j+1); */
        reach = nc_upper_add(reach, offset);
        if (slides)
            reach = nc_upper_add(reach, size);
        /*@ assert reach_next: previous+offset+(slides ? size : 0) <= reach <=
              1e7+5e6*(pair->high->link-j+1); */
        /*@ assert trace_next: travel_trace{Pre}((nc_model*)m,(double*)start,(double*)goal,
              pair->high->link+1,seed,j,reach,rate,drift); */
    }
    pair->rate = rate;
    pair->drift = drift;
}

/* shape_parameters_valid as a conjunction over the kind, so that a proof moving it across a
 * write can split it into cells. */
/*@ predicate motion_shape_cases{L}(nc_shape *s) =
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE || s->kind == NC_BOX ||
        s->kind == NC_CYLINDER || s->kind == NC_CONVEX) &&
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
        shape_coordinate_vector(s->a+0) && shape_coordinate_vector(s->b+0) &&
        shape_extent(s->radius)) &&
      (s->kind == NC_BOX ==> \forall integer j; 0 <= j < 3 ==> shape_extent(s->half_extents[j])) &&
      (s->kind == NC_CYLINDER ==> shape_extent(s->radius) && shape_extent(s->half_extents[2])) &&
      (s->kind == NC_CONVEX ==> readable_convex_vertices(s) &&
        \forall integer row; 0 <= row < s->mesh.vertex_count ==>
          shape_coordinate_vector(s->mesh.vertices[row]+0));
    lemma motion_shape_valid{L}: \forall nc_shape *s;
      motion_shape_cases(s) ==> shape_parameters_valid(s);
    lemma motion_shape_cases_intro{L}: \forall nc_shape *s;
      shape_parameters_valid(s) ==> motion_shape_cases(s);
*/

/* The shape and pose that the search helpers read. Only finiteness and size are claimed for
 * their results. The pose is bounded rather than orthonormal: the search needs no more, and
 * pose_quality makes each transfer across a local write expensive. */
/*@ predicate motion_placed{L}(placed_shape *s) =
      \valid_read(s) && \initialized(&s->shape) && \initialized(s->world.r+(0..8)) &&
      \initialized(s->world.p+(0..2)) &&
      (\forall integer k; 0 <= k < 9 ==>
        \is_finite(s->world.r[k]) && \abs((real)s->world.r[k]) <= 1.01) &&
      (\forall integer k; 0 <= k < 3 ==>
        \is_finite(s->world.p[k]) && \abs((real)s->world.p[k]) <= 1e6) &&
      \valid_read(s->shape) && \initialized(s->shape) &&
      motion_shape_cases((nc_shape*)s->shape) &&
      \separated(s->shape,&__fc_errno) && \separated(&s->world,&__fc_errno) &&
      (s->shape->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->shape->mesh.vertex_count ==>
        \separated(s->shape->mesh.vertices[j]+(0..2),&__fc_errno));
    predicate motion_direction{L}(double *d, real bound) =
      \initialized(d+(0..2)) &&
      \forall integer i; 0 <= i < 3 ==> \is_finite(d[i]) && \abs((real)d[i]) <= bound;
    predicate vec_cells{L}(double *d, real bound) =
      \initialized(&d[0]) && \initialized(&d[1]) && \initialized(&d[2]) &&
      \is_finite(d[0]) && \is_finite(d[1]) && \is_finite(d[2]) &&
      \abs((real)d[0]) <= bound && \abs((real)d[1]) <= bound && \abs((real)d[2]) <= bound;
    predicate motion_output{L}(placed_shape *s, double *out) =
      \separated(out+(0..2),s) && \separated(out+(0..2),s->shape) &&
      \separated(out+(0..2),&__fc_errno) &&
      (s->shape->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->shape->mesh.vertex_count ==>
        \separated(out+(0..2),s->shape->mesh.vertices[j]+(0..2)));
    predicate motion_apart{L}(placed_shape *s, double *out) =
      \separated(out+(0..2),s) && \separated(out+(0..2),s->shape) &&
      \separated(out+(0..2),&__fc_errno) &&
      (s->shape->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->shape->mesh.vertex_count ==>
        \separated(out+(0..2),s->shape->mesh.vertices[j]+(0..2)));
*/

/* Stated over \abs and \sqrt so that the provers do not apply them to every product. */
/*@ lemma motion_square_lower: \forall real x, c;
      0 <= c <= \abs(x) ==> c*c <= \abs(x)*\abs(x);
    lemma motion_abs_from_square: \forall real x, c;
      0 <= c && \abs(x)*\abs(x) <= c*c ==> \abs(x) <= c;
    lemma motion_root_lower: \forall real a, s; 0 <= a && 0 <= s && a*a <= s ==> a <= \sqrt(s);
*/

/*@ requires \valid_read(r+(0..8)) && \initialized(r+(0..8)) &&
      (\forall integer k; 0 <= k < 9 ==> \is_finite(r[k]) && \abs((real)r[k]) <= 1.01);
    requires \valid_read(d+(0..2)) && motion_direction((double*)d,2);
    requires \valid(l+(0..2)) && \separated(l+(0..2),r+(0..8)) && \separated(l+(0..2),d+(0..2));
    terminates \true; exits \false;
    assigns l[0..2];
    ensures local_range: motion_direction(l,6.1);
*/
static void local_direction(const double *r, const double d[3], double l[3]) {
    /*@ loop invariant 0 <= i <= 3;
        loop invariant local_built: \forall integer k; 0 <= k < i ==>
          \initialized(&l[k]) && \is_finite(l[k]) && \abs((real)l[k]) <= 6.1;
        loop invariant local_frame: (\forall integer k; 0 <= k < 9 ==> -1.01 <= r[k] <= 1.01) &&
          -2 <= d[0] <= 2 && -2 <= d[1] <= 2 && -2 <= d[2] <= 2;
        loop assigns i, l[0..2];
        loop variant 3-i;
    */
    for (int i = 0; i < 3; i++) {
        const double x = r[i] * d[0], y = r[3 + i] * d[1], z = r[6 + i] * d[2];
        /*@ assert local_x: \is_finite(x) && -2.03 <= x <= 2.03; */
        /*@ assert local_y: \is_finite(y) && -2.03 <= y <= 2.03; */
        /*@ assert local_z: \is_finite(z) && -2.03 <= z <= 2.03; */
        const double xy = x + y;
        /*@ assert local_pair: \is_finite(xy) && -4.07 <= xy <= 4.07; */
        l[i] = xy + z;
    }
}

/*@ requires \valid_read(shape) && \initialized(shape) && \separated(shape,&__fc_errno);
    requires shape_coordinate_vector((double*)shape->a) &&
      shape_coordinate_vector((double*)shape->b);
    requires \valid_read(l+(0..2)) && motion_direction((double*)l,6.1) &&
      \separated(l+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns \nothing;
    ensures round_end_choice: \result == &shape->a[0] || \result == &shape->b[0];
*/
static const double *round_end(const nc_shape *shape, const double l[3]) {
    /*@ assert round_init: \initialized(&shape->a[0]+(0..2)) && \initialized(&shape->b[0]+(0..2)); */
    return shape->kind == NC_CAPSULE && nc_dot(l, shape->b) < nc_dot(l, shape->a) ? shape->b
                                                                                  : shape->a;
}

/*@ requires \valid_read(shape) && \initialized(shape) && \separated(shape,&__fc_errno);
    requires shape->kind == NC_SPHERE || shape->kind == NC_CAPSULE;
    requires shape_coordinate_vector((double*)shape->a) &&
      shape_coordinate_vector((double*)shape->b) && shape_extent(shape->radius);
    requires \valid_read(l+(0..2)) && motion_direction((double*)l,6.1) &&
      \separated(l+(0..2),&__fc_errno);
    requires \valid(p+(0..2)) && \separated(p+(0..2),shape) && \separated(p+(0..2),l+(0..2));
    terminates \true; exits \false;
    assigns p[0..2];
    ensures round_range: motion_direction(p,7.2e6);
*/
static void round_point(const nc_shape *shape, const double l[3], double p[3]) {
    /*@ assert round_inputs: -6.1 <= l[0] <= 6.1 && -6.1 <= l[1] <= 6.1 && -6.1 <= l[2] <= 6.1; */
    const double *end = NULL;
    end = round_end(shape, l);
    /*@ loop invariant 0 <= i <= 3;
        loop invariant round_built: \forall integer k; 0 <= k < i ==>
          \initialized(&p[k]) && \is_finite(p[k]) && \abs((real)p[k]) <= 7.2e6;
        loop invariant round_frame: -6.1 <= l[0] <= 6.1 && -6.1 <= l[1] <= 6.1 &&
          -6.1 <= l[2] <= 6.1 && \is_finite(shape->radius) && 0 <= shape->radius <= 1e6 &&
          \initialized(end+(0..2)) &&
          (\forall integer k; 0 <= k < 3 ==> \is_finite(end[k]) && -1e6 <= end[k] <= 1e6);
        loop assigns i, p[0..2];
        loop variant 3-i;
    */
    for (int i = 0; i < 3; i++) {
        const double scaled = shape->radius * l[i];
        /*@ assert round_scaled: \is_finite(scaled) && -6.2e6 <= scaled <= 6.2e6; */
        p[i] = end[i] - scaled;
    }
}

/*@ requires \is_finite(x) && \abs((real)x) <= 6.1 && \is_finite(y) && \abs((real)y) <= 6.1;
    terminates \true; exits \false;
    assigns \nothing;
    ensures radial_range: \is_finite(\result) && 0.0 <= \result <= 9;
    ensures radial_ratio: \result > 0.0 ==> 2e-162 <= (real)\result &&
      \abs((real)x) <= 10*(real)\result && \abs((real)y) <= 10*(real)\result;
*/
static double cylinder_radial(double x, double y) {
    /*@ assert cylinder_direction: -6.1 <= x <= 6.1 && -6.1 <= y <= 6.1; */
    const double squared = x * x + y * y;
    /*@ assert cylinder_squared: \is_finite(squared) && 0 <= (real)squared && (real)squared <= 75; */
    /*@ assert cylinder_gap: squared == 0.0 || 4e-324 <= squared; */
    /*@ assert cylinder_square_error:
          \abs((real)squared-((real)x*x+(real)y*y)) <= 3e-16*((real)x*x+(real)y*y)+1e-323; */
    double radial = 0.0;
    radial = sqrt(squared);
    /*@ assert cylinder_root_exact: \sqrt((real)squared)*\sqrt((real)squared) == (real)squared; */
    /*@ assert cylinder_root_error: \abs((real)radial-\sqrt((real)squared)) <=
          1.12e-16*\sqrt((real)squared)+1e-323; */
    /*@ assert cylinder_root_gap: squared == 0.0 || 2.2e-162 <= \sqrt((real)squared); */
    /*@ assert cylinder_radial_gap: radial > 0.0 ==> 2e-162 <= (real)radial; */
    /*@ assert cylinder_root_lower: radial > 0.0 ==> 0.9*\sqrt((real)squared) <= (real)radial; */
    /*@ assert cylinder_x_square: 2e-161 < \abs((real)x) ==> 4e-322 <= \abs((real)x)*\abs((real)x); */
    /*@ assert cylinder_x_sum: 2e-161 < \abs((real)x) ==>
          (0.9*\abs((real)x))*(0.9*\abs((real)x)) <= (real)squared; */
    /*@ assert cylinder_x_root: 2e-161 < \abs((real)x) ==> 0.9*\abs((real)x) <= \sqrt((real)squared); */
    /*@ assert cylinder_ratio_x: radial > 0.0 ==> \abs((real)x) <= 10*(real)radial; */
    /*@ assert cylinder_y_square: 2e-161 < \abs((real)y) ==> 4e-322 <= \abs((real)y)*\abs((real)y); */
    /*@ assert cylinder_y_sum: 2e-161 < \abs((real)y) ==>
          (0.9*\abs((real)y))*(0.9*\abs((real)y)) <= (real)squared; */
    /*@ assert cylinder_y_root: 2e-161 < \abs((real)y) ==> 0.9*\abs((real)y) <= \sqrt((real)squared); */
    /*@ assert cylinder_ratio_y: radial > 0.0 ==> \abs((real)y) <= 10*(real)radial; */
    return radial;
}

/*@ requires shape_extent(radius) && \is_finite(c) && \abs((real)c) <= 6.1;
    requires \is_finite(radial) && 2e-162 <= (real)radial <= 9 && \abs((real)c) <= 10*(real)radial;
    terminates \true; exits \false;
    assigns \nothing;
    ensures coordinate_range: \is_finite(\result) && \abs((real)\result) <= 1.0001e7;
*/
static double cylinder_coordinate(double radius, double c, double radial) {
    /*@ assert coordinate_inputs: -6.1 <= c <= 6.1 && 0.0 <= radius <= 1e6; */
    /*@ assert coordinate_up: (real)c*radius <= (10*(real)radial)*radius; */
    /*@ assert coordinate_lo: (-10*(real)radial)*radius <= (real)c*radius; */
    /*@ assert coordinate_cap: (real)radius*(10*(real)radial) <= 1e6*(10*(real)radial); */
    /*@ assert coordinate_exact: -1e7*(real)radial <= (real)radius*c <= 1e7*(real)radial; */
    const double x = radius * c;
    /*@ assert coordinate_product: \is_finite(x) && -6.2e6 <= x <= 6.2e6; */
    /*@ assert coordinate_rounded: \abs((real)x-(real)radius*c) <=
          1.12e-16*\abs((real)radius*c)+5e-324; */
    /*@ assert coordinate_scaled:
          -1.0000001e7*(real)radial <= (real)x <= 1.0000001e7*(real)radial; */
    /*@ assert coordinate_upper: (real)x/(real)radial <= 1.0000001e7; */
    /*@ assert coordinate_lower: -1.0000001e7 <= (real)x/(real)radial; */
    const double q = x / radial;
    /*@ assert coordinate_quotient: \is_finite(q) && -1.0001e7 <= q <= 1.0001e7; */
    return q;
}

/*@ requires \valid_read(shape) && \initialized(shape);
    requires shape_extent(shape->radius) && shape_extent(shape->half_extents[2]);
    requires \valid_read(l+(0..2)) && motion_direction((double*)l,6.1);
    requires \valid(p+(0..2)) && \separated(p+(0..2),shape) && \separated(p+(0..2),l+(0..2));
    requires \initialized(p+(0..1)) && p[0] == 0.0 && p[1] == 0.0;
    terminates \true; exits \false;
    assigns p[0..2];
    ensures cylinder_range: motion_direction(p,1.1e7);
*/
static void cylinder_point(const nc_shape *shape, const double l[3], double p[3]) {
    double radial = 0.0;
    radial = cylinder_radial(l[0], l[1]);
    if (radial > 0.0) {
        double qx = 0.0, qy = 0.0;
        qx = cylinder_coordinate(shape->radius, l[0], radial);
        qy = cylinder_coordinate(shape->radius, l[1], radial);
        p[0] = -qx;
        p[1] = -qy;
    }
    p[2] = l[2] > 0.0 ? -shape->half_extents[2] : shape->half_extents[2];
}

/*@ requires \valid_read(shape) && \initialized(shape) && shape->kind == NC_CONVEX;
    requires readable_convex_vertices((nc_shape*)shape);
    requires \forall integer row; 0 <= row < shape->mesh.vertex_count ==>
      shape_coordinate_vector((double*)shape->mesh.vertices[row]);
    requires \valid_read(l+(0..2)) && motion_direction((double*)l,6.1);
    requires \valid(p+(0..2)) && \separated(p+(0..2),shape) && \separated(p+(0..2),l+(0..2)) &&
      (\forall integer row; 0 <= row < shape->mesh.vertex_count ==>
        \separated(p+(0..2),shape->mesh.vertices[row]+(0..2)));
    terminates \true; exits \false;
    assigns p[0..2];
    ensures convex_range: motion_direction(p,1e6);
*/
static void convex_point(const nc_shape *shape, const double l[3], double p[3]) {
    const double(*v)[3] = shape->mesh.vertices;
    double best = DBL_MAX;
    /*@ assert convex_direction: -6.1 <= l[0] <= 6.1 && -6.1 <= l[1] <= 6.1 && -6.1 <= l[2] <= 6.1; */
    uint32_t index = 0;
    /*@ loop invariant 0 <= i <= shape->mesh.vertex_count;
        loop invariant 0 <= index < shape->mesh.vertex_count;
        loop assigns i, best, index;
        loop variant shape->mesh.vertex_count-i;
    */
    for (uint32_t i = 0; i < shape->mesh.vertex_count; i++) {
        const double x = l[0] * v[i][0], y = l[1] * v[i][1], z = l[2] * v[i][2];
        /*@ assert convex_terms: \is_finite(x) && \is_finite(y) && \is_finite(z) &&
              -6.2e6 <= x <= 6.2e6 && -6.2e6 <= y <= 6.2e6 && -6.2e6 <= z <= 6.2e6; */
        const double xy = x + y;
        /*@ assert convex_pair: \is_finite(xy) && -1.24e7 <= xy <= 1.24e7; */
        const double value = xy + z;
        if (value < best) {
            best = value;
            index = i;
        }
    }
    /*@ loop invariant 0 <= i <= 3;
        loop invariant convex_copied: \forall integer k; 0 <= k < i ==>
          \initialized(&p[k]) && \is_finite(p[k]) && \abs((real)p[k]) <= 1e6;
        loop assigns i, p[0..2];
        loop variant 3-i;
    */
    for (int i = 0; i < 3; i++)
        p[i] = v[index][i];
}

/*@ requires \valid_read(t) && \initialized(t->r+(0..8)) && \initialized(t->p+(0..2));
    requires \forall integer k; 0 <= k < 9 ==> \is_finite(t->r[k]) && \abs((real)t->r[k]) <= 1.01;
    requires \forall integer k; 0 <= k < 3 ==> \is_finite(t->p[k]) && \abs((real)t->p[k]) <= 1e6;
    requires \valid_read(p+(0..2)) && motion_direction((double*)p,1.1e7);
    requires \valid(out+(0..2)) && \separated(out+(0..2),t) && \separated(out+(0..2),p+(0..2));
    terminates \true; exits \false;
    assigns out[0..2];
    ensures world_range: motion_direction(out,3.5e7);
*/
static void world_point(const nc_pose *t, const double p[3], double out[3]) {
    /*@ assert world_inputs: -1.1e7 <= p[0] <= 1.1e7 && -1.1e7 <= p[1] <= 1.1e7 &&
          -1.1e7 <= p[2] <= 1.1e7; */
    /*@ assert world_rows: \forall integer k; 0 <= k < 9 ==> -1.01 <= t->r[k] <= 1.01; */
    /*@ assert world_offset: \forall integer k; 0 <= k < 3 ==> -1e6 <= t->p[k] <= 1e6; */
    /*@ loop invariant 0 <= i <= 3;
        loop invariant world_built: \forall integer k; 0 <= k < i ==>
          \initialized(&out[k]) && \is_finite(out[k]) && \abs((real)out[k]) <= 3.5e7;
        loop invariant world_frame: -1.1e7 <= p[0] <= 1.1e7 && -1.1e7 <= p[1] <= 1.1e7 &&
          -1.1e7 <= p[2] <= 1.1e7 && (\forall integer k; 0 <= k < 9 ==> -1.01 <= t->r[k] <= 1.01) &&
          (\forall integer k; 0 <= k < 3 ==> -1e6 <= t->p[k] <= 1e6);
        loop assigns i, out[0..2];
        loop variant 3-i;
    */
    for (int i = 0; i < 3; i++) {
        const double x = t->r[3 * i] * p[0], y = t->r[3 * i + 1] * p[1], z = t->r[3 * i + 2] * p[2];
        /*@ assert world_terms: \is_finite(x) && \is_finite(y) && \is_finite(z) &&
              -1.12e7 <= x <= 1.12e7 && -1.12e7 <= y <= 1.12e7 && -1.12e7 <= z <= 1.12e7; */
        const double xy = x + y;
        /*@ assert world_pair: \is_finite(xy) && -2.25e7 <= xy <= 2.25e7; */
        const double xyz = xy + z;
        /*@ assert world_rotated: \is_finite(xyz) && -3.37e7 <= xyz <= 3.37e7; */
        out[i] = xyz + t->p[i];
    }
}

/*@ requires \valid_read(shape) && \initialized(shape) && \separated(shape,&__fc_errno);
    requires shape_parameters_valid((nc_shape*)shape);
    requires shape->kind == NC_CONVEX ==> \forall integer j; 0 <= j < shape->mesh.vertex_count ==>
      \separated(p+(0..2),shape->mesh.vertices[j]+(0..2));
    requires \valid_read(l+(0..2)) && motion_direction((double*)l,6.1) &&
      \separated(l+(0..2),&__fc_errno);
    requires \valid(p+(0..2)) && \separated(p+(0..2),shape) && \separated(p+(0..2),l+(0..2));
    requires \initialized(p+(0..1)) && p[0] == 0.0 && p[1] == 0.0;
    terminates \true; exits \false;
    assigns p[0..2];
    ensures shape_range: motion_direction(p,1.1e7);
*/
static void shape_point(const nc_shape *shape, const double l[3], double p[3]) {
    switch (shape->kind) {
    case NC_SPHERE:
    case NC_CAPSULE:
        /*@ assert round_shape: shape_coordinate_vector((double*)shape->a) &&
              shape_coordinate_vector((double*)shape->b) && shape_extent(shape->radius); */
        round_point(shape, l, p);
        break;
    case NC_BOX:
        /*@ assert box_shape: \forall integer j; 0 <= j < 3 ==> shape_extent(shape->half_extents[j]); */
        /*@ loop invariant 0 <= i <= 3;
            loop invariant box_frame: \forall integer j; 0 <= j < 3 ==>
              shape_extent(shape->half_extents[j]) && -6.1 <= l[j] <= 6.1;
            loop invariant \forall integer k; 0 <= k < i ==>
              \initialized(&p[k]) && \is_finite(p[k]) && \abs((real)p[k]) <= 1e6;
            loop assigns i, p[0..2];
            loop variant 3-i;
        */
        for (int i = 0; i < 3; i++)
            p[i] = l[i] > 0.0 ? -shape->half_extents[i] : shape->half_extents[i];
        break;
    case NC_CYLINDER:
        /*@ assert cylinder_shape: shape_extent(shape->radius) && shape_extent(shape->half_extents[2]); */
        cylinder_point(shape, l, p);
        break;
    default:
        /*@ assert convex_shape: shape->kind == NC_CONVEX && readable_convex_vertices((nc_shape*)shape) &&
              \forall integer row; 0 <= row < shape->mesh.vertex_count ==>
                shape_coordinate_vector((double*)shape->mesh.vertices[row]); */
        convex_point(shape, l, p);
    }
}

/*@ requires motion_placed((placed_shape*)s);
    requires \valid_read(d+(0..2)) && motion_direction((double*)d,2) &&
      \separated(d+(0..2),&__fc_errno);
    requires \valid(out+(0..2)) && motion_output((placed_shape*)s,out) &&
      \separated(out+(0..2),d+(0..2));
    terminates \true; exits \false;
    assigns out[0..2];
    ensures lowest_range: motion_direction(out,3.5e7);
*/
/* Point of the shape with the smallest projection on a unit direction. */
static void lowest_point(const placed_shape *s, const double d[3], double out[3]) {
    const nc_shape *shape = s->shape;
    double l[3], p[3] = {0.0, 0.0, 0.0};
    /*@ assert placed_apart: \separated(shape,l+(0..2)) && (shape->kind == NC_CONVEX ==>
          \forall integer j; 0 <= j < shape->mesh.vertex_count ==>
            \separated(shape->mesh.vertices[j]+(0..2),l+(0..2))); */
    local_direction(s->world.r, d, l);
    /*@ assert placed_direction: motion_direction(&l[0],6.1); */
    /*@ assert placed_valid: \valid_read(shape); */
    /*@ assert placed_init: \initialized(shape); */
    /*@ assert placed_errno: \separated(shape,&__fc_errno); */
    /*@ assert placed_kind: shape->kind == NC_SPHERE || shape->kind == NC_CAPSULE ||
          shape->kind == NC_BOX || shape->kind == NC_CYLINDER || shape->kind == NC_CONVEX; */
    /*@ assert placed_round: shape->kind == NC_SPHERE || shape->kind == NC_CAPSULE ==>
          shape_coordinate_vector((double*)shape->a) && shape_coordinate_vector((double*)shape->b) &&
          shape_extent(shape->radius); */
    /*@ assert placed_box: shape->kind == NC_BOX ==>
          \forall integer j; 0 <= j < 3 ==> shape_extent(shape->half_extents[j]); */
    /*@ assert placed_cylinder: shape->kind == NC_CYLINDER ==>
          shape_extent(shape->radius) && shape_extent(shape->half_extents[2]); */
    /*@ assert placed_convex: shape->kind == NC_CONVEX ==>
          \forall integer row; 0 <= row < shape->mesh.vertex_count ==>
            shape_coordinate_vector((double*)shape->mesh.vertices[row]); */
    /*@ assert placed_descriptor: shape_parameters_numeric((nc_shape*)shape); */
    /*@ assert placed_storage: shape->kind == NC_CONVEX ==> readable_convex_vertices((nc_shape*)shape); */
    /*@ assert placed_shape: shape_parameters_valid((nc_shape*)shape); */
    shape_point(shape, l, p);
    /*@ assert placed_world: \initialized(s->world.r+(0..8)) && \initialized(s->world.p+(0..2)); */
    /*@ assert placed_pose: \forall integer k; 0 <= k < 9 ==>
          \is_finite(s->world.r[k]) && \abs((real)s->world.r[k]) <= 1.01; */
    /*@ assert placed_offset: \forall integer k; 0 <= k < 3 ==>
          \is_finite(s->world.p[k]) && \abs((real)s->world.p[k]) <= 1e6; */
    world_point(&s->world, p, out);
}

/*@ requires \valid(point+(0..2)) && \valid_read(p+(0..2)) && \valid_read(q+(0..2));
    requires \separated(point+(0..2),p+(0..2)) && \separated(point+(0..2),q+(0..2));
    requires motion_direction((double*)p,3.5e7) && motion_direction((double*)q,3.5e7);
    requires gap_keep_apart: \separated(point+(0..2),keep+(0..2));
    requires motion_direction(keep,2);
    terminates \true; exits \false;
    assigns point[0..2];
    ensures difference_point_range: motion_direction(point,7e7);
    ensures difference_point_kept: motion_direction(keep,2);
*/
static void difference_point(double point[3], const double p[3], const double q[3])
/*@ ghost (double *keep) */ {
    /*@ loop invariant 0 <= i <= 3;
        loop invariant gap_built: \forall integer k; 0 <= k < i ==>
          \initialized(&point[k]) && \is_finite(point[k]) && \abs((real)point[k]) <= 7e7;
        loop invariant gap_frame: motion_direction((double*)p,3.5e7) && motion_direction((double*)q,3.5e7);
        loop invariant gap_kept: motion_direction(keep,2);
        loop assigns i, point[0..2];
        loop variant 3-i;
    */
    for (int i = 0; i < 3; i++) {
        /*@ assert gap_terms: -3.5e7 <= p[i] <= 3.5e7 && -3.5e7 <= q[i] <= 3.5e7; */
        const double difference = p[i] - q[i];
        /*@ assert gap_difference: \is_finite(difference) && -7e7 <= difference <= 7e7; */
        point[i] = difference;
    }
}

/* Approximate gap between the projections of a and b on a unit direction, and the point
 * of a - b that defines it. */
/*@ requires motion_placed((placed_shape*)a) && motion_placed((placed_shape*)b);
    requires \valid_read(d+(0..2)) && motion_direction((double*)d,2) &&
      \separated(d+(0..2),&__fc_errno);
    requires \valid(point+(0..2)) && \separated(point+(0..2),d+(0..2));
    requires motion_apart((placed_shape*)a,point);
    requires motion_apart((placed_shape*)b,point);
    terminates \true; exits \false;
    assigns point[0..2];
    ensures gap_point: motion_direction(point,7e7);
    ensures gap_value: \is_finite(\result) && -5e8 <= \result <= 5e8;
*/
static double projected_gap(const placed_shape *a, const placed_shape *b, const double d[3],
                            double point[3]) {
    /* Negated through locals: WP mistypes the negation of a double read from memory. */
    const double d0 = d[0], d1 = d[1], d2 = d[2];
    const double opposite[3] = {-d0, -d1, -d2};
    double p[3], q[3];
    /*@ assert gap_opposite: motion_direction(&opposite[0],2); */
    /*@ assert gap_first: motion_placed((placed_shape*)a) && motion_output((placed_shape*)a,&p[0]); */
    lowest_point(a, d, p);
    /*@ assert gap_second: motion_placed((placed_shape*)b); */
    /*@ assert gap_second_output: motion_output((placed_shape*)b,&q[0]); */
    lowest_point(b, opposite, q);
    /*@ assert gap_inputs: motion_direction(&p[0],3.5e7) && motion_direction(&q[0],3.5e7); */
    difference_point(point, p, q) /*@ ghost ((double*)d) */;
    /*@ assert gap_after: motion_direction((double*)d,2) && motion_direction(point,7e7); */
    /*@ assert gap_cells: \abs((real)d[0]) <= 2 && \abs((real)d[1]) <= 2 && \abs((real)d[2]) <= 2 &&
          \abs((real)point[0]) <= 7e7 && \abs((real)point[1]) <= 7e7 &&
          \abs((real)point[2]) <= 7e7; */
    /*@ assert gap_term_x: \abs((real)d[0]*point[0]) <= 1.4e8; */
    /*@ assert gap_term_y: \abs((real)d[1]*point[1]) <= 1.4e8; */
    /*@ assert gap_term_z: \abs((real)d[2]*point[2]) <= 1.4e8; */
    /*@ assert gap_term_sum: \abs((real)d[0]*point[0])+\abs((real)d[1]*point[1])+
          \abs((real)d[2]*point[2]) <= 4.2e8; */
    return nc_dot(d, point);
}

/*@ requires \is_finite(c) && \is_finite(length) && 1e-9 < length <= 2e50;
    requires \abs((real)c)*\abs((real)c) <= (1.01*(real)length)*(1.01*(real)length);
    terminates \true; exits \false;
    assigns \nothing;
    ensures unit_range: \is_finite(\result) && \abs((real)\result) <= 1.02;
*/
static double unit_component(double c, double length) {
    /*@ assert unit_abs: \abs((real)c) <= 1.01*(real)length; */
    /*@ assert unit_upper: (real)c/(real)length <= 1.01; */
    /*@ assert unit_lower: -1.01 <= (real)c/(real)length; */
    return c / length;
}

/*@ requires \is_finite(w) && -7.1e7 <= w <= 7.1e7 && \is_finite(v) && -7.1e7 <= v <= 7.1e7;
    terminates \true; exits \false;
    assigns \nothing;
    ensures difference_range: \is_finite(\result) && \abs((real)\result) <= 1.43e8;
    ensures difference_rounding: \abs(\result-((real)w-v)) <= 1.12e-16*\abs((real)w-v)+5e-324;
*/
static double search_difference(double w, double v) {
    return w - v;
}

/*@ requires \is_finite(t) && 0 <= t <= 1 && \is_finite(e) && -1.43e8 <= e <= 1.43e8;
    terminates \true; exits \false;
    assigns \nothing;
    ensures product_range: \is_finite(\result) && -1.44e8 <= \result <= 1.44e8;
    ensures product_rounding: \abs(\result-(real)t*e) <= 1.12e-16*\abs((real)t*e)+5e-324;
*/
static double search_product(double t, double e) {
    /*@ assert product_up: (real)e*t <= 1.43e8*t; */
    /*@ assert product_lo: (-1.43e8)*t <= (real)e*t; */
    return t * e;
}

/*@ requires \is_finite(v) && -7.1e7 <= v <= 7.1e7 && \is_finite(te) && -1.44e8 <= te <= 1.44e8;
    terminates \true; exits \false;
    assigns \nothing;
    ensures sum_range: \is_finite(\result);
    ensures sum_rounding: \abs(\result-((real)v+te)) <= 1.12e-16*\abs((real)v+te)+5e-324;
*/
static double search_sum(double v, double te) {
    return v + te;
}

/* One coordinate of v + t (w - v): between v and w, so within the bound of both, up to
 * rounding. w is ghost because e already carries it. */
/*@ requires \is_finite(v) && \abs((real)v) <= 7.1e7 && \is_finite(w) && \abs((real)w) <= 7e7;
    requires \is_finite(t) && 0 <= t <= 1;
    requires \is_finite(e) && \abs((real)e) <= 1.43e8 &&
      \abs(e-((real)w-v)) <= 1.12e-16*\abs((real)w-v)+5e-324;
    terminates \true; exits \false;
    assigns \nothing;
    ensures moved_range: \is_finite(\result) && \abs((real)\result) <= \max(\abs((real)v),7e7)+1;
*/
static double search_moved(double v, double e, double t) /*@ ghost (double w) */ {
    /*@ assert moved_inputs: -7.1e7 <= v <= 7.1e7 && -1.43e8 <= e <= 1.43e8 && 0 <= t <= 1; */
    /*@ assert moved_up: ((real)w-v)*t <= (\max(\abs((real)v),7e7)-v)*t; */
    /*@ assert moved_lo: (-\max(\abs((real)v),7e7)-v)*t <= ((real)w-v)*t; */
    /*@ assert moved_rest: 0 <= (\max(\abs((real)v),7e7)-v)*(1-(real)t) &&
          0 <= (\max(\abs((real)v),7e7)+v)*(1-(real)t); */
    /*@ assert moved_exact: -\max(\abs((real)v),7e7) <= (real)v+(real)t*((real)w-v) <=
          \max(\abs((real)v),7e7); */
    /*@ assert moved_gap: \abs(e-((real)w-v)) <= 1.6e-8; */
    /*@ assert moved_scaled_up: (e-((real)w-v))*t <= 1.6e-8*t; */
    /*@ assert moved_scaled_lo: (-1.6e-8)*t <= (e-((real)w-v))*t; */
    /*@ assert moved_error: \abs((real)t*e-(real)t*((real)w-v)) <= 1.6e-8; */
    double te = 0.0;
    te = search_product(t, e);
    double moved = 0.0;
    moved = search_sum(v, te);
    return moved;
}

/* The state of the direction search: start d, point v closest to the origin found so far,
 * step e from v to the new point w. */
typedef struct {
    double d[3], v[3], e[3], w[3];
} search_state;

/*@ predicate search_outside(search_state *s, double *keep) = \separated(s,keep+(0..2)); */

/* The writes of the search loop go through these helpers. Each one keeps, across its own
 * stores, where the separation is a hypothesis, the shape facts of both operands (ghost a and
 * b), the range of direction (ghost keep) and the ranges of the fields that are still read,
 * so that the loop never moves a fact across a write. */
/*@ requires kb == 2 || kb == 64;
    requires \valid(s) && \separated(s,&__fc_errno);
    requires scaled_keep_apart: search_outside(s,keep);
    requires motion_direction(keep,kb);
    requires 0 <= step < SEARCH_STEPS && motion_direction(&s->v[0],7e7+step);
    requires \is_finite(length) && 1e-9 < length <= 2e50;
    requires \initialized(&s->d[0]+(0..2));
    requires \forall integer i; 0 <= i < 3 ==> \is_finite(s->d[i]) &&
      \abs((real)s->d[i])*\abs((real)s->d[i]) <= (1.01*(real)length)*(1.01*(real)length);
    requires motion_placed(a);
    requires motion_placed(b);
    requires motion_apart(a,&s->d[0]);
    requires motion_apart(b,&s->d[0]);
    terminates \true; exits \false;
    assigns s->d[0..2];
    ensures scaled_range: motion_direction(&s->d[0],1.02);
    ensures scaled_vector: motion_direction(&s->v[0],7e7+step);
    ensures scaled_kept: motion_direction(keep,kb);
    ensures scaled_first: motion_placed(a);
    ensures scaled_second: motion_placed(b);
*/
static void scale_direction(search_state *s, double length)
/*@ ghost (double *keep, int kb, int step, placed_shape *a, placed_shape *b) */ {
    double unit = 0.0;
    unit = unit_component(s->d[0], length);
    s->d[0] = unit;
    unit = unit_component(s->d[1], length);
    s->d[1] = unit;
    unit = unit_component(s->d[2], length);
    s->d[2] = unit;
}

/* projected_gap of the state's d into its w. projected_gap's locals do not reach this
 * function's memory, so the kept facts cross only the write of w. */
/*@ requires kb == 2 || kb == 64;
    requires \valid(s) && \separated(s,&__fc_errno);
    requires search_keep_apart: search_outside(s,keep);
    requires search_keep_range: motion_direction(keep,kb);
    requires 0 <= step < SEARCH_STEPS && motion_direction(&s->v[0],7e7+step);
    requires motion_direction(&s->d[0],1.02);
    requires motion_placed((placed_shape*)a);
    requires motion_placed((placed_shape*)b);
    requires motion_apart((placed_shape*)a,&s->w[0]);
    requires motion_apart((placed_shape*)b,&s->w[0]);
    terminates \true; exits \false;
    assigns s->w[0..2];
    ensures search_point: motion_direction(&s->w[0],7e7);
    ensures search_value: \is_finite(\result) && -5e8 <= \result <= 5e8;
    ensures search_start: motion_direction(&s->d[0],1.02);
    ensures search_vector: motion_direction(&s->v[0],7e7+step);
    ensures search_kept: motion_direction(keep,kb);
    ensures search_first: motion_placed((placed_shape*)a);
    ensures search_second: motion_placed((placed_shape*)b);
*/
static double search_gap(const placed_shape *a, const placed_shape *b, search_state *s)
/*@ ghost (double *keep, int kb, int step) */ {
    double gap = 0.0;
    gap = projected_gap(a, b, s->d, s->w);
    return gap;
}

/*@ requires \valid(direction+(0..2)) && \valid_read(s);
    requires best_apart: search_outside((search_state*)s,direction);
    requires 0 <= step < SEARCH_STEPS && motion_direction((double*)&s->v[0],7e7+step);
    requires motion_direction((double*)&s->d[0],1.02);
    requires motion_direction((double*)&s->w[0],7e7);
    requires motion_placed(a);
    requires motion_placed(b);
    requires motion_apart(a,direction);
    requires motion_apart(b,direction);
    terminates \true; exits \false;
    assigns direction[0..2];
    ensures best_range: motion_direction(direction,2);
    ensures best_start: motion_direction((double*)&s->d[0],1.02);
    ensures best_vector: motion_direction((double*)&s->v[0],7e7+step);
    ensures best_point: motion_direction((double*)&s->w[0],7e7);
    ensures best_first: motion_placed(a);
    ensures best_second: motion_placed(b);
*/
static void copy_best(double direction[3], const search_state *s)
/*@ ghost (int step, placed_shape *a, placed_shape *b) */ {
    direction[0] = s->d[0];
    direction[1] = s->d[1];
    direction[2] = s->d[2];
}

/*@ requires kb == 2 || kb == 64;
    requires \valid(s);
    requires point_keep_apart: search_outside(s,keep);
    requires motion_direction(keep,kb);
    requires 0 <= step < SEARCH_STEPS && motion_direction(&s->w[0],7e7);
    requires motion_placed(a);
    requires motion_placed(b);
    requires motion_apart(a,&s->v[0]);
    requires motion_apart(b,&s->v[0]);
    terminates \true; exits \false;
    assigns s->v[0..2];
    ensures point_range: motion_direction(&s->v[0],7e7+step+1);
    ensures point_cells: \initialized(&s->v[0]+(0..2)) && \is_finite(s->v[0]) && \is_finite(s->v[1]) &&
      \is_finite(s->v[2]) && -7.1e7 <= s->v[0] <= 7.1e7 && -7.1e7 <= s->v[1] <= 7.1e7 &&
      -7.1e7 <= s->v[2] <= 7.1e7;
    ensures point_kept: motion_direction(keep,kb);
    ensures point_first: motion_placed(a);
    ensures point_second: motion_placed(b);
*/
static void set_vector(search_state *s)
/*@ ghost (double *keep, int kb, int step, placed_shape *a, placed_shape *b) */ {
    s->v[0] = s->w[0];
    s->v[1] = s->w[1];
    s->v[2] = s->w[2];
}

/*@ predicate motion_difference(real e, real w, real v) =
      \is_finite((double)e) && \abs(e) <= 1.43e8 && \abs(e-(w-v)) <= 1.12e-16*\abs(w-v)+5e-324;
*/

/*@ requires kb == 2 || kb == 64;
    requires \valid(s);
    requires difference_keep_apart: search_outside(s,keep);
    requires motion_direction(keep,kb);
    requires difference_start: 0 <= step < SEARCH_STEPS && motion_direction(&s->v[0],7e7+step);
    requires motion_direction(&s->w[0],7e7);
    requires motion_placed(a);
    requires motion_placed(b);
    requires motion_apart(a,&s->e[0]);
    requires motion_apart(b,&s->e[0]);
    terminates \true; exits \false;
    assigns s->e[0..2];
    ensures difference_vector: motion_direction(&s->e[0],1.43e8);
    ensures difference_terms: motion_difference(s->e[0],s->w[0],s->v[0]) &&
      motion_difference(s->e[1],s->w[1],s->v[1]) && motion_difference(s->e[2],s->w[2],s->v[2]);
    ensures difference_value: motion_direction(&s->v[0],7e7+step);
    ensures difference_cells: \initialized(&s->e[0]+(0..2)) && \is_finite(s->e[0]) && \is_finite(s->e[1]) &&
      \is_finite(s->e[2]) && -1.43e8 <= s->e[0] <= 1.43e8 && -1.43e8 <= s->e[1] <= 1.43e8 &&
      -1.43e8 <= s->e[2] <= 1.43e8 &&
      \initialized(&s->v[0]+(0..2)) && \is_finite(s->v[0]) && \is_finite(s->v[1]) &&
      \is_finite(s->v[2]) && -7.1e7 <= s->v[0] <= 7.1e7 && -7.1e7 <= s->v[1] <= 7.1e7 &&
      -7.1e7 <= s->v[2] <= 7.1e7;
    ensures difference_point: motion_direction(&s->w[0],7e7);
    ensures difference_kept: motion_direction(keep,kb);
    ensures difference_first: motion_placed(a);
    ensures difference_second: motion_placed(b);
*/
static void difference_vector(search_state *s)
/*@ ghost (double *keep, int kb, int step, placed_shape *a, placed_shape *b) */ {
    double difference = 0.0;
    difference = search_difference(s->w[0], s->v[0]);
    s->e[0] = difference;
    difference = search_difference(s->w[1], s->v[1]);
    s->e[1] = difference;
    difference = search_difference(s->w[2], s->v[2]);
    s->e[2] = difference;
}

/*@ requires kb == 2 || kb == 64;
    requires \valid(s);
    requires moved_keep_apart: search_outside(s,keep);
    requires motion_direction(keep,kb);
    requires 0 <= step < SEARCH_STEPS && motion_direction(&s->v[0],7e7+step);
    requires motion_direction(&s->e[0],1.43e8) && motion_direction(&s->w[0],7e7);
    requires \is_finite(t) && 0 <= t <= 1;
    requires motion_difference(s->e[0],s->w[0],s->v[0]) &&
      motion_difference(s->e[1],s->w[1],s->v[1]) && motion_difference(s->e[2],s->w[2],s->v[2]);
    requires motion_placed(a);
    requires motion_placed(b);
    requires motion_apart(a,&s->v[0]);
    requires motion_apart(b,&s->v[0]);
    terminates \true; exits \false;
    assigns s->v[0..2];
    ensures moved_vector: motion_direction(&s->v[0],7e7+step+1);
    ensures moved_cells: \initialized(&s->v[0]+(0..2)) && \is_finite(s->v[0]) && \is_finite(s->v[1]) &&
      \is_finite(s->v[2]) && -7.1e7 <= s->v[0] <= 7.1e7 && -7.1e7 <= s->v[1] <= 7.1e7 &&
      -7.1e7 <= s->v[2] <= 7.1e7;
    ensures moved_kept: motion_direction(keep,kb);
    ensures moved_first: motion_placed(a);
    ensures moved_second: motion_placed(b);
*/
static void move_vector(search_state *s, double t)
/*@ ghost (double *keep, int kb, int step, placed_shape *a, placed_shape *b) */ {
    double moved = 0.0;
    moved = search_moved(s->v[0], s->e[0], t) /*@ ghost (s->w[0]) */;
    s->v[0] = moved;
    /*@ assert moved_x: \is_finite(s->v[0]) && \abs((real)s->v[0]) <= 7e7+step+1; */
    /*@ assert moved_next: motion_difference(s->e[1],s->w[1],s->v[1]) &&
          motion_difference(s->e[2],s->w[2],s->v[2]) && \is_finite(s->w[1]) &&
          \abs((real)s->w[1]) <= 7e7 && \is_finite(s->w[2]) && \abs((real)s->w[2]) <= 7e7 &&
          \is_finite(s->v[1]) && \abs((real)s->v[1]) <= 7.1e7 &&
          \is_finite(s->v[2]) && \abs((real)s->v[2]) <= 7.1e7; */
    moved = search_moved(s->v[1], s->e[1], t) /*@ ghost (s->w[1]) */;
    s->v[1] = moved;
    /*@ assert moved_y: \is_finite(s->v[0]) && \abs((real)s->v[0]) <= 7e7+step+1 &&
          \is_finite(s->v[1]) && \abs((real)s->v[1]) <= 7e7+step+1; */
    /*@ assert moved_last: motion_difference(s->e[2],s->w[2],s->v[2]) && \is_finite(s->w[2]) &&
          \abs((real)s->w[2]) <= 7e7 && \is_finite(s->v[2]) && \abs((real)s->v[2]) <= 7.1e7; */
    moved = search_moved(s->v[2], s->e[2], t) /*@ ghost (s->w[2]) */;
    s->v[2] = moved;
}

/* Where along e the point closest to the origin lies, clamped to the segment. */
/*@ requires \valid_read(s) && \separated(s,&__fc_errno);
    requires \initialized(&s->e[0]+(0..2)) && \is_finite(s->e[0]) && \is_finite(s->e[1]) &&
      \is_finite(s->e[2]) && -1.43e8 <= s->e[0] <= 1.43e8 && -1.43e8 <= s->e[1] <= 1.43e8 &&
      -1.43e8 <= s->e[2] <= 1.43e8 &&
      \initialized(&s->v[0]+(0..2)) && \is_finite(s->v[0]) && \is_finite(s->v[1]) &&
      \is_finite(s->v[2]) && -7.1e7 <= s->v[0] <= 7.1e7 && -7.1e7 <= s->v[1] <= 7.1e7 &&
      -7.1e7 <= s->v[2] <= 7.1e7;
    requires \is_finite(squared) && 1e-18 < squared;
    terminates \true; exits \false;
    assigns \nothing;
    ensures fraction_range: \is_finite(\result) && 0 <= \result <= 1;
*/
static double step_fraction(const search_state *s, double squared) {
    double dot = 0.0;
    dot = nc_dot(s->v, s->e);
    const double toward = -dot;
    /*@ assert fraction_upper: (real)toward/(real)squared <= 3.2e118; */
    /*@ assert fraction_lower: -3.2e118 <= (real)toward/(real)squared; */
    return nc_clamp(toward / squared, 0.0, 1.0);
}

/* Whether the best gap is already large against the distance of v from the origin. */
/*@ requires \valid_read(s) && \separated(s,&__fc_errno);
    requires \is_finite(best);
    requires \initialized(&s->v[0]+(0..2)) && \is_finite(s->v[0]) && \is_finite(s->v[1]) &&
      \is_finite(s->v[2]) && -7.1e7 <= s->v[0] <= 7.1e7 && -7.1e7 <= s->v[1] <= 7.1e7 &&
      -7.1e7 <= s->v[2] <= 7.1e7;
    terminates \true; exits \false;
    assigns \nothing;
*/
static int search_done(double best, const search_state *s) {
    return best > 0.0 && best > 0.6 * nc_norm(s->v);
}

/*@ requires kb == 2 || kb == 64;
    requires \valid(s);
    requires start_keep_apart: search_outside(s,keep);
    requires motion_direction(keep,kb);
    requires 0 <= step < SEARCH_STEPS && motion_direction(&s->v[0],7e7+step+1);
    requires motion_placed(a);
    requires motion_placed(b);
    requires motion_apart(a,&s->d[0]);
    requires motion_apart(b,&s->d[0]);
    terminates \true; exits \false;
    assigns s->d[0..2];
    ensures start_range: motion_direction(&s->d[0],7e7+step+1);
    ensures start_vector: motion_direction(&s->v[0],7e7+step+1);
    ensures start_kept: motion_direction(keep,kb);
    ensures start_first: motion_placed(a);
    ensures start_second: motion_placed(b);
*/
static void copy_start(search_state *s)
/*@ ghost (double *keep, int kb, int step, placed_shape *a, placed_shape *b) */ {
    s->d[0] = s->v[0];
    s->d[1] = s->v[1];
    s->d[2] = s->v[2];
}

/* Search for a direction with a large gap, starting from the given one. A poor result costs
 * time or blocks the motion, but cannot make it clear: pair_gap measures the gap again. */
/*@ requires find_first: motion_placed((placed_shape*)a);
    requires find_second: motion_placed((placed_shape*)b);
    requires find_buffer: \valid(direction+(0..2)) && motion_direction(direction,64) &&
      motion_output((placed_shape*)a,direction) && motion_output((placed_shape*)b,direction);
    terminates \true; exits \false;
    assigns direction[0..2];
    ensures find_range: motion_direction(direction,2);
*/
static void find_direction(const placed_shape *a, const placed_shape *b, double direction[3]) {
    search_state s = {{direction[0], direction[1], direction[2]},
                      {0.0, 0.0, 0.0},
                      {0.0, 0.0, 0.0},
                      {0.0, 0.0, 0.0}};
    double best = -1.7976931348623157e308; /* -DBL_MAX, which WP cannot read in hexadecimal */
    /*@ assert find_entry_first: motion_placed((placed_shape*)a); */
    /*@ assert find_entry_second: motion_placed((placed_shape*)b); */
    /*@ assert find_locals_first: motion_apart((placed_shape*)a,&s.d[0]) &&
          motion_apart((placed_shape*)a,&s.v[0]) && motion_apart((placed_shape*)a,&s.e[0]) &&
          motion_apart((placed_shape*)a,&s.w[0]); */
    /*@ assert find_locals_second: motion_apart((placed_shape*)b,&s.d[0]) &&
          motion_apart((placed_shape*)b,&s.v[0]) && motion_apart((placed_shape*)b,&s.e[0]) &&
          motion_apart((placed_shape*)b,&s.w[0]); */
    /*@ assert find_state_apart: search_outside(&s,direction); */
    /*@ assert find_apart: motion_apart((placed_shape*)a,direction) &&
          motion_apart((placed_shape*)b,direction); */
    /*@ loop invariant 0 <= step <= SEARCH_STEPS;
        loop invariant find_vector: motion_direction(&s.v[0],7e7+step);
        loop invariant find_start: motion_direction(&s.d[0],7e7+step);
        loop invariant find_best: \is_finite(best);
        loop invariant find_unset: step == 0 ==> best <= -1e308;
        loop invariant find_result: (step == 0 ==> motion_direction(direction,64) &&
          (\forall integer i; 0 <= i < 3 ==> s.d[i] == direction[i])) &&
          (step > 0 ==> motion_direction(direction,2));
        loop invariant find_first: motion_placed((placed_shape*)a);
        loop invariant find_second: motion_placed((placed_shape*)b);
        loop assigns step, s, best, direction[0..2];
        loop variant SEARCH_STEPS-step;
    */
    for (int step = 0; step < SEARCH_STEPS; step++) {
        double length = 0.0;
        length = nc_norm(s.d);
        /*@ assert find_tiny: length <= 1.0000001e-9 ==>
              (real)s.d[0]*s.d[0]+(real)s.d[1]*s.d[1]+(real)s.d[2]*s.d[2] <= 4; */
        /*@ assert find_tiny_cells: length <= 1.0000001e-9 ==>
              \abs((real)s.d[0])*\abs((real)s.d[0]) <= 2*2 &&
              \abs((real)s.d[1])*\abs((real)s.d[1]) <= 2*2 &&
              \abs((real)s.d[2])*\abs((real)s.d[2]) <= 2*2; */
        /*@ assert find_small: length <= 1.0000001e-9 ==> \abs((real)s.d[0]) <= 2 &&
              \abs((real)s.d[1]) <= 2 && \abs((real)s.d[2]) <= 2; */
        /*@ assert find_small_cells: length <= 1.0000001e-9 && step == 0 ==>
              \abs((real)direction[0]) <= 2 && \abs((real)direction[1]) <= 2 &&
              \abs((real)direction[2]) <= 2; */
        /*@ assert find_small_result: length <= 1.0000001e-9 ==> motion_direction(direction,2); */
        if (!(length > 1e-9))
            break;
        /*@ assert find_square: \forall integer i; 0 <= i < 3 ==>
              \abs((real)s.d[i])*\abs((real)s.d[i]) <= (1.01*(real)length)*(1.01*(real)length); */
        /*@ ghost int kb = step == 0 ? 64 : 2; */
        scale_direction(
            &s, length) /*@ ghost (direction, kb, step, (placed_shape*)a, (placed_shape*)b) */;
        /*@ assert find_scaled_kept: (step == 0 ==> motion_direction(direction,64)) &&
              (step > 0 ==> motion_direction(direction,2)); */
        double gap = 0.0;
        gap = search_gap(a, b, &s) /*@ ghost (direction, kb, step) */;
        /*@ assert find_gap_kept: (step == 0 ==> motion_direction(direction,64)) &&
              (step > 0 ==> motion_direction(direction,2)); */
        /*@ assert find_first_copy: step == 0 ==> gap > best; */
        if (gap > best) {
            best = gap;
            copy_best(direction, &s) /*@ ghost (step, (placed_shape*)a, (placed_shape*)b) */;
        }
        /*@ assert find_copied: motion_direction(direction,2); */
        if (step == 0) {
            set_vector(&s) /*@ ghost (direction, 2, step, (placed_shape*)a, (placed_shape*)b) */;
        } else {
            /* Move v to the point closest to the origin on the segment from v to the new point. */
            double squared = 0.0, t = 0.0;
            difference_vector(
                &s) /*@ ghost (direction, 2, step, (placed_shape*)a, (placed_shape*)b) */;
            squared = nc_dot(s.e, s.e);
            if (!(squared > 1e-18))
                break;
            t = step_fraction(&s, squared);
            move_vector(&s,
                        t) /*@ ghost (direction, 2, step, (placed_shape*)a, (placed_shape*)b) */;
        }
        /*@ assert find_moved: motion_direction(direction,2); */
        if (search_done(best, &s))
            break;
        copy_start(&s) /*@ ghost (direction, 2, step, (placed_shape*)a, (placed_shape*)b) */;
        /*@ assert find_started: motion_direction(direction,2); */
    }
}

/* Upper bound on max(d.x) over low plus max(-d.x) over high. Below zero, the shapes are
 * disjoint. Also returns an upper bound on the size of `high`. */
/*@ predicate motion_ready{L}(placed_shape *s) =
      pose_quality(&s->world) && \valid_read(s->allowance+(0..1)) &&
      \initialized(s->allowance+(0..1));
    lemma motion_row_transfer{A,B}: \forall nc_pose *p, integer i,j;
      fk_pose_numeric_equal{A,B}(p) && 0 <= i < 3 && 0 <= j < 3 ==>
      pose_row_inner{A}(p,i,j) == pose_row_inner{B}(p,i,j);
    lemma motion_ready_transfer{A,B}: \forall placed_shape *s;
      motion_ready{A}(s) && fk_pose_numeric_equal{A,B}(\at(&s->world,A)) &&
      \at(\valid_read(&s->allowance[0]+(0..1)),B) &&
      \at(\initialized(&s->allowance[0]+(0..1)),B) ==> motion_ready{B}(s);
    predicate ready_carry{A,B}(placed_shape *s) =
      motion_ready{A}(s) && fk_pose_numeric_equal{A,B}(\at(&s->world,A)) &&
      \at(\valid_read(&s->allowance[0]+(0..1)),B) &&
      \at(\initialized(&s->allowance[0]+(0..1)),B);
    lemma ready_carried{A,B}: \forall placed_shape *s;
      ready_carry{A,B}(s) ==> motion_ready{B}(s);
    predicate motion_slot{L}(placed_shape *s, double *p) =
      \separated(p,s) && \separated(p,s->shape) && \separated(p,&__fc_errno) &&
      (s->shape->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->shape->mesh.vertex_count ==>
        \separated(p,s->shape->mesh.vertices[j]+(0..2)));
*/

/* Every cell of the inputs that the kept predicates read, apart from one written range: the
 * form in which a proof reads an input cell past a write. A ghost call derives it from the
 * separation of the range from the objects. */
/*@ predicate shape_cells_apart{L}(nc_shape *s, double *r, integer n) =
      \separated(&s->radius,r+(0..n-1)) &&
      (\forall integer i; 0 <= i < 9 ==> \separated(&s->local.r[i],r+(0..n-1))) &&
      (\forall integer i; 0 <= i < 3 ==> \separated(&s->local.p[i],r+(0..n-1)) &&
        \separated(&s->a[i],r+(0..n-1)) && \separated(&s->b[i],r+(0..n-1)) &&
        \separated(&s->half_extents[i],r+(0..n-1))) &&
      (s->kind == NC_CONVEX ==>
        \forall integer j, i; 0 <= j < s->mesh.vertex_count && 0 <= i < 3 ==>
          \separated((double*)s->mesh.vertices[j]+i,r+(0..n-1)));
    predicate inputs_cells_apart{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, double *r, integer n) =
      (\forall integer j; 0 <= j < 16 ==>
        (\forall integer i; 0 <= i < 9 ==> \separated(&m->joints[j].origin.r[i],r+(0..n-1))) &&
        (\forall integer i; 0 <= i < 3 ==> \separated(&m->joints[j].origin.p[i],r+(0..n-1)) &&
          \separated(&m->joints[j].axis[i],r+(0..n-1))) &&
        \separated(start+j,r+(0..n-1)) && \separated(goal+j,r+(0..n-1))) &&
      shape_cells_apart(low,r,n) && shape_cells_apart(high,r,n);
*/
/*@ ghost
  /@ requires row_cells_in: \separated(r+(0..n-1),row+(0..2));
     assigns \nothing;
     ensures row_cells_out: \forall integer i; 0 <= i < 3 ==> \separated(row+i,r+(0..n-1)); @/
  void row_cells_apart_of(double *r, int n, double *row) {
  }
  /@ requires shape_range_in: 1 <= n <= 8 && \separated(r+(0..n-1),s) &&
       (convex != 0 <==> s->kind == NC_CONVEX) && count == s->mesh.vertex_count &&
       v == s->mesh.vertices &&
       (convex != 0 ==> \forall integer j; 0 <= j < count ==>
         \separated(r+(0..n-1),(double*)v[j]+(0..2)));
     assigns \nothing;
     ensures shape_range_out: shape_cells_apart(s,r,n); @/
  void shape_cells_apart_of(nc_shape *s, double *r, int n, int convex, uint32_t count,
                            double (*v)[3]) {
    if (convex) {
      /@ loop invariant shape_range_index: 0 <= j <= count;
         loop invariant shape_range_rows: \forall integer k, i; 0 <= k < j && 0 <= i < 3 ==>
           \separated((double*)v[k]+i,r+(0..n-1));
         loop assigns j;
         loop variant count - j; @/
      for (uint32_t j = 0; j < count; j++)
        row_cells_apart_of(r, n, (double *)v[j]);
    }
  }
  /@ requires cells_range_in: 1 <= n <= 8 && \separated(r+(0..n-1),m) &&
       \separated(r+(0..n-1),start+(0..15)) && \separated(r+(0..n-1),goal+(0..15)) &&
       shape_cells_apart(low,r,n) && shape_cells_apart(high,r,n);
     assigns \nothing;
     ensures cells_range_out: inputs_cells_apart(m,start,goal,low,high,r,n); @/
  void inputs_cells_apart_of(nc_model *m, double *start, double *goal, nc_shape *low,
                             nc_shape *high, double *r, int n) {
  }
*/

/* The nine base cells one by one: the form check_pair carries from step to step. */
/*@ predicate base_cell{L}(double *c) =
      \initialized(c) && \is_finite(*c) && \abs((real)*c) <= 1.01;
    predicate base_rows{L}(double *b) =
      b != \null ==> (\valid_read(b+(0..8)) && \separated(b+(0..8),&__fc_errno) &&
        base_cell(b+0) && base_cell(b+1) && base_cell(b+2) && base_cell(b+3) &&
        base_cell(b+4) && base_cell(b+5) && base_cell(b+6) && base_cell(b+7) && base_cell(b+8));
*/
/*@ requires gap_in_1: motion_placed((placed_shape*)low);
    requires gap_in_2: motion_placed((placed_shape*)high);
    requires gap_in_3: motion_ready((placed_shape*)low);
    requires gap_in_4: motion_ready((placed_shape*)high);
    requires gap_in_5: \valid_read(d+(0..2)) && \initialized(d+(0..2)) && \separated(d+(0..2),&__fc_errno);
    requires gap_in_6: \is_finite(d[0]) && \is_finite(d[1]) && \is_finite(d[2]);
    requires gap_in_7: \valid(sum) && \valid(radius) && \separated(sum,radius);
    requires gap_in_8: \separated(sum,d+(0..2)) && \separated(radius,d+(0..2));
    requires gap_in_9: motion_slot((placed_shape*)low,sum) && motion_slot((placed_shape*)high,sum);
    requires gap_in_10: motion_slot((placed_shape*)low,radius) && motion_slot((placed_shape*)high,radius);
    requires gap_in_base: base_rows(base) && (base != \null ==>
      \separated(base+(0..8),sum) && \separated(base+(0..8),radius));
    requires gap_in_track: track != 0 ==> m->count <= 16 && \separated(sum,m) && \separated(radius,m) &&
      \separated(sum,start+(0..15)) && \separated(sum,goal+(0..15)) &&
      \separated(radius,start+(0..15)) && \separated(radius,goal+(0..15));
    requires gap_in_11: keep != 0 ==> joints_ready(m,n) && n <= 16 && \separated(sum,m) &&
      \separated(radius,m);
    terminates \true; exits \false;
    assigns *sum, *radius;
    ensures pair_gap_status: \result == 0 || \result == 1;
    ensures pair_gap_ready: \result == 1 ==> \initialized(sum) && \initialized(radius) &&
      \is_finite(*sum) && -1.4e10 <= *sum && \is_finite(*radius) && 0 <= *radius <= 5e6;
    ensures pair_gap_cover: \result == 1 ==> \exists real ul, ral, uh;
      projection_value_certificate{Pre}((nc_shape*)low->shape,\at(low->world,Pre),
        \at((real)d[0],Pre),\at((real)d[1],Pre),\at((real)d[2],Pre),
        \at((real)low->allowance[0],Pre),\at((real)low->allowance[1],Pre),ul,ral) &&
      projection_value_certificate{Pre}((nc_shape*)high->shape,\at(high->world,Pre),
        -\at((real)d[0],Pre),-\at((real)d[1],Pre),-\at((real)d[2],Pre),
        \at((real)high->allowance[0],Pre),\at((real)high->allowance[1],Pre),uh,*radius) &&
      ul+uh <= *sum;
    ensures pair_gap_first: motion_placed((placed_shape*)low);
    ensures pair_gap_second: motion_placed((placed_shape*)high);
    ensures pair_gap_ready_low: motion_ready((placed_shape*)low);
    ensures pair_gap_ready_high: motion_ready((placed_shape*)high);
    ensures pair_gap_joints: keep != 0 ==> joints_ready(m,n);
    ensures pair_gap_base: base_rows(base);
*/
static int pair_gap(const placed_shape *low, const placed_shape *high, const double d[3],
                    double *sum, double *radius)
/*@ ghost (nc_model *m, unsigned n, int keep, double *base, double *start, double *goal,
           int track) */
{
    int measured = 0;
    /*@ ghost
      if (track) {
        shape_cells_apart_of((nc_shape *)low->shape, sum, 1, low->shape->kind == NC_CONVEX,
                             low->shape->mesh.vertex_count, (double (*)[3])low->shape->mesh.vertices);
        shape_cells_apart_of((nc_shape *)high->shape, sum, 1, high->shape->kind == NC_CONVEX,
                             high->shape->mesh.vertex_count, (double (*)[3])high->shape->mesh.vertices);
        inputs_cells_apart_of(m, start, goal, (nc_shape *)low->shape, (nc_shape *)high->shape, sum, 1);
        shape_cells_apart_of((nc_shape *)low->shape, radius, 1, low->shape->kind == NC_CONVEX,
                             low->shape->mesh.vertex_count, (double (*)[3])low->shape->mesh.vertices);
        shape_cells_apart_of((nc_shape *)high->shape, radius, 1, high->shape->kind == NC_CONVEX,
                             high->shape->mesh.vertex_count, (double (*)[3])high->shape->mesh.vertices);
        inputs_cells_apart_of(m, start, goal, (nc_shape *)low->shape, (nc_shape *)high->shape, radius, 1);
      }
    */
    measured = nc_pair_projection(low->shape, &low->world, low->allowance, high->shape,
                                  &high->world, high->allowance, d, sum, radius);
    /*@ assert pair_gap_world: fk_pose_numeric_equal{Pre,Here}((nc_pose*)&low->world) &&
          fk_pose_numeric_equal{Pre,Here}((nc_pose*)&high->world) &&
          \initialized(low->allowance+(0..1)) && \initialized(high->allowance+(0..1)); */
    return measured;
}

/*@ requires \valid_read(pair) && \initialized(&pair->rate) && \initialized(&pair->drift);
    requires \is_finite(pair->rate) && 0 <= pair->rate <= 4e15;
    requires \is_finite(pair->drift) && 0 <= pair->drift <= 2;
    requires \is_finite(sum) && -1e11 <= sum <= 1e11;
    requires \is_finite(norm) && 0 <= norm <= 1e4;
    requires \is_finite(from) && \is_finite(to) && 0 <= from <= to <= 1;
    requires \is_finite(limit);
    terminates \true; exits \false; assigns \nothing;
    ensures interval_bound: \result != 0 ==>
      (real)sum+(((real)to-from)*pair->rate+pair->drift)*norm < limit;
*/
/* The guarantee rests on this test. If it holds for a sample in [from, to], the shapes
 * overlap by less than `limit` along the direction everywhere in that interval. */
static int interval_certified(const pair_motion *pair, double sum, double norm, double from,
                              double to, double limit) {
    double width = 0.0, travel = 0.0, reach = 0.0;
    width = upper_gap(to, from);
    /*@ assert width_small: width <= 1.0001; */
    travel = nc_upper_add(nc_upper_mul(width, pair->rate), pair->drift);
    /*@ assert travel_small: travel <= 4.001e15; */
    reach = nc_upper_mul(travel, norm);
    /*@ assert reach_small: reach <= 4.002e19; */
    return nc_signed_upper_add(sum, reach) < limit;
}

/* One candidate of least_overlap: its axis l, the direction t that l gives in world, and
 * the projection of the pair on t. */
typedef struct {
    double l[3], t[3], value, radius;
} overlap_state;

/*@ predicate overlap_axis_cells{L}(double *l) =
      \initialized(l+(0..2)) && \is_finite(l[0]) && \is_finite(l[1]) && \is_finite(l[2]) &&
      -1 <= l[0] <= 1 && -1 <= l[1] <= 1 && -1 <= l[2] <= 1 &&
      1 <= (real)l[0]*l[0]+(real)l[1]*l[1]+(real)l[2]*l[2] <= 3;
    lemma overlap_root_lower: \forall real x; 0 <= x && 0.9801 <= x*x ==> 0.99 <= x;
    lemma overlap_product: \forall real x, y;
      \abs(x) <= 1.01 && \abs(y) <= 1.01 ==> \abs(x*y) <= 1.0201;
*/

/*@ requires \valid(s) && 0 <= code < 27 && code != 13;
    requires motion_placed((placed_shape*)low);
    requires motion_placed((placed_shape*)high);
    requires motion_ready((placed_shape*)low);
    requires motion_ready((placed_shape*)high);
    requires motion_apart((placed_shape*)low,&s->l[0]);
    requires motion_apart((placed_shape*)high,&s->l[0]);
    requires axis_keep_apart: \separated(&s->l[0]+(0..2),d+(0..2));
    requires motion_direction(d,4);
    terminates \true; exits \false;
    assigns s->l[0..2];
    ensures axis_cells: overlap_axis_cells(&s->l[0]);
    ensures axis_first: motion_placed((placed_shape*)low);
    ensures axis_second: motion_placed((placed_shape*)high);
    ensures axis_ready_low: motion_ready((placed_shape*)low);
    ensures axis_ready_high: motion_ready((placed_shape*)high);
    ensures axis_kept: motion_direction(d,4);
*/
static void overlap_axis(overlap_state *s, int code)
/*@ ghost (placed_shape *low, placed_shape *high, double *d) */ {
    s->l[0] = code % 3 - 1;
    s->l[1] = code / 3 % 3 - 1;
    s->l[2] = code / 9 - 1;
    /*@ assert axis_world: fk_pose_numeric_equal{Pre,Here}(&low->world) &&
          fk_pose_numeric_equal{Pre,Here}(&high->world) &&
          \initialized(&low->allowance[0]+(0..1)) && \initialized(&high->allowance[0]+(0..1)); */
}

/*@ requires \valid_read(l+(0..2)) && overlap_axis_cells((double*)l);
    requires \separated(l+(0..2),&__fc_errno);
    terminates \true; exits \false;
    assigns \nothing;
    ensures length_range: \is_finite(\result) && 0.99 <= \result <= 1.8;
*/
static double overlap_length(const double l[3]) {
    double length = 0.0;
    /*@ assert length_cells: \initialized(l+(0..2)) && \is_finite(l[0]) && \is_finite(l[1]) &&
          \is_finite(l[2]) && -1 <= l[0] <= 1 && -1 <= l[1] <= 1 && -1 <= l[2] <= 1 &&
          1 <= (real)l[0]*l[0]+(real)l[1]*l[1]+(real)l[2]*l[2] <= 3; */
    length = nc_norm(l);
    /*@ assert length_square: 0.99 <= (real)length*length <= 3.01; */
    /*@ assert length_lower: 0.99 <= length; */
    /*@ assert length_upper: \abs((real)length) <= 1.8; */
    return length;
}

/*@ requires \is_finite(c) && \abs((real)c) <= 3.1;
    requires \is_finite(length) && 0.99 <= length <= 1.8;
    terminates \true; exits \false;
    assigns \nothing;
    ensures quotient_range: \is_finite(\result) && \abs((real)\result) <= 4;
*/
static double turn_quotient(double c, double length) {
    /*@ assert turn_upper: (real)c/(real)length <= 3.2; */
    /*@ assert turn_lower: -3.2 <= (real)c/(real)length; */
    return c / length;
}

/*@ requires \valid_read(row+(0..2)) && \initialized(row+(0..2));
    requires \forall integer i; 0 <= i < 3 ==> \is_finite(row[i]) && \abs((real)row[i]) <= 1.01;
    requires \valid_read(l+(0..2)) && overlap_axis_cells((double*)l);
    requires \is_finite(length) && 0.99 <= length <= 1.8;
    terminates \true; exits \false;
    assigns \nothing;
    ensures turn_range: \is_finite(\result) && \abs((real)\result) <= 4;
*/
static double turn_component(const double *row, const double l[3], double length) {
    double c = 0.0;
    /*@ assert turn_cells: \initialized(l+(0..2)) && \is_finite(l[0]) && \is_finite(l[1]) &&
          \is_finite(l[2]) && -1 <= l[0] <= 1 && -1 <= l[1] <= 1 && -1 <= l[2] <= 1 &&
          1 <= (real)l[0]*l[0]+(real)l[1]*l[1]+(real)l[2]*l[2] <= 3; */
    /*@ assert turn_rows: \abs((real)row[0]) <= 1.01 && \abs((real)row[1]) <= 1.01 &&
          \abs((real)row[2]) <= 1.01; */
    c = nc_dot(row, l);
    /*@ assert turn_products: \abs((real)row[0]*l[0]) <= 1.0201 &&
          \abs((real)row[1]*l[1]) <= 1.0201 && \abs((real)row[2]*l[2]) <= 1.0201; */
    /*@ assert turn_dot: \abs((real)c) <= 3.1; */
    return turn_quotient(c, length);
}

/*@ requires \valid(s) && overlap_axis_cells(&s->l[0]);
    requires \is_finite(length) && 0.99 <= length <= 1.8;
    requires from == low || from == high;
    requires motion_placed((placed_shape*)low);
    requires motion_placed((placed_shape*)high);
    requires motion_ready((placed_shape*)low);
    requires motion_ready((placed_shape*)high);
    requires motion_apart((placed_shape*)low,&s->t[0]);
    requires motion_apart((placed_shape*)high,&s->t[0]);
    requires \separated(&s->t[0]+(0..2),&s->l[0]+(0..2));
    requires turn_keep_apart: \separated(&s->t[0]+(0..2),d+(0..2));
    requires motion_direction(d,4);
    terminates \true; exits \false;
    assigns s->t[0..2];
    ensures turn_result: motion_direction(&s->t[0],4);
    ensures turn_first: motion_placed((placed_shape*)low);
    ensures turn_second: motion_placed((placed_shape*)high);
    ensures turn_ready_low: motion_ready((placed_shape*)low);
    ensures turn_ready_high: motion_ready((placed_shape*)high);
    ensures turn_kept: motion_direction(d,4);
*/
static void overlap_turn(overlap_state *s, const placed_shape *from, double length)
/*@ ghost (placed_shape *low, placed_shape *high, double *d) */ {
    const double *r = from->world.r;
    double c = 0.0;
    c = turn_component(r, s->l, length);
    s->t[0] = c;
    c = turn_component(r + 3, s->l, length);
    s->t[1] = c;
    c = turn_component(r + 6, s->l, length);
    s->t[2] = c;
    /*@ assert turn_world: fk_pose_numeric_equal{Pre,Here}(&low->world) &&
          fk_pose_numeric_equal{Pre,Here}(&high->world) &&
          \initialized(&low->allowance[0]+(0..1)) && \initialized(&high->allowance[0]+(0..1)); */
}

/*@ requires motion_placed((placed_shape*)low);
    requires motion_placed((placed_shape*)high);
    requires motion_ready((placed_shape*)low);
    requires motion_ready((placed_shape*)high);
    requires \valid(s) && motion_direction(&s->t[0],4) && \separated(&s->t[0]+(0..2),&__fc_errno);
    requires motion_slot((placed_shape*)low,&s->value) && motion_slot((placed_shape*)high,&s->value);
    requires motion_slot((placed_shape*)low,&s->radius) && motion_slot((placed_shape*)high,&s->radius);
    requires try_keep_apart: \separated(s,d+(0..2));
    requires motion_direction(d,4);
    terminates \true; exits \false;
    assigns s->value, s->radius;
    ensures try_status: \result == 0 || \result == 1;
    ensures try_value: \result == 1 ==> \initialized(&s->value) && \is_finite(s->value) &&
      -1.4e10 <= s->value;
    ensures try_turn: motion_direction(&s->t[0],4);
    ensures try_first: motion_placed((placed_shape*)low);
    ensures try_second: motion_placed((placed_shape*)high);
    ensures try_ready_low: motion_ready((placed_shape*)low);
    ensures try_ready_high: motion_ready((placed_shape*)high);
    ensures try_kept: motion_direction(d,4);
*/
static int overlap_try(const placed_shape *low, const placed_shape *high, overlap_state *s)
/*@ ghost (double *d) */ {
    return pair_gap(low, high, s->t, &s->value,
                    &s->radius) /*@ ghost (NULL, 0, 0, NULL, NULL, NULL, 0) */;
}

/*@ requires \valid_read(s) && motion_direction((double*)&s->t[0],4);
    requires \valid(d+(0..2)) && \separated(s,d+(0..2));
    requires motion_placed(low);
    requires motion_placed(high);
    requires motion_ready(low);
    requires motion_ready(high);
    requires motion_output(low,d) && motion_output(high,d);
    terminates \true; exits \false;
    assigns d[0..2];
    ensures aim_result: motion_direction(d,4);
    ensures aim_first: motion_placed(low);
    ensures aim_second: motion_placed(high);
    ensures aim_ready_low: motion_ready(low);
    ensures aim_ready_high: motion_ready(high);
*/
static void overlap_aim(double d[3], const overlap_state *s)
/*@ ghost (placed_shape *low, placed_shape *high) */ {
    d[0] = s->t[0];
    d[1] = s->t[1];
    d[2] = s->t[2];
    /*@ assert aim_world: fk_pose_numeric_equal{Pre,Here}(&low->world) &&
          fk_pose_numeric_equal{Pre,Here}(&high->world) &&
          \initialized(&low->allowance[0]+(0..1)) && \initialized(&high->allowance[0]+(0..1)); */
}

/* Replace d by the direction of least overlap among 54 fixed to the shapes, if that is better.
 * They include the face normals of boxes, so the depth below a table is accurate. */
/* The store of least_overlap's result, apart from the search so that the shape facts cross the
 * written cell in a small context. */
/*@ requires keep_in_1: \valid(sum);
    requires keep_in_low: motion_placed(low) && motion_ready(low) && motion_slot(low,sum);
    requires keep_in_high: motion_placed(high) && motion_ready(high) && motion_slot(high,sum);
    terminates \true; exits \false;
    assigns *sum;
    ensures keep_value: \initialized(sum) && *sum == best && (\is_finite(best) ==> \is_finite(*sum));
    ensures keep_low: motion_placed(low) && motion_ready(low);
    ensures keep_high: motion_placed(high) && motion_ready(high);
*/
static void overlap_store(double *sum, double best)
/*@ ghost (placed_shape *low, placed_shape *high) */ {
    *sum = best;
    /*@ assert keep_placed_low: motion_placed(low); */
    /*@ assert keep_placed_high: motion_placed(high); */
    /*@ assert keep_world: fk_pose_numeric_equal{Pre,Here}(&low->world) &&
          fk_pose_numeric_equal{Pre,Here}(&high->world) &&
          \valid_read(&low->allowance[0]+(0..1)) && \valid_read(&high->allowance[0]+(0..1)) &&
          \initialized(&low->allowance[0]+(0..1)) && \initialized(&high->allowance[0]+(0..1)); */
    /*@ assert keep_carry: ready_carry{Pre,Here}(low) && ready_carry{Pre,Here}(high); */
    /*@ assert keep_ready: motion_ready(low) && motion_ready(high); */
}

/*@ requires overlap_in_1: motion_placed((placed_shape*)low);
    requires overlap_in_2: motion_placed((placed_shape*)high);
    requires overlap_in_3: motion_ready((placed_shape*)low);
    requires overlap_in_4: motion_ready((placed_shape*)high);
    requires overlap_in_5: \valid(d+(0..2)) && motion_direction(d,4);
    requires overlap_in_6: motion_output((placed_shape*)low,d) && motion_output((placed_shape*)high,d);
    requires overlap_in_7: \valid(sum) && \initialized(sum) && \is_finite(*sum) && -1.4e10 <= *sum;
    requires overlap_in_8: \separated(sum,d+(0..2));
    requires overlap_in_9: motion_slot((placed_shape*)low,sum) && motion_slot((placed_shape*)high,sum);
    requires overlap_in_track: \valid_read(m) && \valid_read(start+(0..15)) &&
      \valid_read(goal+(0..15)) && m->count <= 16 && \separated(sum,m) && \separated(d+(0..2),m) &&
      \separated(sum,start+(0..15)) && \separated(sum,goal+(0..15)) &&
      \separated(d+(0..2),start+(0..15)) && \separated(d+(0..2),goal+(0..15));
    requires overlap_in_base: base_rows(base) && (base != \null ==>
      \separated(base+(0..8),sum) && \separated(base+(0..8),d+(0..2)));
    terminates \true; exits \false;
    assigns d[0..2], *sum;
    ensures overlap_range: motion_direction(d,4) && \initialized(sum) && \is_finite(*sum) &&
      -1.4e10 <= *sum <= \old(*sum);
    ensures overlap_kept_low: motion_placed((placed_shape*)low);
    ensures overlap_kept_high: motion_placed((placed_shape*)high);
    ensures overlap_kept_ready: motion_ready((placed_shape*)low) &&
      motion_ready((placed_shape*)high);
    ensures overlap_base: base_rows(base);
*/
static void least_overlap(const placed_shape *low, const placed_shape *high, double d[3],
                          double *sum)
/*@ ghost (double *base, nc_model *m, double *start, double *goal) */ {
    overlap_state s = {{0.0, 0.0, 0.0}, {0.0, 0.0, 0.0}, 0.0, 0.0};
    double best = *sum;
    /*@ ghost placed_shape *a = (placed_shape*)low, *b = (placed_shape*)high; */
    /*@ assert overlap_entry_first: motion_placed((placed_shape*)low); */
    /*@ assert overlap_entry_second: motion_placed((placed_shape*)high); */
    /*@ assert overlap_locals_low: motion_apart((placed_shape*)low,&s.l[0]) &&
          motion_apart((placed_shape*)low,&s.t[0]) && motion_slot((placed_shape*)low,&s.value) &&
          motion_slot((placed_shape*)low,&s.radius); */
    /*@ assert overlap_locals_high: motion_apart((placed_shape*)high,&s.l[0]) &&
          motion_apart((placed_shape*)high,&s.t[0]) && motion_slot((placed_shape*)high,&s.value) &&
          motion_slot((placed_shape*)high,&s.radius); */
    /*@ assert overlap_state_apart: \separated(&s,d+(0..2)); */
    /*@ assert overlap_rows_apart: base != \null ==> \separated(&s,base+(0..8)); */
    /*@ assert overlap_inputs_apart: \separated(&s,m) && \separated(&s,start+(0..15)) &&
          \separated(&s,goal+(0..15)); */
    /*@ ghost
      shape_cells_apart_of((nc_shape *)low->shape, &s.l[0], 8, low->shape->kind == NC_CONVEX,
                           low->shape->mesh.vertex_count, (double (*)[3])low->shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)high->shape, &s.l[0], 8, high->shape->kind == NC_CONVEX,
                           high->shape->mesh.vertex_count, (double (*)[3])high->shape->mesh.vertices);
      inputs_cells_apart_of(m, start, goal, (nc_shape *)low->shape, (nc_shape *)high->shape, &s.l[0], 8);
      shape_cells_apart_of((nc_shape *)low->shape, d, 3, low->shape->kind == NC_CONVEX,
                           low->shape->mesh.vertex_count, (double (*)[3])low->shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)high->shape, d, 3, high->shape->kind == NC_CONVEX,
                           high->shape->mesh.vertex_count, (double (*)[3])high->shape->mesh.vertices);
      inputs_cells_apart_of(m, start, goal, (nc_shape *)low->shape, (nc_shape *)high->shape, d, 3);
      shape_cells_apart_of((nc_shape *)low->shape, sum, 1, low->shape->kind == NC_CONVEX,
                           low->shape->mesh.vertex_count, (double (*)[3])low->shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)high->shape, sum, 1, high->shape->kind == NC_CONVEX,
                           high->shape->mesh.vertex_count, (double (*)[3])high->shape->mesh.vertices);
      inputs_cells_apart_of(m, start, goal, (nc_shape *)low->shape, (nc_shape *)high->shape, sum, 1);
    */
    /*@ loop invariant 0 <= k <= 54;
        loop invariant overlap_first: motion_placed((placed_shape*)low);
        loop invariant overlap_second: motion_placed((placed_shape*)high);
        loop invariant overlap_ready: motion_ready((placed_shape*)low) &&
          motion_ready((placed_shape*)high);
        loop invariant overlap_result: motion_direction(d,4) && \is_finite(best) &&
          -1.4e10 <= best <= \at(*sum,Pre);
        loop assigns k, s, d[0..2], best;
        loop variant 54-k;
    */
    for (int k = 0; k < 54; k++) {
        const int code = k % 27;
        double length = 0.0;
        if (code == 13)
            continue;
        overlap_axis(&s, code) /*@ ghost (a, b, d) */;
        length = overlap_length(s.l);
        overlap_turn(&s, k < 27 ? low : high, length) /*@ ghost (a, b, d) */;
        if (overlap_try(low, high, &s) /*@ ghost (d) */ && s.value < best) {
            best = s.value;
            overlap_aim(d, &s) /*@ ghost (a, b) */;
        }
    }
    /*@ assert overlap_rows: base_rows(base); */
    overlap_store(sum, best) /*@ ghost (a, b) */;
    /*@ assert overlap_done_low: motion_placed((placed_shape*)low); */
    /*@ assert overlap_done_high: motion_placed((placed_shape*)high); */
    /*@ assert overlap_done_rows: base_rows(base); */
}

/*@ requires \valid_read(pair) && \initialized(&pair->rate) && \initialized(&pair->drift);
    requires \is_finite(pair->rate) && 0 <= pair->rate <= 4e15;
    requires \is_finite(pair->drift) && 0 <= pair->drift <= 2;
    requires \is_finite(sum) && -1e11 <= sum <= 1e11;
    requires \is_finite(norm) && 0 <= norm <= 1e4;
    requires \is_finite(s) && 0 <= s <= 1;
    requires \is_finite(step) && -1e305 <= step <= 1e305;
    requires \is_finite(limit);
    terminates \true; exits \false; assigns \nothing;
    ensures \is_finite(\result) && s <= \result <= 1;
    ensures end_certified: \result > s ==>
      (real)sum+(((real)\result-s)*pair->rate+pair->drift)*norm < limit;
*/
/* End of an interval from s that passes the test, or s if none was found. The ternary is
 * fmin(1.0, s + step), which nc_libm.h has no contract for. */
static double certified_end(const pair_motion *pair, double sum, double norm, double s, double step,
                            double limit) {
    /*@ loop invariant 0 <= i <= MAX_HALVINGS+1;
        loop invariant \is_finite(step) && -1e305 <= step <= 1e305;
        loop assigns i, step;
        loop variant MAX_HALVINGS+1-i;
    */
    for (int i = 0; i <= MAX_HALVINGS; i++) {
        const double sum_step = s + step;
        const double end = sum_step < 1.0 ? sum_step : 1.0;
        if (!(end > s))
            return s;
        if (interval_certified(pair, sum, norm, s, end, limit))
            return end;
        step *= 0.5;
    }
    return s;
}

/* The evidence for one certified interval, by value: later FK calls overwrite the workspace
 * that a sample came from. These definitions are copied from
 * research/strategies/motion-sample-experiment.c, which is checked in the same Frama-C
 * project: identical definitions are merged, and a difference is rejected. */
typedef struct motion_sample {
    double q[NC_IK_MAX_DOF];
    nc_pose links[NC_IK_MAX_DOF], origins[NC_IK_MAX_DOF];
    double axes[NC_IK_MAX_DOF][3];
} motion_sample;

/*@ predicate sample_joint{L}(nc_model *m, motion_sample v, integer j) =
      j == 0 ? fk_trace_initial_step(v.origins[j],m->joints[j].kind,
          (real)v.axes[j][0],(real)v.axes[j][1],(real)v.axes[j][2],(real)v.q[j],v.links[j]) :
        fk_trace_step(v.links[j-1],v.origins[j],m->joints[j].kind,
          (real)v.axes[j][0],(real)v.axes[j][1],(real)v.axes[j][2],(real)v.q[j],v.links[j]);
    predicate sample_trace{L}(nc_model *m, motion_sample v) =
      \forall integer j; 0 <= j < m->count ==> sample_joint(m,v,j);
    predicate sample_model{L}(nc_model *m, motion_sample v) =
      \forall integer j; 0 <= j < m->count ==> fk_trace_equal(v.origins[j],m->joints[j].origin) &&
        (\forall integer i; 0 <= i < 3 ==> (real)v.axes[j][i] == (real)m->joints[j].axis[i]);
*/

/*@ inductive budget_value_chain{L}(nc_model *model, motion_sample v, integer n, pose_budget last) {
      case budget_value_empty{L}: \forall nc_model *model, motion_sample v, pose_budget last;
        last.rotation == 0 && last.position == 0 && last.travel == 0 ==>
        budget_value_chain(model,v,0,last);
      case budget_value_append{L}:
        \forall nc_model *model, motion_sample v, integer n, pose_budget before,middle,after;
        0 <= n < model->count && n < 16 &&
        budget_value_chain(model,v,n,before) &&
        budget_trace_origin(&model->joints[n].origin,before,middle) &&
        budget_trace_motion(model->joints[n].kind,(real)v.q[n],middle,after) ==>
        budget_value_chain(model,v,n+1,after);
    }
    predicate budget_value_complete{L}(nc_model *model, motion_sample v, integer n,
                                       nc_pose *local, real rotation, real position) =
      \exists pose_budget prefix,finished;
        budget_value_chain(model,v,n,prefix) &&
        budget_trace_origin(local,prefix,finished) &&
        rotation == (real)finished.rotation && position == (real)finished.position;
*/

/*@ predicate sample_placement{L}(nc_model *m, motion_sample v, nc_shape *s, nc_pose t,
                                 real rotation, real position) =
      pose_quality(&s->local) &&
      (s->link == -1 || 0 <= s->link < m->count) &&
      (s->link == -1 ==> fk_trace_equal(s->local,t) && rotation == 0 && position == 0) &&
      (s->link != -1 ==> fk_trace_compose(v.links[s->link],s->local,t) &&
        budget_value_complete(m,v,s->link+1,&s->local,rotation,position));
*/

/* The link clauses of a placement, each under one name: the assertions after nc_place_shape
 * state them this way so that a strategy can clear them as a whole hypothesis. */
/*@ predicate placed_compose_if(motion_sample v, integer link, nc_pose local, nc_pose world) =
      link != -1 ==> fk_trace_compose(v.links[link],local,world);
    predicate placed_budget_if{L}(nc_model *m, motion_sample v, integer link, nc_pose *local,
                                  real rotation, real position) =
      link != -1 ==> budget_value_complete(m,v,link+1,local,rotation,position);
*/

/* Copied from research/strategies/motion-sample-experiment.c with the definitions above: the
 * value of a sample read from the workspace and the q array that nc_fk was given. */
/*@
    predicate sample_model_kept{A,B}(nc_model *m) =
      \forall integer j; 0 <= j < \at(m->count,B) ==>
        fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B)) &&
        (\forall integer i; 0 <= i < 3 ==>
          \at((real)m->joints[j].axis[i],B) == \at((real)m->joints[j].axis[i],A));
    predicate motion_fk_kept{A,B}(nc_ik_workspace *w) =
      (\forall double *p; \separated(p,w) ==> (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) &&
        \at((real)*p,A) == \at((real)*p,B)) &&
      (\forall char *p; \separated(p,w) ==> (\initialized{A}(p) <==> \initialized{B}(p)));
*/

/*@ axiomatic SampleValue {
    lemma sample_origin_kept{A,B}: \forall nc_model *m, nc_ik_workspace *w, integer j;
      \separated(m,w) && motion_fk_kept{A,B}(w) && 0 <= j < 16 ==>
      fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B));
    lemma sample_axis_kept{A,B}: \forall nc_model *m, nc_ik_workspace *w, integer j,i;
      \separated(m,w) && motion_fk_kept{A,B}(w) && 0 <= j < 16 && 0 <= i < 3 ==>
      \at((real)m->joints[j].axis[i],A) == \at((real)m->joints[j].axis[i],B);
    }
*/

/*@
    predicate budget_value_inputs{A,B}(nc_model *model, double *q, motion_sample v) =
      \at(model->count,A) == \at(model->count,B) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \at(model->joints[k].kind,A) == \at(model->joints[k].kind,B) &&
         \at((real)q[k],A) == (real)v.q[k]) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \forall pose_budget before,after;
           budget_trace_origin{A}(\at(&model->joints[k].origin,A),before,after) ==>
           budget_trace_origin{B}(\at(&model->joints[k].origin,B),before,after));
    predicate budget_value_matches{A,B}(nc_model *model, double *q, motion_sample v, integer n) =
      \forall pose_budget last;
        budget_trace_chain{A}(model,q,n,last) ==> budget_value_chain{B}(model,v,n,last);
*/

/*@ axiomatic SampleBudget {
    lemma budget_value_capture{A,B}: \forall nc_model *model, double *q, motion_sample v,
        integer n;
      0 <= n <= 16 && budget_value_inputs{A,B}(model,q,v) ==>
      budget_value_matches{A,B}(model,q,v,n);
    lemma budget_value_complete_capture{A,B}: \forall nc_model *model, double *q,
        motion_sample v, integer n, nc_pose *local, real rotation,position;
      0 <= n <= 16 && budget_value_inputs{A,B}(model,q,v) &&
      fk_pose_numeric_equal{A,B}(local) &&
      budget_trace_complete{A}(model,q,n,local,rotation,position) ==>
      budget_value_complete{B}(model,v,n,local,rotation,position);
    }
*/

/*@ predicate motion_anchor_bound{L}(double *start, double *goal, motion_sample v, real anchor,
                                     integer j) =
      \abs(path_point(start[j],goal[j],anchor)-v.q[j]) <= path_slack(start[j],goal[j]);
    predicate motion_anchors{L}(double *start, double *goal, motion_sample v, real anchor,
                                integer n) =
      \forall integer j; 0 <= j < n ==> motion_anchor_bound(start,goal,v,anchor,j);
    predicate motion_interval_at{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, real depth, real left, real right, motion_sample v, real anchor,
        nc_pose tl, nc_pose th, real rl, real pl, real rh, real ph, real dx, real dy, real dz,
        real ul, real ral, real uh, real rah, real seed, real n, real reach, real rate,
        real drift, real dn, real dl) =
      sample_trace(m,v) && sample_model(m,v) &&
      left <= anchor <= right &&
      (\forall integer j; 0 <= j < m->count ==> motion_anchor_bound(start,goal,v,anchor,j)) &&
      sample_placement(m,v,low,tl,rl,pl) && sample_placement(m,v,high,th,rh,ph) &&
      projection_value_certificate(low,tl,dx,dy,dz,rl,pl,ul,ral) &&
      projection_value_certificate(high,th,-dx,-dy,-dz,rh,ph,uh,rah) &&
      travel_norm(high->local.p[0],high->local.p[1],high->local.p[2],n) && rah+n <= seed &&
      travel_trace(m,start,goal,high->link+1,seed,low->link+1,reach,rate,drift) &&
      0 <= dn && dx*dx+dy*dy+dz*dz <= dn*dn && 0 <= dl && dl*dl <= dx*dx+dy*dy+dz*dz &&
      ul+uh+((right-left)*rate+drift)*dn < depth*dl;
    predicate motion_interval{L}(nc_model *m, double *start, double *goal, nc_shape *low,
                                 nc_shape *high, real depth, real left, real right) =
      \exists motion_sample v, real anchor, nc_pose tl, th, real rl, pl, rh, ph, dx, dy, dz,
          ul, ral, uh, rah, seed, n, reach, rate, drift, dn, dl;
        motion_interval_at(m,start,goal,low,high,depth,left,right,v,anchor,tl,th,rl,pl,rh,ph,
          dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,dn,dl);
*/

/* What check_pair and nc_motion_check claim. A cover of [left, right] puts every point of it in
 * a certified interval that lies inside it. MotionCertificate.lean states the same with a
 * chain of adjacent intervals; this form carries over to a later memory state with one lemma
 * per interval, which a chain of unknown length does not. */
/*@ predicate motion_point{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, real depth, real left, real right, real t) =
      \exists real a, b;
        left <= a <= t <= b <= right && motion_interval(m,start,goal,low,high,depth,a,b);
    predicate motion_cover{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, real depth, real left, real right) =
      left <= right && \forall real t; left <= t <= right ==>
        motion_point(m,start,goal,low,high,depth,left,right,t);
    predicate motion_still{L}(nc_shape *low, nc_shape *high, double *start, double *goal) =
      \forall integer j; low->link < j <= high->link ==> (real)start[j] == goal[j];
    predicate motion_pair_certified{L}(nc_model *m, double *start, double *goal,
        nc_shape *low, nc_shape *high, real depth, real release) =
      low->link <= high->link &&
      (motion_still(low,high,start,goal) ||
       \exists real r; 0 <= r <= release &&
         (r == 0 || motion_cover(m,start,goal,low,high,depth,0,r)) &&
         (r == 1 || motion_cover(m,start,goal,low,high,0,r,1)));
*/

/* The inputs of the evidence, unchanged from A to B. The motion check writes only the
 * workspaces and the result, so it keeps them, and the evidence carries over. The lemmas are
 * in a block so that only proofs that use these predicates receive them. It contains no
 * axioms. */
/*@ axiomatic MotionKept {
    predicate motion_value_kept{A,B}(double *p) =
      (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) && \at((real)*p,A) == \at((real)*p,B);
    predicate motion_model_kept{A,B}(nc_model *m) =
      \at(m->count,A) == \at(m->count,B) && \at(m->count,A) <= 16 &&
      \forall integer j; 0 <= j < 16 ==> \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
        fk_pose_numeric_equal{A,B}(\at(&m->joints[j].origin,A)) &&
        (\forall integer i; 0 <= i < 3 ==> motion_value_kept{A,B}(\at(&m->joints[j].axis[i],A)));
    predicate motion_shape_kept{A,B}(nc_shape *s) =
      \at(s->link,A) == \at(s->link,B) && \at(s->kind,A) == \at(s->kind,B) &&
      \at(s->mesh.vertex_count,A) == \at(s->mesh.vertex_count,B) &&
      \at(s->mesh.vertices,A) == \at(s->mesh.vertices,B) &&
      fk_pose_numeric_equal{A,B}(\at(&s->local,A)) && motion_value_kept{A,B}(\at(&s->radius,A)) &&
      motion_value_kept{A,B}(\at(&s->a[0],A)) && motion_value_kept{A,B}(\at(&s->a[1],A)) &&
      motion_value_kept{A,B}(\at(&s->a[2],A)) && motion_value_kept{A,B}(\at(&s->b[0],A)) &&
      motion_value_kept{A,B}(\at(&s->b[1],A)) && motion_value_kept{A,B}(\at(&s->b[2],A)) &&
      motion_value_kept{A,B}(\at(&s->half_extents[0],A)) &&
      motion_value_kept{A,B}(\at(&s->half_extents[1],A)) &&
      motion_value_kept{A,B}(\at(&s->half_extents[2],A)) &&
      (\at(s->kind,A) == NC_CONVEX ==>
        \forall integer j, i; 0 <= j < \at(s->mesh.vertex_count,A) && 0 <= i < 3 ==>
          motion_value_kept{A,B}(\at((double*)s->mesh.vertices[j]+i,A)));
    predicate motion_path_kept{A,B}(double *start, double *goal) =
      \forall integer j; 0 <= j < 16 ==>
        motion_value_kept{A,B}(start+j) && motion_value_kept{A,B}(goal+j);
    predicate motion_inputs_kept{A,B}(nc_model *m, double *start, double *goal, nc_shape *low,
                                      nc_shape *high) =
      motion_model_kept{A,B}(m) && motion_shape_kept{A,B}(low) && motion_shape_kept{A,B}(high) &&
      motion_path_kept{A,B}(start,goal);
    predicate motion_budget_matches{A,B}(nc_model *m, motion_sample v, integer n) =
      \forall pose_budget last;
        budget_value_chain{A}(m,v,n,last) ==> budget_value_chain{B}(m,v,n,last);
    predicate motion_travel_matches{A,B}(nc_model *m, double *start, double *goal,
                                         integer far, real seed, integer j) =
      \forall real reach, rate, drift;
        travel_trace{A}(m,start,goal,far,seed,j,reach,rate,drift) ==>
        travel_trace{B}(m,start,goal,far,seed,j,reach,rate,drift);
    predicate motion_travel_down{A,B}(nc_model *m, double *start, double *goal, integer far,
                                      real seed, integer k) =
      motion_travel_matches{A,B}(m,start,goal,far,seed,far-k);
    lemma motion_joint_kept{A,B}: \forall nc_model *m, motion_sample v, integer j;
      \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) && sample_joint{A}(m,v,j) ==>
      sample_joint{B}(m,v,j);
    lemma motion_sample_kept{A,B}: \forall nc_model *m, motion_sample v;
      motion_model_kept{A,B}(m) && sample_trace{A}(m,v) && sample_model{A}(m,v) ==>
      sample_trace{B}(m,v) && sample_model{B}(m,v);
    lemma motion_origin_kept{A,B}: \forall nc_pose *p, pose_budget before, after;
      fk_pose_numeric_equal{A,B}(p) && budget_trace_origin{A}(p,before,after) ==>
      budget_trace_origin{B}(p,before,after);
    lemma motion_budget_kept{A,B}: \forall nc_model *m, motion_sample v, integer n;
      motion_model_kept{A,B}(m) && 0 <= n <= 16 ==> motion_budget_matches{A,B}(m,v,n);
    lemma motion_quality_kept{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && pose_quality{A}(p) ==> pose_quality{B}(p);
    lemma motion_quality_back{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{B,A}(p) && pose_quality{A}(p) ==> pose_quality{B}(p);
    lemma motion_joint_quality_kept{A,B}: \forall nc_joint *j;
      fk_pose_numeric_equal{B,A}(\at(&j->origin,A)) &&
      motion_value_kept{B,A}(\at(&j->axis[0],A)) && motion_value_kept{B,A}(\at(&j->axis[1],A)) &&
      motion_value_kept{B,A}(\at(&j->axis[2],A)) &&
      \at(j->kind,A) == \at(j->kind,B) &&
      motion_value_kept{B,A}(\at(&j->lower,A)) && motion_value_kept{B,A}(\at(&j->upper,A)) &&
      joint_quality{A}(j) ==> joint_quality{B}(j);
    lemma motion_model_quality_kept{A,B}: \forall nc_model *m;
      motion_model_kept{B,A}(m) && fk_pose_numeric_equal{B,A}(\at(&m->tip,A)) &&
      (\forall integer j; 0 <= j < 16 ==>
        motion_value_kept{B,A}(\at(&m->joints[j].lower,A)) &&
        motion_value_kept{B,A}(\at(&m->joints[j].upper,A))) &&
      model_quality{A}(m) ==> model_quality{B}(m);
    lemma motion_complete_kept{A,B}: \forall nc_model *m, motion_sample v, integer n,
        nc_pose *local, pose_budget prefix, finished, real rotation, position;
      motion_model_kept{A,B}(m) && fk_pose_numeric_equal{A,B}(local) && 0 <= n <= 16 &&
      budget_value_chain{A}(m,v,n,prefix) && budget_trace_origin{A}(local,prefix,finished) &&
      rotation == (real)finished.rotation && position == (real)finished.position ==>
      budget_value_complete{B}(m,v,n,local,rotation,position);
    lemma motion_completed_kept{A,B}: \forall nc_model *m, motion_sample v, integer n,
        nc_pose *local, real rotation, position;
      motion_model_kept{A,B}(m) && fk_pose_numeric_equal{A,B}(local) && 0 <= n <= 16 &&
      budget_value_complete{A}(m,v,n,local,rotation,position) ==>
      budget_value_complete{B}(m,v,n,local,rotation,position);
    lemma motion_pose_value{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==> fk_trace_equal(\at(*p,A),\at(*p,B));
    lemma motion_compose_kept{A,B}: \forall nc_pose *p, nc_pose x, t;
      fk_pose_numeric_equal{A,B}(p) && fk_trace_compose(x,\at(*p,A),t) ==>
      fk_trace_compose(x,\at(*p,B),t);
    predicate motion_path_sampled{L}(double *start, double *goal, double *q, real s, integer n) =
      \forall integer j; 0 <= j < n ==>
        \abs(path_point(start[j],goal[j],s)-q[j]) <= path_slack(start[j],goal[j]);
    predicate motion_sample_ends_kept{A,B}(double *start, double *goal, double *q, integer n) =
      \forall integer j; 0 <= j < n ==>
        \at((real)start[j],A) == \at((real)start[j],B) &&
        \at((real)goal[j],A) == \at((real)goal[j],B) && \at((real)q[j],A) == \at((real)q[j],B);
    lemma motion_path_sampled_kept{A,B}: \forall double *start, *goal, *q, real s, t, integer n;
      motion_path_sampled{A}(start,goal,q,s,n) && motion_sample_ends_kept{A,B}(start,goal,q,n) &&
      s == t ==> motion_path_sampled{B}(start,goal,q,t,n);
    predicate motion_fk_apart(nc_ik_workspace *w, double *p) =
      \forall integer j; 0 <= j < 16 ==>
        \separated(w->links+(0..15),p+j) &&
        \separated(&w->end,p+j) &&
        \separated(((double *)w->axes)+(0..47),p+j) &&
        \separated(((double *)w->origins)+(0..47),p+j);
    lemma motion_fk_apart_cells: \forall nc_ik_workspace *w, double *p;
      \separated(p+(0..15),w) ==> motion_fk_apart(w,p);
    predicate motion_out_apart(nc_motion_result *out, double *p) =
      \forall integer j; 0 <= j < 16 ==> \separated(&out->fraction,p+j) &&
        \separated(&out->release,p+j);
    lemma motion_out_apart_cells: \forall nc_motion_result *out, double *p;
      \separated(out,p+(0..15)) ==> motion_out_apart(out,p);
    predicate motion_model_ready{L}(nc_model *m) =
      \initialized(&m->tip) && \forall integer i; 0 <= i < m->count ==> \initialized(&m->joints[i]);
    predicate motion_pose_cells{L}(nc_pose *p) =
      (\forall integer k; 0 <= k < 9 ==> \initialized(&p->r[k])) &&
      (\forall integer k; 0 <= k < 3 ==> \initialized(&p->p[k]));
    predicate motion_joint_cells{L}(nc_joint *j) =
      motion_pose_cells(&j->origin) &&
      (\forall integer k; 0 <= k < 3 ==> \initialized(&j->axis[k])) &&
      \initialized(&j->lower) && \initialized(&j->upper) && \initialized(&j->kind);
    predicate motion_model_cells{L}(nc_model *m) =
      motion_pose_cells(&m->tip) &&
      (\forall integer i, k; 0 <= i < m->count && 0 <= k < 9 ==>
        \initialized(&m->joints[i].origin.r[k])) &&
      (\forall integer i, k; 0 <= i < m->count && 0 <= k < 3 ==>
        \initialized(&m->joints[i].origin.p[k])) &&
      (\forall integer i, k; 0 <= i < m->count && 0 <= k < 3 ==>
        \initialized(&m->joints[i].axis[k])) &&
      (\forall integer i; 0 <= i < m->count ==> \initialized(&m->joints[i].lower)) &&
      (\forall integer i; 0 <= i < m->count ==> \initialized(&m->joints[i].upper)) &&
      (\forall integer i; 0 <= i < m->count ==> \initialized(&m->joints[i].kind));
    lemma motion_pose_cells_init{L}: \forall nc_pose *p;
      \initialized(p) <==> motion_pose_cells(p);
    lemma motion_joint_cells_init{L}: \forall nc_joint *j;
      \initialized(j) <==> motion_joint_cells(j);
    lemma motion_model_ready_joint{L}: \forall nc_model *m, integer i;
      motion_model_ready(m) && 0 <= i < m->count ==> motion_joint_cells(&m->joints[i]);
    lemma motion_model_ready_cells{L}: \forall nc_model *m;
      motion_model_ready(m) ==> motion_model_cells(m);
    lemma motion_model_cells_joint{L}: \forall nc_model *m, integer i;
      motion_model_cells(m) && 0 <= i < m->count ==> motion_joint_cells(&m->joints[i]);
    lemma motion_model_cells_ready{L}: \forall nc_model *m;
      motion_model_cells(m) ==> motion_model_ready(m);
    predicate motion_model_apart(nc_model *m, nc_ik_workspace *w, nc_motion_result *out) =
      (\forall integer i; 0 <= i < 16 ==> \separated(&m->joints[i],w) &&
        \separated(&m->joints[i],w->links+(0..15)) && \separated(&m->joints[i],&w->end) &&
        \separated(&m->joints[i],((double *)w->axes)+(0..47)) &&
        \separated(&m->joints[i],((double *)w->origins)+(0..47)) &&
        \separated(&m->joints[i],&out->fraction) && \separated(&m->joints[i],&out->samples) &&
        \separated(&m->joints[i],&out->contacts) && \separated(&m->joints[i],&out->release)) &&
      \separated(&m->tip,w) && \separated(&m->tip,w->links+(0..15)) &&
      \separated(&m->tip,&w->end) && \separated(&m->tip,((double *)w->axes)+(0..47)) &&
      \separated(&m->tip,((double *)w->origins)+(0..47)) &&
      \separated(&m->tip,&out->fraction) && \separated(&m->tip,&out->samples) &&
      \separated(&m->tip,&out->contacts) && \separated(&m->tip,&out->release) &&
      \separated(&m->count,w) && \separated(&m->count,&out->fraction) &&
      \separated(&m->count,&out->samples) && \separated(&m->count,&out->contacts) &&
      \separated(&m->count,&out->release);
    predicate motion_model_fk_apart(nc_model *m, nc_ik_workspace *w) =
      (\forall integer j, k; 0 <= j < 16 && 0 <= k < 9 ==>
        \separated(w->links+(0..15),&m->joints[j].origin.r[k]) && \separated(&w->end,&m->joints[j].origin.r[k]) &&
          \separated(((double *)w->axes)+(0..47),&m->joints[j].origin.r[k]) &&
          \separated(((double *)w->origins)+(0..47),&m->joints[j].origin.r[k])) &&
      (\forall integer j, k; 0 <= j < 16 && 0 <= k < 3 ==>
        \separated(w->links+(0..15),&m->joints[j].origin.p[k]) && \separated(&w->end,&m->joints[j].origin.p[k]) &&
          \separated(((double *)w->axes)+(0..47),&m->joints[j].origin.p[k]) &&
          \separated(((double *)w->origins)+(0..47),&m->joints[j].origin.p[k])) &&
      (\forall integer j, k; 0 <= j < 16 && 0 <= k < 3 ==>
        \separated(w->links+(0..15),&m->joints[j].axis[k]) && \separated(&w->end,&m->joints[j].axis[k]) &&
          \separated(((double *)w->axes)+(0..47),&m->joints[j].axis[k]) &&
          \separated(((double *)w->origins)+(0..47),&m->joints[j].axis[k]));
    lemma motion_model_fk_apart_cells: \forall nc_model *m, nc_ik_workspace *w;
      (\forall integer i; 0 <= i < 16 ==> \separated(&m->joints[i],w)) ==>
      motion_model_fk_apart(m,w);
    predicate motion_shape_fields_fk_apart(nc_shape *s, nc_ik_workspace *w) =
      (\forall integer k; 0 <= k < 9 ==>
        \separated(w->links+(0..15),&s->local.r[k]) && \separated(&w->end,&s->local.r[k]) &&
          \separated(((double *)w->axes)+(0..47),&s->local.r[k]) &&
          \separated(((double *)w->origins)+(0..47),&s->local.r[k])) &&
      (\forall integer k; 0 <= k < 3 ==>
        \separated(w->links+(0..15),&s->local.p[k]) && \separated(&w->end,&s->local.p[k]) &&
          \separated(((double *)w->axes)+(0..47),&s->local.p[k]) &&
          \separated(((double *)w->origins)+(0..47),&s->local.p[k]) &&
        \separated(w->links+(0..15),&s->a[k]) && \separated(&w->end,&s->a[k]) &&
          \separated(((double *)w->axes)+(0..47),&s->a[k]) &&
          \separated(((double *)w->origins)+(0..47),&s->a[k]) &&
        \separated(w->links+(0..15),&s->b[k]) && \separated(&w->end,&s->b[k]) &&
          \separated(((double *)w->axes)+(0..47),&s->b[k]) &&
          \separated(((double *)w->origins)+(0..47),&s->b[k]) &&
        \separated(w->links+(0..15),&s->half_extents[k]) && \separated(&w->end,&s->half_extents[k]) &&
          \separated(((double *)w->axes)+(0..47),&s->half_extents[k]) &&
          \separated(((double *)w->origins)+(0..47),&s->half_extents[k])) &&
      \separated(w->links+(0..15),&s->radius) && \separated(&w->end,&s->radius) &&
        \separated(((double *)w->axes)+(0..47),&s->radius) &&
        \separated(((double *)w->origins)+(0..47),&s->radius);
    predicate motion_shape_vertices_fk_apart{L}(nc_shape *s, nc_ik_workspace *w) =
      s->kind == NC_CONVEX ==> \forall integer j, k; 0 <= j < s->mesh.vertex_count && 0 <= k < 3 ==>
        \separated(w->links+(0..15),(double*)s->mesh.vertices[j]+k) &&
        \separated(&w->end,(double*)s->mesh.vertices[j]+k) &&
        \separated(((double *)w->axes)+(0..47),(double*)s->mesh.vertices[j]+k) &&
        \separated(((double *)w->origins)+(0..47),(double*)s->mesh.vertices[j]+k);
    predicate motion_shape_fk_apart{L}(nc_shape *s, nc_ik_workspace *w) =
      motion_shape_fields_fk_apart(s,w) && motion_shape_vertices_fk_apart(s,w);
    lemma motion_shape_fields_fk_apart_cells: \forall nc_shape *s, nc_ik_workspace *w;
      \separated(s,w) ==> motion_shape_fields_fk_apart(s,w);
    predicate motion_shape_fields_out_apart(nc_shape *s, nc_motion_result *out) =
      \separated(&s->link,&out->fraction) && \separated(&s->link,&out->samples) &&
      \separated(&s->kind,&out->fraction) && \separated(&s->kind,&out->samples) &&
      \separated(&s->mesh.vertex_count,&out->fraction) &&
      \separated(&s->mesh.vertex_count,&out->samples) &&
      \separated(&s->mesh.vertices,&out->fraction) &&
      \separated(&s->mesh.vertices,&out->samples) &&
      (\forall integer k; 0 <= k < 9 ==>
        \separated(&s->local.r[k],&out->fraction) && \separated(&s->local.r[k],&out->samples)) &&
      (\forall integer k; 0 <= k < 3 ==>
        \separated(&s->local.p[k],&out->fraction) && \separated(&s->local.p[k],&out->samples) &&
        \separated(&s->a[k],&out->fraction) && \separated(&s->a[k],&out->samples) &&
        \separated(&s->b[k],&out->fraction) && \separated(&s->b[k],&out->samples) &&
        \separated(&s->half_extents[k],&out->fraction) &&
        \separated(&s->half_extents[k],&out->samples)) &&
      \separated(&s->radius,&out->fraction) && \separated(&s->radius,&out->samples);
    predicate motion_shape_vertices_out_apart{L}(nc_shape *s, nc_motion_result *out) =
      s->kind == NC_CONVEX ==> \forall integer j, k; 0 <= j < s->mesh.vertex_count && 0 <= k < 3 ==>
        \separated((double*)s->mesh.vertices[j]+k,&out->fraction) &&
        \separated((double*)s->mesh.vertices[j]+k,&out->samples);
    predicate motion_shape_out_apart{L}(nc_shape *s, nc_motion_result *out) =
      motion_shape_fields_out_apart(s,out) && motion_shape_vertices_out_apart(s,out);
    lemma motion_shape_fields_out_apart_cells: \forall nc_shape *s, nc_motion_result *out;
      \separated(s,out) ==> motion_shape_fields_out_apart(s,out);
    lemma motion_model_apart_cells: \forall nc_model *m, nc_ik_workspace *w,
      nc_motion_result *out;
      \separated(m->joints+(0..15),w) && \separated(&m->tip,w) &&
      \separated(m->joints+(0..15),out) && \separated(&m->tip,out) &&
      \separated(&m->count,w) && \separated(&m->count,out) ==>
      motion_model_apart(m,w,out);
    predicate motion_model_scalars_kept{A,B}(nc_model *m) =
      \at(m->count,A) == \at(m->count,B) && \at(m->count,A) <= 16 &&
      \forall integer j; 0 <= j < 16 ==> \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B);
    predicate motion_model_origins_kept{A,B}(nc_model *m) =
      \forall integer j; 0 <= j < 16 ==> fk_pose_numeric_equal{A,B}(\at(&m->joints[j].origin,A));
    predicate motion_model_axes_kept{A,B}(nc_model *m) =
      \forall integer j, i; 0 <= j < 16 && 0 <= i < 3 ==>
        motion_value_kept{A,B}(\at(&m->joints[j].axis[i],A));
    lemma motion_model_parts{A,B}: \forall nc_model *m;
      motion_model_scalars_kept{A,B}(m) && motion_model_origins_kept{A,B}(m) &&
      motion_model_axes_kept{A,B}(m) ==> motion_model_kept{A,B}(m);
    lemma motion_model_chain{A,B,C}: \forall nc_model *m;
      motion_model_kept{A,B}(m) && motion_model_kept{B,C}(m) ==> motion_model_kept{A,C}(m);
    predicate motion_shape_fields_kept{A,B}(nc_shape *s) =
      \at(s->link,A) == \at(s->link,B) && \at(s->kind,A) == \at(s->kind,B) &&
      \at(s->mesh.vertex_count,A) == \at(s->mesh.vertex_count,B) &&
      \at(s->mesh.vertices,A) == \at(s->mesh.vertices,B) &&
      fk_pose_numeric_equal{A,B}(\at(&s->local,A)) && motion_value_kept{A,B}(\at(&s->radius,A)) &&
      motion_value_kept{A,B}(\at(&s->a[0],A)) && motion_value_kept{A,B}(\at(&s->a[1],A)) &&
      motion_value_kept{A,B}(\at(&s->a[2],A)) && motion_value_kept{A,B}(\at(&s->b[0],A)) &&
      motion_value_kept{A,B}(\at(&s->b[1],A)) && motion_value_kept{A,B}(\at(&s->b[2],A)) &&
      motion_value_kept{A,B}(\at(&s->half_extents[0],A)) &&
      motion_value_kept{A,B}(\at(&s->half_extents[1],A)) &&
      motion_value_kept{A,B}(\at(&s->half_extents[2],A));
    predicate motion_shape_layout_kept{A,B}(nc_shape *s) =
      \at(s->link,A) == \at(s->link,B) && \at(s->kind,A) == \at(s->kind,B) &&
      \at(s->mesh.vertex_count,A) == \at(s->mesh.vertex_count,B) &&
      \at(s->mesh.vertices,A) == \at(s->mesh.vertices,B);
    predicate motion_shape_vertices_kept_at{A,B,P}(nc_shape *s) =
      \at(s->kind,P) == NC_CONVEX ==>
        \forall integer j, i; 0 <= j < \at(s->mesh.vertex_count,P) && 0 <= i < 3 ==>
          motion_value_kept{A,B}(\at((double*)s->mesh.vertices[j]+i,P));
    lemma motion_shape_rebase{A,B,P}: \forall nc_shape *s;
      motion_shape_fields_kept{A,B}(s) && motion_shape_layout_kept{B,P}(s) &&
      motion_shape_vertices_kept_at{A,B,P}(s) ==> motion_shape_kept{A,B}(s);
    lemma motion_shape_chain{A,B,C}: \forall nc_shape *s;
      motion_shape_kept{A,B}(s) && motion_shape_kept{B,C}(s) ==> motion_shape_kept{A,C}(s);
    lemma motion_path_chain{A,B,C}: \forall double *start, *goal;
      motion_path_kept{A,B}(start,goal) && motion_path_kept{B,C}(start,goal) ==>
      motion_path_kept{A,C}(start,goal);
    lemma motion_inputs_chain{A,B,C}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high;
      motion_inputs_kept{A,B}(m,start,goal,low,high) &&
      motion_inputs_kept{B,C}(m,start,goal,low,high) ==>
      motion_inputs_kept{A,C}(m,start,goal,low,high);
    lemma motion_placement_world{L}: \forall nc_model *m, motion_sample v, nc_shape *s,
        nc_pose t, u, real rotation, position;
      sample_placement(m,v,s,t,rotation,position) && fk_trace_equal(t,u) ==>
      sample_placement(m,v,s,u,rotation,position);
    lemma motion_placement_kept{A,B}: \forall nc_model *m, motion_sample v, nc_shape *s,
        nc_pose t, real rotation, position;
      motion_model_kept{A,B}(m) && motion_shape_kept{A,B}(s) &&
      sample_placement{A}(m,v,s,t,rotation,position) ==>
      sample_placement{B}(m,v,s,t,rotation,position);
    lemma motion_shape_cells{A,B}: \forall nc_shape *s;
      motion_shape_kept{A,B}(s) ==>
      \at((real)s->radius,A) == \at((real)s->radius,B) &&
      \at((real)s->a[0],A) == \at((real)s->a[0],B) && \at((real)s->a[1],A) == \at((real)s->a[1],B) &&
      \at((real)s->a[2],A) == \at((real)s->a[2],B) && \at((real)s->b[0],A) == \at((real)s->b[0],B) &&
      \at((real)s->b[1],A) == \at((real)s->b[1],B) && \at((real)s->b[2],A) == \at((real)s->b[2],B) &&
      \at((real)s->half_extents[0],A) == \at((real)s->half_extents[0],B) &&
      \at((real)s->half_extents[1],A) == \at((real)s->half_extents[1],B) &&
      \at((real)s->half_extents[2],A) == \at((real)s->half_extents[2],B);
    lemma motion_radius_kept{A,B}: \forall nc_shape *s, real radius;
      motion_shape_kept{A,B}(s) && shape_radius_covers{A}(s,radius) ==>
      shape_radius_covers{B}(s,radius);
    lemma motion_nominal_kept{A,B}: \forall nc_shape *s, real x, y, z, upper;
      motion_shape_kept{A,B}(s) && nominal_projection_covers{A}(s,x,y,z,upper) ==>
      nominal_projection_covers{B}(s,x,y,z,upper);
    lemma motion_terms_kept{A,B}: \forall nc_shape *s, nc_pose t,
        real ux, uy, uz, rotation, position, upper, radius,
        real x, y, z, u_norm, dot_error, polar_error, nominal, translation;
      motion_shape_kept{A,B}(s) &&
      projection_value_terms{A}(s,t,ux,uy,uz,rotation,position,upper,radius,
        x,y,z,u_norm,dot_error,polar_error,nominal,translation) ==>
      projection_value_terms{B}(s,t,ux,uy,uz,rotation,position,upper,radius,
        x,y,z,u_norm,dot_error,polar_error,nominal,translation);
    lemma motion_certificate_kept{A,B}: \forall nc_shape *s, nc_pose t,
        real ux, uy, uz, rotation, position, upper, radius;
      motion_shape_kept{A,B}(s) &&
      projection_value_certificate{A}(s,t,ux,uy,uz,rotation,position,upper,radius) ==>
      projection_value_certificate{B}(s,t,ux,uy,uz,rotation,position,upper,radius);
    lemma motion_joint_cells{A,B}: \forall nc_model *m, double *start, *goal, integer j;
      motion_model_kept{A,B}(m) && motion_path_kept{A,B}(start,goal) && 0 <= j < 16 ==>
      \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
      \at((real)m->joints[j].origin.p[0],A) == \at((real)m->joints[j].origin.p[0],B) &&
      \at((real)m->joints[j].origin.p[1],A) == \at((real)m->joints[j].origin.p[1],B) &&
      \at((real)m->joints[j].origin.p[2],A) == \at((real)m->joints[j].origin.p[2],B) &&
      \at((real)start[j],A) == \at((real)start[j],B) &&
      \at((real)goal[j],A) == \at((real)goal[j],B);
    lemma motion_travel_kept{A,B}: \forall nc_model *m, double *start, *goal, integer far, k,
        real seed;
      motion_model_kept{A,B}(m) && motion_path_kept{A,B}(start,goal) && 0 <= k <= far <= 16 ==>
      motion_travel_down{A,B}(m,start,goal,far,seed,k);
    lemma motion_trace_kept{A,B}: \forall nc_model *m, double *start, *goal, integer far, j,
        real seed, reach, rate, drift;
      motion_model_kept{A,B}(m) && motion_path_kept{A,B}(start,goal) && 0 <= j <= far <= 16 &&
      travel_trace{A}(m,start,goal,far,seed,j,reach,rate,drift) ==>
      travel_trace{B}(m,start,goal,far,seed,j,reach,rate,drift);
    lemma motion_path_cells{A,B}: \forall double *start, *goal, integer j;
      motion_path_kept{A,B}(start,goal) && 0 <= j < 16 ==>
      \at((real)start[j],A) == \at((real)start[j],B) && \at((real)goal[j],A) == \at((real)goal[j],B);
    lemma motion_anchor_kept{A,B}: \forall double *start, *goal, motion_sample v, real anchor,
        integer j;
      motion_path_kept{A,B}(start,goal) && 0 <= j < 16 &&
      motion_anchor_bound{A}(start,goal,v,anchor,j) ==> motion_anchor_bound{B}(start,goal,v,anchor,j);
    lemma motion_anchors_kept{A,B}: \forall double *start, *goal, motion_sample v, real anchor,
        integer n;
      motion_path_kept{A,B}(start,goal) && n <= 16 && motion_anchors{A}(start,goal,v,anchor,n) ==>
      motion_anchors{B}(start,goal,v,anchor,n);
    lemma motion_interval_at_kept{A,B}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, real depth, left, right, motion_sample v, real anchor,
        nc_pose tl, th, real rl, pl, rh, ph, dx, dy, dz, ul, ral, uh, rah, seed, n, reach, rate,
        drift, dn, dl;
      motion_inputs_kept{A,B}(m,start,goal,low,high) &&
      -1 <= \at(low->link,A) <= \at(high->link,A) < 16 &&
      motion_interval_at{A}(m,start,goal,low,high,depth,left,right,v,anchor,tl,th,rl,pl,rh,ph,
        dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,dn,dl) ==>
      motion_interval_at{B}(m,start,goal,low,high,depth,left,right,v,anchor,tl,th,rl,pl,rh,ph,
        dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,dn,dl);
    lemma motion_interval_kept{A,B}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, real depth, left, right;
      motion_inputs_kept{A,B}(m,start,goal,low,high) &&
      -1 <= \at(low->link,A) <= \at(high->link,A) < 16 &&
      motion_interval{A}(m,start,goal,low,high,depth,left,right) ==>
      motion_interval{B}(m,start,goal,low,high,depth,left,right);
    lemma motion_cover_use{L}: \forall real t, left, right, nc_model *m, double *start, *goal,
        nc_shape *low, *high, real depth;
      motion_cover(m,start,goal,low,high,depth,left,right) && left <= t <= right ==>
      motion_point(m,start,goal,low,high,depth,left,right,t);
    lemma motion_point_use{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, right, t;
      motion_point(m,start,goal,low,high,depth,left,right,t) ==>
      \exists real a, b; left <= a <= t <= b <= right &&
        motion_interval(m,start,goal,low,high,depth,a,b);
    lemma motion_point_kept{A,B}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, real depth, left, right, t;
      motion_inputs_kept{A,B}(m,start,goal,low,high) &&
      -1 <= \at(low->link,A) <= \at(high->link,A) < 16 &&
      motion_point{A}(m,start,goal,low,high,depth,left,right,t) ==>
      motion_point{B}(m,start,goal,low,high,depth,left,right,t);
    lemma motion_interval_assembled{L}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, motion_sample v, nc_pose tl, th,
        real depth, left, right, rl, pl, rh, ph, dx, dy, dz, ul, ral, uh, rah, sum, radius,
          seed, n, reach, rate, drift, norm, limit, dl;
      sample_trace(m,v) && sample_model(m,v) && left <= right &&
      (\forall integer j; 0 <= j < m->count ==> motion_anchor_bound(start,goal,v,left,j)) &&
      sample_placement(m,v,low,tl,rl,pl) && sample_placement(m,v,high,th,rh,ph) &&
      projection_value_certificate(low,tl,dx,dy,dz,rl,pl,ul,ral) &&
      projection_value_certificate(high,th,-dx,-dy,-dz,rh,ph,uh,rah) && ul+uh <= sum &&
      rah <= radius &&
      travel_norm(high->local.p[0],high->local.p[1],high->local.p[2],n) && radius+n <= seed &&
      travel_trace(m,start,goal,high->link+1,seed,low->link+1,reach,rate,drift) &&
      0 <= norm && dx*dx+dy*dy+dz*dz <= norm*norm &&
      sum+((right-left)*rate+drift)*norm < limit &&
      0 <= dl && dl*dl <= dx*dx+dy*dy+dz*dz && limit <= depth*dl ==>
      motion_interval_at(m,start,goal,low,high,depth,left,right,v,left,tl,th,rl,pl,rh,ph,
        dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,norm,dl);
    lemma motion_interval_from_at{L}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, motion_sample v, nc_pose tl, th, real depth, left, right, anchor,
        rl, pl, rh, ph, dx, dy, dz, ul, ral, uh, rah, seed, n, reach, rate, drift, dn, dl;
      motion_interval_at(m,start,goal,low,high,depth,left,right,v,anchor,tl,th,rl,pl,rh,ph,
        dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,dn,dl) ==>
      motion_interval(m,start,goal,low,high,depth,left,right);
    lemma motion_point_widen{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, middle, right, t;
      middle <= right && motion_point(m,start,goal,low,high,depth,left,middle,t) ==>
      motion_point(m,start,goal,low,high,depth,left,right,t);
    lemma motion_point_interval{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, right, a, b, t;
      left <= a <= t <= b <= right && motion_interval(m,start,goal,low,high,depth,a,b) ==>
      motion_point(m,start,goal,low,high,depth,left,right,t);
    lemma motion_point_before{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, middle, right, t;
      left <= t <= middle <= right && motion_cover(m,start,goal,low,high,depth,left,middle) ==>
      motion_point(m,start,goal,low,high,depth,left,right,t);
    lemma motion_point_after{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, middle, right, t;
      middle <= t <= right && motion_cover(m,start,goal,low,high,depth,left,middle) &&
      motion_interval(m,start,goal,low,high,depth,middle,right) ==>
      motion_point(m,start,goal,low,high,depth,left,right,t);
    lemma motion_cover_single{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, right;
      left <= right && motion_interval(m,start,goal,low,high,depth,left,right) ==>
      motion_cover(m,start,goal,low,high,depth,left,right);
    lemma motion_cover_extend{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, middle, right;
      middle <= right && motion_cover(m,start,goal,low,high,depth,left,middle) &&
      motion_interval(m,start,goal,low,high,depth,middle,right) ==>
      motion_cover(m,start,goal,low,high,depth,left,right);
    lemma motion_cover_kept{A,B}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, real depth, left, right;
      motion_inputs_kept{A,B}(m,start,goal,low,high) &&
      -1 <= \at(low->link,A) <= \at(high->link,A) < 16 &&
      motion_cover{A}(m,start,goal,low,high,depth,left,right) ==>
      motion_cover{B}(m,start,goal,low,high,depth,left,right);
    }
*/

/* pair_gap keeps the inputs. Stated here, after the predicate that says so: the function
 * itself comes before it. */
/*@ ensures pair_gap_inputs: track != 0 ==> motion_inputs_kept{Post,Pre}(m,start,goal,
      (nc_shape*)low->shape,(nc_shape*)high->shape);
*/
static int pair_gap(const placed_shape *low, const placed_shape *high, const double d[3],
                    double *sum, double *radius)
    /*@ ghost (nc_model *m, unsigned n, int keep, double *base, double *start, double *goal,
           int track) */
    ;

/*@ ensures overlap_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,
      (nc_shape*)low->shape,(nc_shape*)high->shape);
*/
static void least_overlap(const placed_shape *low, const placed_shape *high, double d[3],
                          double *sum)
    /*@ ghost (double *base, nc_model *m, double *start, double *goal) */;

/* The state of check_pair between samples. `fixed` is the separating direction in the frame
 * of the lower link during contact. */
typedef struct {
    pair_motion pair;
    placed_shape low, high;
    double direction[3], fixed[3];
    double s, least;
    int contact;
} pair_walk;

/* The radius store and the travel bound of the first step, apart from check_pair so that the
 * shape facts cross the three written cells in a small context. */
/*@ requires trip_in_1: \valid(walk) && \valid_read(walk->pair.low) && \valid_read(walk->pair.high);
    requires trip_in_2: \initialized(&walk->pair.low) && \initialized(&walk->pair.high);
    requires trip_in_3: \initialized(&walk->pair.low->link) && \initialized(&walk->pair.high->link);
    requires trip_in_4: \initialized(walk->pair.high->local.p+(0..2));
    requires trip_in_5: \valid_read(m) && \initialized(&m->count) && m->count <= 16;
    requires trip_in_6: -1 <= walk->pair.low->link < walk->pair.high->link < m->count;
    requires trip_in_7: \is_finite(radius) && 0 <= radius <= 5e6;
    requires trip_in_8: translation_bounded(&walk->pair.high->local,1e6);
    requires trip_in_9: travel_joints((nc_model*)m,walk->pair.low->link,walk->pair.high->link);
    requires trip_in_10: \valid_read(start+(0..15)) && \valid_read(goal+(0..15));
    requires trip_in_11: \forall integer j; walk->pair.low->link < j <= walk->pair.high->link ==>
      \initialized(start+j) && \initialized(goal+j) && \is_finite(start[j]) &&
      \is_finite(goal[j]) && -1e6 <= start[j] <= 1e6 && -1e6 <= goal[j] <= 1e6;
    requires trip_in_12: \separated(&walk->pair,m) && \separated(&walk->pair,walk->pair.low) &&
      \separated(&walk->pair,walk->pair.high) && \separated(&walk->pair,start+(0..15)) &&
      \separated(&walk->pair,goal+(0..15));
    requires trip_in_13: \separated(m->joints+(0..15), &__fc_errno) &&
      \separated(&walk->pair.high->local, &__fc_errno);
    requires trip_in_low: motion_placed(&walk->low) && motion_ready(&walk->low) &&
      motion_slot(&walk->low,&walk->pair.radius) && motion_slot(&walk->low,&walk->pair.rate) &&
      motion_slot(&walk->low,&walk->pair.drift);
    requires trip_in_base: base_rows(base) && \separated(base+(0..8),walk);
    requires trip_in_high: motion_placed(&walk->high) && motion_ready(&walk->high) &&
      motion_slot(&walk->high,&walk->pair.radius) && motion_slot(&walk->high,&walk->pair.rate) &&
      motion_slot(&walk->high,&walk->pair.drift);
    terminates \true; exits \false;
    assigns walk->pair.radius, walk->pair.rate, walk->pair.drift;
    ensures trip_radius: \initialized(&walk->pair.radius) && walk->pair.radius == radius &&
      \is_finite(walk->pair.radius) && 0 <= walk->pair.radius <= 5e6;
    ensures trip_bounds: \initialized(&walk->pair.rate) && \initialized(&walk->pair.drift) &&
      \is_finite(walk->pair.rate) && 1e-301 <= walk->pair.rate <= 4e15 &&
      \is_finite(walk->pair.drift) && 0 <= walk->pair.drift <= 2;
    ensures trip_traced: \exists real seed, n, reach;
      travel_norm(walk->pair.high->local.p[0],walk->pair.high->local.p[1],
        walk->pair.high->local.p[2],n) && radius+n <= seed &&
      travel_trace{Pre}((nc_model*)m,(double*)start,(double*)goal,walk->pair.high->link+1,seed,
        walk->pair.low->link+1,reach,walk->pair.rate,walk->pair.drift);
    ensures trip_low: motion_placed(&walk->low) && motion_ready(&walk->low);
    ensures trip_high: motion_placed(&walk->high) && motion_ready(&walk->high);
    ensures trip_base: base_rows(base);
    ensures trip_inputs: motion_inputs_kept{Post,Pre}((nc_model*)m,(double*)start,(double*)goal,
      (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape);
*/
static void walk_travel(const nc_model *m, const double *start, const double *goal, pair_walk *walk,
                        double radius) /*@ ghost (double *base) */ {
    /*@ ghost
      shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->pair.radius, 1, walk->low.shape->kind == NC_CONVEX,
                           walk->low.shape->mesh.vertex_count, (double (*)[3])walk->low.shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->pair.radius, 1, walk->high.shape->kind == NC_CONVEX,
                           walk->high.shape->mesh.vertex_count, (double (*)[3])walk->high.shape->mesh.vertices);
      inputs_cells_apart_of((nc_model *)m, (double *)start, (double *)goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->pair.radius, 1);
      shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->pair.rate, 1, walk->low.shape->kind == NC_CONVEX,
                           walk->low.shape->mesh.vertex_count, (double (*)[3])walk->low.shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->pair.rate, 1, walk->high.shape->kind == NC_CONVEX,
                           walk->high.shape->mesh.vertex_count, (double (*)[3])walk->high.shape->mesh.vertices);
      inputs_cells_apart_of((nc_model *)m, (double *)start, (double *)goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->pair.rate, 1);
      shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->pair.drift, 1, walk->low.shape->kind == NC_CONVEX,
                           walk->low.shape->mesh.vertex_count, (double (*)[3])walk->low.shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->pair.drift, 1, walk->high.shape->kind == NC_CONVEX,
                           walk->high.shape->mesh.vertex_count, (double (*)[3])walk->high.shape->mesh.vertices);
      inputs_cells_apart_of((nc_model *)m, (double *)start, (double *)goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->pair.drift, 1);
    */
    walk->pair.radius = radius;
    /*@ assert trip_kept: motion_model_kept{Pre,Here}((nc_model*)m) &&
          motion_path_kept{Pre,Here}((double*)start,(double*)goal) &&
          motion_model_kept{Here,Pre}((nc_model*)m) &&
          motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
    /*@ assert trip_stored_low: motion_placed(&walk->low); */
    /*@ assert trip_stored_high: motion_placed(&walk->high); */
    /*@ assert trip_joints: travel_joints((nc_model*)m,walk->pair.low->link,walk->pair.high->link); */
    /*@ ghost Stored: ; */
    bound_travel(m, start, goal, &walk->pair);
    /*@ assert trip_placed_low: motion_placed(&walk->low); */
    /*@ assert trip_placed_high: motion_placed(&walk->high); */
    /*@ assert trip_world: fk_pose_numeric_equal{Pre,Here}(&walk->low.world) &&
          fk_pose_numeric_equal{Pre,Here}(&walk->high.world) &&
          \valid_read(&walk->low.allowance[0]+(0..1)) &&
          \valid_read(&walk->high.allowance[0]+(0..1)) &&
          \initialized(&walk->low.allowance[0]+(0..1)) &&
          \initialized(&walk->high.allowance[0]+(0..1)); */
    /*@ assert trip_carry: ready_carry{Pre,Here}(&walk->low) &&
          ready_carry{Pre,Here}(&walk->high); */
    /*@ assert trip_ready: motion_ready(&walk->low) && motion_ready(&walk->high); */
    /*@ assert trip_rows: base_rows(base); */
    /*@ assert trip_inputs_here: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,
          (double*)goal,(nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape); */
}

/* The model and shape cells apart from the walk, one cell each, for the placement calls that
 * write into it. */
/*@
    predicate motion_model_walk_apart(nc_model *m, pair_walk *k) =
      \forall integer j; 0 <= j < 16 ==>
        (\forall integer i; 0 <= i < 9 ==>
          \separated(&m->joints[j].origin.r[i],&k->low.world) &&
          \separated(&m->joints[j].origin.r[i],&k->low.allowance[0]+(0..1)) &&
          \separated(&m->joints[j].origin.r[i],&k->high.world) &&
          \separated(&m->joints[j].origin.r[i],&k->high.allowance[0]+(0..1))) &&
        (\forall integer i; 0 <= i < 3 ==>
          \separated(&m->joints[j].origin.p[i],&k->low.world) &&
          \separated(&m->joints[j].origin.p[i],&k->low.allowance[0]+(0..1)) &&
          \separated(&m->joints[j].origin.p[i],&k->high.world) &&
          \separated(&m->joints[j].origin.p[i],&k->high.allowance[0]+(0..1))) &&
        (\forall integer i; 0 <= i < 3 ==>
          \separated(&m->joints[j].axis[i],&k->low.world) &&
          \separated(&m->joints[j].axis[i],&k->low.allowance[0]+(0..1)) &&
          \separated(&m->joints[j].axis[i],&k->high.world) &&
          \separated(&m->joints[j].axis[i],&k->high.allowance[0]+(0..1)));
    lemma motion_model_walk_apart_cells: \forall nc_model *m, pair_walk *k;
      (\forall integer j; 0 <= j < 16 ==> \separated(&m->joints[j],k)) ==>
      motion_model_walk_apart(m,k);
    predicate motion_links_walk_apart(nc_ik_workspace *w, pair_walk *k) =
      \forall integer j; 0 <= j < 16 ==>
        (\forall integer i; 0 <= i < 9 ==>
          \separated(&w->links[j].r[i],&k->low.world) &&
          \separated(&w->links[j].r[i],&k->low.allowance[0]+(0..1)) &&
          \separated(&w->links[j].r[i],&k->high.world) &&
          \separated(&w->links[j].r[i],&k->high.allowance[0]+(0..1))) &&
        (\forall integer i; 0 <= i < 3 ==>
          \separated(&w->links[j].p[i],&k->low.world) &&
          \separated(&w->links[j].p[i],&k->low.allowance[0]+(0..1)) &&
          \separated(&w->links[j].p[i],&k->high.world) &&
          \separated(&w->links[j].p[i],&k->high.allowance[0]+(0..1)));
    lemma motion_links_walk_apart_cells: \forall nc_ik_workspace *w, pair_walk *k;
      \separated(w->links+(0..15),k) ==> motion_links_walk_apart(w,k);
    predicate motion_shape_fields_walk_apart(nc_shape *s, pair_walk *k) =
      (\separated(&s->radius,&k->low.world) && \separated(&s->radius,&k->low.allowance[0]+(0..1)) &&
        \separated(&s->radius,&k->high.world) && \separated(&s->radius,&k->high.allowance[0]+(0..1))) &&
      (\forall integer i; 0 <= i < 9 ==>
        \separated(&s->local.r[i],&k->low.world) && \separated(&s->local.r[i],&k->low.allowance[0]+(0..1)) &&
        \separated(&s->local.r[i],&k->high.world) && \separated(&s->local.r[i],&k->high.allowance[0]+(0..1))) &&
      (\forall integer i; 0 <= i < 3 ==>
        \separated(&s->local.p[i],&k->low.world) && \separated(&s->local.p[i],&k->low.allowance[0]+(0..1)) &&
        \separated(&s->local.p[i],&k->high.world) && \separated(&s->local.p[i],&k->high.allowance[0]+(0..1))) &&
      (\forall integer i; 0 <= i < 3 ==>
        \separated(&s->a[i],&k->low.world) && \separated(&s->a[i],&k->low.allowance[0]+(0..1)) &&
        \separated(&s->a[i],&k->high.world) && \separated(&s->a[i],&k->high.allowance[0]+(0..1))) &&
      (\forall integer i; 0 <= i < 3 ==>
        \separated(&s->b[i],&k->low.world) && \separated(&s->b[i],&k->low.allowance[0]+(0..1)) &&
        \separated(&s->b[i],&k->high.world) && \separated(&s->b[i],&k->high.allowance[0]+(0..1))) &&
      (\forall integer i; 0 <= i < 3 ==>
        \separated(&s->half_extents[i],&k->low.world) && \separated(&s->half_extents[i],&k->low.allowance[0]+(0..1)) &&
        \separated(&s->half_extents[i],&k->high.world) && \separated(&s->half_extents[i],&k->high.allowance[0]+(0..1)));
    lemma motion_shape_fields_walk_apart_cells: \forall nc_shape *s, pair_walk *k;
      \separated(s,k) ==> motion_shape_fields_walk_apart(s,k);
    predicate motion_shape_vertices_walk_apart{L}(nc_shape *s, pair_walk *k) =
      s->kind == NC_CONVEX ==> \forall integer j, i; 0 <= j < s->mesh.vertex_count && 0 <= i < 3 ==>
        \separated((double*)s->mesh.vertices[j]+i,&k->low.world) &&
        \separated((double*)s->mesh.vertices[j]+i,&k->low.allowance[0]+(0..1)) &&
        \separated((double*)s->mesh.vertices[j]+i,&k->high.world) &&
        \separated((double*)s->mesh.vertices[j]+i,&k->high.allowance[0]+(0..1));
*/

/* motion_placed in parts. The shape part is stated cell by cell, every initialised cell and
 * every shape parameter on its own, so that the stores and calls of one check_pair iteration
 * can be peeled off each cell: none of them writes a shape. The convex vertices stay guarded by
 * the kind, as in motion_shape_kept. placed_shape_whole gives back the forms of
 * motion_shape_cases and \initialized(s). The pose quality is what nc_pose_valid checks after
 * the placements, at the same memory state, so placed_from_parts closes motion_placed. */
/* The initialization of a shape, cell by cell: the form in which it is carried across writes
 * to other objects, since the initialization of the whole shape is not a read that can be
 * taken off them. */
/*@ predicate shape_fields_init{L}(nc_shape *s) =
      \initialized(&s->kind) && \initialized(&s->link) && \initialized(&s->local.r[0]) &&
      \initialized(&s->local.r[1]) && \initialized(&s->local.r[2]) && \initialized(&s->local.r[3]) &&
      \initialized(&s->local.r[4]) && \initialized(&s->local.r[5]) && \initialized(&s->local.r[6]) &&
      \initialized(&s->local.r[7]) && \initialized(&s->local.r[8]) && \initialized(&s->local.p[0]) &&
      \initialized(&s->local.p[1]) && \initialized(&s->local.p[2]) && \initialized(&s->a[0]) &&
      \initialized(&s->a[1]) && \initialized(&s->a[2]) && \initialized(&s->b[0]) &&
      \initialized(&s->b[1]) && \initialized(&s->b[2]) && \initialized(&s->radius) &&
      \initialized(&s->half_extents[0]) && \initialized(&s->half_extents[1]) && \initialized(&s->half_extents[2]) &&
      \initialized(&s->mesh.vertices) && \initialized(&s->mesh.vertex_count) && \initialized(&s->mesh.triangles) &&
      \initialized(&s->mesh.triangle_count);
*/
/*@ predicate placed_shape_parts{L}(nc_shape *s) =
      \valid_read(s) && \separated(s,&__fc_errno) &&
      \initialized(&s->kind) && \initialized(&s->link) && \initialized(&s->local.r[0]) &&
      \initialized(&s->local.r[1]) && \initialized(&s->local.r[2]) && \initialized(&s->local.r[3]) &&
      \initialized(&s->local.r[4]) && \initialized(&s->local.r[5]) && \initialized(&s->local.r[6]) &&
      \initialized(&s->local.r[7]) && \initialized(&s->local.r[8]) && \initialized(&s->local.p[0]) &&
      \initialized(&s->local.p[1]) && \initialized(&s->local.p[2]) && \initialized(&s->a[0]) &&
      \initialized(&s->a[1]) && \initialized(&s->a[2]) && \initialized(&s->b[0]) &&
      \initialized(&s->b[1]) && \initialized(&s->b[2]) && \initialized(&s->radius) &&
      \initialized(&s->half_extents[0]) && \initialized(&s->half_extents[1]) && \initialized(&s->half_extents[2]) &&
      \initialized(&s->mesh.vertices) && \initialized(&s->mesh.vertex_count) && \initialized(&s->mesh.triangles) &&
      \initialized(&s->mesh.triangle_count) &&
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE || s->kind == NC_BOX ||
        s->kind == NC_CYLINDER || s->kind == NC_CONVEX) &&
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
          \is_finite(s->a[0]) && -1e6 <= s->a[0] <= 1e6 &&
          \is_finite(s->a[1]) && -1e6 <= s->a[1] <= 1e6 &&
          \is_finite(s->a[2]) && -1e6 <= s->a[2] <= 1e6 &&
          \is_finite(s->b[0]) && -1e6 <= s->b[0] <= 1e6 &&
          \is_finite(s->b[1]) && -1e6 <= s->b[1] <= 1e6 &&
          \is_finite(s->b[2]) && -1e6 <= s->b[2] <= 1e6 &&
          \is_finite(s->radius) && 0 <= s->radius <= 1e6) &&
      (s->kind == NC_BOX ==>
          \is_finite(s->half_extents[0]) && 0 <= s->half_extents[0] <= 1e6 &&
          \is_finite(s->half_extents[1]) && 0 <= s->half_extents[1] <= 1e6 &&
          \is_finite(s->half_extents[2]) && 0 <= s->half_extents[2] <= 1e6) &&
      (s->kind == NC_CYLINDER ==> \is_finite(s->radius) && 0 <= s->radius <= 1e6 &&
          \is_finite(s->half_extents[2]) && 0 <= s->half_extents[2] <= 1e6) &&
      (s->kind == NC_CONVEX ==> s->mesh.vertices != \null && 1 <= s->mesh.vertex_count <= 65536 &&
        \forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \valid_read(s->mesh.vertices[j]+(0..2)) &&
          \separated(s->mesh.vertices[j]+(0..2),&__fc_errno) &&
          \initialized(&s->mesh.vertices[j][0]) && \initialized(&s->mesh.vertices[j][1]) &&
          \initialized(&s->mesh.vertices[j][2]) &&
          \is_finite(s->mesh.vertices[j][0]) && -1e6 <= s->mesh.vertices[j][0] <= 1e6 &&
          \is_finite(s->mesh.vertices[j][1]) && -1e6 <= s->mesh.vertices[j][1] <= 1e6 &&
          \is_finite(s->mesh.vertices[j][2]) && -1e6 <= s->mesh.vertices[j][2] <= 1e6);
    predicate placed_shape_out{L}(nc_shape *s, double *out) =
      \separated(out+(0..2),s) &&
      (s->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(out+(0..2),s->mesh.vertices[j]+(0..2)));
    lemma placed_shape_from_scene{L}: \forall nc_shape *s;
      scene_local_pose(s) && shape_parameters_valid(s) && \separated(s,&__fc_errno) &&
      (s->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(s->mesh.vertices[j]+(0..2),&__fc_errno)) ==>
      placed_shape_parts(s);
    lemma placed_shape_whole{L}: \forall nc_shape *s;
      placed_shape_parts(s) ==> \initialized(s) && motion_shape_cases(s);
    predicate world_cells{L}(placed_shape *s) =
      \initialized(&s->world.r[0]) && \initialized(&s->world.r[1]) && \initialized(&s->world.r[2]) &&
      \initialized(&s->world.r[3]) && \initialized(&s->world.r[4]) && \initialized(&s->world.r[5]) &&
      \initialized(&s->world.r[6]) && \initialized(&s->world.r[7]) && \initialized(&s->world.r[8]) &&
      \initialized(&s->world.p[0]) && \initialized(&s->world.p[1]) && \initialized(&s->world.p[2]);
    predicate placed_parts{L}(placed_shape *s) =
      \valid_read(s) && \initialized(&s->shape) && \separated(&s->world,&__fc_errno) &&
      \initialized(&s->world.r[0]) && \initialized(&s->world.r[1]) && \initialized(&s->world.r[2]) &&
      \initialized(&s->world.r[3]) && \initialized(&s->world.r[4]) && \initialized(&s->world.r[5]) &&
      \initialized(&s->world.r[6]) && \initialized(&s->world.r[7]) && \initialized(&s->world.r[8]) &&
      \initialized(&s->world.p[0]) && \initialized(&s->world.p[1]) && \initialized(&s->world.p[2]) &&
      placed_shape_parts((nc_shape*)s->shape);
    lemma placed_from_parts{L}: \forall placed_shape *s;
      placed_parts(s) && pose_quality(&s->world) ==> motion_placed(s);
*/
/* BEGIN shape_apart, generated by research/gen_shape_apart.py */
/*@ predicate shape_apart{L}(nc_shape *s, double (*v)[3], pair_walk *k,
                            nc_ik_workspace *w, nc_motion_result *out) =
      \separated(&s->kind,k) &&
      \separated(&s->kind,&k->pair.low) &&
      \separated(&s->kind,&k->pair.high) &&
      \separated(&s->kind,&k->low.shape) &&
      \separated(&s->kind,&k->high.shape) &&
      \separated(&s->kind,&k->low.world) &&
      \separated(&s->kind,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->kind,&k->high.world) &&
      \separated(&s->kind,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->kind,w) &&
      \separated(&s->kind,w->links+(0..15)) &&
      \separated(&s->kind,&w->end) &&
      \separated(&s->kind,((double *)w->axes)+(0..47)) &&
      \separated(&s->kind,((double *)w->origins)+(0..47)) &&
      \separated(&s->kind,&out->fraction) &&
      \separated(&s->kind,&out->samples) &&
      \separated(&s->kind,&out->contacts) &&
      \separated(&s->kind,&out->release) &&
      \separated(&s->link,k) &&
      \separated(&s->link,&k->pair.low) &&
      \separated(&s->link,&k->pair.high) &&
      \separated(&s->link,&k->low.shape) &&
      \separated(&s->link,&k->high.shape) &&
      \separated(&s->link,&k->low.world) &&
      \separated(&s->link,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->link,&k->high.world) &&
      \separated(&s->link,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->link,w) &&
      \separated(&s->link,w->links+(0..15)) &&
      \separated(&s->link,&w->end) &&
      \separated(&s->link,((double *)w->axes)+(0..47)) &&
      \separated(&s->link,((double *)w->origins)+(0..47)) &&
      \separated(&s->link,&out->fraction) &&
      \separated(&s->link,&out->samples) &&
      \separated(&s->link,&out->contacts) &&
      \separated(&s->link,&out->release) &&
      \separated(&s->local.r[0],k) &&
      \separated(&s->local.r[0],&k->pair.low) &&
      \separated(&s->local.r[0],&k->pair.high) &&
      \separated(&s->local.r[0],&k->low.shape) &&
      \separated(&s->local.r[0],&k->high.shape) &&
      \separated(&s->local.r[0],&k->low.world) &&
      \separated(&s->local.r[0],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[0],&k->high.world) &&
      \separated(&s->local.r[0],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[0],w) &&
      \separated(&s->local.r[0],w->links+(0..15)) &&
      \separated(&s->local.r[0],&w->end) &&
      \separated(&s->local.r[0],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[0],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[0],&out->fraction) &&
      \separated(&s->local.r[0],&out->samples) &&
      \separated(&s->local.r[0],&out->contacts) &&
      \separated(&s->local.r[0],&out->release) &&
      \separated(&s->local.r[1],k) &&
      \separated(&s->local.r[1],&k->pair.low) &&
      \separated(&s->local.r[1],&k->pair.high) &&
      \separated(&s->local.r[1],&k->low.shape) &&
      \separated(&s->local.r[1],&k->high.shape) &&
      \separated(&s->local.r[1],&k->low.world) &&
      \separated(&s->local.r[1],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[1],&k->high.world) &&
      \separated(&s->local.r[1],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[1],w) &&
      \separated(&s->local.r[1],w->links+(0..15)) &&
      \separated(&s->local.r[1],&w->end) &&
      \separated(&s->local.r[1],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[1],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[1],&out->fraction) &&
      \separated(&s->local.r[1],&out->samples) &&
      \separated(&s->local.r[1],&out->contacts) &&
      \separated(&s->local.r[1],&out->release) &&
      \separated(&s->local.r[2],k) &&
      \separated(&s->local.r[2],&k->pair.low) &&
      \separated(&s->local.r[2],&k->pair.high) &&
      \separated(&s->local.r[2],&k->low.shape) &&
      \separated(&s->local.r[2],&k->high.shape) &&
      \separated(&s->local.r[2],&k->low.world) &&
      \separated(&s->local.r[2],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[2],&k->high.world) &&
      \separated(&s->local.r[2],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[2],w) &&
      \separated(&s->local.r[2],w->links+(0..15)) &&
      \separated(&s->local.r[2],&w->end) &&
      \separated(&s->local.r[2],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[2],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[2],&out->fraction) &&
      \separated(&s->local.r[2],&out->samples) &&
      \separated(&s->local.r[2],&out->contacts) &&
      \separated(&s->local.r[2],&out->release) &&
      \separated(&s->local.r[3],k) &&
      \separated(&s->local.r[3],&k->pair.low) &&
      \separated(&s->local.r[3],&k->pair.high) &&
      \separated(&s->local.r[3],&k->low.shape) &&
      \separated(&s->local.r[3],&k->high.shape) &&
      \separated(&s->local.r[3],&k->low.world) &&
      \separated(&s->local.r[3],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[3],&k->high.world) &&
      \separated(&s->local.r[3],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[3],w) &&
      \separated(&s->local.r[3],w->links+(0..15)) &&
      \separated(&s->local.r[3],&w->end) &&
      \separated(&s->local.r[3],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[3],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[3],&out->fraction) &&
      \separated(&s->local.r[3],&out->samples) &&
      \separated(&s->local.r[3],&out->contacts) &&
      \separated(&s->local.r[3],&out->release) &&
      \separated(&s->local.r[4],k) &&
      \separated(&s->local.r[4],&k->pair.low) &&
      \separated(&s->local.r[4],&k->pair.high) &&
      \separated(&s->local.r[4],&k->low.shape) &&
      \separated(&s->local.r[4],&k->high.shape) &&
      \separated(&s->local.r[4],&k->low.world) &&
      \separated(&s->local.r[4],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[4],&k->high.world) &&
      \separated(&s->local.r[4],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[4],w) &&
      \separated(&s->local.r[4],w->links+(0..15)) &&
      \separated(&s->local.r[4],&w->end) &&
      \separated(&s->local.r[4],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[4],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[4],&out->fraction) &&
      \separated(&s->local.r[4],&out->samples) &&
      \separated(&s->local.r[4],&out->contacts) &&
      \separated(&s->local.r[4],&out->release) &&
      \separated(&s->local.r[5],k) &&
      \separated(&s->local.r[5],&k->pair.low) &&
      \separated(&s->local.r[5],&k->pair.high) &&
      \separated(&s->local.r[5],&k->low.shape) &&
      \separated(&s->local.r[5],&k->high.shape) &&
      \separated(&s->local.r[5],&k->low.world) &&
      \separated(&s->local.r[5],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[5],&k->high.world) &&
      \separated(&s->local.r[5],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[5],w) &&
      \separated(&s->local.r[5],w->links+(0..15)) &&
      \separated(&s->local.r[5],&w->end) &&
      \separated(&s->local.r[5],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[5],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[5],&out->fraction) &&
      \separated(&s->local.r[5],&out->samples) &&
      \separated(&s->local.r[5],&out->contacts) &&
      \separated(&s->local.r[5],&out->release) &&
      \separated(&s->local.r[6],k) &&
      \separated(&s->local.r[6],&k->pair.low) &&
      \separated(&s->local.r[6],&k->pair.high) &&
      \separated(&s->local.r[6],&k->low.shape) &&
      \separated(&s->local.r[6],&k->high.shape) &&
      \separated(&s->local.r[6],&k->low.world) &&
      \separated(&s->local.r[6],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[6],&k->high.world) &&
      \separated(&s->local.r[6],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[6],w) &&
      \separated(&s->local.r[6],w->links+(0..15)) &&
      \separated(&s->local.r[6],&w->end) &&
      \separated(&s->local.r[6],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[6],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[6],&out->fraction) &&
      \separated(&s->local.r[6],&out->samples) &&
      \separated(&s->local.r[6],&out->contacts) &&
      \separated(&s->local.r[6],&out->release) &&
      \separated(&s->local.r[7],k) &&
      \separated(&s->local.r[7],&k->pair.low) &&
      \separated(&s->local.r[7],&k->pair.high) &&
      \separated(&s->local.r[7],&k->low.shape) &&
      \separated(&s->local.r[7],&k->high.shape) &&
      \separated(&s->local.r[7],&k->low.world) &&
      \separated(&s->local.r[7],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[7],&k->high.world) &&
      \separated(&s->local.r[7],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[7],w) &&
      \separated(&s->local.r[7],w->links+(0..15)) &&
      \separated(&s->local.r[7],&w->end) &&
      \separated(&s->local.r[7],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[7],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[7],&out->fraction) &&
      \separated(&s->local.r[7],&out->samples) &&
      \separated(&s->local.r[7],&out->contacts) &&
      \separated(&s->local.r[7],&out->release) &&
      \separated(&s->local.r[8],k) &&
      \separated(&s->local.r[8],&k->pair.low) &&
      \separated(&s->local.r[8],&k->pair.high) &&
      \separated(&s->local.r[8],&k->low.shape) &&
      \separated(&s->local.r[8],&k->high.shape) &&
      \separated(&s->local.r[8],&k->low.world) &&
      \separated(&s->local.r[8],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.r[8],&k->high.world) &&
      \separated(&s->local.r[8],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.r[8],w) &&
      \separated(&s->local.r[8],w->links+(0..15)) &&
      \separated(&s->local.r[8],&w->end) &&
      \separated(&s->local.r[8],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.r[8],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.r[8],&out->fraction) &&
      \separated(&s->local.r[8],&out->samples) &&
      \separated(&s->local.r[8],&out->contacts) &&
      \separated(&s->local.r[8],&out->release) &&
      \separated(&s->local.p[0],k) &&
      \separated(&s->local.p[0],&k->pair.low) &&
      \separated(&s->local.p[0],&k->pair.high) &&
      \separated(&s->local.p[0],&k->low.shape) &&
      \separated(&s->local.p[0],&k->high.shape) &&
      \separated(&s->local.p[0],&k->low.world) &&
      \separated(&s->local.p[0],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.p[0],&k->high.world) &&
      \separated(&s->local.p[0],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.p[0],w) &&
      \separated(&s->local.p[0],w->links+(0..15)) &&
      \separated(&s->local.p[0],&w->end) &&
      \separated(&s->local.p[0],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.p[0],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.p[0],&out->fraction) &&
      \separated(&s->local.p[0],&out->samples) &&
      \separated(&s->local.p[0],&out->contacts) &&
      \separated(&s->local.p[0],&out->release) &&
      \separated(&s->local.p[1],k) &&
      \separated(&s->local.p[1],&k->pair.low) &&
      \separated(&s->local.p[1],&k->pair.high) &&
      \separated(&s->local.p[1],&k->low.shape) &&
      \separated(&s->local.p[1],&k->high.shape) &&
      \separated(&s->local.p[1],&k->low.world) &&
      \separated(&s->local.p[1],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.p[1],&k->high.world) &&
      \separated(&s->local.p[1],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.p[1],w) &&
      \separated(&s->local.p[1],w->links+(0..15)) &&
      \separated(&s->local.p[1],&w->end) &&
      \separated(&s->local.p[1],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.p[1],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.p[1],&out->fraction) &&
      \separated(&s->local.p[1],&out->samples) &&
      \separated(&s->local.p[1],&out->contacts) &&
      \separated(&s->local.p[1],&out->release) &&
      \separated(&s->local.p[2],k) &&
      \separated(&s->local.p[2],&k->pair.low) &&
      \separated(&s->local.p[2],&k->pair.high) &&
      \separated(&s->local.p[2],&k->low.shape) &&
      \separated(&s->local.p[2],&k->high.shape) &&
      \separated(&s->local.p[2],&k->low.world) &&
      \separated(&s->local.p[2],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->local.p[2],&k->high.world) &&
      \separated(&s->local.p[2],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->local.p[2],w) &&
      \separated(&s->local.p[2],w->links+(0..15)) &&
      \separated(&s->local.p[2],&w->end) &&
      \separated(&s->local.p[2],((double *)w->axes)+(0..47)) &&
      \separated(&s->local.p[2],((double *)w->origins)+(0..47)) &&
      \separated(&s->local.p[2],&out->fraction) &&
      \separated(&s->local.p[2],&out->samples) &&
      \separated(&s->local.p[2],&out->contacts) &&
      \separated(&s->local.p[2],&out->release) &&
      \separated(&s->a[0],k) &&
      \separated(&s->a[0],&k->pair.low) &&
      \separated(&s->a[0],&k->pair.high) &&
      \separated(&s->a[0],&k->low.shape) &&
      \separated(&s->a[0],&k->high.shape) &&
      \separated(&s->a[0],&k->low.world) &&
      \separated(&s->a[0],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->a[0],&k->high.world) &&
      \separated(&s->a[0],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->a[0],w) &&
      \separated(&s->a[0],w->links+(0..15)) &&
      \separated(&s->a[0],&w->end) &&
      \separated(&s->a[0],((double *)w->axes)+(0..47)) &&
      \separated(&s->a[0],((double *)w->origins)+(0..47)) &&
      \separated(&s->a[0],&out->fraction) &&
      \separated(&s->a[0],&out->samples) &&
      \separated(&s->a[0],&out->contacts) &&
      \separated(&s->a[0],&out->release) &&
      \separated(&s->a[1],k) &&
      \separated(&s->a[1],&k->pair.low) &&
      \separated(&s->a[1],&k->pair.high) &&
      \separated(&s->a[1],&k->low.shape) &&
      \separated(&s->a[1],&k->high.shape) &&
      \separated(&s->a[1],&k->low.world) &&
      \separated(&s->a[1],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->a[1],&k->high.world) &&
      \separated(&s->a[1],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->a[1],w) &&
      \separated(&s->a[1],w->links+(0..15)) &&
      \separated(&s->a[1],&w->end) &&
      \separated(&s->a[1],((double *)w->axes)+(0..47)) &&
      \separated(&s->a[1],((double *)w->origins)+(0..47)) &&
      \separated(&s->a[1],&out->fraction) &&
      \separated(&s->a[1],&out->samples) &&
      \separated(&s->a[1],&out->contacts) &&
      \separated(&s->a[1],&out->release) &&
      \separated(&s->a[2],k) &&
      \separated(&s->a[2],&k->pair.low) &&
      \separated(&s->a[2],&k->pair.high) &&
      \separated(&s->a[2],&k->low.shape) &&
      \separated(&s->a[2],&k->high.shape) &&
      \separated(&s->a[2],&k->low.world) &&
      \separated(&s->a[2],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->a[2],&k->high.world) &&
      \separated(&s->a[2],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->a[2],w) &&
      \separated(&s->a[2],w->links+(0..15)) &&
      \separated(&s->a[2],&w->end) &&
      \separated(&s->a[2],((double *)w->axes)+(0..47)) &&
      \separated(&s->a[2],((double *)w->origins)+(0..47)) &&
      \separated(&s->a[2],&out->fraction) &&
      \separated(&s->a[2],&out->samples) &&
      \separated(&s->a[2],&out->contacts) &&
      \separated(&s->a[2],&out->release) &&
      \separated(&s->b[0],k) &&
      \separated(&s->b[0],&k->pair.low) &&
      \separated(&s->b[0],&k->pair.high) &&
      \separated(&s->b[0],&k->low.shape) &&
      \separated(&s->b[0],&k->high.shape) &&
      \separated(&s->b[0],&k->low.world) &&
      \separated(&s->b[0],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->b[0],&k->high.world) &&
      \separated(&s->b[0],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->b[0],w) &&
      \separated(&s->b[0],w->links+(0..15)) &&
      \separated(&s->b[0],&w->end) &&
      \separated(&s->b[0],((double *)w->axes)+(0..47)) &&
      \separated(&s->b[0],((double *)w->origins)+(0..47)) &&
      \separated(&s->b[0],&out->fraction) &&
      \separated(&s->b[0],&out->samples) &&
      \separated(&s->b[0],&out->contacts) &&
      \separated(&s->b[0],&out->release) &&
      \separated(&s->b[1],k) &&
      \separated(&s->b[1],&k->pair.low) &&
      \separated(&s->b[1],&k->pair.high) &&
      \separated(&s->b[1],&k->low.shape) &&
      \separated(&s->b[1],&k->high.shape) &&
      \separated(&s->b[1],&k->low.world) &&
      \separated(&s->b[1],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->b[1],&k->high.world) &&
      \separated(&s->b[1],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->b[1],w) &&
      \separated(&s->b[1],w->links+(0..15)) &&
      \separated(&s->b[1],&w->end) &&
      \separated(&s->b[1],((double *)w->axes)+(0..47)) &&
      \separated(&s->b[1],((double *)w->origins)+(0..47)) &&
      \separated(&s->b[1],&out->fraction) &&
      \separated(&s->b[1],&out->samples) &&
      \separated(&s->b[1],&out->contacts) &&
      \separated(&s->b[1],&out->release) &&
      \separated(&s->b[2],k) &&
      \separated(&s->b[2],&k->pair.low) &&
      \separated(&s->b[2],&k->pair.high) &&
      \separated(&s->b[2],&k->low.shape) &&
      \separated(&s->b[2],&k->high.shape) &&
      \separated(&s->b[2],&k->low.world) &&
      \separated(&s->b[2],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->b[2],&k->high.world) &&
      \separated(&s->b[2],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->b[2],w) &&
      \separated(&s->b[2],w->links+(0..15)) &&
      \separated(&s->b[2],&w->end) &&
      \separated(&s->b[2],((double *)w->axes)+(0..47)) &&
      \separated(&s->b[2],((double *)w->origins)+(0..47)) &&
      \separated(&s->b[2],&out->fraction) &&
      \separated(&s->b[2],&out->samples) &&
      \separated(&s->b[2],&out->contacts) &&
      \separated(&s->b[2],&out->release) &&
      \separated(&s->radius,k) &&
      \separated(&s->radius,&k->pair.low) &&
      \separated(&s->radius,&k->pair.high) &&
      \separated(&s->radius,&k->low.shape) &&
      \separated(&s->radius,&k->high.shape) &&
      \separated(&s->radius,&k->low.world) &&
      \separated(&s->radius,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->radius,&k->high.world) &&
      \separated(&s->radius,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->radius,w) &&
      \separated(&s->radius,w->links+(0..15)) &&
      \separated(&s->radius,&w->end) &&
      \separated(&s->radius,((double *)w->axes)+(0..47)) &&
      \separated(&s->radius,((double *)w->origins)+(0..47)) &&
      \separated(&s->radius,&out->fraction) &&
      \separated(&s->radius,&out->samples) &&
      \separated(&s->radius,&out->contacts) &&
      \separated(&s->radius,&out->release) &&
      \separated(&s->half_extents[0],k) &&
      \separated(&s->half_extents[0],&k->pair.low) &&
      \separated(&s->half_extents[0],&k->pair.high) &&
      \separated(&s->half_extents[0],&k->low.shape) &&
      \separated(&s->half_extents[0],&k->high.shape) &&
      \separated(&s->half_extents[0],&k->low.world) &&
      \separated(&s->half_extents[0],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->half_extents[0],&k->high.world) &&
      \separated(&s->half_extents[0],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->half_extents[0],w) &&
      \separated(&s->half_extents[0],w->links+(0..15)) &&
      \separated(&s->half_extents[0],&w->end) &&
      \separated(&s->half_extents[0],((double *)w->axes)+(0..47)) &&
      \separated(&s->half_extents[0],((double *)w->origins)+(0..47)) &&
      \separated(&s->half_extents[0],&out->fraction) &&
      \separated(&s->half_extents[0],&out->samples) &&
      \separated(&s->half_extents[0],&out->contacts) &&
      \separated(&s->half_extents[0],&out->release) &&
      \separated(&s->half_extents[1],k) &&
      \separated(&s->half_extents[1],&k->pair.low) &&
      \separated(&s->half_extents[1],&k->pair.high) &&
      \separated(&s->half_extents[1],&k->low.shape) &&
      \separated(&s->half_extents[1],&k->high.shape) &&
      \separated(&s->half_extents[1],&k->low.world) &&
      \separated(&s->half_extents[1],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->half_extents[1],&k->high.world) &&
      \separated(&s->half_extents[1],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->half_extents[1],w) &&
      \separated(&s->half_extents[1],w->links+(0..15)) &&
      \separated(&s->half_extents[1],&w->end) &&
      \separated(&s->half_extents[1],((double *)w->axes)+(0..47)) &&
      \separated(&s->half_extents[1],((double *)w->origins)+(0..47)) &&
      \separated(&s->half_extents[1],&out->fraction) &&
      \separated(&s->half_extents[1],&out->samples) &&
      \separated(&s->half_extents[1],&out->contacts) &&
      \separated(&s->half_extents[1],&out->release) &&
      \separated(&s->half_extents[2],k) &&
      \separated(&s->half_extents[2],&k->pair.low) &&
      \separated(&s->half_extents[2],&k->pair.high) &&
      \separated(&s->half_extents[2],&k->low.shape) &&
      \separated(&s->half_extents[2],&k->high.shape) &&
      \separated(&s->half_extents[2],&k->low.world) &&
      \separated(&s->half_extents[2],&k->low.allowance[0]+(0..1)) &&
      \separated(&s->half_extents[2],&k->high.world) &&
      \separated(&s->half_extents[2],&k->high.allowance[0]+(0..1)) &&
      \separated(&s->half_extents[2],w) &&
      \separated(&s->half_extents[2],w->links+(0..15)) &&
      \separated(&s->half_extents[2],&w->end) &&
      \separated(&s->half_extents[2],((double *)w->axes)+(0..47)) &&
      \separated(&s->half_extents[2],((double *)w->origins)+(0..47)) &&
      \separated(&s->half_extents[2],&out->fraction) &&
      \separated(&s->half_extents[2],&out->samples) &&
      \separated(&s->half_extents[2],&out->contacts) &&
      \separated(&s->half_extents[2],&out->release) &&
      \separated(&s->mesh.vertices,k) &&
      \separated(&s->mesh.vertices,&k->pair.low) &&
      \separated(&s->mesh.vertices,&k->pair.high) &&
      \separated(&s->mesh.vertices,&k->low.shape) &&
      \separated(&s->mesh.vertices,&k->high.shape) &&
      \separated(&s->mesh.vertices,&k->low.world) &&
      \separated(&s->mesh.vertices,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->mesh.vertices,&k->high.world) &&
      \separated(&s->mesh.vertices,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->mesh.vertices,w) &&
      \separated(&s->mesh.vertices,w->links+(0..15)) &&
      \separated(&s->mesh.vertices,&w->end) &&
      \separated(&s->mesh.vertices,((double *)w->axes)+(0..47)) &&
      \separated(&s->mesh.vertices,((double *)w->origins)+(0..47)) &&
      \separated(&s->mesh.vertices,&out->fraction) &&
      \separated(&s->mesh.vertices,&out->samples) &&
      \separated(&s->mesh.vertices,&out->contacts) &&
      \separated(&s->mesh.vertices,&out->release) &&
      \separated(&s->mesh.vertex_count,k) &&
      \separated(&s->mesh.vertex_count,&k->pair.low) &&
      \separated(&s->mesh.vertex_count,&k->pair.high) &&
      \separated(&s->mesh.vertex_count,&k->low.shape) &&
      \separated(&s->mesh.vertex_count,&k->high.shape) &&
      \separated(&s->mesh.vertex_count,&k->low.world) &&
      \separated(&s->mesh.vertex_count,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->mesh.vertex_count,&k->high.world) &&
      \separated(&s->mesh.vertex_count,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->mesh.vertex_count,w) &&
      \separated(&s->mesh.vertex_count,w->links+(0..15)) &&
      \separated(&s->mesh.vertex_count,&w->end) &&
      \separated(&s->mesh.vertex_count,((double *)w->axes)+(0..47)) &&
      \separated(&s->mesh.vertex_count,((double *)w->origins)+(0..47)) &&
      \separated(&s->mesh.vertex_count,&out->fraction) &&
      \separated(&s->mesh.vertex_count,&out->samples) &&
      \separated(&s->mesh.vertex_count,&out->contacts) &&
      \separated(&s->mesh.vertex_count,&out->release) &&
      \separated(&s->mesh.triangles,k) &&
      \separated(&s->mesh.triangles,&k->pair.low) &&
      \separated(&s->mesh.triangles,&k->pair.high) &&
      \separated(&s->mesh.triangles,&k->low.shape) &&
      \separated(&s->mesh.triangles,&k->high.shape) &&
      \separated(&s->mesh.triangles,&k->low.world) &&
      \separated(&s->mesh.triangles,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->mesh.triangles,&k->high.world) &&
      \separated(&s->mesh.triangles,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->mesh.triangles,w) &&
      \separated(&s->mesh.triangles,w->links+(0..15)) &&
      \separated(&s->mesh.triangles,&w->end) &&
      \separated(&s->mesh.triangles,((double *)w->axes)+(0..47)) &&
      \separated(&s->mesh.triangles,((double *)w->origins)+(0..47)) &&
      \separated(&s->mesh.triangles,&out->fraction) &&
      \separated(&s->mesh.triangles,&out->samples) &&
      \separated(&s->mesh.triangles,&out->contacts) &&
      \separated(&s->mesh.triangles,&out->release) &&
      \separated(&s->mesh.triangle_count,k) &&
      \separated(&s->mesh.triangle_count,&k->pair.low) &&
      \separated(&s->mesh.triangle_count,&k->pair.high) &&
      \separated(&s->mesh.triangle_count,&k->low.shape) &&
      \separated(&s->mesh.triangle_count,&k->high.shape) &&
      \separated(&s->mesh.triangle_count,&k->low.world) &&
      \separated(&s->mesh.triangle_count,&k->low.allowance[0]+(0..1)) &&
      \separated(&s->mesh.triangle_count,&k->high.world) &&
      \separated(&s->mesh.triangle_count,&k->high.allowance[0]+(0..1)) &&
      \separated(&s->mesh.triangle_count,w) &&
      \separated(&s->mesh.triangle_count,w->links+(0..15)) &&
      \separated(&s->mesh.triangle_count,&w->end) &&
      \separated(&s->mesh.triangle_count,((double *)w->axes)+(0..47)) &&
      \separated(&s->mesh.triangle_count,((double *)w->origins)+(0..47)) &&
      \separated(&s->mesh.triangle_count,&out->fraction) &&
      \separated(&s->mesh.triangle_count,&out->samples) &&
      \separated(&s->mesh.triangle_count,&out->contacts) &&
      \separated(&s->mesh.triangle_count,&out->release) &&
      (s->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(&v[j][0],k) &&
        \separated(&v[j][0],&k->pair.low) &&
        \separated(&v[j][0],&k->pair.high) &&
        \separated(&v[j][0],&k->low.shape) &&
        \separated(&v[j][0],&k->high.shape) &&
        \separated(&v[j][0],&k->low.world) &&
        \separated(&v[j][0],&k->low.allowance[0]+(0..1)) &&
        \separated(&v[j][0],&k->high.world) &&
        \separated(&v[j][0],&k->high.allowance[0]+(0..1)) &&
        \separated(&v[j][0],w) &&
        \separated(&v[j][0],w->links+(0..15)) &&
        \separated(&v[j][0],&w->end) &&
        \separated(&v[j][0],((double *)w->axes)+(0..47)) &&
        \separated(&v[j][0],((double *)w->origins)+(0..47)) &&
        \separated(&v[j][0],&out->fraction) &&
        \separated(&v[j][0],&out->samples) &&
        \separated(&v[j][0],&out->contacts) &&
        \separated(&v[j][0],&out->release) &&
        \separated(&v[j][1],k) &&
        \separated(&v[j][1],&k->pair.low) &&
        \separated(&v[j][1],&k->pair.high) &&
        \separated(&v[j][1],&k->low.shape) &&
        \separated(&v[j][1],&k->high.shape) &&
        \separated(&v[j][1],&k->low.world) &&
        \separated(&v[j][1],&k->low.allowance[0]+(0..1)) &&
        \separated(&v[j][1],&k->high.world) &&
        \separated(&v[j][1],&k->high.allowance[0]+(0..1)) &&
        \separated(&v[j][1],w) &&
        \separated(&v[j][1],w->links+(0..15)) &&
        \separated(&v[j][1],&w->end) &&
        \separated(&v[j][1],((double *)w->axes)+(0..47)) &&
        \separated(&v[j][1],((double *)w->origins)+(0..47)) &&
        \separated(&v[j][1],&out->fraction) &&
        \separated(&v[j][1],&out->samples) &&
        \separated(&v[j][1],&out->contacts) &&
        \separated(&v[j][1],&out->release) &&
        \separated(&v[j][2],k) &&
        \separated(&v[j][2],&k->pair.low) &&
        \separated(&v[j][2],&k->pair.high) &&
        \separated(&v[j][2],&k->low.shape) &&
        \separated(&v[j][2],&k->high.shape) &&
        \separated(&v[j][2],&k->low.world) &&
        \separated(&v[j][2],&k->low.allowance[0]+(0..1)) &&
        \separated(&v[j][2],&k->high.world) &&
        \separated(&v[j][2],&k->high.allowance[0]+(0..1)) &&
        \separated(&v[j][2],w) &&
        \separated(&v[j][2],w->links+(0..15)) &&
        \separated(&v[j][2],&w->end) &&
        \separated(&v[j][2],((double *)w->axes)+(0..47)) &&
        \separated(&v[j][2],((double *)w->origins)+(0..47)) &&
        \separated(&v[j][2],&out->fraction) &&
        \separated(&v[j][2],&out->samples) &&
        \separated(&v[j][2],&out->contacts) &&
        \separated(&v[j][2],&out->release));
*/
/* END shape_apart */
/* The shape parts of a and b with their vertex arrays v taken once at entry, so that no
 * vertex address depends on the memory of a later step. */
/*@
    predicate shape_cells{L}(nc_shape *s, double (*v)[3]) =
      s->mesh.vertices == v &&
      \valid_read(s) && \separated(s,&__fc_errno) &&
      \initialized(&s->kind) && \initialized(&s->link) && \initialized(&s->local.r[0]) &&
      \initialized(&s->local.r[1]) && \initialized(&s->local.r[2]) && \initialized(&s->local.r[3]) &&
      \initialized(&s->local.r[4]) && \initialized(&s->local.r[5]) && \initialized(&s->local.r[6]) &&
      \initialized(&s->local.r[7]) && \initialized(&s->local.r[8]) && \initialized(&s->local.p[0]) &&
      \initialized(&s->local.p[1]) && \initialized(&s->local.p[2]) && \initialized(&s->a[0]) &&
      \initialized(&s->a[1]) && \initialized(&s->a[2]) && \initialized(&s->b[0]) &&
      \initialized(&s->b[1]) && \initialized(&s->b[2]) && \initialized(&s->radius) &&
      \initialized(&s->half_extents[0]) && \initialized(&s->half_extents[1]) && \initialized(&s->half_extents[2]) &&
      \initialized(&s->mesh.vertices) && \initialized(&s->mesh.vertex_count) && \initialized(&s->mesh.triangles) &&
      \initialized(&s->mesh.triangle_count) &&
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE || s->kind == NC_BOX ||
        s->kind == NC_CYLINDER || s->kind == NC_CONVEX) &&
      (s->kind == NC_SPHERE || s->kind == NC_CAPSULE ==>
          \is_finite(s->a[0]) && -1e6 <= s->a[0] <= 1e6 &&
          \is_finite(s->a[1]) && -1e6 <= s->a[1] <= 1e6 &&
          \is_finite(s->a[2]) && -1e6 <= s->a[2] <= 1e6 &&
          \is_finite(s->b[0]) && -1e6 <= s->b[0] <= 1e6 &&
          \is_finite(s->b[1]) && -1e6 <= s->b[1] <= 1e6 &&
          \is_finite(s->b[2]) && -1e6 <= s->b[2] <= 1e6 &&
          \is_finite(s->radius) && 0 <= s->radius <= 1e6) &&
      (s->kind == NC_BOX ==>
          \is_finite(s->half_extents[0]) && 0 <= s->half_extents[0] <= 1e6 &&
          \is_finite(s->half_extents[1]) && 0 <= s->half_extents[1] <= 1e6 &&
          \is_finite(s->half_extents[2]) && 0 <= s->half_extents[2] <= 1e6) &&
      (s->kind == NC_CYLINDER ==> \is_finite(s->radius) && 0 <= s->radius <= 1e6 &&
          \is_finite(s->half_extents[2]) && 0 <= s->half_extents[2] <= 1e6) &&
      (s->kind == NC_CONVEX ==> s->mesh.vertices != \null && 1 <= s->mesh.vertex_count <= 65536 &&
        \forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \valid_read(v[j]+(0..2)) &&
          \separated(v[j]+(0..2),&__fc_errno) &&
          \initialized(&v[j][0]) && \initialized(&v[j][1]) &&
          \initialized(&v[j][2]) &&
          \is_finite(v[j][0]) && -1e6 <= v[j][0] <= 1e6 &&
          \is_finite(v[j][1]) && -1e6 <= v[j][1] <= 1e6 &&
          \is_finite(v[j][2]) && -1e6 <= v[j][2] <= 1e6);
    predicate shape_out{L}(nc_shape *s, double (*v)[3], double *out) =
      \separated(out+(0..2),s) &&
      (s->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(out+(0..2),v[j]+(0..2)));
    lemma shape_cells_parts{L}: \forall nc_shape *s, double (*v)[3];
      shape_cells(s,v) ==> placed_shape_parts(s);
    lemma shape_out_parts{L}: \forall nc_shape *s, double (*v)[3], double *out;
      shape_cells(s,v) && shape_out(s,v,out) ==> placed_shape_out(s,out);
*/
/* The shape parts of the pair, restated after every step of an iteration under the name of
 * that step: a strategy then opens the statement of the step before and no other. They are
 * stated for a and b, which the apart facts name, and walk_shape_pick passes them to the walk's
 * shapes: no step after the out stores writes a pointer, so the walk's shape pointers there
 * are the same terms as at the out stores, where walk_shape_pick is stated. */
/*@ predicate walk_shape_entry{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                  pair_walk *k) =
      shape_cells(a,va) && shape_cells(b,vb) &&
      shape_out(a,va,&k->direction[0]) && shape_out(b,vb,&k->direction[0]);
    predicate walk_shape_cells{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                 pair_walk *k, double *d) =
      walk_shape_entry(a,va,b,vb,k) && shape_out(a,va,d) && shape_out(b,vb,d);
    predicate walk_shape_sample{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                 pair_walk *k, double *d) = walk_shape_cells(a,va,b,vb,k,d);
    predicate walk_shape_q{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                 pair_walk *k, double *d) = walk_shape_cells(a,va,b,vb,k,d);
    predicate walk_shape_fk{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                 pair_walk *k, double *d) = walk_shape_cells(a,va,b,vb,k,d);
    predicate walk_shape_low{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                 pair_walk *k, double *d) = walk_shape_cells(a,va,b,vb,k,d);
    predicate walk_shape_high{L}(nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
                                 pair_walk *k, double *d) = walk_shape_cells(a,va,b,vb,k,d);
    predicate walk_shape_pick{L}(nc_shape *a, nc_shape *b, pair_walk *k) =
      (k->low.shape == a && k->high.shape == b) || (k->low.shape == b && k->high.shape == a);
    predicate walk_shape_placed{L}(pair_walk *k) =
      placed_shape_parts((nc_shape*)k->low.shape) && placed_shape_parts((nc_shape*)k->high.shape) &&
      placed_shape_out((nc_shape*)k->low.shape,&k->direction[0]) &&
      placed_shape_out((nc_shape*)k->high.shape,&k->direction[0]);
    predicate walk_shape_placed_d{L}(pair_walk *k, double *d) =
      placed_shape_out((nc_shape*)k->low.shape,d) && placed_shape_out((nc_shape*)k->high.shape,d);
    lemma walk_shape_picked{L}: \forall nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
        pair_walk *k;
      walk_shape_entry(a,va,b,vb,k) && walk_shape_pick(a,b,k) ==> walk_shape_placed(k);
    lemma walk_shape_picked_d{L}: \forall nc_shape *a, double (*va)[3], nc_shape *b, double (*vb)[3],
        pair_walk *k, double *d;
      a->mesh.vertices == va && b->mesh.vertices == vb && shape_out(a,va,d) && shape_out(b,vb,d) &&
      walk_shape_pick(a,b,k) ==> walk_shape_placed_d(k,d);
*/

/* The inputs apart from the state of the walk, for the helpers that write its fields. It reads
 * the shapes only for their vertex rows, so it carries over wherever the inputs are unchanged.
 * The block contains no axioms. */
/*@ axiomatic WalkTrack {
    predicate shape_rows_walk{L}(nc_shape *s, pair_walk *k, nc_motion_result *out) =
      \separated(k,s) && \separated(out,s) && (s->kind == NC_CONVEX ==>
        \forall integer j; 0 <= j < s->mesh.vertex_count ==>
          \separated(s->mesh.vertices[j]+(0..2),k) &&
          \separated(s->mesh.vertices[j]+(0..2),out));
    predicate walk_track{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, pair_walk *k, nc_motion_result *out) =
      m->count <= 16 && \separated(k,m) && \separated(k,start+(0..15)) &&
      \separated(k,goal+(0..15)) && \separated(out,m) && \separated(out,start+(0..15)) &&
      \separated(out,goal+(0..15)) && shape_rows_walk(low,k,out) && shape_rows_walk(high,k,out);
    predicate shape_snaps{L}(nc_shape *low, integer kl, integer nl, double (*vl)[3],
        nc_shape *high, integer kh, integer nh, double (*vh)[3]) =
      (kl != 0 <==> low->kind == NC_CONVEX) && nl == low->mesh.vertex_count &&
      vl == low->mesh.vertices && (kh != 0 <==> high->kind == NC_CONVEX) &&
      nh == high->mesh.vertex_count && vh == high->mesh.vertices;
    lemma shape_snaps_kept{A,B}: \forall nc_model *m, double *start, *goal, nc_shape *low, *high,
        integer kl, nl, kh, nh, double (*vl)[3], (*vh)[3];
      shape_snaps{B}(low,kl,nl,vl,high,kh,nh,vh) &&
      motion_inputs_kept{A,B}(m,start,goal,low,high) ==>
      shape_snaps{A}(low,kl,nl,vl,high,kh,nh,vh);
    lemma walk_track_kept{A,B}: \forall nc_model *m, double *start, *goal, nc_shape *low, *high,
        pair_walk *k, nc_motion_result *out;
      walk_track{B}(m,start,goal,low,high,k,out) &&
      motion_inputs_kept{A,B}(m,start,goal,low,high) ==>
      walk_track{A}(m,start,goal,low,high,k,out);
    }
*/
/* The cells that check_pair writes itself when a contact ends, apart from the inputs. */
/*@ ghost
  /@ requires flip_cells_in: walk_track(m,start,goal,low,high,k,out) &&
       shape_snaps(low,kl,nl,vl,high,kh,nh,vh);
     assigns \nothing;
     ensures flip_cells_out: inputs_cells_apart(m,start,goal,low,high,&k->direction[0],3) &&
       inputs_cells_apart(m,start,goal,low,high,&out->release,1); @/
  void flip_cells_of(nc_model *m, double *start, double *goal, nc_shape *low, nc_shape *high,
                     pair_walk *k, nc_motion_result *out, int kl, uint32_t nl, double (*vl)[3],
                     int kh, uint32_t nh, double (*vh)[3]) {
    shape_cells_apart_of(low, &k->direction[0], 3, kl, nl, vl);
    shape_cells_apart_of(high, &k->direction[0], 3, kh, nh, vh);
    inputs_cells_apart_of(m, start, goal, low, high, &k->direction[0], 3);
    shape_cells_apart_of(low, &out->release, 1, kl, nl, vl);
    shape_cells_apart_of(high, &out->release, 1, kh, nh, vh);
    inputs_cells_apart_of(m, start, goal, low, high, &out->release, 1);
  }
*/
/*@ predicate walk_pair{L}(pair_walk *walk) =
      \initialized(&walk->pair.radius) && \initialized(&walk->pair.rate) &&
      \initialized(&walk->pair.drift) &&
      \is_finite(walk->pair.radius) && 0 <= walk->pair.radius <= 5e6 &&
      \is_finite(walk->pair.rate) && 1e-301 <= walk->pair.rate <= 4e15 &&
      \is_finite(walk->pair.drift) && 0 <= walk->pair.drift <= 2;
    predicate walk_base{L}(double *base) =
      base == \null || (\valid_read(base+(0..8)) && \initialized(base+(0..8)) &&
        \separated(base+(0..8),&__fc_errno) &&
        \forall integer k; 0 <= k < 9 ==> \is_finite(base[k]) && \abs((real)base[k]) <= 1.01);
    predicate walk_phase{L}(pair_walk *walk) =
      \initialized(&walk->s) && \is_finite(walk->s) && 0 <= walk->s <= 1 &&
      \initialized(&walk->contact) && (walk->contact == 0 || walk->contact == 1) &&
      \initialized(&walk->least) && \is_finite(walk->least) &&
      -1.4e10 <= walk->least <= (double)NC_MOTION_START_OVERLAP;
    predicate walk_shape{L}(nc_shape *s, nc_model *m, nc_ik_workspace *w, pair_walk *walk) =
      scene_local_pose(s) && motion_shape_cases(s) && -1 <= s->link < m->count &&
      \separated(s,&__fc_errno) && \separated(s,w) && \separated(s,walk) &&
      (s->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->mesh.vertex_count ==>
        \separated(s->mesh.vertices[j]+(0..2),&__fc_errno) &&
        \separated(s->mesh.vertices[j]+(0..2),w) &&
        \separated(s->mesh.vertices[j]+(0..2),walk));
    predicate walk_path{L}(nc_model *m, double *start, double *goal) =
      \valid_read(start+(0..15)) && \valid_read(goal+(0..15)) &&
      \initialized(start+(0..m->count-1)) && \initialized(goal+(0..m->count-1)) &&
      \separated(start+(..),&__fc_errno) && \separated(goal+(..),&__fc_errno) &&
      \forall integer j; 0 <= j < m->count ==> \is_finite(start[j]) && \is_finite(goal[j]) &&
        -1e6 <= start[j] <= 1e6 && -1e6 <= goal[j] <= 1e6;
*/

/* The walk fields that the sample and placement calls of an iteration do not write, unchanged
 * from A to B: everything but the placed poses and allowances. Carried across one write group
 * at a time, as the model and the shapes are. In a block so that only goals that name these
 * predicates receive the lemmas. It contains no axioms. */
/*@ axiomatic WalkKept {
    predicate walk_fields_kept{A,B}(pair_walk *k) =
      (\at(\initialized(&k->s),A) ==> \at(\initialized(&k->s),B)) &&
        (\at(\is_finite(k->s),A) <==> \at(\is_finite(k->s),B)) &&
        \at((real)k->s,A) == \at((real)k->s,B) &&
      (\at(\initialized(&k->least),A) ==> \at(\initialized(&k->least),B)) &&
        (\at(\is_finite(k->least),A) <==> \at(\is_finite(k->least),B)) &&
        \at((real)k->least,A) == \at((real)k->least,B) &&
      (\at(\initialized(&k->contact),A) ==> \at(\initialized(&k->contact),B)) &&
      \at(k->contact,A) == \at(k->contact,B) &&
      (\at(\initialized(&k->pair.radius),A) ==> \at(\initialized(&k->pair.radius),B)) &&
        (\at(\is_finite(k->pair.radius),A) <==> \at(\is_finite(k->pair.radius),B)) &&
        \at((real)k->pair.radius,A) == \at((real)k->pair.radius,B) &&
      (\at(\initialized(&k->pair.rate),A) ==> \at(\initialized(&k->pair.rate),B)) &&
        (\at(\is_finite(k->pair.rate),A) <==> \at(\is_finite(k->pair.rate),B)) &&
        \at((real)k->pair.rate,A) == \at((real)k->pair.rate,B) &&
      (\at(\initialized(&k->pair.drift),A) ==> \at(\initialized(&k->pair.drift),B)) &&
        (\at(\is_finite(k->pair.drift),A) <==> \at(\is_finite(k->pair.drift),B)) &&
        \at((real)k->pair.drift,A) == \at((real)k->pair.drift,B) &&
      \at(k->pair.low,A) == \at(k->pair.low,B) && \at(k->pair.high,A) == \at(k->pair.high,B) &&
      \at(k->low.shape,A) == \at(k->low.shape,B) && \at(k->high.shape,A) == \at(k->high.shape,B) &&
      (\at(\initialized(&k->direction[0]),A) ==> \at(\initialized(&k->direction[0]),B)) &&
        (\at(\is_finite(k->direction[0]),A) <==> \at(\is_finite(k->direction[0]),B)) &&
        \at((real)k->direction[0],A) == \at((real)k->direction[0],B) &&
      (\at(\initialized(&k->direction[1]),A) ==> \at(\initialized(&k->direction[1]),B)) &&
        (\at(\is_finite(k->direction[1]),A) <==> \at(\is_finite(k->direction[1]),B)) &&
        \at((real)k->direction[1],A) == \at((real)k->direction[1],B) &&
      (\at(\initialized(&k->direction[2]),A) ==> \at(\initialized(&k->direction[2]),B)) &&
        (\at(\is_finite(k->direction[2]),A) <==> \at(\is_finite(k->direction[2]),B)) &&
        \at((real)k->direction[2],A) == \at((real)k->direction[2],B) &&
      (\at(\initialized(&k->fixed[0]),A) ==> \at(\initialized(&k->fixed[0]),B)) &&
        (\at(\is_finite(k->fixed[0]),A) <==> \at(\is_finite(k->fixed[0]),B)) &&
        \at((real)k->fixed[0],A) == \at((real)k->fixed[0],B) &&
      (\at(\initialized(&k->fixed[1]),A) ==> \at(\initialized(&k->fixed[1]),B)) &&
        (\at(\is_finite(k->fixed[1]),A) <==> \at(\is_finite(k->fixed[1]),B)) &&
        \at((real)k->fixed[1],A) == \at((real)k->fixed[1],B) &&
      (\at(\initialized(&k->fixed[2]),A) ==> \at(\initialized(&k->fixed[2]),B)) &&
        (\at(\is_finite(k->fixed[2]),A) <==> \at(\is_finite(k->fixed[2]),B)) &&
        \at((real)k->fixed[2],A) == \at((real)k->fixed[2],B);
    lemma walk_fields_chain{A,B,C}: \forall pair_walk *k;
      walk_fields_kept{A,B}(k) && walk_fields_kept{B,C}(k) ==> walk_fields_kept{A,C}(k);
    lemma walk_phase_kept{A,B}: \forall pair_walk *k;
      walk_fields_kept{A,B}(k) && walk_phase{A}(k) ==> walk_phase{B}(k);
    lemma walk_pair_kept{A,B}: \forall pair_walk *k;
      walk_fields_kept{A,B}(k) && walk_pair{A}(k) ==> walk_pair{B}(k);
    lemma walk_direction_kept{A,B}: \forall pair_walk *k, real bound;
      walk_fields_kept{A,B}(k) && motion_direction{A}(\at(&k->direction[0],A),bound) ==>
      motion_direction{B}(\at(&k->direction[0],A),bound);
    lemma walk_fixed_kept{A,B}: \forall pair_walk *k, real bound;
      walk_fields_kept{A,B}(k) && motion_direction{A}(\at(&k->fixed[0],A),bound) ==>
      motion_direction{B}(\at(&k->fixed[0],A),bound);
    predicate walk_cells{L}(pair_walk *k, integer first) =
      \initialized(&k->s) && \is_finite(k->s) && 0 <= k->s <= 1 &&
      \initialized(&k->contact) && (k->contact == 0 || k->contact == 1) &&
      \initialized(&k->least) && \is_finite(k->least) &&
        -1.4e10 <= k->least <= (double)NC_MOTION_START_OVERLAP &&
      \initialized(&k->direction[0]) && \is_finite(k->direction[0]) && \abs((real)k->direction[0]) <= 64 &&
      \initialized(&k->direction[1]) && \is_finite(k->direction[1]) && \abs((real)k->direction[1]) <= 64 &&
      \initialized(&k->direction[2]) && \is_finite(k->direction[2]) && \abs((real)k->direction[2]) <= 64 &&
      \initialized(&k->fixed[0]) && \is_finite(k->fixed[0]) && \abs((real)k->fixed[0]) <= 12.2 &&
      \initialized(&k->fixed[1]) && \is_finite(k->fixed[1]) && \abs((real)k->fixed[1]) <= 12.2 &&
      \initialized(&k->fixed[2]) && \is_finite(k->fixed[2]) && \abs((real)k->fixed[2]) <= 12.2 &&
      (first == 0 ==> \initialized(&k->pair.radius) && \initialized(&k->pair.rate) &&
        \initialized(&k->pair.drift) && \is_finite(k->pair.radius) &&
        0 <= k->pair.radius <= 5e6 && \is_finite(k->pair.rate) && 1e-301 <= k->pair.rate <= 4e15 &&
        \is_finite(k->pair.drift) && 0 <= k->pair.drift <= 2);
    lemma walk_cells_from_state{L}: \forall pair_walk *k, integer first;
      walk_phase(k) && motion_direction(&k->direction[0],64) &&
      motion_direction(&k->fixed[0],12.2) && (first == 0 ==> walk_pair(k)) ==>
      walk_cells(k,first);
    lemma walk_state_from_cells{L}: \forall pair_walk *k, integer first;
      walk_cells(k,first) ==> walk_phase(k) && motion_direction(&k->direction[0],64) &&
      motion_direction(&k->fixed[0],12.2) &&
      (first == 0 ==> walk_pair(k));
    predicate walk_fk_apart(nc_ik_workspace *w, pair_walk *k) =
      \separated(w->links+(0..15),&k->s) && \separated(&w->end,&k->s) &&
        \separated(((double *)w->axes)+(0..47),&k->s) && \separated(((double *)w->origins)+(0..47),&k->s) &&
      \separated(w->links+(0..15),&k->least) && \separated(&w->end,&k->least) &&
        \separated(((double *)w->axes)+(0..47),&k->least) && \separated(((double *)w->origins)+(0..47),&k->least) &&
      \separated(w->links+(0..15),&k->contact) && \separated(&w->end,&k->contact) &&
        \separated(((double *)w->axes)+(0..47),&k->contact) && \separated(((double *)w->origins)+(0..47),&k->contact) &&
      \separated(w->links+(0..15),&k->pair.radius) && \separated(&w->end,&k->pair.radius) &&
        \separated(((double *)w->axes)+(0..47),&k->pair.radius) && \separated(((double *)w->origins)+(0..47),&k->pair.radius) &&
      \separated(w->links+(0..15),&k->pair.rate) && \separated(&w->end,&k->pair.rate) &&
        \separated(((double *)w->axes)+(0..47),&k->pair.rate) && \separated(((double *)w->origins)+(0..47),&k->pair.rate) &&
      \separated(w->links+(0..15),&k->pair.drift) && \separated(&w->end,&k->pair.drift) &&
        \separated(((double *)w->axes)+(0..47),&k->pair.drift) && \separated(((double *)w->origins)+(0..47),&k->pair.drift) &&
      \separated(w->links+(0..15),&k->pair.low) && \separated(&w->end,&k->pair.low) &&
        \separated(((double *)w->axes)+(0..47),&k->pair.low) && \separated(((double *)w->origins)+(0..47),&k->pair.low) &&
      \separated(w->links+(0..15),&k->pair.high) && \separated(&w->end,&k->pair.high) &&
        \separated(((double *)w->axes)+(0..47),&k->pair.high) && \separated(((double *)w->origins)+(0..47),&k->pair.high) &&
      \separated(w->links+(0..15),&k->low.shape) && \separated(&w->end,&k->low.shape) &&
        \separated(((double *)w->axes)+(0..47),&k->low.shape) && \separated(((double *)w->origins)+(0..47),&k->low.shape) &&
      \separated(w->links+(0..15),&k->high.shape) && \separated(&w->end,&k->high.shape) &&
        \separated(((double *)w->axes)+(0..47),&k->high.shape) && \separated(((double *)w->origins)+(0..47),&k->high.shape) &&
      \separated(w->links+(0..15),&k->direction[0]) && \separated(&w->end,&k->direction[0]) &&
        \separated(((double *)w->axes)+(0..47),&k->direction[0]) && \separated(((double *)w->origins)+(0..47),&k->direction[0]) &&
      \separated(w->links+(0..15),&k->direction[1]) && \separated(&w->end,&k->direction[1]) &&
        \separated(((double *)w->axes)+(0..47),&k->direction[1]) && \separated(((double *)w->origins)+(0..47),&k->direction[1]) &&
      \separated(w->links+(0..15),&k->direction[2]) && \separated(&w->end,&k->direction[2]) &&
        \separated(((double *)w->axes)+(0..47),&k->direction[2]) && \separated(((double *)w->origins)+(0..47),&k->direction[2]) &&
      \separated(w->links+(0..15),&k->fixed[0]) && \separated(&w->end,&k->fixed[0]) &&
        \separated(((double *)w->axes)+(0..47),&k->fixed[0]) && \separated(((double *)w->origins)+(0..47),&k->fixed[0]) &&
      \separated(w->links+(0..15),&k->fixed[1]) && \separated(&w->end,&k->fixed[1]) &&
        \separated(((double *)w->axes)+(0..47),&k->fixed[1]) && \separated(((double *)w->origins)+(0..47),&k->fixed[1]) &&
      \separated(w->links+(0..15),&k->fixed[2]) && \separated(&w->end,&k->fixed[2]) &&
        \separated(((double *)w->axes)+(0..47),&k->fixed[2]) && \separated(((double *)w->origins)+(0..47),&k->fixed[2]);
    lemma walk_fk_apart_cells: \forall nc_ik_workspace *w, pair_walk *k;
      \separated(w,k) ==> walk_fk_apart(w,k);
    }
*/

/* The FK evidence of one sample by value, so that it outlives the workspace. Ghost: absent
 * from the object. */
/*@ ghost
  /@ requires capture_in_1: \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
     requires capture_ready: (\forall integer j; 0 <= j < m->count ==>
         \initialized(m->joints[j].origin.r+(0..8)) && \initialized(m->joints[j].origin.p+(0..2)) &&
         \initialized(m->joints[j].axis+(0..2)) && \initialized(&m->joints[j].kind));
     requires capture_in_2: \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1));
     requires capture_in_3: \valid_read(w) && (\forall integer k; 0 <= k < m->count ==>
       \initialized(w->links[k].r+(0..8)) && \initialized(w->links[k].p+(0..2)));
     requires capture_in_4: \separated(m+(..),&__fc_errno) && \separated(q+(..),&__fc_errno) &&
       \separated(w+(..),&__fc_errno);
     requires capture_trace: fk_trace_prefix((nc_model*)m,(double*)q,(nc_ik_workspace*)w,m->count);
     requires capture_in_5: \valid_read(start+(0..m->count-1)) && \valid_read(goal+(0..m->count-1));
     requires capture_path: motion_path_sampled((double*)start,(double*)goal,(double*)q,s,m->count);
     terminates \true; exits \false;
     assigns \nothing;
     ensures capture_sample: sample_trace((nc_model*)m,\result) &&
       sample_model((nc_model*)m,\result);
     ensures capture_q: \forall integer k; 0 <= k < m->count ==> \result.q[k] == q[k];
     ensures capture_anchor: motion_anchors((double*)start,(double*)goal,\result,s,m->count);
     ensures capture_links: \forall integer k; 0 <= k < m->count ==>
       fk_trace_equal(w->links[k],\result.links[k]);
  @/
  static motion_sample capture_sample(const nc_model *m, const double *q,
                                      const nc_ik_workspace *w, const double *start,
                                      const double *goal, double s) {
    motion_sample v;
    v.q[0] = q[0];
    v.links[0] = w->links[0];
    v.origins[0] = m->joints[0].origin;
    v.axes[0][0] = m->joints[0].axis[0];
    v.axes[0][1] = m->joints[0].axis[1];
    v.axes[0][2] = m->joints[0].axis[2];
    /@ assert first_joint: sample_joint((nc_model*)m,v,0); @/
    /@ loop invariant 1 <= j <= m->count;
       loop invariant first_kept: sample_joint((nc_model*)m,v,0);
       loop invariant copied_q: \forall integer k; 0 <= k < j ==> v.q[k] == q[k];
       loop invariant copied: \forall integer k; 0 <= k < j ==> v.links[k] == w->links[k];
       loop invariant copied_origin: \forall integer k; 0 <= k < j ==>
         v.origins[k] == m->joints[k].origin;
       loop invariant copied_axis: \forall integer k,i; 0 <= k < j && 0 <= i < 3 ==>
         v.axes[k][i] == m->joints[k].axis[i];
       loop invariant traced: \forall integer k; 1 <= k < j ==> sample_joint((nc_model*)m,v,k);
       loop invariant modeled: \forall integer k; 0 <= k < j ==>
         fk_trace_equal(v.origins[k],\at(m->joints[k].origin,Pre)) &&
         (\forall integer i; 0 <= i < 3 ==> (real)v.axes[k][i] == \at((real)m->joints[k].axis[i],Pre));
       loop assigns j, v;
       loop variant m->count - j; @/
    for (int j = 1; j < m->count; j++) {
      v.q[j] = q[j];
      v.links[j] = w->links[j];
      v.origins[j] = m->joints[j].origin;
      v.axes[j][0] = m->joints[j].axis[0];
      v.axes[j][1] = m->joints[j].axis[1];
      v.axes[j][2] = m->joints[j].axis[2];
    }
    /@ assert first_sample: sample_trace((nc_model*)m,v); @/
    /@ assert first_model: sample_model((nc_model*)m,v); @/
    /@ assert capture_anchors: \forall integer j; 0 <= j < m->count ==>
         motion_anchor_bound((double*)start,(double*)goal,v,s,j); @/
    /@ assert capture_equal: \forall integer k; 0 <= k < m->count ==>
         fk_trace_equal(w->links[k],v.links[k]); @/
    return v;
  }
*/

/* Start on the side with the larger gap. The search is slow to leave the wrong side of a
 * large shape such as a table. */
/*@ requires side_high: motion_placed((placed_shape*)high);
    requires side_low: motion_placed((placed_shape*)low);
    requires \valid(side+(0..2)) &&
      motion_output((placed_shape*)low,side) && motion_output((placed_shape*)high,side);
    terminates \true; exits \false;
    assigns side[2];
    ensures side_value: \initialized(&side[2]) && \is_finite(side[2]) &&
      (side[2] == 1.0 || side[2] == -1.0);
*/
static void walk_side(const placed_shape *low, const placed_shape *high, double side[3]) {
    const double up[3] = {0.0, 0.0, 1.0}, down[3] = {0.0, 0.0, -1.0};
    double point[3], above = 0.0;
    /*@ assert walk_gap_point: motion_apart((placed_shape*)low,&point[0]) &&
          motion_apart((placed_shape*)high,&point[0]); */
    /*@ assert walk_gap_high: motion_placed((placed_shape*)high); */
    /*@ assert walk_gap_low: motion_placed((placed_shape*)low); */
    /* The two gaps in sequence, so that the shape facts can be restated between them.
     * projected_gap overwrites point and reads only its operands, so the order does not
     * change either value. */
    above = projected_gap(low, high, up, point);
    /*@ assert walk_gap_second_high: motion_placed((placed_shape*)high); */
    /*@ assert walk_gap_second_low: motion_placed((placed_shape*)low); */
    side[2] = above > projected_gap(low, high, down, point) ? 1.0 : -1.0;
}

/* walk_base and its cell-by-cell form base_rows, either way, each in a context of its own:
 * check_pair carries the cell form from step to step, as it does vec_cells. */
/*@ ghost
  /@ requires rows_open_in: walk_base(b);
     assigns \nothing;
     ensures rows_open_out: base_rows(b); @/
  void base_open(double *b) {
  }
  /@ requires rows_fold_in: base_rows(b);
     assigns \nothing;
     ensures rows_fold_out: walk_base(b); @/
  void base_fold(double *b) {
  }
*/

/* The direction along which the pair is measured at this sample. Only its size is claimed:
 * the certificate of pair_gap holds for any direction. */
/*@ requires direction_in_1: \valid(walk);
    requires direction_high: motion_placed(&walk->high);
    requires direction_low: motion_placed(&walk->low);
    requires direction_ready: motion_ready(&walk->low) && motion_ready(&walk->high);
    requires direction_in_2: \initialized(&walk->contact) && (walk->contact == 0 || walk->contact == 1);
    requires direction_in_3: motion_direction(&walk->direction[0],64) && motion_direction(&walk->fixed[0],12.2);
    requires direction_in_4: walk_base((double*)base) && \separated(base+(0..8),walk);
    requires direction_in_5: \valid(d+(0..2)) && \separated(d+(0..2),walk) && \separated(d+(0..2),base+(0..8)) &&
      \separated(d+(0..2),&__fc_errno);
    requires direction_in_6: motion_output(&walk->low,&walk->direction[0]) &&
      motion_output(&walk->high,&walk->direction[0]);
    requires direction_in_7: motion_apart(&walk->low,d) && motion_apart(&walk->high,d);
    requires direction_in_8: joints_ready(m,n) && n <= 16 && \separated(walk,m) &&
      \separated(d+(0..2),m);
    requires direction_in_path: m->count <= 16 && \separated(start+(0..15),walk) && \separated(goal+(0..15),walk) &&
      \separated(start+(0..15),d+(0..2)) && \separated(goal+(0..15),d+(0..2));
    terminates \true; exits \false;
    assigns walk->direction[0..2], d[0..2];
    ensures direction_kept: motion_direction(&walk->direction[0],64);
    ensures direction_result: motion_direction(d,64);
    ensures direction_free: walk->contact == 0 ==> \forall integer i; 0 <= i < 3 ==>
      d[i] == -walk->direction[i];
    ensures direction_near: walk->contact == 0 ==> motion_direction(d,2);
    ensures direction_first: motion_placed(&walk->low);
    ensures direction_second: motion_placed(&walk->high);
    ensures direction_ready_low: motion_ready(&walk->low);
    ensures direction_ready_high: motion_ready(&walk->high);
    ensures direction_joints: joints_ready(m,n);
    ensures direction_base: base_rows((double*)base);
    ensures direction_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,
      (nc_shape*)\old(walk->low.shape),(nc_shape*)\old(walk->high.shape));
*/
static void walk_direction(pair_walk *walk, const double *base, int first, double d[3])
/*@ ghost (nc_model *m, unsigned n, double *start, double *goal) */ {
    /*@ ghost base_open((double *)base); */
    /*@ ghost shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->direction[0], 3, walk->low.shape->kind == NC_CONVEX,
                                       walk->low.shape->mesh.vertex_count,
                                       (double (*)[3])walk->low.shape->mesh.vertices); */
    /*@ ghost shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->direction[0], 3, walk->high.shape->kind == NC_CONVEX,
                                       walk->high.shape->mesh.vertex_count,
                                       (double (*)[3])walk->high.shape->mesh.vertices); */
    /*@ ghost inputs_cells_apart_of(m, start, goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->direction[0],
                                        3); */
    /*@ ghost shape_cells_apart_of((nc_shape *)walk->low.shape, d, 3, walk->low.shape->kind == NC_CONVEX,
                                       walk->low.shape->mesh.vertex_count,
                                       (double (*)[3])walk->low.shape->mesh.vertices); */
    /*@ ghost shape_cells_apart_of((nc_shape *)walk->high.shape, d, 3, walk->high.shape->kind == NC_CONVEX,
                                       walk->high.shape->mesh.vertex_count,
                                       (double (*)[3])walk->high.shape->mesh.vertices); */
    /*@ ghost inputs_cells_apart_of(m, start, goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, d,
                                        3); */
    if (first)
        walk_side(&walk->low, &walk->high, walk->direction);
    if (!walk->contact)
        find_direction(&walk->low, &walk->high, walk->direction);
    /*@ loop invariant 0 <= i <= 3;
        loop invariant direction_cells: \forall integer k; 0 <= k < i ==>
          \initialized(&d[k]) && \is_finite(d[k]) && \abs((real)d[k]) <= 64;
        loop invariant direction_copied: walk->contact == 0 ==> \forall integer k; 0 <= k < i ==>
          d[k] == -walk->direction[k];
        loop invariant direction_rows: base_rows((double*)base);
        loop assigns i, d[0..2];
        loop variant 3 - i;
    */
    for (int i = 0; i < 3; i++) {
        /* Through a local, as in walk_advance: a call result stored straight to memory counts
         * as possibly uninitialized. */
        double value = 0.0;
        /*@ assert direction_products: walk->contact != 0 && base != \null ==>
              (\forall integer k; 0 <= k < 3 ==> \initialized(&base[3*i+k]) &&
                \is_finite(base[3*i+k]) && -1.01 <= base[3*i+k] <= 1.01 &&
                \initialized(&walk->fixed[k]) && \is_finite(walk->fixed[k]) &&
                -12.2 <= walk->fixed[k] <= 12.2) &&
              \abs((real)base[3*i]*walk->fixed[0]) <= 12.33 &&
              \abs((real)base[3*i+1]*walk->fixed[1]) <= 12.33 &&
              \abs((real)base[3*i+2]*walk->fixed[2]) <= 12.33; */
        if (!walk->contact)
            value = -walk->direction[i];
        else if (base)
            value = nc_dot(base + 3 * i, walk->fixed);
        else
            value = walk->fixed[i];
        d[i] = value;
    }
    /*@ assert direction_world: fk_pose_numeric_equal{Pre,Here}(&walk->low.world) &&
          fk_pose_numeric_equal{Pre,Here}(&walk->high.world) &&
          \initialized(walk->low.allowance+(0..1)) && \initialized(walk->high.allowance+(0..1)); */
    /*@ assert direction_inputs_here: motion_inputs_kept{Here,Pre}(m,start,goal,
          (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape); */
}

/* Quotient bounds from products, for walk_advance. In a block so that only goals that
 * name these predicates receive the lemmas. */
/*@ axiomatic MotionQuotient {
    predicate motion_quotient_below(real a, real b, real c) = 0 < b && a <= c*b;
    predicate motion_quotient_above(real a, real b, real c) = 0 < b && c*b <= a;
    lemma motion_quotient_product: \forall real a, b; 0 < b ==> (a/b)*b == a;
    lemma motion_quotient_sign: \forall real x, b; 0 < b ==> x*b <= 0 ==> x <= 0;
    lemma motion_quotient_gap: \forall real a, b, c; 0 < b ==> (a/b-c)*b == a-c*b;
    lemma motion_quotient_upper: \forall real a, b, c;
      motion_quotient_below(a,b,c) ==> a/b <= c;
    lemma motion_quotient_lower: \forall real a, b, c;
      motion_quotient_above(a,b,c) ==> c <= a/b;
    predicate motion_division_fits(double x, double y) =
      \is_finite(x) && \is_finite(y) && 0 < y && -1e305 <= (real)x/y <= 1e305;
    predicate motion_product_fits(double x, double y) =
      \is_finite(x) && \is_finite(y) && -1e305 <= (real)x*y <= 1e305;
    lemma motion_division_finite: \forall double x, y;
      motion_division_fits(x,y) ==> \is_finite(\div_double(x,y));
    lemma motion_product_finite: \forall double x, y;
      motion_product_fits(x,y) ==> \is_finite(\mul_double(x,y));
    predicate motion_difference_fits(double x, double y) =
      \is_finite(x) && \is_finite(y) && -1e305 <= (real)x-y <= 1e305;
    lemma motion_difference_finite: \forall double x, y;
      motion_difference_fits(x,y) ==> \is_finite(\sub_double(x,y));
    lemma motion_difference_upper: \forall double x, y;
      motion_difference_fits(x,y) ==>
      (real)\sub_double(x,y) <= (real)x-y+\abs((real)x-y)*1.2e-16+1e-300;
    }
*/

/*@ predicate contact_value{L}(double *p, real bound) =
      \initialized(p) && \is_finite(*p) && -bound <= *p <= bound;
*/

/* motion_direction and its cell-by-cell form vec_cells, either way, each in a context of its
 * own. check_pair carries the cell form from step to step: a fact on three named cells reads
 * back past a call's writes directly, the quantified form does not. */
/*@ ghost
  /@ requires open_in: motion_direction(d,64);
     assigns \nothing;
     ensures open_out: vec_cells(d,64); @/
  void vec_open_64(double *d) {
  }
  /@ requires open_in: motion_direction(d,12.2);
     assigns \nothing;
     ensures open_out: vec_cells(d,12.2); @/
  void vec_open_12(double *d) {
  }
  /@ requires open_in: motion_direction(d,4);
     assigns \nothing;
     ensures open_out: vec_cells(d,4); @/
  void vec_open_4(double *d) {
  }
  /@ requires open_in: motion_direction(d,2);
     assigns \nothing;
     ensures open_out: vec_cells(d,2); @/
  void vec_open_2(double *d) {
  }
  /@ requires fold_cells: vec_cells(d,64);
     assigns \nothing;
     ensures fold_whole: motion_direction(d,64); @/
  void vec_fold_64(double *d) {
  }
  /@ requires fold_cells: vec_cells(d,12.2);
     assigns \nothing;
     ensures fold_whole: motion_direction(d,12.2); @/
  void vec_fold_12(double *d) {
  }
  /@ requires fold_cells: vec_cells(d,4);
     assigns \nothing;
     ensures fold_whole: motion_direction(d,4); @/
  void vec_fold_4(double *d) {
  }
*/

/*@ requires contact_in_1: \valid(walk) && \valid(out) && \separated(walk,out);
    requires contact_in_2: base_rows((double*)base) && \separated(base+(0..8),walk) &&
      \separated(base+(0..8),out);
    requires contact_in_3: \valid_read(d+(0..2)) && vec_cells((double*)d,4) &&
      \separated(d+(0..2),walk) && \separated(d+(0..2),out) &&
      \separated(d+(0..2),&__fc_errno);
    requires contact_in_4: \separated(walk,&__fc_errno) && \separated(out,&__fc_errno);
    requires contact_in_5: \is_finite(sum) && -1.4e10 <= sum;
    requires contact_in_6: \initialized(&out->contacts) && out->contacts < 4294967295u;
    requires contact_ready: motion_ready(&walk->low) && motion_ready(&walk->high);
    requires contact_placed: motion_placed(&walk->low) && motion_placed(&walk->high);
    requires contact_in_track: walk_track(m,start,goal,(nc_shape*)walk->low.shape,
      (nc_shape*)walk->high.shape,walk,out);
    terminates \true; exits \false;
    assigns walk->contact, walk->least, walk->direction[0..2], walk->fixed[0..2], out->contacts;
    ensures contact_status: \result == 0 || \result == 1;
    ensures contact_init: \initialized(&out->contacts);
    ensures contact_blocked: \result == 0 ==> out->contacts == \old(out->contacts);
    ensures contact_written: \result == 1 ==> \initialized(&walk->contact) &&
      \initialized(&walk->least) && \is_finite(walk->least);
    ensures contact_phase: \result == 1 ==> sum <= (double)NC_MOTION_START_OVERLAP &&
      walk->least == sum && walk->contact == (sum < (double)-NC_MOTION_CLEARANCE ? 0 : 1) &&
      out->contacts == \old(out->contacts) + walk->contact;
    ensures contact_directions: \result == 1 ==> motion_direction(&walk->direction[0],4) &&
      motion_direction(&walk->fixed[0],12.2);
    ensures contact_ready_low: motion_ready(&walk->low);
    ensures contact_ready_high: motion_ready(&walk->high);
    ensures contact_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,
      (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape);
*/
/* The start of a pair measured along d: blocked if it overlaps too much, in contact if it is
 * closer than NC_MOTION_CLEARANCE. In contact, d stays fixed to the lower link. */
static int walk_contact(pair_walk *walk, const double *base, const double d[3], double sum,
                        nc_motion_result *out)
/*@ ghost (nc_model *m, double *start, double *goal) */ {
    /*@ ghost base_fold((double *)base); */
    /*@ ghost
      shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->least, 1, walk->low.shape->kind == NC_CONVEX,
                           walk->low.shape->mesh.vertex_count, (double (*)[3])walk->low.shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->least, 1, walk->high.shape->kind == NC_CONVEX,
                           walk->high.shape->mesh.vertex_count, (double (*)[3])walk->high.shape->mesh.vertices);
      inputs_cells_apart_of(m, start, goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->least, 1);
      shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->direction[0], 3, walk->low.shape->kind == NC_CONVEX,
                           walk->low.shape->mesh.vertex_count, (double (*)[3])walk->low.shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->direction[0], 3, walk->high.shape->kind == NC_CONVEX,
                           walk->high.shape->mesh.vertex_count, (double (*)[3])walk->high.shape->mesh.vertices);
      inputs_cells_apart_of(m, start, goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->direction[0], 3);
      shape_cells_apart_of((nc_shape *)walk->low.shape, &walk->fixed[0], 3, walk->low.shape->kind == NC_CONVEX,
                           walk->low.shape->mesh.vertex_count, (double (*)[3])walk->low.shape->mesh.vertices);
      shape_cells_apart_of((nc_shape *)walk->high.shape, &walk->fixed[0], 3, walk->high.shape->kind == NC_CONVEX,
                           walk->high.shape->mesh.vertex_count, (double (*)[3])walk->high.shape->mesh.vertices);
      inputs_cells_apart_of(m, start, goal, (nc_shape *)walk->low.shape, (nc_shape *)walk->high.shape, &walk->fixed[0], 3);
    */
    /*@ ghost vec_fold_4((double *)d); */
    if (!(sum <= NC_MOTION_START_OVERLAP))
        return 0;
    walk->contact = !(sum < -NC_MOTION_CLEARANCE);
    out->contacts += walk->contact ? 1u : 0u;
    walk->least = sum;
    /*@ loop invariant 0 <= i <= 3;
        loop invariant contact_cells:
          (0 < i ==> contact_value(&walk->direction[0],4) && contact_value(&walk->fixed[0],12.2)) &&
          (1 < i ==> contact_value(&walk->direction[1],4) && contact_value(&walk->fixed[1],12.2)) &&
          (2 < i ==> contact_value(&walk->direction[2],4) && contact_value(&walk->fixed[2],12.2));
        loop invariant contact_frame: contact_value(d,4) && contact_value(d+1,4) &&
          contact_value(d+2,4);
        loop invariant contact_base: base != \null ==>
          contact_value(base,1.01) && contact_value(base+1,1.01) && contact_value(base+2,1.01) &&
          contact_value(base+3,1.01) && contact_value(base+4,1.01) && contact_value(base+5,1.01) &&
          contact_value(base+6,1.01) && contact_value(base+7,1.01) && contact_value(base+8,1.01);
        loop assigns i, walk->direction[0..2], walk->fixed[0..2];
        loop variant 3 - i;
    */
    for (int i = 0; i < 3; i++) {
        /* The frame of d and base is kept cell by cell: in quantified form, carrying it across
         * the stores of an iteration costs the provers most of their time limit. */
        walk->direction[i] = -d[i];
        /*@ assert contact_inputs: contact_value(d,4) && contact_value(d+1,4) &&
              contact_value(d+2,4) && (base != \null ==> contact_value(base+i,1.01) &&
                contact_value(base+(3+i),1.01) && contact_value(base+(6+i),1.01)); */
        walk->fixed[i] = base ? base[i] * d[0] + base[3 + i] * d[1] + base[6 + i] * d[2] : d[i];
        /*@ assert contact_stored: contact_value(&walk->direction[i],4) &&
              contact_value(&walk->fixed[i],12.2); */
    }
    /*@ assert contact_world: fk_pose_numeric_equal{Pre,Here}(&walk->low.world) &&
          fk_pose_numeric_equal{Pre,Here}(&walk->high.world) &&
          \initialized(walk->low.allowance+(0..1)) && \initialized(walk->high.allowance+(0..1)); */
    return 1;
}

/* The result fields of check_pair within an iteration, against s0, c0 and rel0, the samples,
 * contacts and release at its entry: initialized, the counts and the fractions within the
 * bounds of check_pair's ensures, and the release at least r. walk_place and walk_advance
 * take and return it whole, so that check_pair restates it after each step without opening it. */
/*@ predicate walk_out_state{L}(nc_motion_result *out, integer s0, integer c0, real rel0,
        real r) =
      \initialized(&out->fraction) && \initialized(&out->samples) &&
      \initialized(&out->contacts) && \initialized(&out->release) &&
      s0 <= out->samples <= NC_MOTION_MAX_SAMPLES && c0 <= out->contacts <= c0 + 1 &&
      \is_finite(out->fraction) && 0 <= out->fraction <= 1 &&
      \is_finite(out->release) && rel0 <= out->release <= 1 && r <= out->release;
*/

/* The path fraction of check_pair's walk, which no call of an iteration writes before
 * walk_advance: restated after each call, as walk_out_state, for the release at the flip. */
/*@ predicate walk_s_state{L}(pair_walk *k) =
      \initialized(&k->s) && \is_finite(k->s) && 0 <= k->s <= 1;
*/

/* Accept the interval from walk->s that the gap along d certifies, and move past it. With
 * contact, the interval may overlap by CONTACT_LIMIT and |d| is at least 0.999; otherwise
 * it is apart. rate is at least 1e-301, so both steps are finite. */
/*@ requires advance_in_1: \valid(walk) && walk_pair(walk) && walk_phase(walk) && walk->s < 1;
    requires advance_in_2: \valid_read(d+(0..2)) && motion_direction((double*)d,64);
    requires advance_in_3: \separated(walk,d+(0..2)) && \separated(walk,&__fc_errno) &&
      \separated(d+(0..2),&__fc_errno);
    requires advance_in_4: \is_finite(sum) && -1.4e10 <= sum;
    requires advance_in_5: \is_finite(radius);
    requires advance_out: \separated(walk,out) && walk_out_state(out,s0,c0,rel0,r);
    requires advance_snap: low == walk->low.shape && high == walk->high.shape &&
      shape_snaps(low,kl,nl,vl,high,kh,nh,vh);
    requires advance_in_track: walk_track(m,start,goal,(nc_shape*)walk->low.shape,
      (nc_shape*)walk->high.shape,walk,out);
    terminates \true; exits \false;
    assigns walk->s, walk->least;
    ensures advance_status: \result == 0 || \result == 1;
    ensures advance_phase: walk_phase(walk);
    ensures advance_out_state: walk_out_state(out,s0,c0,rel0,r);
    ensures advance_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,
      (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape);
    ensures advance_moved: \result == 1 ==> \old(walk->s) < walk->s;
    ensures advance_radius: \result == 1 ==> radius <= walk->pair.radius;
    ensures advance_free: \result == 1 && walk->contact == 0 ==> \exists real dn;
      0 <= dn && (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2] <= dn*dn &&
      (real)sum+(((real)walk->s-\old(walk->s))*walk->pair.rate+walk->pair.drift)*dn < 0;
    ensures advance_contact: \result == 1 && walk->contact == 1 ==> \exists real dn;
      0 <= dn && (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2] <= dn*dn &&
      0.998001 <= (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2] &&
      (real)sum+(((real)walk->s-\old(walk->s))*walk->pair.rate+walk->pair.drift)*dn <
        0.0066*0.999;
*/
static int walk_advance(pair_walk *walk, const double d[3], double sum, double radius)
/*@ ghost (nc_motion_result *out, uint32_t s0, uint32_t c0, double rel0, double r, nc_model *m,
           double *start, double *goal, nc_shape *low, nc_shape *high, int kl, uint32_t nl,
           double (*vl)[3], int kh, uint32_t nh, double (*vh)[3]) */
{
    double norm = 0.0, step = 0.0, end = 0.0, least = 0.0;
    /*@ ghost
      shape_cells_apart_of(low, &walk->s, 1, kl, nl, vl);
      shape_cells_apart_of(high, &walk->s, 1, kh, nh, vh);
      inputs_cells_apart_of(m, start, goal, low, high, &walk->s, 1);
      shape_cells_apart_of(low, &walk->least, 1, kl, nl, vl);
      shape_cells_apart_of(high, &walk->least, 1, kh, nh, vh);
      inputs_cells_apart_of(m, start, goal, low, high, &walk->least, 1);
    */
    norm = nc_upper_norm(d);
    /*@ assert advance_norm: 0 <= norm <= 200 &&
          (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2] <= (real)norm*norm; */
    if (!(radius <= walk->pair.radius))
        return 0;
    if (walk->contact) {
        if (!(sum <= walk->least + CONTACT_GROWTH) || !(nc_dot(d, d) >= 0.9995))
            return 0;
        /*@ assert advance_long: 0.998001 <= (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2]; */
        /*@ assert advance_overlap: sum <= 0.0056; */
        /* Through a local: WP takes a call result stored straight to memory as possibly
         * uninitialized, and walk_phase needs least initialized. */
        least = fmin(walk->least, sum);
        walk->least = least;
        /*@ assert advance_least: \is_finite(walk->least) &&
              -1.4e10 <= walk->least <= (double)NC_MOTION_START_OVERLAP; */
        /*@ assert advance_contact_fits:
              motion_division_fits((double)CONTACT_STEP,walk->pair.rate); */
        step = CONTACT_STEP / walk->pair.rate;
        /*@ assert advance_contact_step: 0 <= step <= 1e299; */
    } else {
        if (!(sum < -NC_MOTION_CLEARANCE))
            return 0;
        /* certified_end halves at most 4 times, so a step of 16 or more ends every attempt
         * at 1. Past twice this bound the quotient below is at least 62, so 32 gives the
         * same ends; below it the quotient is finite. */
        const double far = (walk->pair.rate * 64.0 + walk->pair.drift * 2.0) * norm;
        /* Named because Frama-C 32.1 WP types the RTE check of -sum / norm wrongly (a float
         * negation of a real), which makes every later goal fail in Why3. Same value. */
        const double reach = -sum;
        /*@ ghost const double speed = walk->pair.rate * 64.0 + walk->pair.drift * 2.0; */
        /*@ assert advance_speed: \is_finite(speed) && 0 <= speed &&
              speed <= ((real)walk->pair.rate*64+(real)walk->pair.drift*2)*(1+3e-16); */
        /*@ assert advance_far: \is_finite(far) && far <= (real)speed*norm*(1+3e-16)+5e-324; */
        /*@ ghost
          if (!(reach > far)) {
            /@ assert advance_reach: 1e-4 <= (real)speed*norm*(1+3e-16)+5e-324; @/
            /@ assert advance_wide: 3e-22 <= norm; @/
            /@ assert advance_ratio_range:
                 motion_quotient_below(reach,norm,(real)speed*(1+3e-16)+2e-302) &&
                 motion_quotient_above(reach,norm,0); @/
            /@ assert advance_ratio: 0 <= (real)reach/norm <= (real)speed*(1+3e-16)+2e-302; @/
            const double quotient = reach / norm;
            /@ assert advance_quotient: 0 <= quotient <= (real)speed*(1+5e-16)+3e-302; @/
            /@ assert advance_difference_fits:
                 motion_difference_fits(quotient,walk->pair.drift); @/
            const double gap = quotient - walk->pair.drift;
            /@ assert advance_gap_low: -2 <= gap; @/
            /@ assert advance_gap_real: (real)quotient-walk->pair.drift <=
                 (real)walk->pair.rate*64.0001+2.0001; @/
            /@ assert advance_gap_high: gap <= (real)walk->pair.rate*64.001+2.001; @/
            /@ assert advance_gap: -2 <= gap <= (real)walk->pair.rate*64.001+2.001; @/
            /@ assert advance_division_range:
                 motion_quotient_below(gap,walk->pair.rate,2.002e301) &&
                 motion_quotient_above(gap,walk->pair.rate,-2.0001e301); @/
            /@ assert advance_division:
                 -2.0001e301 <= (real)gap/walk->pair.rate <= 2.002e301; @/
            /@ assert advance_division_fits: motion_division_fits(gap,walk->pair.rate); @/
            /@ assert advance_scaled_finite: \is_finite(\div_double(gap,walk->pair.rate)); @/
            const double scaled = gap / walk->pair.rate;
            /@ assert advance_scaled: -2.1e301 <= scaled <= 2.1e301; @/
            /@ assert advance_step_fits:
                 motion_product_fits(scaled,\sub_double((double)1.0,(double)1e-9)); @/
            /@ assert advance_step_finite: \is_finite(\mul_double(\div_double(
                 \sub_double(\div_double(reach,norm),walk->pair.drift),walk->pair.rate),
                 \sub_double((double)1.0,(double)1e-9))); @/
          }
        */
        step =
            reach > far ? 32.0 : (reach / norm - walk->pair.drift) / walk->pair.rate * (1.0 - 1e-9);
        /*@ assert advance_free_step: -3e301 <= step <= 3e301; */
    }
    end = certified_end(&walk->pair, sum, norm, walk->s, step, walk->contact ? CONTACT_LIMIT : 0.0);
    /*@ assert advance_limit: CONTACT_LIMIT <= 0.0066*0.999; */
    if (!(end > walk->s))
        return 0;
    walk->s = end;
    /*@ assert advance_frame: d[0] == \at(d[0],Pre) && d[1] == \at(d[1],Pre) &&
          d[2] == \at(d[2],Pre); */
    /*@ assert advance_end: walk->contact == 1 ==> 0 <= norm &&
          (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2] <= (real)norm*norm &&
          0.998001 <= (real)d[0]*d[0]+(real)d[1]*d[1]+(real)d[2]*d[2] &&
          (real)sum+(((real)walk->s-\at(walk->s,Pre))*walk->pair.rate+walk->pair.drift)*norm <
            0.0066*0.999; */
    return 1;
}

/* The end of a contact phase: the pair has come apart at walk->s, so the result records how far
 * the contact reached and the walk goes on along -d. It is a function of its own so that the
 * proof crosses its three stores in a small context. */
/*@ requires release_in_1: \valid(walk) && \valid(out) && \separated(walk,out) &&
      \valid_read(d+(0..2)) && \separated(walk,d+(0..2)) && \separated(out,d+(0..2));
    requires release_in_2: vec_cells((double*)d,64);
    requires release_in_3: walk_s_state(walk);
    requires release_out: walk_out_state(out,s0,c0,rel0,r);
    requires release_track: walk_track(m,start,goal,low,high,walk,out) &&
      shape_snaps(low,kl,nl,vl,high,kh,nh,vh);
    terminates \true; exits \false;
    assigns walk->contact, out->release, walk->direction[0..2];
    ensures release_contact: \initialized(&walk->contact) && walk->contact == 0;
    ensures release_out_state: walk_out_state(out,s0,c0,rel0,walk->s);
    ensures release_vectors: vec_cells(&walk->direction[0],64);
    ensures release_direction: \forall integer i; 0 <= i < 3 ==>
      (real)walk->direction[i] == -(real)d[i];
    ensures release_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,low,high);
*/
static void walk_release(pair_walk *walk, const double d[3], nc_motion_result *out)
/*@ ghost (uint32_t s0, uint32_t c0, double rel0, double r, nc_model *m, double *start,
           double *goal, nc_shape *low, nc_shape *high, int kl, uint32_t nl, double (*vl)[3],
           int kh, uint32_t nh, double (*vh)[3]) */
{
    double release = 0.0;
    /*@ ghost flip_cells_of(m, start, goal, low, high, walk, out, kl, nl, vl, kh, nh, vh); */
    walk->contact = 0;
    release = fmax(out->release, walk->s);
    out->release = release;
    /* walk_out_state field by field after the raise, then whole for the loop below. */
    /*@ assert flip_init: \initialized(&out->fraction) && \initialized(&out->samples) &&
          \initialized(&out->contacts) && \initialized(&out->release); */
    /*@ assert flip_counts: s0 <= out->samples <= NC_MOTION_MAX_SAMPLES &&
          c0 <= out->contacts <= c0 + 1; */
    /*@ assert flip_fraction: \is_finite(out->fraction) && 0 <= out->fraction <= 1; */
    /*@ assert flip_value: \is_finite(out->release) && rel0 <= out->release <= 1 &&
          walk->s <= out->release; */
    /*@ assert flip_release: walk_out_state(out,s0,c0,rel0,walk->s); */
    /*@ assert flip_d: \forall integer k; 0 <= k < 3 ==> \initialized(&d[k]) &&
          \is_finite(d[k]) && \abs((real)d[k]) <= 64; */
    /*@ loop invariant flip_index: 0 <= i <= 3;
        loop invariant flip_out: walk_out_state(out,s0,c0,rel0,walk->s);
        loop invariant flip_source: \forall integer k; 0 <= k < 3 ==> \initialized(&d[k]) &&
          \is_finite(d[k]) && \abs((real)d[k]) <= 64;
        loop invariant flip_cells: \forall integer k; 0 <= k < i ==>
          \initialized(&walk->direction[k]) && \is_finite(walk->direction[k]) &&
          (real)walk->direction[k] == -(real)d[k] && \abs((real)walk->direction[k]) <= 64;
        loop assigns i, walk->direction[0..2];
        loop variant 3 - i; */
    for (int i = 0; i < 3; i++)
        walk->direction[i] = -d[i];
}

/*@ logic nc_shape *motion_low{L}(nc_shape *a, nc_shape *b) = a->link > b->link ? b : a;
    logic nc_shape *motion_high{L}(nc_shape *a, nc_shape *b) = a->link > b->link ? a : b;
    predicate walk_cover{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, integer contact, real r, real s) =
      0 <= r <= s &&
      (contact != 0 ==> r == s && (s == 0 || motion_cover(m,start,goal,low,high,0.0066,0,s))) &&
      (contact == 0 ==> (r == 0 || motion_cover(m,start,goal,low,high,0.0066,0,r)) &&
        (r == s || motion_cover(m,start,goal,low,high,0,r,s)));
*/

/* walk_base without its validity, which a returning function cannot carry past the
 * release of its locals. */
/*@ predicate walk_base_cells{L}(double *base) =
      \initialized(base+(0..8)) &&
      \forall integer k; 0 <= k < 9 ==> \is_finite(base[k]) && \abs((real)base[k]) <= 1.01;
*/

/* One link pose apart from both allowances as a whole, from the links apart from the walk,
 * in a context of its own. */
/*@ ghost
  /@ requires link_apart_in: \separated(w->links+(0..15),k) && 0 <= j < 16;
     assigns \nothing;
     ensures link_apart_out: \separated(k->low.allowance+(0..1),&w->links[j]) &&
       \separated(k->high.allowance+(0..1),&w->links[j]); @/
  void link_apart(nc_ik_workspace *w, pair_walk *k, int j) {
  }
*/

/* A checked link pose as walk_direction's base: its quality bounds each rotation cell. In a
 * context of its own, away from walk_place's frame. */
/*@ ghost
  /@ requires base_pose: \initialized(p) && pose_quality(p);
     assigns \nothing;
     ensures base_ready: walk_base_cells(&p->r[0]); @/
  void pose_base(nc_pose *p) {
  }
*/

/* The cells that joints_ready reads, each apart from a pose or a pair of values that
 * walk_place writes. Address facts only, so they hold across every write; each is set up in
 * a context of its own, where the offset arithmetic is the whole goal. */
/*@ predicate joints_pose_apart(nc_model *m, integer n, nc_pose *q) =
      \separated(&m->count,q) &&
      (\forall integer j; 0 <= j < n ==> \separated(&m->joints[j].kind,q)) &&
      \forall integer j, k; 0 <= j < n && 0 <= k < 3 ==> \separated(&m->joints[j].origin.p[k],q);
    predicate joints_pair_apart(nc_model *m, integer n, double *a) =
      \separated(&m->count,a+(0..1)) &&
      (\forall integer j; 0 <= j < n ==> \separated(&m->joints[j].kind,a+(0..1))) &&
      \forall integer j, k; 0 <= j < n && 0 <= k < 3 ==>
        \separated(&m->joints[j].origin.p[k],a+(0..1));
    predicate joints_value_apart(nc_model *m, integer n, double *a) =
      \separated(&m->count,a) &&
      (\forall integer j; 0 <= j < n ==> \separated(&m->joints[j].kind,a)) &&
      \forall integer j, k; 0 <= j < n && 0 <= k < 3 ==> \separated(&m->joints[j].origin.p[k],a);
    predicate joints_links_apart(nc_model *m, integer n, nc_pose *q) =
      \separated(&m->count,q+(0..15)) &&
      (\forall integer j; 0 <= j < n ==> \separated(&m->joints[j].kind,q+(0..15))) &&
      \forall integer j, k; 0 <= j < n && 0 <= k < 3 ==>
        \separated(&m->joints[j].origin.p[k],q+(0..15));
    predicate joints_path_apart(nc_model *m, integer n, double *a) =
      \separated(&m->count,a+(0..15)) &&
      (\forall integer j; 0 <= j < n ==> \separated(&m->joints[j].kind,a+(0..15))) &&
      \forall integer j, k; 0 <= j < n && 0 <= k < 3 ==>
        \separated(&m->joints[j].origin.p[k],a+(0..15));
    predicate joints_cells_apart(nc_model *m, integer n, double *a) =
      \separated(&m->count,a+(0..47)) &&
      (\forall integer j; 0 <= j < n ==> \separated(&m->joints[j].kind,a+(0..47))) &&
      \forall integer j, k; 0 <= j < n && 0 <= k < 3 ==>
        \separated(&m->joints[j].origin.p[k],a+(0..47));
*/
/*@ ghost
  /@ requires pose_apart_in: \separated(m,q) && n <= 16;
     assigns \nothing;
     ensures pose_apart_out: joints_pose_apart(m,n,q); @/
  void joints_pose_apart_of(nc_model *m, unsigned n, nc_pose *q) {
  }
*/
/*@ ghost
  /@ requires pair_apart_in: \separated(m,a+(0..1)) && n <= 16;
     assigns \nothing;
     ensures pair_apart_out: joints_pair_apart(m,n,a); @/
  void joints_pair_apart_of(nc_model *m, unsigned n, double *a) {
  }
*/
/*@ ghost
  /@ requires value_apart_in: \separated(m,a) && n <= 16;
     assigns \nothing;
     ensures value_apart_out: joints_value_apart(m,n,a); @/
  void joints_value_apart_of(nc_model *m, unsigned n, double *a) {
  }
*/
/* The path cells apart from one written value, from the arrays' separation from it. */
/*@ ghost
  /@ requires path_cells_in: \separated(s+(0..15),a) && \separated(g+(0..15),a);
     assigns \nothing;
     ensures path_cells_out: \forall integer j; 0 <= j < 16 ==>
       \separated(s+j,a) && \separated(g+j,a); @/
  void path_cells_apart_of(double *s, double *g, double *a) {
  }
*/
/* The path cells apart from the poses and allowances that the placements write, cell by cell. */
/*@ predicate motion_path_walk_apart(double *s, double *g, pair_walk *k) =
      \forall integer j; 0 <= j < 16 ==>
        \separated(s+j,&k->low.world) && \separated(s+j,&k->low.allowance[0]+(0..1)) &&
        \separated(s+j,&k->high.world) && \separated(s+j,&k->high.allowance[0]+(0..1)) &&
        \separated(g+j,&k->low.world) && \separated(g+j,&k->low.allowance[0]+(0..1)) &&
        \separated(g+j,&k->high.world) && \separated(g+j,&k->high.allowance[0]+(0..1));
*/
/*@ ghost
  /@ requires path_walk_in: \separated(k,s+(0..15)) && \separated(k,g+(0..15));
     assigns \nothing;
     ensures path_walk_out: motion_path_walk_apart(s,g,k); @/
  void path_walk_apart_of(double *s, double *g, pair_walk *k) {
  }
*/
/* The initialization of a whole shape and of its local pose, from that of its cells. */
/*@ ghost
  /@ requires shape_cells_in: shape_fields_init(s);
     assigns \nothing;
     ensures shape_whole_out: \initialized(s) && \initialized(&s->local); @/
  void shape_init_of(nc_shape *s) {
  }
*/
/*@ ghost
  /@ requires links_apart_in: \separated(m,q+(0..15)) && n <= 16;
     assigns \nothing;
     ensures links_apart_out: joints_links_apart(m,n,q); @/
  void joints_links_apart_of(nc_model *m, unsigned n, nc_pose *q) {
  }
*/
/*@ ghost
  /@ requires path_apart_in: \separated(m,a+(0..15)) && n <= 16;
     assigns \nothing;
     ensures path_apart_out: joints_path_apart(m,n,a); @/
  void joints_path_apart_of(nc_model *m, unsigned n, double *a) {
  }
*/
/*@ ghost
  /@ requires cells_apart_in: \separated(m,a+(0..47)) && n <= 16;
     assigns \nothing;
     ensures cells_apart_out: joints_cells_apart(m,n,a); @/
  void joints_cells_apart_of(nc_model *m, unsigned n, double *a) {
  }
*/

/* One sample of check_pair's walk: the configuration at walk->s, its link poses and both
 * shapes placed there, with the pose checks that nc_pair_projection needs. Returns 0 when a
 * step fails, which check_pair reports as NC_MOTION_BLOCKED. A helper so that the shapes,
 * which it does not write, cross one call in check_pair rather than every step here. */
/*@ requires place_model: \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16 &&
      model_quality((nc_model*)m) && \initialized(&m->tip) &&
      \initialized(m->joints+(0..m->count-1)) &&
      (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2))) &&
      motion_model_ready((nc_model*)m) && motion_model_cells((nc_model*)m);
    requires place_path: walk_path((nc_model*)m,(double*)start,(double*)goal);
    requires place_apart: motion_fk_apart(w,(double*)start) && motion_fk_apart(w,(double*)goal) &&
      motion_out_apart(out,(double*)start) && motion_out_apart(out,(double*)goal) &&
      motion_model_apart((nc_model*)m,w,out) && motion_model_fk_apart((nc_model*)m,w);
    requires place_operands: \valid(w) && \valid(out) &&
      \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno) &&
      \separated(start+(0..15),w) && \separated(goal+(0..15),w) &&
      \separated(out,w) && \separated(out,m) && \separated(out,start+(0..15)) &&
      \separated(out,goal+(0..15)) && \separated(out,&__fc_errno);
    requires place_walk_apart: \valid(walk) && \separated(walk,out) &&
      \separated(walk,start+(0..15)) && \separated(walk,goal+(0..15)) &&
      \separated(walk,&__fc_errno) && \separated(walk,m) && \separated(walk,&m->tip) &&
      (\forall integer i; 0 <= i < 16 ==> \separated(walk,&m->joints[i])) &&
      motion_model_walk_apart((nc_model*)m,walk) && motion_links_walk_apart(w,walk) &&
      walk_fk_apart(w,walk);
    requires place_shapes: walk->low.shape->link < walk->high.shape->link &&
      walk_shape((nc_shape*)walk->low.shape,(nc_model*)m,w,walk) &&
      walk_shape((nc_shape*)walk->high.shape,(nc_model*)m,w,walk) &&
      motion_shape_fk_apart((nc_shape*)walk->low.shape,w) &&
      motion_shape_fk_apart((nc_shape*)walk->high.shape,w) &&
      motion_shape_fields_walk_apart((nc_shape*)walk->low.shape,walk) &&
      motion_shape_fields_walk_apart((nc_shape*)walk->high.shape,walk) &&
      motion_shape_vertices_walk_apart((nc_shape*)walk->low.shape,walk) &&
      motion_shape_vertices_walk_apart((nc_shape*)walk->high.shape,walk) &&
      motion_shape_out_apart((nc_shape*)walk->low.shape,out) &&
      motion_shape_out_apart((nc_shape*)walk->high.shape,out);
    requires place_state: (first == 0 || first == 1) && walk_cells(walk,first) &&
      walk_phase(walk) && motion_direction(&walk->direction[0],64) &&
      motion_direction(&walk->fixed[0],12.2) && (first == 0 ==> walk_pair(walk));
    requires place_result: \initialized(&out->samples) && out->samples <= NC_MOTION_MAX_SAMPLES;
    requires place_out_init: \initialized(&out->contacts) && \initialized(&out->release);
    requires place_out_state: walk_out_state(out,s0,c0,rel0,r);
    requires place_joints_in: joints_ready((nc_model*)m,n) && n <= 16;
    terminates \true; exits \false;
    assigns out->fraction, out->samples, w->links[0..15], w->end,
      ((double *)w->axes)[0..47], ((double *)w->origins)[0..47],
      walk->low.world, walk->low.allowance[0..1], walk->high.world, walk->high.allowance[0..1];
    ensures place_status: \result == 0 || \result == 1;
    ensures place_joints: joints_ready((nc_model*)m,n);
    ensures place_count: out->samples == \old(out->samples) + (\result == 1 ? 1 : 0) ||
      (\result == 0 && \old(out->samples) <= out->samples <= \old(out->samples) + 1);
    ensures place_fraction: \initialized(&out->fraction) && \is_finite(out->fraction) &&
      out->fraction == \old(walk->s);
    ensures place_samples_init: \initialized(&out->samples);
    ensures place_samples_bound: out->samples <= NC_MOTION_MAX_SAMPLES;
    ensures place_contacts_kept: \initialized(&out->contacts) &&
      out->contacts == \old(out->contacts);
    ensures place_release_kept: \initialized(&out->release) && out->release == \old(out->release);
    ensures place_out_state: \result == 1 ==> walk_out_state(out,s0,c0,rel0,r);
    ensures place_s: walk_s_state(walk);
    ensures place_walk: \result == 1 ==> walk_fields_kept{Pre,Post}(walk) &&
      walk_cells(walk,first) && walk_phase(walk) &&
      motion_direction(&walk->direction[0],64) && motion_direction(&walk->fixed[0],12.2) &&
      (first == 0 ==> walk_pair(walk));
    ensures place_world: \result == 1 ==> \initialized(&walk->low.world) &&
      \initialized(&walk->high.world) && \initialized(&walk->low.allowance[0]) &&
      \initialized(&walk->low.allowance[1]) && \initialized(&walk->high.allowance[0]) &&
      \initialized(&walk->high.allowance[1]) &&
      pose_quality(&walk->low.world) && pose_quality(&walk->high.world);
    ensures place_world_cells: \result == 1 ==> world_cells(&walk->low) && world_cells(&walk->high);
    ensures place_link: \result == 1 && walk->low.shape->link >= 0 ==>
      pose_quality(&w->links[walk->low.shape->link]);
    ensures place_base: \result == 1 && walk->low.shape->link >= 0 ==>
      walk_base_cells(&w->links[walk->low.shape->link].r[0]);
    ensures place_kept: \result == 1 ==> motion_inputs_kept{Post,Pre}((nc_model*)m,(double*)start,
      (double*)goal,(nc_shape*)\old(walk->low.shape),(nc_shape*)\old(walk->high.shape));
    ensures place_sample: \result == 1 ==> \exists motion_sample v;
      sample_trace{Pre}((nc_model*)m,v) && sample_model{Pre}((nc_model*)m,v) &&
      motion_anchors{Pre}((double*)start,(double*)goal,v,walk->s,m->count) &&
      sample_placement{Pre}((nc_model*)m,v,(nc_shape*)walk->low.shape,
        walk->low.world,walk->low.allowance[0],walk->low.allowance[1]) &&
      sample_placement{Pre}((nc_model*)m,v,(nc_shape*)walk->high.shape,
        walk->high.world,walk->high.allowance[0],walk->high.allowance[1]);
*/
static int walk_place(const nc_model *m, const double *start, const double *goal,
                      nc_ik_workspace *w, pair_walk *walk, nc_motion_result *out)
/*@ ghost (int first, uint32_t s0, uint32_t c0, double rel0, double r, unsigned n) */ {
    double q[NC_IK_MAX_DOF];
    /*@ ghost joints_pose_apart_of((nc_model*)m, n, &walk->low.world);
        joints_pose_apart_of((nc_model*)m, n, &walk->high.world);
        joints_pair_apart_of((nc_model*)m, n, walk->low.allowance);
        joints_pair_apart_of((nc_model*)m, n, walk->high.allowance);
        joints_links_apart_of((nc_model*)m, n, w->links);
        joints_pose_apart_of((nc_model*)m, n, &w->end);
        joints_cells_apart_of((nc_model*)m, n, (double *)w->axes);
        joints_cells_apart_of((nc_model*)m, n, (double *)w->origins); */
    /*@ assert place_q_apart: \separated(q+(0..15),&walk->low.world) &&
          \separated(q+(0..15),walk->low.allowance+(0..1)) &&
          \separated(q+(0..15),&walk->high.world) &&
          \separated(q+(0..15),walk->high.allowance+(0..1)) &&
          \separated(q+(0..15),walk) && \separated(q+(0..15),out) &&
          \separated(q+(0..15),w) && \separated(q+(0..15),m); */
    /*@ ghost joints_path_apart_of((nc_model*)m, n, q); */
    /*@ assert place_walk_cells_apart:
          \separated(&walk->contact,&out->fraction) &&
          \separated(&walk->contact,&out->samples) && \separated(&walk->contact,q+(0..15)) &&
          \separated(&walk->direction[0],&out->fraction) &&
          \separated(&walk->direction[0],&out->samples) &&
          \separated(&walk->direction[0],q+(0..15)) &&
          \separated(&walk->direction[1],&out->fraction) &&
          \separated(&walk->direction[1],&out->samples) &&
          \separated(&walk->direction[1],q+(0..15)) &&
          \separated(&walk->direction[2],&out->fraction) &&
          \separated(&walk->direction[2],&out->samples) &&
          \separated(&walk->direction[2],q+(0..15)) &&
          \separated(&walk->fixed[0],&out->fraction) &&
          \separated(&walk->fixed[0],&out->samples) && \separated(&walk->fixed[0],q+(0..15)) &&
          \separated(&walk->fixed[1],&out->fraction) &&
          \separated(&walk->fixed[1],&out->samples) && \separated(&walk->fixed[1],q+(0..15)) &&
          \separated(&walk->fixed[2],&out->fraction) &&
          \separated(&walk->fixed[2],&out->samples) && \separated(&walk->fixed[2],q+(0..15)) &&
          \separated(&walk->high.shape,&out->fraction) &&
          \separated(&walk->high.shape,&out->samples) &&
          \separated(&walk->high.shape,q+(0..15)) && \separated(&walk->least,&out->fraction) &&
          \separated(&walk->least,&out->samples) && \separated(&walk->least,q+(0..15)) &&
          \separated(&walk->low.shape,&out->fraction) &&
          \separated(&walk->low.shape,&out->samples) &&
          \separated(&walk->low.shape,q+(0..15)) &&
          \separated(&walk->pair.drift,&out->fraction) &&
          \separated(&walk->pair.drift,&out->samples) &&
          \separated(&walk->pair.drift,q+(0..15)) &&
          \separated(&walk->pair.high,&out->fraction) &&
          \separated(&walk->pair.high,&out->samples) &&
          \separated(&walk->pair.high,q+(0..15)) &&
          \separated(&walk->pair.low,&out->fraction) &&
          \separated(&walk->pair.low,&out->samples) && \separated(&walk->pair.low,q+(0..15)) &&
          \separated(&walk->pair.radius,&out->fraction) &&
          \separated(&walk->pair.radius,&out->samples) &&
          \separated(&walk->pair.radius,q+(0..15)) &&
          \separated(&walk->pair.rate,&out->fraction) &&
          \separated(&walk->pair.rate,&out->samples) &&
          \separated(&walk->pair.rate,q+(0..15)) && \separated(&walk->s,&out->fraction) &&
          \separated(&walk->s,&out->samples) && \separated(&walk->s,q+(0..15)); */
    /*@ assert place_fraction_apart: \separated(&out->fraction,q+(0..15)) &&
          \separated(&out->fraction,&walk->low.world) &&
          \separated(&out->fraction,walk->low.allowance+(0..1)) &&
          \separated(&out->fraction,&walk->high.world) &&
          \separated(&out->fraction,walk->high.allowance+(0..1)) &&
          \separated(&out->fraction,w->links+(0..15)) &&
          \separated(&out->fraction,&w->end) &&
          \separated(&out->fraction,((double *)w->axes)+(0..47)) &&
          \separated(&out->fraction,((double *)w->origins)+(0..47)); */
    /*@ assert place_samples_apart: \separated(&out->samples,q+(0..15)) &&
          \separated(&out->samples,&walk->low.world) &&
          \separated(&out->samples,walk->low.allowance+(0..1)) &&
          \separated(&out->samples,&walk->high.world) &&
          \separated(&out->samples,walk->high.allowance+(0..1)) &&
          \separated(&out->samples,w->links+(0..15)) &&
          \separated(&out->samples,&w->end) &&
          \separated(&out->samples,((double *)w->axes)+(0..47)) &&
          \separated(&out->samples,((double *)w->origins)+(0..47)); */
    /*@ assert place_out_apart: \separated(&out->contacts,q+(0..15)) &&
          \separated(&out->contacts,&walk->low.world) &&
          \separated(&out->contacts,walk->low.allowance+(0..1)) &&
          \separated(&out->contacts,&walk->high.world) &&
          \separated(&out->contacts,walk->high.allowance+(0..1)) &&
          \separated(&out->contacts,w->links+(0..15)) && \separated(&out->contacts,&w->end) &&
          \separated(&out->contacts,((double *)w->axes)+(0..47)) &&
          \separated(&out->contacts,((double *)w->origins)+(0..47)) &&
          \separated(&out->release,q+(0..15)) && \separated(&out->release,&walk->low.world) &&
          \separated(&out->release,walk->low.allowance+(0..1)) &&
          \separated(&out->release,&walk->high.world) &&
          \separated(&out->release,walk->high.allowance+(0..1)) &&
          \separated(&out->release,w->links+(0..15)) && \separated(&out->release,&w->end) &&
          \separated(&out->release,((double *)w->axes)+(0..47)) &&
          \separated(&out->release,((double *)w->origins)+(0..47)); */
    out->fraction = walk->s;
    if (out->samples == NC_MOTION_MAX_SAMPLES)
        return 0;
    out->samples++;
    /*@ ghost Sample: ; */
    /*@ assert seg_out_model: motion_model_kept{Here,Pre}((nc_model*)m); */
    /*@ assert seg_out_shapes: motion_shape_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert out_layout: motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert seg_out_walk: walk_fields_kept{Pre,Here}(walk); */
    sample_path(m->count, start, goal, walk->s, q);
    /*@ assert sample_count: m->count == \at(m->count,Pre); */
    /*@ assert sample_fk_cells: motion_model_cells((nc_model*)m); */
    /*@ assert sample_fk_ready: motion_model_ready((nc_model*)m); */
    /*@ assert sample_path_at:
          motion_path_sampled((double*)start,(double*)goal,&q[0],walk->s,m->count); */
    /*@ assert fk_apart_walk: \separated(w->links+(0..15),walk) &&
          \separated(&w->end,walk) &&
          \separated(((double *)w->axes)+(0..47),walk) &&
          \separated(((double *)w->origins)+(0..47),walk); */
    /*@ assert fk_apart_start: \separated(w->links+(0..15),start+(0..15)) &&
          \separated(&w->end,start+(0..15)) &&
          \separated(((double *)w->axes)+(0..47),start+(0..15)) &&
          \separated(((double *)w->origins)+(0..47),start+(0..15)); */
    /*@ assert fk_apart_goal: \separated(w->links+(0..15),goal+(0..15)) &&
          \separated(&w->end,goal+(0..15)) &&
          \separated(((double *)w->axes)+(0..47),goal+(0..15)) &&
          \separated(((double *)w->origins)+(0..47),goal+(0..15)); */
    /*@ assert fk_apart_q: \separated(w->links+(0..15),q+(0..15)) &&
          \separated(&w->end,q+(0..15)) &&
          \separated(((double *)w->axes)+(0..47),q+(0..15)) &&
          \separated(((double *)w->origins)+(0..47),q+(0..15)); */
    /*@ assert fk_apart_s: \separated(w->links+(0..15),&walk->s) &&
          \separated(&w->end,&walk->s) &&
          \separated(((double *)w->axes)+(0..47),&walk->s) &&
          \separated(((double *)w->origins)+(0..47),&walk->s); */
    /*@ assert sample_path_pre: motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
    /*@ assert sample_layout: motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ ghost Sampled: ; */
    /*@ assert seg_q_model: motion_model_kept{Here,Sample}((nc_model*)m); */
    /*@ assert seg_q_shape_fields: motion_shape_fields_kept{Here,Sample}((nc_shape*)walk->low.shape) &&
          motion_shape_fields_kept{Here,Sample}((nc_shape*)walk->high.shape); */
    /*@ assert seg_q_shape_vertices: motion_shape_vertices_kept_at{Here,Sample,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_vertices_kept_at{Here,Sample,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert seg_q_shapes: motion_shape_kept{Here,Sample}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Sample}((nc_shape*)walk->high.shape); */
    /*@ assert seg_q_walk: walk_fields_kept{Sample,Here}(walk); */
    if (!nc_fk(m, q, w))
        return 0;
    /*@ assert place_links_init: \forall integer k; 0 <= k < m->count ==>
          \initialized(&w->links[k]); */
    /*@ assert seg_fk_scalars: motion_model_scalars_kept{Here,Sampled}((nc_model*)m); */
    /*@ assert seg_fk_origins: motion_model_origins_kept{Here,Sampled}((nc_model*)m); */
    /*@ assert seg_fk_axes: motion_model_axes_kept{Here,Sampled}((nc_model*)m); */
    /*@ assert seg_fk_model: motion_model_kept{Here,Sampled}((nc_model*)m); */
    /*@ assert seg_fk_shape_fields: motion_shape_fields_kept{Here,Sampled}((nc_shape*)walk->low.shape) &&
          motion_shape_fields_kept{Here,Sampled}((nc_shape*)walk->high.shape); */
    /*@ assert seg_fk_shape_vertices: motion_shape_vertices_kept_at{Here,Sampled,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_vertices_kept_at{Here,Sampled,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert seg_fk_shapes: motion_shape_kept{Here,Sampled}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Sampled}((nc_shape*)walk->high.shape); */
    /*@ assert seg_fk_walk: walk_fields_kept{Sampled,Here}(walk); */
    /*@ assert step_walk: walk_fields_kept{Pre,Here}(walk); */
    /*@ assert sample_q_kept: \forall integer j; 0 <= j < m->count ==>
          \is_finite(q[j]) && q[j] == \at(q[j],Sampled); */
    /*@ assert sample_ends_kept: walk->s == \at(walk->s,Sampled) &&
          motion_sample_ends_kept{Sampled,Here}((double*)start,(double*)goal,&q[0],m->count); */
    /*@ assert sample_path_fk_kept: motion_path_kept{Here,Sampled}((double*)start,(double*)goal); */
    /*@ assert sample_path_fk:
          motion_path_sampled((double*)start,(double*)goal,&q[0],walk->s,m->count); */
    /*@ ghost motion_sample v = capture_sample(m, q, w, start, goal, walk->s); */
    /*@ assert step_model: motion_model_kept{Here,Pre}((nc_model*)m); */
    /*@ assert step_pair_shapes: motion_shape_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert step_shapes: walk->low.shape == \at(walk->low.shape,Pre) &&
          walk->high.shape == \at(walk->high.shape,Pre) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert sample_kept: motion_model_kept{Here,Pre}((nc_model*)m); */
    /*@ assert sample_shapes_kept: motion_shape_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert sample_traced: sample_trace{Pre}((nc_model*)m,v) &&
          sample_model{Pre}((nc_model*)m,v); */
    /*@ assert sample_path_frame: motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
    /*@ assert sample_path_here: motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
    /*@ assert sample_anchor: motion_anchors{Pre}((double*)start,(double*)goal,v,walk->s,m->count); */
    /*@ assert sample_anchor_cells: \forall integer j; 0 <= j < m->count ==>
          motion_anchor_bound{Pre}((double*)start,(double*)goal,v,walk->s,j); */
    /*@ assert low_layout: motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ ghost path_walk_apart_of((double *)start, (double *)goal, walk); */
    /*@ ghost LowCall: ; */
    /*@ assert placed_apart: \separated(w->links+(0..15),walk); */
    /*@ assert placed_high_range: -1 <= walk->high.shape->link < m->count; */
    /*@ ghost int hl = walk->high.shape->link < 0 ? 0 : walk->high.shape->link; */
    /*@ assert placed_copy_next: 0 <= hl < m->count &&
          fk_trace_equal(w->links[hl],v.links[hl]); */
    /*@ assert placed_inputs: budget_value_inputs{Here,Here}((nc_model*)m,&q[0],v); */
    /*@ assert placed_local: fk_pose_numeric_equal{Here,Here}((nc_pose*)&walk->low.shape->local); */
    /*@ assert placed_copy: 0 <= walk->low.shape->link < m->count ==>
          fk_trace_equal(w->links[walk->low.shape->link],v.links[walk->low.shape->link]); */
    /*@ assert place_link_pre: walk->low.shape->link >= 0 ==>
          walk->low.shape->link < m->count &&
          \initialized(&w->links[walk->low.shape->link]); */
    /*@ ghost
      if (walk->low.shape->link >= 0)
        link_apart(w, walk, walk->low.shape->link);
    */
    /*@ assert place_low_apart: walk->low.shape->link >= 0 ==>
          \separated(walk->low.allowance+(0..1),&w->links[walk->low.shape->link]); */
    if (!nc_place_shape(m, walk->low.shape, q, w, &walk->low.world, walk->low.allowance))
        return 0;
    /*@ assert place_link_low: walk->low.shape->link >= 0 ==>
          walk->low.shape->link < m->count &&
          \initialized(&w->links[walk->low.shape->link]); */
    /*@ assert low_world_cells: \initialized(&walk->low.world.r[0]) &&
          \initialized(&walk->low.world.r[1]) && \initialized(&walk->low.world.r[2]) &&
          \initialized(&walk->low.world.r[3]) && \initialized(&walk->low.world.r[4]) &&
          \initialized(&walk->low.world.r[5]) && \initialized(&walk->low.world.r[6]) &&
          \initialized(&walk->low.world.r[7]) && \initialized(&walk->low.world.r[8]) &&
          \initialized(&walk->low.world.p[0]) && \initialized(&walk->low.world.p[1]) &&
          \initialized(&walk->low.world.p[2]); */
    /*@ assert placed_traced: scene_placement{LowCall}((nc_model*)m,&q[0],w,
          (nc_shape*)walk->low.shape,walk->low.world,walk->low.allowance[0],
          walk->low.allowance[1]); */
    /*@ assert placed_world: \at(walk->low.shape->link,LowCall) == -1 ==>
          fk_trace_equal(\at(walk->low.shape->local,LowCall),walk->low.world) &&
          walk->low.allowance[0] == 0 && walk->low.allowance[1] == 0; */
    /*@ assert placed_compose: placed_compose_if(v,\at(walk->low.shape->link,LowCall),
          \at(walk->low.shape->local,LowCall),walk->low.world); */
    /*@ assert placed_budget: placed_budget_if{LowCall}((nc_model*)m,v,\at(walk->low.shape->link,LowCall),
          (nc_pose*)&walk->low.shape->local,walk->low.allowance[0],walk->low.allowance[1]); */
    /*@ assert placed_value: sample_placement{LowCall}((nc_model*)m,v,(nc_shape*)walk->low.shape,
          walk->low.world,walk->low.allowance[0],walk->low.allowance[1]); */
    /*@ assert sample_low_inputs: motion_model_kept{LowCall,Pre}((nc_model*)m) &&
          motion_shape_kept{LowCall,Pre}((nc_shape*)walk->low.shape); */
    /*@ assert sample_low: sample_placement{Pre}((nc_model*)m,v,(nc_shape*)walk->low.shape,
          walk->low.world,walk->low.allowance[0],walk->low.allowance[1]); */
    /*@ assert step_high_model: motion_model_kept{Here,LowCall}((nc_model*)m); */
    /*@ assert step_high_fields: motion_shape_fields_kept{Here,LowCall}((nc_shape*)walk->low.shape) &&
          motion_shape_fields_kept{Here,LowCall}((nc_shape*)walk->high.shape); */
    /*@ assert step_high_vertices: motion_shape_vertices_kept_at{Here,LowCall,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_vertices_kept_at{Here,LowCall,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert step_high_pair: motion_shape_kept{Here,LowCall}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,LowCall}((nc_shape*)walk->high.shape); */
    /*@ assert step_high: motion_model_kept{Here,LowCall}((nc_model*)m) &&
          walk->high.shape == \at(walk->high.shape,LowCall) &&
          motion_shape_kept{Here,LowCall}((nc_shape*)walk->high.shape); */
    /*@ assert low_walk: walk_fields_kept{LowCall,Here}(walk); */
    /*@ assert step_high_path: motion_path_kept{Here,LowCall}((double*)start,(double*)goal); */
    /*@ assert high_path: motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
    /*@ assert high_layout: motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_layout_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert high_shapes: motion_shape_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ ghost HighCall: ; */
    /*@ assert placed_inputs: budget_value_inputs{Here,Here}((nc_model*)m,&q[0],v); */
    /*@ assert placed_local: fk_pose_numeric_equal{Here,Here}((nc_pose*)&walk->high.shape->local); */
    /*@ assert placed_links: \forall integer k; 0 <= k < 16 ==>
          fk_pose_numeric_equal{LowCall,Here}(&w->links[k]); */
    /*@ assert placed_link_hl: fk_pose_numeric_equal{LowCall,Here}(&w->links[hl]); */
    /*@ assert placed_copy_link: fk_trace_equal(w->links[hl],v.links[hl]); */
    /*@ assert placed_index: walk->high.shape->link < 0 || hl == walk->high.shape->link; */
    /*@ assert placed_copy: 0 <= walk->high.shape->link < m->count ==>
          fk_trace_equal(w->links[walk->high.shape->link],v.links[walk->high.shape->link]); */
    /*@ assert place_high_apart: walk->low.shape->link >= 0 ==>
          walk->low.shape->link < m->count &&
          \initialized(&w->links[walk->low.shape->link]) &&
          \separated(walk->high.allowance+(0..1),&w->links[walk->low.shape->link]); */
    if (!nc_place_shape(m, walk->high.shape, q, w, &walk->high.world, walk->high.allowance))
        return 0;
    /*@ assert high_world_cells: \initialized(&walk->high.world.r[0]) &&
          \initialized(&walk->high.world.r[1]) && \initialized(&walk->high.world.r[2]) &&
          \initialized(&walk->high.world.r[3]) && \initialized(&walk->high.world.r[4]) &&
          \initialized(&walk->high.world.r[5]) && \initialized(&walk->high.world.r[6]) &&
          \initialized(&walk->high.world.r[7]) && \initialized(&walk->high.world.r[8]) &&
          \initialized(&walk->high.world.p[0]) && \initialized(&walk->high.world.p[1]) &&
          \initialized(&walk->high.world.p[2]); */
    /*@ assert placed_traced: scene_placement{HighCall}((nc_model*)m,&q[0],w,
          (nc_shape*)walk->high.shape,walk->high.world,walk->high.allowance[0],
          walk->high.allowance[1]); */
    /*@ assert placed_world: \at(walk->high.shape->link,HighCall) == -1 ==>
          fk_trace_equal(\at(walk->high.shape->local,HighCall),walk->high.world) &&
          walk->high.allowance[0] == 0 && walk->high.allowance[1] == 0; */
    /*@ assert placed_compose: placed_compose_if(v,\at(walk->high.shape->link,HighCall),
          \at(walk->high.shape->local,HighCall),walk->high.world); */
    /*@ assert placed_budget: placed_budget_if{HighCall}((nc_model*)m,v,\at(walk->high.shape->link,HighCall),
          (nc_pose*)&walk->high.shape->local,walk->high.allowance[0],walk->high.allowance[1]); */
    /*@ assert placed_value: sample_placement{HighCall}((nc_model*)m,v,(nc_shape*)walk->high.shape,
          walk->high.world,walk->high.allowance[0],walk->high.allowance[1]); */
    /*@ assert sample_high_inputs: motion_model_kept{HighCall,Pre}((nc_model*)m) &&
          motion_shape_kept{HighCall,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert sample_high: sample_placement{Pre}((nc_model*)m,v,(nc_shape*)walk->high.shape,
          walk->high.world,walk->high.allowance[0],walk->high.allowance[1]); */
    /*@ assert sample_low_world: fk_pose_numeric_equal{HighCall,Here}(&walk->low.world) &&
          \at((real)walk->low.allowance[0],HighCall) == walk->low.allowance[0] &&
          \at((real)walk->low.allowance[1],HighCall) == walk->low.allowance[1]; */
    /*@ assert sample_low_kept: sample_placement{Pre}((nc_model*)m,v,(nc_shape*)walk->low.shape,
          walk->low.world,walk->low.allowance[0],walk->low.allowance[1]); */
    /*@ assert high_walk: walk_fields_kept{HighCall,Here}(walk); */
    /*@ assert step_end_model: motion_model_kept{Here,HighCall}((nc_model*)m); */
    /*@ assert step_end_fields: motion_shape_fields_kept{Here,HighCall}((nc_shape*)walk->low.shape) &&
          motion_shape_fields_kept{Here,HighCall}((nc_shape*)walk->high.shape); */
    /*@ assert step_end_vertices: motion_shape_vertices_kept_at{Here,HighCall,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_vertices_kept_at{Here,HighCall,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert step_end_pair: motion_shape_kept{Here,HighCall}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,HighCall}((nc_shape*)walk->high.shape); */
    /*@ assert step_end_path: motion_path_kept{Here,HighCall}((double*)start,(double*)goal); */
    /*@ assert place_end_model: motion_model_kept{Here,Pre}((nc_model*)m); */
    /*@ assert place_end_shapes: motion_shape_kept{Here,Pre}((nc_shape*)walk->low.shape) &&
          motion_shape_kept{Here,Pre}((nc_shape*)walk->high.shape); */
    /*@ assert place_end_path: motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
    /*@ assert place_end_kept: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,
          (double*)goal,(nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape); */
    /*@ assert walk_iter_kept: walk_fields_kept{Pre,Here}(walk); */
    /*@ assert walk_iter_cells: walk_cells(walk,first); */
    /*@ assert walk_iter_state: walk_phase(walk) &&
          motion_direction(&walk->direction[0],64) && motion_direction(&walk->fixed[0],12.2) &&
          (first == 0 ==> walk_pair(walk)); */
    /* nc_pair_projection needs pose quality, which placement does not prove: checked as
     * nc_scene_check does. A world-fixed shape has no link pose to check. */
    if (!nc_pose_valid(&walk->low.world) || !nc_pose_valid(&walk->high.world))
        return 0;
    /*@ assert place_link_init: walk->low.shape->link >= 0 ==>
          walk->low.shape->link < m->count &&
          \initialized(&w->links[walk->low.shape->link]); */
    if (walk->low.shape->link >= 0 && !nc_pose_valid(&w->links[walk->low.shape->link]))
        return 0;
    /*@ ghost
      if (walk->low.shape->link >= 0)
        pose_base(&w->links[walk->low.shape->link]);
    */
    return 1;
}

/* The vertex rows of one side of the pair: x without the swap, y with it. A ghost call
 * gives check_pair the choice as one postcondition and no branch. */
/*@ ghost
  /@ assigns \nothing;
     ensures pick_result: \result == (t != 0 ? y : x); @/
  double (*pick_rows(int t, double (*x)[3], double (*y)[3]))[3] {
    if (t)
      return y;
    return x;
  }
*/

/* One link's rotation cells readable in a valid workspace, in a context of its own. A
 * world-fixed shape's link -1 needs none, and taking it here keeps the call off a branch,
 * which would double every path of check_pair after it. */
/*@ ghost
  /@ requires link_valid_in: \valid(w) && j < 16;
     assigns \nothing;
     ensures link_valid_out: j >= 0 ==> \valid_read(&w->links[j].r[0]+(0..8)); @/
  void link_valid(nc_ik_workspace *w, int j) {
  }
  /@ requires rows_apart_in: \separated(out,w) && j < 16;
     assigns \nothing;
     ensures rows_apart_out: j >= 0 ==> \separated(&w->links[j].r[0]+(0..8),out); @/
  void base_apart_of(nc_ik_workspace *w, int j, nc_motion_result *out) {
  }
*/

/* walk_direction's base from the cells walk_place ensures and the validity check_pair
 * holds for the workspace throughout, in a context of its own. */
/*@ ghost
  /@ requires base_in: b == \null || (walk_base_cells(b) && \valid_read(b+(0..8)) &&
       \separated(b+(0..8),&__fc_errno));
     assigns \nothing;
     ensures base_out: walk_base(b); @/
  void base_valid(double *b) {
  }
*/

/* walk_direction's direction in the flat form that pair_gap requires, in a context of its
 * own: check_pair's context reads it back past the call's havoc of d. */
/*@ ghost
  /@ requires flat_in: \valid_read(d+(0..2)) && \separated(d+(0..2),&__fc_errno) &&
       motion_direction(d,64);
     assigns \nothing;
     ensures flat_out: \valid_read(d+(0..2)) && \initialized(d+(0..2)) &&
       \separated(d+(0..2),&__fc_errno) &&
       \is_finite(d[0]) && \is_finite(d[1]) && \is_finite(d[2]); @/
  void direction_flat(double *d) {
  }
*/

/* walk_direction's bound on a free pair's direction, cell by cell and keyed on the iteration
 * flag instead of on walk.contact, in a context of its own: a plain value carries across
 * the calls that follow, a read of walk.contact does not. */
/*@ ghost
  /@ requires near_in: contact == 0 ==> motion_direction(d,2);
     requires near_first: first == 1 ==> contact == 0;
     assigns \nothing;
     ensures near_out: first == 1 ==> \abs((real)d[0]) <= 2 && \abs((real)d[1]) <= 2 &&
       \abs((real)d[2]) <= 2; @/
  void direction_near_of(double *d, int contact, int first) {
  }
*/

/* The cell bounds back in the form that least_overlap requires, in a context of its own. */
/*@ ghost
  /@ requires fold_in: motion_direction(d,64) && \abs((real)d[0]) <= 2 &&
       \abs((real)d[1]) <= 2 && \abs((real)d[2]) <= 2;
     assigns \nothing;
     ensures fold_out: motion_direction(d,2); @/
  void direction_near_fold(double *d) {
  }
*/

/* A direction within 4, as least_overlap and walk_contact leave it, is within the 64 that
 * the rest of the iteration carries; in a context of its own. */
/*@ ghost
  /@ requires widen_in: motion_direction(d,4);
     assigns \nothing;
     ensures widen_out: motion_direction(d,64); @/
  void direction_widen(double *d) {
  }
*/

/* One placed side of the pair from its parts in flat form, in a context of its own. */
/*@ ghost
  /@ requires side_parts: \valid_read(s) && \initialized(&s->shape) &&
       \separated(&s->world,&__fc_errno) && world_cells(s) &&
       placed_shape_parts((nc_shape*)s->shape) && pose_quality(&s->world);
     assigns \nothing;
     ensures side_placed: motion_placed(s); @/
  void placed_side(placed_shape *s) {
  }
*/

/* CLEAR and BLOCKED only. The goal check has validated the model and both shapes.
 * CLEAR: the pair is certified over the path as motion_pair_certified states, with a release
 * at most out->release. BLOCKED: out->fraction is the path fraction of the last sample. */
/*@ requires pair_model: \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16 &&
      model_quality((nc_model*)m) && \initialized(&m->tip) &&
      \initialized(m->joints+(0..m->count-1)) &&
      (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2)));
    requires pair_path: walk_path((nc_model*)m,(double*)start,(double*)goal);
    requires pair_apart: motion_fk_apart(w,(double*)start) && motion_fk_apart(w,(double*)goal) &&
      motion_out_apart(out,(double*)start) && motion_out_apart(out,(double*)goal);
    requires pair_model_apart: motion_model_apart((nc_model*)m,w,out);
    requires pair_shapes: shape_parameters_valid((nc_shape*)a) &&
      shape_parameters_valid((nc_shape*)b);
    requires pair_operands: \valid(w) && \valid(out) &&
      \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno) &&
      \separated(start+(0..15),w) && \separated(goal+(0..15),w) &&
      \separated(out,w) && \separated(out,m) && \separated(out,start+(0..15)) &&
      \separated(out,goal+(0..15)) && \separated(out,&__fc_errno);
    requires pair_low: scene_local_pose((nc_shape*)a) && -1 <= a->link < m->count &&
      \separated(a,&__fc_errno) && \separated(a,w) && \separated(a,out) &&
      (a->kind == NC_CONVEX ==> \forall integer j; 0 <= j < a->mesh.vertex_count ==>
        \separated(a->mesh.vertices[j]+(0..2),&__fc_errno) &&
        \separated(a->mesh.vertices[j]+(0..2),w) && \separated(a->mesh.vertices[j]+(0..2),out));
    requires pair_high: scene_local_pose((nc_shape*)b) && -1 <= b->link < m->count &&
      \separated(b,&__fc_errno) && \separated(b,w) && \separated(b,out) &&
      (b->kind == NC_CONVEX ==> \forall integer j; 0 <= j < b->mesh.vertex_count ==>
        \separated(b->mesh.vertices[j]+(0..2),&__fc_errno) &&
        \separated(b->mesh.vertices[j]+(0..2),w) && \separated(b->mesh.vertices[j]+(0..2),out));
    requires pair_local: translation_bounded(&a->local,1e6) && translation_bounded(&b->local,1e6);
    requires pair_vertices: a->mesh.vertices == va && b->mesh.vertices == vb;
    requires pair_result: \initialized(&out->fraction) && \is_finite(out->fraction) &&
      0 <= out->fraction <= 1 && \initialized(&out->samples) &&
      out->samples <= NC_MOTION_MAX_SAMPLES && \initialized(&out->contacts) &&
      out->contacts < 4294967295u && \initialized(&out->release) &&
      \is_finite(out->release) && 0 <= out->release <= 1;
    terminates \true; exits \false;
    assigns *w, out->fraction, out->samples, out->contacts, out->release;
    ensures pair_status: \result == NC_MOTION_CLEAR || \result == NC_MOTION_BLOCKED;
    ensures pair_counts: \old(out->samples) <= out->samples <= NC_MOTION_MAX_SAMPLES &&
      \old(out->contacts) <= out->contacts <= \old(out->contacts) + 1;
    ensures pair_fraction: \is_finite(out->fraction) && 0 <= out->fraction <= 1;
    ensures pair_release: \is_finite(out->release) && \old(out->release) <= out->release <= 1;
    ensures pair_clear: \result == NC_MOTION_CLEAR ==>
      motion_pair_certified{Pre}((nc_model*)m,(double*)start,(double*)goal,
        motion_low{Pre}((nc_shape*)a,(nc_shape*)b),motion_high{Pre}((nc_shape*)a,(nc_shape*)b),
        0.0066,out->release);
*/
static nc_motion_status check_pair(const nc_model *m, const nc_shape *a, const nc_shape *b,
                                   const double *start, const double *goal, nc_ik_workspace *w,
                                   nc_motion_result *out)
/*@ ghost (double (*va)[3], double (*vb)[3]) */ {
    /*@ ghost int swapped = a->link > b->link;
        double (*vl)[3] = pick_rows(swapped, va, vb);
        double (*vh)[3] = pick_rows(swapped, vb, va);
        int ka = a->kind == NC_CONVEX;
        int kb = b->kind == NC_CONVEX;
        uint32_t na = a->mesh.vertex_count;
        uint32_t nb = b->mesh.vertex_count;
        int kl = swapped ? kb : ka;
        int kh = swapped ? ka : kb;
        uint32_t nl = swapped ? nb : na;
        uint32_t nh = swapped ? na : nb; */
    pair_walk walk = {.pair = {a, b, 0.0, 0.0, 0.0}, .direction = {0.0, 0.0, 1.0}};
    /*@ assert pick_start: walk.pair.low == a && walk.pair.high == b; */
    /*@ assert pair_shape_start: placed_shape_parts{Pre}((nc_shape*)a) &&
          placed_shape_parts{Pre}((nc_shape*)b); */
    /*@ assert pair_shape_cells_start: shape_cells{Pre}((nc_shape*)a,va) &&
          shape_cells{Pre}((nc_shape*)b,vb); */
    /*@ assert pair_shape_apart: shape_apart((nc_shape*)a,va,&walk,w,out) &&
          shape_apart((nc_shape*)b,vb,&walk,w,out); */
    /* s0, c0 and rel0: the result fields at entry, for walk_out_state. */
    /*@ ghost double r = 0.0;
        uint32_t s0 = out->samples;
        uint32_t c0 = out->contacts;
        double rel0 = out->release; */
    if (a->link > b->link) {
        walk.pair.low = b;
        walk.pair.high = a;
    }
    /*@ assert pair_order: walk.pair.low == motion_low((nc_shape*)a,(nc_shape*)b) &&
          walk.pair.high == motion_high((nc_shape*)a,(nc_shape*)b) &&
          walk.pair.low->link <= walk.pair.high->link; */
    if (!moves(&walk.pair, start, goal)) {
        /*@ assert pair_still: motion_still((nc_shape*)walk.pair.low,(nc_shape*)walk.pair.high,
              (double*)start,(double*)goal); */
        return NC_MOTION_CLEAR;
    }
    walk.low.shape = walk.pair.low;
    walk.high.shape = walk.pair.high;
    /*@ assert pick_shapes: (walk.pair.low == a && walk.pair.high == b &&
          walk.low.shape == a && walk.high.shape == b) ||
        (walk.pair.low == b && walk.pair.high == a && walk.low.shape == b && walk.high.shape == a); */
    /*@ assert pair_ready: motion_model_ready{Pre}((nc_model*)m); */
    /*@ assert pair_cells: motion_model_cells{Pre}((nc_model*)m); */
    /*@ assert pair_fk_apart: motion_model_fk_apart((nc_model*)m,w); */
    /*@ assert pair_shape_fk_apart: motion_shape_fk_apart{Pre}((nc_shape*)a,w) &&
          motion_shape_fk_apart{Pre}((nc_shape*)b,w); */
    /*@ assert pair_model_walk_apart: motion_model_walk_apart((nc_model*)m,&walk); */
    /*@ assert pair_links_walk_apart: motion_links_walk_apart(w,&walk); */
    /*@ assert pair_walk_fk_apart: walk_fk_apart(w,&walk); */
    /*@ assert pair_shape_walk_apart: motion_shape_fields_walk_apart((nc_shape*)a,&walk) &&
          motion_shape_fields_walk_apart((nc_shape*)b,&walk) &&
          motion_shape_vertices_walk_apart{Pre}((nc_shape*)a,&walk) &&
          motion_shape_vertices_walk_apart{Pre}((nc_shape*)b,&walk); */
    /*@ assert pair_shape_out_apart: motion_shape_out_apart{Pre}((nc_shape*)a,out) &&
          motion_shape_out_apart{Pre}((nc_shape*)b,out); */
    /*@ assert step_out_start: walk_out_state(out,s0,c0,rel0,r); */
    /*@ assert pair_kept: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
          (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
    /*@ ghost nc_shape *gl = (nc_shape *)walk.low.shape; */
    /*@ ghost nc_shape *gh = (nc_shape *)walk.high.shape; */
    /*@ assert pair_track: walk_track{Pre}((nc_model*)m,(double*)start,(double*)goal,gl,gh,&walk,out); */
    /*@ assert pair_snap: shape_snaps{Pre}(gl,kl,nl,vl,gh,kh,nh,vh); */
    /*@ loop invariant walk_shapes: walk.low.shape == motion_low{Pre}((nc_shape*)a,(nc_shape*)b) &&
          walk.high.shape == motion_high{Pre}((nc_shape*)a,(nc_shape*)b) &&
          walk.pair.low == walk.low.shape && walk.pair.high == walk.high.shape &&
          walk.low.shape->link < walk.high.shape->link;
        loop invariant walk_shape_init: \initialized(&walk.low.shape) && \initialized(&walk.high.shape) &&
          \initialized(&walk.pair.low) && \initialized(&walk.pair.high);
        loop invariant walk_first: first == 0 || first == 1;
        loop invariant walk_start: first == 1 ==> walk.s == 0 && walk.contact == 0 &&
          out->contacts == \at(out->contacts,Pre);
        loop invariant walk_state: walk_phase(&walk);
        loop invariant walk_vectors: motion_direction(&walk.direction[0],64) &&
          motion_direction(&walk.fixed[0],12.2);
        loop invariant walk_travel: first == 0 ==> walk_pair(&walk) &&
          \exists real seed, n, reach;
            travel_norm(\at(motion_high((nc_shape*)a,(nc_shape*)b)->local.p[0],Pre),\at(motion_high((nc_shape*)a,(nc_shape*)b)->local.p[1],Pre),
              \at(motion_high((nc_shape*)a,(nc_shape*)b)->local.p[2],Pre),n) && walk.pair.radius+n <= seed &&
            travel_trace{Pre}((nc_model*)m,(double*)start,(double*)goal,
              \at(motion_high((nc_shape*)a,(nc_shape*)b)->link,Pre)+1,seed,\at(motion_low((nc_shape*)a,(nc_shape*)b)->link,Pre)+1,reach,
              walk.pair.rate,walk.pair.drift);
        loop invariant walk_kept: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,
          (double*)goal,(nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape);
        loop invariant walk_out_init: \initialized(&out->fraction) && \initialized(&out->samples) &&
          \initialized(&out->contacts) && \initialized(&out->release);
        loop invariant walk_counts: \at(out->samples,Pre) <= out->samples <= NC_MOTION_MAX_SAMPLES &&
          \at(out->contacts,Pre) <= out->contacts <= \at(out->contacts,Pre) + 1;
        loop invariant walk_out: \is_finite(out->fraction) && 0 <= out->fraction <= 1 &&
          \is_finite(out->release) && \at(out->release,Pre) <= out->release <= 1;
        loop invariant walk_release: r <= out->release;
        loop invariant walk_certified: walk_cover{Pre}((nc_model*)m,(double*)start,(double*)goal,
          (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape,walk.contact,r,walk.s);
        loop assigns walk, first, r, *w, out->fraction, out->samples, out->contacts,
          out->release;
        loop variant NC_MOTION_MAX_SAMPLES - out->samples;
    */
    for (int first = 1; walk.s < 1.0; first = 0) {
        double d[3], sum = 0.0, radius = 0.0;
        const double *base;
        /*@ assert iter_d_apart: \separated(d+(0..2),w) && \separated(d+(0..2),&walk) &&
              \separated(d+(0..2),&__fc_errno) && \separated(d+(0..2),(double*)\null+(0..8)); */
        /*@ assert iter_d_path: \separated(d+(0..2),start+(0..15)) &&
              \separated(d+(0..2),goal+(0..15)); */
        /*@ assert iter_slots_path: \separated(&sum,m) && \separated(&radius,m) &&
              \separated(&sum,start+(0..15)) && \separated(&sum,goal+(0..15)) &&
              \separated(&radius,start+(0..15)) && \separated(&radius,goal+(0..15)); */
        /*@ assert iter_cells: walk_cells(&walk,first); */
        /*@ assert sample_path_iter: motion_path_kept{Here,Pre}((double*)start,(double*)goal); */
        /*@ assert iter_inputs: motion_model_kept{Here,Pre}((nc_model*)m) &&
              motion_shape_kept{Here,Pre}((nc_shape*)walk.low.shape) &&
              motion_shape_kept{Here,Pre}((nc_shape*)walk.high.shape); */
        /*@ assert iter_apart: \separated(&walk,m) && \separated(&walk,&m->tip) &&
              (\forall integer i; 0 <= i < 16 ==> \separated(&walk,&m->joints[i])); */
        /*@ assert iter_out_apart: \separated(&out->fraction,&m->tip) &&
              \separated(&out->samples,&m->tip) && \separated(&out->contacts,&m->tip) &&
              \separated(&out->release,&m->tip) &&
              (\forall integer i; 0 <= i < 16 ==> \separated(&out->fraction,&m->joints[i]) &&
                \separated(&out->samples,&m->joints[i]) && \separated(&out->contacts,&m->joints[i]) &&
                \separated(&out->release,&m->joints[i])); */
        /*@ assert iter_count: m->count == \at(m->count,Pre); */
        /*@ assert sample_init_iter: motion_model_cells((nc_model*)m); */
        /*@ assert iter_layout: motion_shape_layout_kept{Here,Pre}((nc_shape*)a) &&
              motion_shape_layout_kept{Here,Pre}((nc_shape*)b); */
        /*@ assert iter_distinct: a != b; */
        /*@ assert iter_pick: (walk.pair.low == a && walk.pair.high == b &&
              walk.low.shape == a && walk.high.shape == b) ||
            (walk.pair.low == b && walk.pair.high == a && walk.low.shape == b && walk.high.shape == a); */
        /*@ assert iter_rows_valid: (a->kind == NC_CONVEX ==> \forall integer j; 0 <= j < a->mesh.vertex_count ==>
                \valid_read(va[j]+(0..2))) &&
              (b->kind == NC_CONVEX ==> \forall integer j; 0 <= j < b->mesh.vertex_count ==>
                \valid_read(vb[j]+(0..2))); */
        /*@ assert iter_rows_apart: (a->kind == NC_CONVEX ==> \forall integer j; 0 <= j < a->mesh.vertex_count ==>
                \separated(va[j]+(0..2),&d[0]+(0..2)) && \separated(va[j]+(0..2),&sum) &&
                \separated(va[j]+(0..2),&radius)) &&
              (b->kind == NC_CONVEX ==> \forall integer j; 0 <= j < b->mesh.vertex_count ==>
                \separated(vb[j]+(0..2),&d[0]+(0..2)) && \separated(vb[j]+(0..2),&sum) &&
                \separated(vb[j]+(0..2),&radius)); */
        /*@ assert call_tip_kept: fk_pose_numeric_equal{Here,Pre}(&m->tip); */
        /*@ assert call_limits_kept: \forall integer j; 0 <= j < 16 ==>
              motion_value_kept{Here,Pre}(&m->joints[j].lower) &&
              motion_value_kept{Here,Pre}(&m->joints[j].upper); */
        /*@ assert call_model_pre: \at(model_quality((nc_model*)m),Pre); */
        /*@ assert call_model_quality: 1 <= m->count <= 16 && model_quality((nc_model*)m); */
        /*@ assert call_model_ready: motion_model_ready((nc_model*)m); */
        /*@ assert call_model_cells: \valid_read(m) && \initialized(&m->count) &&
              \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1)) &&
              (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2))) &&
              motion_model_ready((nc_model*)m) && motion_model_cells((nc_model*)m); */
        /*@ assert call_path: walk_path((nc_model*)m,(double*)start,(double*)goal); */
        /*@ ghost unsigned jn = m->count; */
        /*@ ghost joints_from((nc_model*)m); */
        /*@ assert iter_joints: joints_ready((nc_model*)m,jn) && 1 <= jn <= 16; */
        /*@ assert iter_path: path_ready((double*)start,(double*)goal,jn); */
        /*@ assert call_operands: \valid(w) && \valid(out) &&
              \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno) &&
              \separated(start+(0..15),w) && \separated(goal+(0..15),w) &&
              \separated(out,w) && \separated(out,m) && \separated(out,start+(0..15)) &&
              \separated(out,goal+(0..15)) && \separated(out,&__fc_errno); */
        /*@ assert call_walk_apart: \valid(&walk) && \separated(&walk,out) &&
              \separated(&walk,start+(0..15)) && \separated(&walk,goal+(0..15)) &&
              \separated(&walk,&__fc_errno) && \separated(&walk,m) && \separated(&walk,&m->tip) &&
              (\forall integer i; 0 <= i < 16 ==> \separated(&walk,&m->joints[i])) &&
              motion_model_walk_apart((nc_model*)m,&walk) && motion_links_walk_apart(w,&walk) &&
              walk_fk_apart(w,&walk); */
        /*@ assert iter_shape_init: shape_fields_init((nc_shape*)a) &&
              shape_fields_init((nc_shape*)b); */
        /*@ ghost shape_init_of((nc_shape *)a); */
        /*@ ghost shape_init_of((nc_shape *)b); */
        /*@ assert call_shape_a: walk_shape((nc_shape*)a,(nc_model*)m,w,&walk) &&
              motion_shape_fk_apart((nc_shape*)a,w) &&
              motion_shape_fields_walk_apart((nc_shape*)a,&walk) &&
              motion_shape_vertices_walk_apart((nc_shape*)a,&walk) &&
              motion_shape_out_apart((nc_shape*)a,out); */
        /*@ assert call_shape_b: walk_shape((nc_shape*)b,(nc_model*)m,w,&walk) &&
              motion_shape_fk_apart((nc_shape*)b,w) &&
              motion_shape_fields_walk_apart((nc_shape*)b,&walk) &&
              motion_shape_vertices_walk_apart((nc_shape*)b,&walk) &&
              motion_shape_out_apart((nc_shape*)b,out); */
        /*@ assert call_shapes: walk.low.shape->link < walk.high.shape->link &&
              walk_shape((nc_shape*)walk.low.shape,(nc_model*)m,w,&walk) &&
              walk_shape((nc_shape*)walk.high.shape,(nc_model*)m,w,&walk) &&
              motion_shape_fk_apart((nc_shape*)walk.low.shape,w) &&
              motion_shape_fk_apart((nc_shape*)walk.high.shape,w) &&
              motion_shape_fields_walk_apart((nc_shape*)walk.low.shape,&walk) &&
              motion_shape_fields_walk_apart((nc_shape*)walk.high.shape,&walk) &&
              motion_shape_vertices_walk_apart((nc_shape*)walk.low.shape,&walk) &&
              motion_shape_vertices_walk_apart((nc_shape*)walk.high.shape,&walk) &&
              motion_shape_out_apart((nc_shape*)walk.low.shape,out) &&
              motion_shape_out_apart((nc_shape*)walk.high.shape,out); */
        /*@ assert call_result: \initialized(&out->samples) &&
              out->samples <= NC_MOTION_MAX_SAMPLES && \initialized(&out->contacts) &&
              \initialized(&out->release); */
        /*@ assert step_out_iter: walk_out_state(out,s0,c0,rel0,r); */
        /*@ assert step_c_iter: first == 1 ==> out->contacts < 4294967295u; */
        /*@ assert step_s_iter: walk_s_state(&walk); */
        /*@ assert kept_iter: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ ghost Iter: ; */
        if (!walk_place(m, start, goal, w, &walk, out) /*@ ghost (first, s0, c0, rel0, r, jn) */)
            return NC_MOTION_BLOCKED;
        /*@ assert step_out_place: walk_out_state(out,s0,c0,rel0,r); */
        /*@ assert step_c_place: first == 1 ==> out->contacts < 4294967295u; */
        /*@ assert step_s_place: walk_s_state(&walk); */
        /*@ assert kept_place: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ assert step_walk_place: walk_phase(&walk) && walk.s < 1 &&
              (first == 1 ==> walk.contact == 0) && (first == 0 ==> walk_pair(&walk)); */
        /*@ assert step_vec_place: motion_direction(&walk.direction[0],64) &&
              motion_direction(&walk.fixed[0],12.2); */
        /*@ assert joints_place: joints_ready((nc_model*)m,jn); */
        /*@ assert place_shape_a: shape_cells((nc_shape*)a,va); */
        /*@ assert place_shape_b: shape_cells((nc_shape*)b,vb); */
        /*@ assert pair_link: (swapped == 0 ==> walk.low.shape == a && walk.high.shape == b &&
              vl == va && vh == vb) &&
            (swapped != 0 ==> walk.low.shape == b && walk.high.shape == a && vl == vb && vh == va); */
        /*@ assert place_low_cells_0: swapped == 0 ==>
              shape_cells((nc_shape*)walk.low.shape,vl) && shape_cells((nc_shape*)walk.high.shape,vh); */
        /*@ assert place_low_cells_1: swapped != 0 ==>
              shape_cells((nc_shape*)walk.low.shape,vl) && shape_cells((nc_shape*)walk.high.shape,vh); */
        /*@ assert place_low_cells: shape_cells((nc_shape*)walk.low.shape,vl) &&
              shape_cells((nc_shape*)walk.high.shape,vh); */
        /*@ assert place_low_vertices: walk.low.shape->mesh.vertices == vl &&
              walk.high.shape->mesh.vertices == vh; */
        /*@ assert place_low_parts: placed_shape_parts((nc_shape*)walk.low.shape) &&
              placed_shape_parts((nc_shape*)walk.high.shape); */
        /*@ assert place_rows_apart: (walk.low.shape->kind == NC_CONVEX ==> \forall integer j;
                0 <= j < walk.low.shape->mesh.vertex_count ==>
                \separated(vl[j]+(0..2),&walk.direction[0]+(0..2)) &&
                \separated(vl[j]+(0..2),&d[0]+(0..2))) &&
              (walk.high.shape->kind == NC_CONVEX ==> \forall integer j;
                0 <= j < walk.high.shape->mesh.vertex_count ==>
                \separated(vh[j]+(0..2),&walk.direction[0]+(0..2)) &&
                \separated(vh[j]+(0..2),&d[0]+(0..2))); */
        /*@ assert side_low: \valid_read(&walk.low) && \initialized(&walk.low.shape) &&
              \separated(&walk.low.world,&__fc_errno) && world_cells(&walk.low) &&
              placed_shape_parts((nc_shape*)walk.low.shape) && pose_quality(&walk.low.world); */
        /*@ assert side_high: \valid_read(&walk.high) && \initialized(&walk.high.shape) &&
              \separated(&walk.high.world,&__fc_errno) && world_cells(&walk.high) &&
              placed_shape_parts((nc_shape*)walk.high.shape) && pose_quality(&walk.high.world); */
        /*@ ghost placed_side(&walk.low);
            placed_side(&walk.high); */
        /*@ assert walk_low_placed: motion_placed(&walk.low); */
        /*@ assert walk_high_placed: motion_placed(&walk.high); */
        /*@ assert walk_contact_state: \initialized(&walk.contact) &&
              (walk.contact == 0 || walk.contact == 1); */
        /*@ assert walk_output: motion_output(&walk.low,&walk.direction[0]) &&
              motion_output(&walk.high,&walk.direction[0]); */
        /*@ assert walk_d_apart: motion_apart(&walk.low,&d[0]) && motion_apart(&walk.high,&d[0]); */
        base = walk.low.shape->link < 0 ? NULL : w->links[walk.low.shape->link].r;
        /*@ assert call_link_in: walk.low.shape->link < 16; */
        /*@ ghost link_valid(w, walk.low.shape->link); */
        /*@ ghost base_apart_of(w, walk.low.shape->link, out); */
        /*@ assert call_base_apart: \separated(base+(0..8),out); */
        /*@ assert call_base_in: base == \null || (walk_base_cells((double*)base) &&
              \valid_read(base+(0..8)) && \separated(base+(0..8),&__fc_errno)); */
        /*@ ghost base_valid((double*)base); */
        /*@ assert call_direction_base: walk_base((double*)base) &&
              \separated(base+(0..8),&walk); */
        /*@ ghost base_open((double *)base); */
        /*@ assert step_base_open: base_rows((double*)base) && \separated(base+(0..8),&walk) &&
              \separated(base+(0..8),out); */
        /*@ assert call_gap_slots: motion_slot(&walk.low,&sum) && motion_slot(&walk.high,&sum) &&
              motion_slot(&walk.low,&radius) && motion_slot(&walk.high,&radius); */
        /*@ assert call_gap_ready: motion_ready(&walk.low) && motion_ready(&walk.high); */
        /*@ assert call_direction_d: \valid(d+(0..2)) && \separated(d+(0..2),&walk) &&
              \separated(d+(0..2),base+(0..8)) && \separated(d+(0..2),&__fc_errno); */
        /*@ assert call_direction_walk: \separated(start+(0..15),&walk) &&
              \separated(goal+(0..15),&walk); */
        /*@ assert call_direction_path: \separated(start+(0..15),d+(0..2)) &&
              \separated(goal+(0..15),d+(0..2)); */
        walk_direction(&walk, base, first, d)
            /*@ ghost ((nc_model*)m, jn, (double *)start, (double *)goal) */;
        /*@ ghost direction_flat(d); */
        /*@ assert kept_direction: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ assert joints_direction: joints_ready((nc_model*)m,jn); */
        /*@ assert step_walk_direction: walk_phase(&walk) && walk.s < 1 &&
              (first == 1 ==> walk.contact == 0) && (first == 0 ==> walk_pair(&walk)); */
        /*@ assert step_vec_direction: motion_direction(&walk.direction[0],64) &&
              motion_direction(&walk.fixed[0],12.2) && motion_direction(&d[0],64); */
        /*@ ghost direction_near_of(d, walk.contact, first); */
        /*@ assert step_near_direction: first == 1 ==> \abs((real)d[0]) <= 2 &&
              \abs((real)d[1]) <= 2 && \abs((real)d[2]) <= 2; */
        /*@ assert gap_d: \valid_read(d+(0..2)) && \initialized(d+(0..2)) &&
              \separated(d+(0..2),&__fc_errno) &&
              \is_finite(d[0]) && \is_finite(d[1]) && \is_finite(d[2]); */
        /*@ assert gap_ready: motion_ready(&walk.low) && motion_ready(&walk.high); */
        /*@ assert gap_slots: motion_slot(&walk.low,&sum) && motion_slot(&walk.high,&sum) &&
              motion_slot(&walk.low,&radius) && motion_slot(&walk.high,&radius); */
        if (!pair_gap(&walk.low, &walk.high, d, &sum, &radius)
            /*@ ghost ((nc_model*)m, jn, 1, (double *)base, (double *)start, (double *)goal, 1) */)
            return NC_MOTION_BLOCKED;
        /*@ assert step_out_gap: walk_out_state(out,s0,c0,rel0,r); */
        /*@ assert kept_gap: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ assert step_c_gap: first == 1 ==> out->contacts < 4294967295u; */
        /*@ assert step_base_gap: base_rows((double*)base) && \separated(base+(0..8),&walk) &&
              \separated(base+(0..8),out); */
        /*@ assert step_s_gap: walk_s_state(&walk); */
        /*@ assert joints_gap: joints_ready((nc_model*)m,jn); */
        /*@ assert step_walk_gap: walk_phase(&walk) && walk.s < 1 &&
              (first == 1 ==> walk.contact == 0) && (first == 0 ==> walk_pair(&walk)); */
        /*@ assert step_vec_gap: motion_direction(&walk.direction[0],64) &&
              motion_direction(&walk.fixed[0],12.2) && motion_direction(&d[0],64); */
        /*@ assert step_near_gap: first == 1 ==> \abs((real)d[0]) <= 2 &&
              \abs((real)d[1]) <= 2 && \abs((real)d[2]) <= 2; */
        /*@ ghost vec_open_64(&walk.direction[0]); */
        /*@ ghost vec_open_12(&walk.fixed[0]); */
        /*@ ghost vec_open_64(d); */
        /*@ assert step_cells_gap: vec_cells(&walk.direction[0],64) &&
              vec_cells(&walk.fixed[0],12.2) && vec_cells(&d[0],64); */
        if (first) {
            /*@ ghost direction_near_fold(d); */
            /*@ ghost vec_open_2(d); */
            /*@ assert travel_slots_low: motion_slot(&walk.low,&walk.pair.radius) &&
                  motion_slot(&walk.low,&walk.pair.rate) && motion_slot(&walk.low,&walk.pair.drift); */
            /*@ assert travel_slots_high: motion_slot(&walk.high,&walk.pair.radius) &&
                  motion_slot(&walk.high,&walk.pair.rate) &&
                  motion_slot(&walk.high,&walk.pair.drift); */
            /*@ ghost Stored: ; */
            /*@ ghost joints_value_apart_of((nc_model *)m, jn, &walk.pair.radius); */
            /*@ ghost path_cells_apart_of((double *)start, (double *)goal, &out->fraction); */
            /*@ ghost path_cells_apart_of((double *)start, (double *)goal, &out->release); */
            /*@ assert call_travel_joints: joints_ready((nc_model*)m,jn); */
            /*@ assert call_travel_1: \valid(&walk.pair) && \valid_read(walk.pair.low) &&
                  \valid_read(walk.pair.high); */
            /*@ assert call_travel_2: \initialized(&walk.pair.low) &&
                  \initialized(&walk.pair.high); */
            /*@ assert call_travel_3: \initialized(&walk.pair.low->link) &&
                  \initialized(&walk.pair.high->link); */
            /*@ assert call_travel_4: \initialized(walk.pair.high->local.p+(0..2)); */
            /*@ assert call_travel_8: translation_bounded(&walk.pair.high->local,1e6); */
            /*@ assert call_travel_6:
                  -1 <= walk.pair.low->link < walk.pair.high->link < m->count; */
            /*@ assert call_travel_count: m->count == jn; */
            /*@ assert call_travel_5: \valid_read(m) && \initialized(&m->count) && m->count <= 16; */
            /*@ assert call_travel_9: travel_joints((nc_model*)m,walk.pair.low->link,
                  walk.pair.high->link); */
            /*@ assert call_travel_path: path_ready((double*)start,(double*)goal,jn); */
            /*@ assert call_travel_11: \forall integer j;
                  walk.pair.low->link < j <= walk.pair.high->link ==>
                  \initialized(start+j) && \initialized(goal+j) && \is_finite(start[j]) &&
                  \is_finite(goal[j]) && -1e6 <= start[j] <= 1e6 && -1e6 <= goal[j] <= 1e6; */
            /*@ assert call_travel_10: \valid_read(start+(0..15)) && \valid_read(goal+(0..15)); */
            /*@ assert call_travel_12: \separated(&walk.pair,m) &&
                  \separated(&walk.pair,walk.pair.low) && \separated(&walk.pair,walk.pair.high) &&
                  \separated(&walk.pair,start+(0..15)) && \separated(&walk.pair,goal+(0..15)); */
            walk_travel(m, start, goal, &walk, radius) /*@ ghost ((double *)base) */;
            /*@ assert travel_shapes: motion_placed(&walk.low) && motion_placed(&walk.high) &&
                  motion_ready(&walk.low) && motion_ready(&walk.high); */
            /*@ assert travel_output: motion_output(&walk.low,&d[0]) &&
                  motion_output(&walk.high,&d[0]) && motion_slot(&walk.low,&sum) &&
                  motion_slot(&walk.high,&sum); */
            /*@ assert step_walk_travel: walk_phase(&walk) && walk.s < 1 && walk.contact == 0 &&
                  walk_pair(&walk); */
            /*@ assert kept_travel: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
                  (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
            /*@ assert step_c_travel: out->contacts < 4294967295u; */
            /*@ assert step_base_travel: base_rows((double*)base) && \separated(base+(0..8),&walk) &&
                  \separated(base+(0..8),out); */
            /*@ assert step_vec_travel: vec_cells(&walk.direction[0],64) &&
                  vec_cells(&walk.fixed[0],12.2) && vec_cells(&d[0],2); */
            if (!(sum < -NC_MOTION_CLEARANCE)) {
                /*@ ghost vec_fold_4(d); */
                least_overlap(&walk.low, &walk.high, d, &sum)
                    /*@ ghost ((double *)base, (nc_model*)m, (double *)start, (double *)goal) */;
                /*@ assert kept_overlap: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
                      (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
                /*@ assert step_d_overlap: motion_direction(&d[0],4); */
                /*@ ghost vec_open_4(d); */
                /*@ assert again_shapes: motion_placed(&walk.low) && motion_placed(&walk.high) &&
                      motion_ready(&walk.low) && motion_ready(&walk.high); */
                /*@ assert again_d: \is_finite(d[0]) && \is_finite(d[1]) && \is_finite(d[2]); */
                /*@ assert step_walk_overlap: walk_phase(&walk) && walk.s < 1 && walk.contact == 0 &&
                      walk_pair(&walk); */
                /*@ assert step_c_overlap: out->contacts < 4294967295u; */
                /*@ assert step_base_overlap: base_rows((double*)base) && \separated(base+(0..8),&walk) &&
                      \separated(base+(0..8),out); */
                /*@ assert step_vec_overlap: vec_cells(&walk.direction[0],64) &&
                      vec_cells(&walk.fixed[0],12.2) && vec_cells(&d[0],4); */
                /* Measured again along the d it chose, so that the values used are the ones
                 * that pair_gap certifies. The inputs are those of the call that gave
                 * least_overlap its value, so the result is the same. The radius depends
                 * only on the shape, so it equals the first measurement. */
                if (!pair_gap(&walk.low, &walk.high, d, &sum, &radius)
                    /*@ ghost ((nc_model*)m, jn, 0, (double *)base, (double *)start, (double *)goal, 1) */
                    || !walk_contact(&walk, base, d, sum, out)
                    /*@ ghost ((nc_model*)m, (double *)start, (double *)goal) */)
                    return NC_MOTION_BLOCKED;
                /*@ assert kept_contact: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
                /*@ ghost direction_widen(&walk.direction[0]); */
                /*@ ghost vec_open_64(&walk.direction[0]); */
                /*@ ghost vec_open_12(&walk.fixed[0]); */
                /*@ assert step_walk_contact: walk_phase(&walk) && walk.s < 1 && walk_pair(&walk); */
                /*@ assert step_vec_contact: vec_cells(&walk.direction[0],64) &&
                      vec_cells(&walk.fixed[0],12.2) && vec_cells(&d[0],64); */
            }
        }
        /*@ assert step_out_first: walk_out_state(out,s0,c0,rel0,r); */
        /*@ assert kept_first: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ assert first_shapes: walk.low.shape == gl && walk.high.shape == gh; */
        /*@ assert first_track: walk_track((nc_model*)m,(double*)start,(double*)goal,gl,gh,&walk,out); */
        /*@ assert first_snap: shape_snaps(gl,kl,nl,vl,gh,kh,nh,vh); */
        /*@ ghost First: ; */
        /*@ assert step_s_first: walk_s_state(&walk); */
        /*@ assert step_walk_first: walk_phase(&walk) && walk.s < 1 && walk_pair(&walk); */
        /*@ assert step_vec_first: vec_cells(&walk.direction[0],64) &&
              vec_cells(&walk.fixed[0],12.2) && vec_cells(&d[0],64); */
        /*@ assert walk_gap: \exists real ul, ral, uh;
              projection_value_certificate((nc_shape*)walk.low.shape,walk.low.world,
                (real)d[0],(real)d[1],(real)d[2],walk.low.allowance[0],walk.low.allowance[1],
                ul,ral) &&
              projection_value_certificate((nc_shape*)walk.high.shape,walk.high.world,
                -(real)d[0],-(real)d[1],-(real)d[2],walk.high.allowance[0],
                walk.high.allowance[1],uh,radius) &&
              ul+uh <= sum; */
        /*@ assert flip_s: walk_s_state(&walk); */
        if (walk.contact && sum < -NC_MOTION_CLEARANCE) {
            walk_release(&walk, d, out)
                /*@ ghost (s0, c0, rel0, r, (nc_model *)m, (double *)start, (double *)goal, gl, gh,
                           kl, nl, vl, kh, nh, vh) */
                ;
            /*@ ghost r = walk.s; */
            /*@ assert flip_done: walk_out_state(out,s0,c0,rel0,r); */
        }
        /*@ assert step_out_flip: walk_out_state(out,s0,c0,rel0,r); */
        /*@ assert flip_shapes: walk.low.shape == gl && walk.high.shape == gh; */
        /*@ assert flip_hop: motion_inputs_kept{Here,First}((nc_model*)m,(double*)start,(double*)goal,gl,gh); */
        /*@ assert kept_flip: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ assert flip_snap: shape_snaps(gl,kl,nl,vl,gh,kh,nh,vh); */
        /*@ assert flip_track: walk_track((nc_model*)m,(double*)start,(double*)goal,gl,gh,&walk,out); */
        /*@ assert step_walk_flip: walk_phase(&walk) && walk.s < 1 && walk_pair(&walk); */
        /*@ assert step_vec_flip: vec_cells(&walk.direction[0],64) &&
              vec_cells(&walk.fixed[0],12.2) && vec_cells(&d[0],64); */
        /*@ ghost vec_fold_64(d); */
        /*@ ghost Measured: ; */
        if (!walk_advance(
                &walk, d, sum,
                radius) /*@ ghost (out, s0, c0, rel0, r, (nc_model*)m, (double *)start, (double *)goal, gl, gh, kl, nl, vl, kh, nh, vh) */)
            return NC_MOTION_BLOCKED;
        /*@ assert step_out_advance: walk_out_state(out,s0,c0,rel0,r); */
        /*@ assert kept_advance: motion_inputs_kept{Here,Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape); */
        /*@ assert step_vec_advance: vec_cells(&walk.direction[0],64) &&
              vec_cells(&walk.fixed[0],12.2); */
        /*@ ghost vec_fold_64(&walk.direction[0]); */
        /*@ ghost vec_fold_12(&walk.fixed[0]); */
        /*@ assert walk_interval: motion_interval{Pre}((nc_model*)m,(double*)start,(double*)goal,
              (nc_shape*)walk.low.shape,(nc_shape*)walk.high.shape,
              walk.contact ? 0.0066 : 0.0,\at(walk.s,Measured),walk.s); */
    }
    /* A pair still in its contact phase is only known to be apart at the goal. */
    if (walk.contact) {
        out->release = 1.0;
        /*@ ghost r = 1.0; */
    }
    /*@ assert pair_end: walk.s == 1 && r <= out->release &&
          walk_cover{Pre}((nc_model*)m,(double*)start,(double*)goal,(nc_shape*)walk.low.shape,
            (nc_shape*)walk.high.shape,0,r,1); */
    return NC_MOTION_CLEAR;
}

nc_motion_status nc_motion_check(const nc_model *m, const nc_scene *scene,
                                 const double start[NC_IK_MAX_DOF],
                                 const double goal[NC_IK_MAX_DOF], nc_ik_workspace *k,
                                 nc_collision_workspace *g, nc_motion_result *out) {
    if (!out)
        return NC_MOTION_INVALID;
    *out =
        (nc_motion_result){.fraction = 1.0, .pair = UINT32_MAX, .collision = NC_COLLISION_INVALID};
    if (!nc_model_valid(m) || !nc_configuration_valid(m, start))
        return NC_MOTION_INVALID;
    /* A clear goal also shows that every shape in a pair is valid and supported. */
    out->collision = nc_scene_check(m, scene, goal, k, g, &out->pair);
    if (out->collision != NC_COLLISION_CLEAR)
        return out->collision == NC_COLLISION_INVALID ? NC_MOTION_INVALID : NC_MOTION_BLOCKED;
    for (uint32_t i = 0; i < scene->pair_count; i++) {
        const nc_collision_pair pair = scene->pairs[i];
        if (check_pair(m, &scene->shapes[pair.a], &scene->shapes[pair.b], start, goal, k, out)
            /*@ ghost ((double (*)[3])scene->shapes[pair.a].mesh.vertices,
                       (double (*)[3])scene->shapes[pair.b].mesh.vertices) */
            != NC_MOTION_CLEAR) {
            out->pair = i;
            out->collision = NC_COLLISION_INDETERMINATE;
            return NC_MOTION_BLOCKED;
        }
    }
    out->fraction = 1.0;
    return NC_MOTION_CLEAR;
}
