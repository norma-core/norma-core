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

/*@ requires count <= 16;
    requires \valid_read(start+(0..count-1)) && \initialized(start+(0..count-1));
    requires \valid_read(goal+(0..count-1)) && \initialized(goal+(0..count-1));
    requires \forall integer i; 0 <= i < count ==> \is_finite(start[i]) && \is_finite(goal[i]) &&
      -1e6 <= start[i] <= 1e6 && -1e6 <= goal[i] <= 1e6;
    requires \is_finite(s) && 0 <= s <= 1;
    requires \valid(q+(0..15));
    requires \separated(q+(0..15),start+(0..count-1)) &&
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

/*@ requires \valid(pair) && \valid_read(pair->low) && \valid_read(pair->high);
    requires \initialized(&pair->low) && \initialized(&pair->high) && \initialized(&pair->radius);
    requires \initialized(&pair->low->link) && \initialized(&pair->high->link);
    requires \initialized(pair->high->local.p+(0..2));
    requires \valid_read(m) && \initialized(&m->count) && m->count <= 16;
    requires -1 <= pair->low->link < pair->high->link < m->count;
    requires \is_finite(pair->radius) && 0 <= pair->radius <= 5e6;
    requires translation_bounded(&pair->high->local,1e6);
    requires \forall integer j; pair->low->link < j <= pair->high->link ==>
      \initialized(&m->joints[j].kind) && \initialized(m->joints[j].origin.p+(0..2)) &&
      translation_bounded(&m->joints[j].origin,1e6);
    requires \valid_read(start+(0..15)) && \valid_read(goal+(0..15));
    requires \forall integer j; pair->low->link < j <= pair->high->link ==>
      \initialized(start+j) && \initialized(goal+j) && \is_finite(start[j]) &&
      \is_finite(goal[j]) && -1e6 <= start[j] <= 1e6 && -1e6 <= goal[j] <= 1e6;
    requires \separated(pair,m) && \separated(pair,pair->low) && \separated(pair,pair->high) &&
      \separated(pair,start+(0..15)) && \separated(pair,goal+(0..15));
    requires \separated(m->joints+(0..15), &__fc_errno) &&
      \separated(&pair->high->local, &__fc_errno);
    terminates \true; exits \false;
    assigns pair->rate, pair->drift;
    ensures travel_bounds: \is_finite(pair->rate) && 0 <= pair->rate <= 4e15 &&
      \is_finite(pair->drift) && 0 <= pair->drift <= 2;
    ensures travel_traced: \exists real seed, n, reach;
      travel_norm(pair->high->local.p[0],pair->high->local.p[1],pair->high->local.p[2],n) &&
      pair->radius+n <= seed &&
      travel_trace{Pre}((nc_model*)m,(double*)start,(double*)goal,pair->high->link+1,seed,
        pair->low->link+1,reach,pair->rate,pair->drift);
*/
static void bound_travel(const nc_model *m, const double *start, const double *goal,
                         pair_motion *pair) {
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
/*@ requires motion_placed((placed_shape*)a);
    requires motion_placed((placed_shape*)b);
    requires \valid(direction+(0..2)) && motion_direction(direction,64) &&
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
    predicate motion_slot{L}(placed_shape *s, double *p) =
      \separated(p,s) && \separated(p,s->shape) && \separated(p,&__fc_errno) &&
      (s->shape->kind == NC_CONVEX ==> \forall integer j; 0 <= j < s->shape->mesh.vertex_count ==>
        \separated(p,s->shape->mesh.vertices[j]+(0..2)));
*/

/*@ requires motion_placed((placed_shape*)low);
    requires motion_placed((placed_shape*)high);
    requires motion_ready((placed_shape*)low);
    requires motion_ready((placed_shape*)high);
    requires \valid_read(d+(0..2)) && \initialized(d+(0..2)) && \separated(d+(0..2),&__fc_errno);
    requires \is_finite(d[0]) && \is_finite(d[1]) && \is_finite(d[2]);
    requires \valid(sum) && \valid(radius) && \separated(sum,radius);
    requires \separated(sum,d+(0..2)) && \separated(radius,d+(0..2));
    requires motion_slot((placed_shape*)low,sum) && motion_slot((placed_shape*)high,sum);
    requires motion_slot((placed_shape*)low,radius) && motion_slot((placed_shape*)high,radius);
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
*/
static int pair_gap(const placed_shape *low, const placed_shape *high, const double d[3],
                    double *sum, double *radius) {
    int measured = 0;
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
    return pair_gap(low, high, s->t, &s->value, &s->radius);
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
/*@ requires motion_placed((placed_shape*)low);
    requires motion_placed((placed_shape*)high);
    requires motion_ready((placed_shape*)low);
    requires motion_ready((placed_shape*)high);
    requires \valid(d+(0..2)) && motion_direction(d,4);
    requires motion_output((placed_shape*)low,d) && motion_output((placed_shape*)high,d);
    requires \valid(sum) && \initialized(sum) && \is_finite(*sum) && -1.4e10 <= *sum;
    requires \separated(sum,d+(0..2));
    terminates \true; exits \false;
    assigns d[0..2], *sum;
    ensures overlap_range: motion_direction(d,4) && \initialized(sum) && \is_finite(*sum) &&
      -1.4e10 <= *sum <= \old(*sum);
*/
static void least_overlap(const placed_shape *low, const placed_shape *high, double d[3],
                          double *sum) {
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
    *sum = best;
}

/*@ requires \valid_read(pair) && \initialized(&pair->rate) && \initialized(&pair->drift);
    requires \is_finite(pair->rate) && 0 <= pair->rate <= 4e15;
    requires \is_finite(pair->drift) && 0 <= pair->drift <= 2;
    requires \is_finite(sum) && -1e11 <= sum <= 1e11;
    requires \is_finite(norm) && 0 <= norm <= 1e4;
    requires \is_finite(s) && 0 <= s <= 1;
    requires \is_finite(step) && -1e300 <= step <= 1e300;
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
        loop invariant \is_finite(step) && -1e300 <= step <= 1e300;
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

/*@ predicate motion_anchor_bound{L}(double *start, double *goal, motion_sample v, real anchor,
                                     integer j) =
      \abs(path_point(start[j],goal[j],anchor)-v.q[j]) <= path_slack(start[j],goal[j]);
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
      (\forall integer j, i; 0 <= j < \at(s->mesh.vertex_count,A) && 0 <= i < 3 ==>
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
    lemma motion_cover_use{L}: \forall nc_model *m, double *start, *goal, nc_shape *low,
        *high, real depth, left, right, t;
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
    lemma motion_cover_kept{A,B}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, real depth, left, right;
      motion_inputs_kept{A,B}(m,start,goal,low,high) &&
      -1 <= \at(low->link,A) <= \at(high->link,A) < 16 &&
      motion_cover{A}(m,start,goal,low,high,depth,left,right) ==>
      motion_cover{B}(m,start,goal,low,high,depth,left,right);
    }
*/

/* CLEAR and BLOCKED only. The goal check has validated the model and both shapes. */
static nc_motion_status check_pair(const nc_model *m, const nc_shape *a, const nc_shape *b,
                                   const double *start, const double *goal, nc_ik_workspace *w,
                                   nc_motion_result *out) {
    pair_motion pair = {a, b, 0.0, 0.0, 0.0};
    placed_shape low, high;
    /* `fixed` is the separating direction in the frame of the lower link during contact. */
    double direction[3] = {0.0, 0.0, 1.0}, fixed[3] = {0.0, 0.0, 0.0};
    double s = 0.0, least = 0.0;
    int contact = 0;
    if (a->link > b->link) {
        pair.low = b;
        pair.high = a;
    }
    if (!moves(&pair, start, goal))
        return NC_MOTION_CLEAR;
    low.shape = pair.low;
    high.shape = pair.high;
    for (int first = 1; s < 1.0; first = 0) {
        double q[NC_IK_MAX_DOF], d[3], sum, radius, norm, step, end;
        const double *base;
        out->fraction = s;
        if (out->samples == NC_MOTION_MAX_SAMPLES)
            return NC_MOTION_BLOCKED;
        out->samples++;
        sample_path(m->count, start, goal, s, q);
        if (!nc_fk(m, q, w) || !nc_place_shape(m, low.shape, q, w, &low.world, low.allowance) ||
            !nc_place_shape(m, high.shape, q, w, &high.world, high.allowance))
            return NC_MOTION_BLOCKED;
        /* nc_pair_projection needs pose quality, which placement does not prove: checked as
         * nc_scene_check does. A world-fixed shape has no link pose to check. */
        if (!nc_pose_valid(&low.world) || !nc_pose_valid(&high.world) ||
            (low.shape->link >= 0 && !nc_pose_valid(&w->links[low.shape->link])))
            return NC_MOTION_BLOCKED;
        base = low.shape->link < 0 ? NULL : w->links[low.shape->link].r;
        if (first) {
            /* Start on the side with the larger gap. The search is slow to leave the wrong side
             * of a large shape such as a table. */
            const double up[3] = {0.0, 0.0, 1.0}, down[3] = {0.0, 0.0, -1.0};
            double point[3];
            direction[2] =
                projected_gap(&low, &high, up, point) > projected_gap(&low, &high, down, point)
                    ? 1.0
                    : -1.0;
        }
        if (!contact)
            find_direction(&low, &high, direction);
        for (int i = 0; i < 3; i++)
            d[i] = !contact ? -direction[i] : base ? nc_dot(base + 3 * i, fixed) : fixed[i];
        if (!pair_gap(&low, &high, d, &sum, &radius))
            return NC_MOTION_BLOCKED;
        if (first) {
            pair.radius = radius;
            bound_travel(m, start, goal, &pair);
            if (!(sum < -NC_MOTION_CLEARANCE)) {
                least_overlap(&low, &high, d, &sum);
                /* Measured again along the d it chose, so that the values used are the ones
                 * that pair_gap certifies. The inputs are those of the call that gave
                 * least_overlap its value, so the result is the same. The radius depends only
                 * on the shape, so it equals the first measurement. */
                if (!pair_gap(&low, &high, d, &sum, &radius))
                    return NC_MOTION_BLOCKED;
                if (!(sum <= NC_MOTION_START_OVERLAP))
                    return NC_MOTION_BLOCKED;
                contact = !(sum < -NC_MOTION_CLEARANCE);
                out->contacts += contact ? 1u : 0u;
                least = sum;
                for (int i = 0; i < 3; i++) {
                    direction[i] = -d[i];
                    fixed[i] =
                        base ? base[i] * d[0] + base[3 + i] * d[1] + base[6 + i] * d[2] : d[i];
                }
            }
        }
        if (contact && sum < -NC_MOTION_CLEARANCE) {
            contact = 0;
            out->release = fmax(out->release, s);
            for (int i = 0; i < 3; i++)
                direction[i] = -d[i];
        }
        norm = nc_upper_norm(d);
        if (!(radius <= pair.radius))
            return NC_MOTION_BLOCKED;
        if (contact) {
            if (!(sum <= least + CONTACT_GROWTH) || !(nc_dot(d, d) >= 0.9995))
                return NC_MOTION_BLOCKED;
            least = fmin(least, sum);
            step = CONTACT_STEP / pair.rate;
        } else {
            if (!(sum < -NC_MOTION_CLEARANCE))
                return NC_MOTION_BLOCKED;
            /* certified_end halves at most 4 times, so a step of 16 or more ends every attempt
             * at 1. Past twice this bound the quotient below is at least 62, so 32 gives the
             * same ends; below it the quotient is finite. */
            const double far = (pair.rate * 64.0 + pair.drift * 2.0) * norm;
            step = -sum > far ? 32.0 : (-sum / norm - pair.drift) / pair.rate * (1.0 - 1e-9);
        }
        end = certified_end(&pair, sum, norm, s, step, contact ? CONTACT_LIMIT : 0.0);
        if (!(end > s))
            return NC_MOTION_BLOCKED;
        s = end;
    }
    /* A pair still in its contact phase is only known to be apart at the goal. */
    if (contact)
        out->release = 1.0;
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
        if (check_pair(m, &scene->shapes[pair.a], &scene->shapes[pair.b], start, goal, k, out) !=
            NC_MOTION_CLEAR) {
            out->pair = i;
            out->collision = NC_COLLISION_INDETERMINATE;
            return NC_MOTION_BLOCKED;
        }
    }
    out->fraction = 1.0;
    return NC_MOTION_CLEAR;
}
