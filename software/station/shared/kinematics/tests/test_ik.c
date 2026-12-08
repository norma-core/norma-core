#include "../src/nc_internal.h"
#include "nc_batch.h"
#include "nc_ik.h"
#include <assert.h>
#include <fenv.h>
#include <float.h>
#include <math.h>
#include <stdio.h>

static nc_model model(uint32_t count, nc_joint_kind kind) {
    nc_model m = {0};
    uint32_t i;
    m.count = count;
    nc_pose_identity(&m.tip);
    for (i = 0; i < count && i < NC_IK_MAX_DOF; i++) {
        nc_pose_identity(&m.joints[i].origin);
        m.joints[i].kind = kind;
        m.joints[i].axis[kind == NC_REVOLUTE ? 2 : 0] = 1;
        m.joints[i].lower = -3.141592653589793;
        m.joints[i].upper = 3.141592653589793;
    }
    return m;
}

static nc_shape shape(nc_shape_kind kind) {
    nc_shape s = {0};
    s.kind = kind;
    s.link = -1;
    nc_pose_identity(&s.local);
    s.radius = 0.1;
    s.half_extents[0] = 0.1;
    s.half_extents[1] = 0.1;
    s.half_extents[2] = 0.1;
    return s;
}

static void kinematics(void) {
    nc_model m = model(2, NC_REVOLUTE);
    nc_ik_workspace w;
    nc_ik_options o;
    nc_ik_result result;
    nc_pose target;
    double q[NC_IK_MAX_DOF] = {0}, seed[NC_IK_MAX_DOF] = {0};
    m.joints[1].origin.p[0] = 1;
    m.tip.p[0] = 1;
    q[0] = 0.5;
    q[1] = -0.9;
    assert(nc_fk(&m, q, &w));
    assert(fabs(w.end.p[0] - cos(0.5) - cos(-0.4)) < 1e-12);
    assert(fabs(w.end.p[1] - sin(0.5) - sin(-0.4)) < 1e-12);
    target = w.end;
    nc_ik_options_default(&o);
    o.position_tolerance = 1e-5;
    o.angle_tolerance = 1e-5;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_CONVERGED);
    assert(result.position_error < 1e-5 && result.angle_error < 1e-5);
    assert(nc_fk(&m, result.q, &w));
    assert(fabs(w.end.p[0] - target.p[0]) < 1e-5);
    target.p[0] = 10;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_NO_CONVERGENCE);
    assert(result.iterations <= o.max_iterations);
    assert(result.q[0] >= m.joints[0].lower && result.q[0] <= m.joints[0].upper);
    seed[0] = NAN;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_INVALID);
    seed[0] = 0;
    target.p[0] = INFINITY;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_INVALID);
    m.count = NC_IK_MAX_DOF + 1;
    assert(!nc_fk(&m, q, &w));
    m.count = 0;
    assert(!nc_fk(&m, q, &w));

    /* A half turn exercises the stable rotation logarithm at pi. */
    m = model(1, NC_REVOLUTE);
    q[0] = 3.141592653589793;
    assert(nc_fk(&m, q, &w));
    target = w.end;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_CONVERGED);
    assert(result.angle_error < 1e-5);

    m = model(NC_IK_MAX_DOF, NC_PRISMATIC);
    for (uint32_t i = 0; i < NC_IK_MAX_DOF; i++)
        q[i] = 0.01;
    assert(nc_fk(&m, q, &w));
    assert(fabs(w.end.p[0] - 0.16) < 1e-12);
    target = w.end;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_CONVERGED);
    m = model(1, NC_PRISMATIC);
    target.p[0] = 0.7;
    target.r[0] = -1;
    target.r[4] = -1;
    o.position_only = 1;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_CONVERGED);
    o.position_only = 0;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_NO_CONVERGENCE);
    o.max_iterations = 0;
    assert(nc_ik_solve(&m, &target, seed, &o, &w, &result) == NC_IK_INVALID);
    assert(!nc_fk(NULL, q, &w));
    assert(!nc_fk(&m, NULL, &w));
    assert(!nc_fk(&m, q, NULL));
    assert(nc_configuration_valid(&m, q));
    m.joints[0].lower = NAN;
    assert(!nc_configuration_valid(&m, q));
    m.joints[0].lower = -1;
    m.joints[0].upper = INFINITY;
    assert(!nc_configuration_valid(&m, q));
}

static void batch(void) {
    nc_model m = model(6, NC_REVOLUTE);
    nc_ik_options options;
    nc_ik_workspace workspace;
    nc_ik_result results[NC_IK_BATCH_MAX_SEEDS];
    nc_ik_batch_state state, before;
    double goal[NC_IK_MAX_DOF] = {0.3, -0.2, 0.4, 0.1, -0.3, 0.2};
    double values[3][NC_IK_MAX_DOF] = {{0}};
    const double (*seeds)[NC_IK_MAX_DOF] = (const double (*)[NC_IK_MAX_DOF])values;
    uint32_t recovered, pending = 0, i, j;
    nc_pose target;
    nc_ik_options_default(&options);
    assert(nc_fk(&m, goal, &workspace));
    target = workspace.end;
    for (j = 0; j < m.count; j++) {
        values[0][j] = goal[j];
        values[2][j] = j % 2u ? 1.0 : -1.0;
    }
    assert(nc_ik_batch_begin(&m, &target, seeds, 3, &options, &workspace, results, &recovered,
                             &state) == NC_IK_CONVERGED);
    for (i = 0; i < 3; i++)
        pending += (state.pending_mask >> i) & 1u;
    before = state;
    assert(nc_ik_batch_continue(&m, &target, seeds, 2, &options, &workspace, results, &recovered,
                                &state) == NC_IK_INVALID);
    assert(recovered == 0 && state.pending_mask == before.pending_mask);
    assert(nc_ik_batch_continue(&m, &target, seeds, 3, &options, &workspace, results, &recovered,
                                &state) == NC_IK_CONVERGED);
    assert(recovered == pending && state.pending_mask == 0);
    for (i = 0; i < 3; i++) {
        assert(results[i].iterations <= options.max_iterations);
        if (results[i].status != NC_IK_CONVERGED)
            continue;
        assert(results[i].position_error <= options.position_tolerance);
        assert(results[i].angle_error <= options.angle_tolerance);
        for (j = 0; j < m.count; j++)
            assert(m.joints[j].lower <= results[i].q[j] && results[i].q[j] <= m.joints[j].upper);
        assert(nc_fk(&m, results[i].q, &workspace));
        for (j = 0; j < 3; j++)
            assert(fabs(workspace.end.p[j] - target.p[j]) <= options.position_tolerance);
    }
    assert(nc_ik_solve_batch(&m, &target, seeds, 3, &options, &workspace, results, &recovered) ==
           NC_IK_CONVERGED);
    assert(nc_ik_solve_batch(&m, &target, seeds, NC_IK_BATCH_MAX_SEEDS + 1u, &options, &workspace,
                             results, &recovered) == NC_IK_INVALID);
}

static void axis_semantics(void) {
    nc_model m = model(1, NC_PRISMATIC);
    nc_ik_workspace w;
    nc_ik_options o;
    nc_ik_result result;
    nc_pose target;
    double q[NC_IK_MAX_DOF] = {0};
    /* A tolerated length error must not scale a prismatic joint's travel.
     * Previously this seed reported zero residual despite missing the target
     * by 2e-7 metres under the unit-direction joint semantics. */
    m.joints[0].axis[0] = 1.0000002;
    q[0] = 1.0 / m.joints[0].axis[0];
    nc_pose_identity(&target);
    target.p[0] = 1;
    nc_ik_options_default(&o);
    o.position_only = 1;
    o.position_tolerance = 1e-8;
    assert(nc_model_valid(&m));
    assert(nc_fk(&m, q, &w));
    assert(fabs(w.end.p[0] - q[0]) < 1e-15);
    assert(nc_ik_solve(&m, &target, q, &o, &w, &result) == NC_IK_CONVERGED);
    assert(result.iterations > 0);
    assert(fabs(result.q[0] - 1) <= o.position_tolerance);

    /* An oblique direction also needs the same normalization in its Jacobian. */
    m.joints[0].axis[0] = 0.6 * 0.9999998;
    m.joints[0].axis[1] = 0.8 * 0.9999998;
    q[0] = 0.7;
    assert(nc_fk(&m, q, &w));
    assert(fabs(w.end.p[0] - 0.42) < 1e-15);
    assert(fabs(w.end.p[1] - 0.56) < 1e-15);
    assert(fabs(w.axes[0][0] - 0.6) < 1e-15);
    assert(fabs(w.axes[0][1] - 0.8) < 1e-15);

    m = model(1, NC_REVOLUTE);
    m.joints[0].axis[2] = 0.9999998;
    m.tip.p[0] = 1;
    q[0] = 1.2;
    assert(nc_fk(&m, q, &w));
    assert(fabs(w.end.p[0] - cos(q[0])) < 1e-15);
    assert(fabs(w.end.p[1] - sin(q[0])) < 1e-15);
    assert(fabs(w.end.r[8] - 1) < 1e-15);
    assert(fabs(w.axes[0][2] - 1) < 1e-15);
}

static void rigid_frame_acceptance(void) {
    const double scales[] = {1 - 4.9e-7, 1 - 2e-7, 1 + 2e-7, 1 + 4.9e-7};
    nc_ik_workspace w;
    nc_ik_result result;
    nc_ik_options o;
    nc_ik_options_default(&o);
    o.position_only = 1;
    o.position_tolerance = 1e-8;
    for (uint32_t axis = 0; axis < 3; axis++) {
        for (uint32_t s = 0; s < sizeof(scales) / sizeof(scales[0]); s++) {
            nc_model m = model(1, NC_PRISMATIC);
            nc_pose target;
            double seed[NC_IK_MAX_DOF] = {0};
            m.joints[0].axis[0] = 0;
            m.joints[0].axis[axis] = 1;
            m.joints[0].origin.r[4u * axis] = scales[s];
            seed[0] = 1.0 / scales[s];
            nc_pose_identity(&target);
            target.p[axis] = 1;
            assert(nc_model_valid(&m));
            /* The proper polar rotation of a positive diagonal matrix is
             * identity. Exact rigid-frame travel is q, not scale*q. */
            const nc_ik_status status = nc_ik_solve(&m, &target, seed, &o, &w, &result);
            assert(status == NC_IK_CONVERGED || status == NC_IK_NO_CONVERGENCE ||
                   status == NC_IK_NUMERIC);
            if (status == NC_IK_CONVERGED) {
                assert(fabs(result.q[0] - 1) <= o.position_tolerance);
                assert(fabs(result.q[0] - 1) <= result.position_error);
            }
        }
    }
}

static void geometry(void) {
    nc_shape a = shape(NC_SPHERE), b = shape(NC_SPHERE);
    nc_collision_workspace w;
    nc_pose ta = a.local, tb = b.local;
    const double vertices[8][3] = {{-0.1, -0.1, -0.1}, {-0.1, -0.1, 0.1}, {-0.1, 0.1, -0.1},
                                   {-0.1, 0.1, 0.1},   {0.1, -0.1, -0.1}, {0.1, -0.1, 0.1},
                                   {0.1, 0.1, -0.1},   {0.1, 0.1, 0.1}};
    tb.p[0] = 0.3;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_CLEAR);
    assert(nc_shapes_collide(&a, &a.local, &a, &tb, &w) == NC_COLLISION_CLEAR);
    assert(nc_shapes_collide(&a, &a.local, &a, &a.local, &w) == NC_COLLISION_HIT);
    tb.p[0] = 0.19;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    tb.p[0] = 0.2;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    a.kind = NC_BOX;
    b.kind = NC_BOX;
    tb.p[0] = 0.3;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_CLEAR);
    tb.p[0] = 0.1;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    tb.r[0] = cos(0.7);
    tb.r[1] = -sin(0.7);
    tb.r[3] = sin(0.7);
    tb.r[4] = cos(0.7);
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    b.kind = NC_CONVEX;
    b.mesh.vertices = vertices;
    b.mesh.vertex_count = 8;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    tb.p[0] = 0.5;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_CLEAR);
    a.kind = NC_CAPSULE;
    a.a[2] = -0.5;
    a.b[2] = 0.5;
    b.kind = NC_SPHERE;
    tb.p[0] = 0.15;
    tb.p[2] = 0.3;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    tb.p[2] = 1;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_CLEAR);
    a.kind = NC_CYLINDER;
    a.half_extents[2] = 0.3;
    tb.p[0] = 0;
    tb.p[2] = 0.35;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) != NC_COLLISION_CLEAR);
    tb.p[2] = 0.45;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_CLEAR);
    b.kind = NC_TRIANGLE_MESH;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_UNSUPPORTED);
    b.kind = NC_SPHERE;
    b.radius = NAN;
    assert(nc_shapes_collide(&a, &ta, &b, &tb, &w) == NC_COLLISION_INVALID);
}

static void paths(void) {
    nc_model m = model(1, NC_PRISMATIC);
    nc_shape shapes[2] = {shape(NC_SPHERE), shape(NC_BOX)};
    nc_collision_pair pairs[1] = {{0, 1}};
    nc_scene scene = {shapes, 2, pairs, 1};
    nc_ik_workspace w;
    nc_collision_workspace geometry;
    nc_path_result result;
    double start[NC_IK_MAX_DOF] = {-1}, goal[NC_IK_MAX_DOF] = {1}, step[NC_IK_MAX_DOF] = {0.05};
    uint32_t index;
    shapes[0].link = 0;
    /* Both endpoint configurations are clear, but an intermediate one collides. */
    assert(nc_scene_check(&m, &scene, start, &w, &geometry, &index) == NC_COLLISION_CLEAR);
    assert(nc_scene_check(&m, &scene, goal, &w, &geometry, &index) == NC_COLLISION_CLEAR);
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_BLOCKED);
    assert(result.failing_sample > 0 && result.failing_sample < result.steps);
    assert(result.failing_pair == 0);
    shapes[1].local.p[1] = 0.5;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_INDETERMINATE);
    assert(result.collision == NC_COLLISION_CLEAR);
    assert(result.checked == result.steps + 1);
    assert(2.0 / result.steps <= step[0]);
    assert(nc_path_check(&m, &scene, start, goal, step, 8, &w, &geometry, &result) ==
           NC_PATH_BUDGET);
    assert(result.checked == 0 && result.collision == NC_COLLISION_INDETERMINATE);
    /* A small obstacle strictly between samples must never produce PATH_CLEAR. */
    shapes[1].local.p[1] = 0;
    shapes[1].local.p[0] = 0;
    step[0] = 2;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_INDETERMINATE);
    assert(result.checked == 2 && result.collision == NC_COLLISION_CLEAR);
    assert(result.failing_sample == UINT32_MAX);
    {
        double middle[NC_IK_MAX_DOF] = {0};
        assert(nc_scene_check(&m, &scene, middle, &w, &geometry, &index) == NC_COLLISION_HIT);
    }
    scene.pair_count = 0;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_CLEAR);
    scene.pair_count = 1;
    step[0] = 0.05;
    shapes[1].local.p[1] = 0;
    shapes[1].local.p[0] = -1;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_BLOCKED);
    assert(result.failing_sample == 0);
    shapes[1].local.p[0] = 1;
    step[0] = 2;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_BLOCKED);
    assert(result.failing_sample == result.steps);
    assert(result.checked == 2);
    step[0] = 0.05;
    shapes[1].kind = NC_TRIANGLE_MESH;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_INDETERMINATE);
    assert(result.collision == NC_COLLISION_UNSUPPORTED);
    shapes[1].kind = NC_BOX;
    pairs[0].b = 2;
    assert(nc_scene_check(&m, &scene, start, &w, &geometry, &index) == NC_COLLISION_INVALID);
    pairs[0].b = 1;
    shapes[0].link = 16;
    assert(nc_scene_check(&m, &scene, start, &w, &geometry, &index) == NC_COLLISION_INVALID);
    step[0] = NAN;
    assert(nc_path_check(&m, &scene, start, goal, step, 128, &w, &geometry, &result) ==
           NC_PATH_INVALID);
    assert(result.checked == 0 && result.collision == NC_COLLISION_INDETERMINATE);
}

static void later_pair_at_path_endpoints(void) {
    nc_model m = model(1, NC_PRISMATIC);
    nc_shape shapes[] = {shape(NC_SPHERE), shape(NC_SPHERE), shape(NC_SPHERE)};
    const nc_collision_pair pairs[] = {{0, 1}, {0, 2}};
    const nc_scene scene = {shapes, 3, pairs, 2};
    const double start[NC_IK_MAX_DOF] = {-1}, goal[NC_IK_MAX_DOF] = {1};
    double step[NC_IK_MAX_DOF] = {2};
    nc_ik_workspace w;
    nc_collision_workspace geometry;
    nc_path_result result;
    shapes[0].link = 0;
    shapes[1].local.p[1] = 16;

    for (uint32_t sample = 0; sample < 2; ++sample) {
        shapes[2].local.p[0] = sample == 0 ? start[0] : goal[0];
        assert(nc_path_check(&m, &scene, start, goal, step, 1, &w, &geometry, &result) ==
               NC_PATH_BLOCKED);
        assert(result.steps == 1 && result.checked == sample + 1);
        assert(result.collision == NC_COLLISION_HIT);
        assert(result.failing_sample == sample && result.failing_pair == 1);
    }

    /* A rejected step limit clears the previous result without checking either endpoint. */
    const double invalid_steps[] = {0.0, -0.0, -1.0, NAN, INFINITY, -INFINITY};
    for (size_t j = 0; j < sizeof(invalid_steps) / sizeof(invalid_steps[0]); ++j) {
        step[0] = invalid_steps[j];
        result = (nc_path_result){.steps = 1,
                                  .checked = 2,
                                  .failing_sample = 1,
                                  .failing_pair = 1,
                                  .collision = NC_COLLISION_HIT};
        assert(nc_path_check(&m, &scene, start, goal, step, 1, &w, &geometry, &result) ==
               NC_PATH_INVALID);
        assert(result.steps == 0 && result.checked == 0);
        assert(result.collision == NC_COLLISION_INDETERMINATE);
        assert(result.failing_sample == UINT32_MAX && result.failing_pair == UINT32_MAX);
    }
}

static void subdivision(void) {
    double a[16] = {-1}, b[16] = {1}, step[16] = {0.125}, q[16];
    assert(nc_path_steps(1, a, b, step, 16) == 16);
    assert(nc_path_steps(1, a, b, step, 15) == 0);
    assert(nc_path_steps(0, a, b, step, 16) == 0);
    nc_path_interpolate(1, a, b, 0, 16, q);
    assert(q[0] == -1);
    nc_path_interpolate(1, a, b, 16, 16, q);
    assert(q[0] == 1);
    nc_path_interpolate(1, a, b, 8, 16, q);
    assert(q[0] == 0);
}

static void quadratic_step(void) {
    nc_ik_workspace w = {0};
    w.h[0][0] = 2;
    w.h[0][1] = w.h[1][0] = 1;
    w.h[1][1] = 2;
    w.rhs[0] = 2;
    w.low[0] = w.low[1] = -0.5;
    w.high[0] = w.high[1] = 0.5;
    assert(nc_box_step(2, &w) == 1);
    assert(fabs(w.step[0] - 0.5) < 1e-12);
    assert(fabs(w.step[1] + 0.25) < 1e-12);
    w.low[0] = w.high[0] = 0;
    assert(nc_box_step(2, &w) == 1);
    assert(w.step[0] == 0 && w.step[1] == 0);
    w.rhs[1] = NAN;
    assert(nc_box_step(2, &w) == 0);
    w.rhs[1] = 0;
    w.h[0][1] = 0;
    assert(nc_box_step(2, &w) == 0);
    assert(nc_box_step(0, &w) == 0);
    assert(nc_box_step(17, &w) == 0);
    assert(nc_box_step(1, NULL) == 0);
}

static void chord_angle_bounds(void) {
    const double values[] = {0.0,    -0.0, nextafter(0.0, 1.0), DBL_MIN, 1e-300,
                             1e-150, 1.0,  nextafter(2.0, 0.0), 2.0,     nextafter(2.0, INFINITY),
                             DBL_MAX};
    const double pi_upper = ldexp(3537118876014221.0, -50);
    uint32_t i;
    for (i = 0; i < sizeof(values) / sizeof(values[0]); i++) {
        const double bound = nc_chord_angle_bound(values[i]);
        assert(isfinite(bound) && bound >= 0.0 && bound <= 3.141593);
        if (values[i] > 2.0)
            assert(bound == pi_upper);
    }
    assert(nc_chord_angle_bound(2.0) < pi_upper);
    assert(nc_chord_angle_bound(0.0) <= nc_chord_angle_bound(DBL_MIN));
}

static void pose_bound_domain(void) {
    nc_model m = model(1, NC_REVOLUTE);
    nc_pose target, actual;
    double q[NC_IK_MAX_DOF] = {0}, position, angle;
    const double invalid[] = {NAN, INFINITY, -INFINITY, DBL_MAX, -DBL_MAX};
    uint32_t i, k;
    nc_pose_identity(&target);
    /* Pure inputs may alias; inactive configuration capacity is not read. */
    for (i = 1; i < NC_IK_MAX_DOF; i++)
        q[i] = NAN;
    assert(nc_pose_error_bound(&m, q, &target, &target, &position, &angle) == 1);
    assert(isfinite(position) && position >= 0 && isfinite(angle) && angle >= 0);
    for (i = 0; i < 12; i++) {
        const double limit = i < 9 ? 2.0 : 1e9;
        const double boundary[] = {limit, -limit, nextafter(limit, 0), nextafter(-limit, 0)};
        for (k = 0; k < sizeof(boundary) / sizeof(boundary[0]); k++) {
            actual = target;
            if (i < 9)
                actual.r[i] = boundary[k];
            else
                actual.p[i - 9] = boundary[k];
            assert(nc_pose_error_bound(&m, q, &target, &actual, &position, &angle) == 1);
            assert(isfinite(position) && position >= 0 && position <= 3.4e9);
            assert(isfinite(angle) && angle >= 0 && angle <= 3.141593);
        }
        for (k = 0; k < sizeof(invalid) / sizeof(invalid[0]) + 2; k++) {
            const double value =
                k < 5 ? invalid[k]
                      : (k == 5 ? nextafter(limit, INFINITY) : nextafter(-limit, -INFINITY));
            actual = target;
            if (i < 9)
                actual.r[i] = value;
            else
                actual.p[i - 9] = value;
            position = -987.0;
            angle = -654.0;
            assert(nc_pose_error_bound(&m, q, &target, &actual, &position, &angle) == 0);
            assert(position == -987.0 && angle == -654.0);
        }
    }
}

static void motion_bounds(void) {
    const double values[] = {-1.0, 0.0, 1.0};
    const double axes[][3] = {{0, 0, 0}, {2.01, -2.01, 2.01}, {0, 0, 1}};
    const double tiny[] = {0, 0x1p-1074, -0x1p-1074, DBL_MIN, -DBL_MIN, 1e-300, -1e-300};
    uint32_t i, j, k, n;
    for (i = 0; i < sizeof(axes) / sizeof(axes[0]); i++)
        for (j = 0; j < sizeof(values) / sizeof(values[0]); j++)
            for (k = 0; k < sizeof(values) / sizeof(values[0]); k++) {
                nc_pose pose;
                nc_rodrigues(axes[i], values[j], values[k], &pose);
                for (n = 0; n < 9; n++)
                    assert(isfinite(pose.r[n]) && fabs(pose.r[n]) <= 11);
                for (n = 0; n < 3; n++)
                    assert(pose.p[n] == 0);
                if (i == 2) {
                    assert(pose.r[0] == values[j] && pose.r[4] == values[j]);
                    assert(pose.r[1] == -values[k] && pose.r[3] == values[k]);
                    assert(pose.r[8] == 1);
                }
            }
    for (i = 0; i < sizeof(tiny) / sizeof(tiny[0]); i++) {
        nc_model m = model(1, NC_PRISMATIC);
        nc_ik_workspace workspace;
        double q[NC_IK_MAX_DOF] = {0};
        double position = 0, angle = 0;
        nc_pose target;
        q[0] = tiny[i];
        m.joints[0].axis[0] = m.joints[0].axis[1] = m.joints[0].axis[2] = 1 / sqrt(3);
        nc_pose_identity(&target);
        assert(nc_fk(&m, q, &workspace) == 1);
        assert(nc_upper_mul(0x1p-46, fabs(q[0])) >= 1e-301);
        assert(nc_pose_error_bound(&m, q, &target, &workspace.end, &position, &angle) == 1);
        assert(position >= fabs(q[0]) && angle >= 0);
    }
}

static void abi(void) {
    /* Station's supported x86-64/ARM64 ABI and the offline FFI fixture agree. */
    assert(sizeof(void *) == 8 && sizeof(double) == 8);
    assert(FLT_RADIX == 2 && DBL_MANT_DIG == 53 && DBL_MAX_EXP == 1024);
    assert(fegetround() == FE_TONEAREST);
    assert(sizeof(nc_joint_kind) == 4 && sizeof(nc_ik_status) == 4);
    assert(sizeof(nc_shape_kind) == 4 && sizeof(nc_collision_status) == 4);
    assert(sizeof(nc_path_status) == 4);
    assert(sizeof(nc_pose) == 96 && offsetof(nc_pose, p) == 72);
    assert(sizeof(nc_joint) == 144 && offsetof(nc_joint, kind) == 136);
    assert(sizeof(nc_model) == 2408 && offsetof(nc_model, tip) == 2312);
    assert(sizeof(nc_ik_options) == 176 && offsetof(nc_ik_options, max_step) == 40);
    assert(sizeof(nc_ik_result) == 152 && offsetof(nc_ik_result, status) == 148);
    assert(sizeof(nc_ik_workspace) == 6032 && offsetof(nc_ik_workspace, high) == 5904);
    assert(sizeof(nc_mesh) == 32 && offsetof(nc_mesh, triangles) == 16);
    assert(sizeof(nc_shape) == 216 && offsetof(nc_shape, mesh) == 184);
    assert(sizeof(nc_collision_workspace) == 288);
    assert(sizeof(nc_collision_pair) == 8 && sizeof(nc_scene) == 32);
    assert(sizeof(nc_path_result) == 20);
}

int main(void) {
    abi();
    kinematics();
    batch();
    axis_semantics();
    rigid_frame_acceptance();
    chord_angle_bounds();
    motion_bounds();
    pose_bound_domain();
    geometry();
    paths();
    later_pair_at_path_endpoints();
    subdivision();
    quadratic_step();
    printf("C IK, geometry and intermediate-path collision tests passed; workspace %zu bytes\n",
           sizeof(nc_ik_workspace) + sizeof(nc_collision_workspace));
    return 0;
}
