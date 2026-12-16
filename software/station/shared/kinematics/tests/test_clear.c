#include "nc_clear.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>

typedef const double (*seed_rows)[NC_IK_MAX_DOF];

/* A planar arm with two unit links reaches most points with the elbow on either side. */
static nc_model planar_arm(void) {
    nc_model m = {0};
    m.count = 2;
    nc_pose_identity(&m.tip);
    m.tip.p[0] = 1.0;
    for (uint32_t i = 0; i < m.count; i++) {
        nc_pose_identity(&m.joints[i].origin);
        m.joints[i].kind = NC_REVOLUTE;
        m.joints[i].axis[2] = 1.0;
        m.joints[i].lower = -3.0;
        m.joints[i].upper = 3.0;
    }
    m.joints[1].origin.p[0] = 1.0;
    return m;
}

int main(void) {
    nc_model m = planar_arm();
    nc_ik_options options;
    nc_shape shapes[3] = {{0}};
    nc_collision_pair pairs[2] = {{0, 1}, {0, 2}};
    nc_scene scene = {shapes, 3, pairs, 0};
    double values[3][NC_IK_MAX_DOF] = {{-0.6, 1.4}, {0.6, -1.4}, {-0.5, 1.2}};
    seed_rows seeds = (seed_rows)values;
    static nc_clear_workspace w;
    nc_clear_result r;
    nc_pose target;
    const double s = sqrt(0.5);

    nc_ik_options_default(&options);
    options.position_only = 1;
    nc_pose_identity(&target);
    target.p[0] = 2.0 * s;
    /* A capsule along the first link, and an obstacle at each elbow position. */
    for (uint32_t i = 0; i < 3; i++)
        nc_pose_identity(&shapes[i].local);
    shapes[0].kind = NC_CAPSULE;
    shapes[0].link = 0;
    shapes[0].b[0] = 1.0;
    shapes[0].radius = 0.05;
    for (uint32_t i = 1; i < 3; i++) {
        shapes[i].kind = NC_SPHERE;
        shapes[i].link = -1;
        shapes[i].radius = 0.1;
        shapes[i].a[0] = s;
        shapes[i].a[1] = i == 1 ? -s : s;
    }

    /* Without pairs, the solution closest to the first seed wins. */
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_FOUND);
    assert(r.converged == 3 && r.checked == 1 && w.results[r.seed].q[1] > 0.0);

    /* Blocking that elbow position selects the other one. */
    scene.pair_count = 1;
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_FOUND);
    assert(r.seed == 1 && r.checked == 3 && r.collision == NC_COLLISION_CLEAR);
    assert(w.results[1].q[1] < 0.0 && w.results[1].position_error <= options.position_tolerance);
    assert(nc_scene_check(&m, &scene, w.results[1].q, &w.kinematics, &w.geometry, NULL) ==
           NC_COLLISION_CLEAR);

    /* Blocking both reports the best ranked solution and its pair. */
    scene.pair_count = 2;
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_BLOCKED);
    assert(r.checked == 3 && r.collision == NC_COLLISION_HIT && r.pair == 0 && r.seed != 1);

    /* An unsupported shape must never count as clear. */
    scene.pair_count = 1;
    shapes[1].kind = NC_TRIANGLE_MESH;
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) !=
           NC_CLEAR_FOUND);
    shapes[1].kind = NC_SPHERE;

    /* A solution at a joint limit ranks below one with more room. */
    scene.pair_count = 0;
    m.joints[1].upper = 1.6;
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_FOUND);
    assert(r.seed == 1);
    m.joints[1].upper = 3.0;

    target.p[0] = 5.0;
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_NO_CONVERGENCE);
    assert(r.seed == UINT32_MAX && r.checked == 0);
    target.p[0] = 1.0;
    pairs[0].b = 9;
    scene.pair_count = 1;
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_INVALID);
    assert(r.seed == UINT32_MAX);
    assert(nc_ik_solve_clear(&m, &target, seeds, 0, &options, &scene, NULL, NULL, &w, &r) ==
           NC_CLEAR_INVALID);
    assert(nc_ik_solve_clear(&m, &target, seeds, NC_CLEAR_MAX_SEEDS + 1u, &options, &scene, NULL,
                             NULL, &w, &r) == NC_CLEAR_INVALID);
    assert(nc_ik_solve_clear(&m, &target, seeds, 3, &options, NULL, NULL, NULL, &w, &r) ==
           NC_CLEAR_INVALID);
    puts("Collision-filtered IK tests passed");
    return 0;
}
