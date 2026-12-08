#include "nc_clear.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

typedef const double (*seed_rows)[NC_IK_MAX_DOF];

static uint64_t state = 88172645463325252u;
static double uniform(double low, double high) {
    state ^= state << 13;
    state ^= state >> 7;
    state ^= state << 17;
    return low + (high - low) * ((double)(state >> 11) * 0x1p-53);
}

static nc_ik_workspace kinematics;
static nc_collision_workspace geometry;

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

static void random_shape(nc_shape *s, nc_shape_kind kind, int32_t link, double vertices[12][3]) {
    memset(s, 0, sizeof *s);
    s->kind = kind;
    s->link = link;
    nc_pose_identity(&s->local);
    s->radius = uniform(0.05, 0.2);
    for (int i = 0; i < 3; i++) {
        s->local.p[i] = link < 0 ? uniform(-0.8, 0.8) : uniform(0.0, 0.3);
        s->half_extents[i] = uniform(0.05, 0.25);
        s->a[i] = uniform(-0.1, 0.1);
        s->b[i] = uniform(-0.2, 0.2);
        for (int v = 0; v < 12; v++)
            vertices[v][i] = uniform(-0.25, 0.25);
    }
    if (kind == NC_CONVEX) {
        s->mesh.vertices = (const double(*)[3])vertices;
        s->mesh.vertex_count = 12;
    }
}

/* Compare random motions with dense sampling, over all shape and joint kinds. */
static void random_motions(void) {
    static const nc_shape_kind kinds[] = {NC_SPHERE, NC_CAPSULE, NC_BOX, NC_CONVEX, NC_CYLINDER};
    uint32_t clear = 0, blocked = 0;
    for (int trial = 0; trial < 3000; trial++) {
        static double vertices[2][12][3];
        nc_model m = {0};
        nc_shape shapes[2];
        const nc_collision_pair pair = {(uint32_t)trial & 1u, 1u - ((uint32_t)trial & 1u)};
        const nc_scene scene = {shapes, 2, &pair, 1};
        double start[NC_IK_MAX_DOF] = {0}, goal[NC_IK_MAX_DOF] = {0}, q[NC_IK_MAX_DOF] = {0};
        nc_motion_result r;
        nc_motion_status status;
        int hit = 0;
        m.count = 4;
        nc_pose_identity(&m.tip);
        for (uint32_t i = 0; i < m.count; i++) {
            nc_pose_identity(&m.joints[i].origin);
            m.joints[i].origin.p[trial % 3] = 0.4;
            m.joints[i].kind = uniform(0, 1) < 0.3 ? NC_PRISMATIC : NC_REVOLUTE;
            m.joints[i].axis[(int)uniform(0, 3)] = 1.0;
            m.joints[i].lower = m.joints[i].kind == NC_PRISMATIC ? -0.4 : -2.5;
            m.joints[i].upper = -m.joints[i].lower;
            start[i] = uniform(m.joints[i].lower, m.joints[i].upper);
            goal[i] = uniform(m.joints[i].lower, m.joints[i].upper);
        }
        random_shape(&shapes[0], kinds[trial % 5], trial % 4 - 1, vertices[0]);
        random_shape(&shapes[1], kinds[trial / 5 % 5], 3, vertices[1]);
        if (nc_scene_check(&m, &scene, start, &kinematics, &geometry, NULL) != NC_COLLISION_CLEAR)
            continue;
        status = nc_motion_check(&m, &scene, start, goal, &kinematics, &geometry, &r);
        assert(status != NC_MOTION_INVALID);
        for (int s = 0; s <= 2000 && !hit; s++) {
            for (uint32_t i = 0; i < m.count; i++)
                q[i] = s == 2000 ? goal[i] : start[i] + (goal[i] - start[i]) * s / 2000.0;
            for (uint32_t i = 0; i < m.count; i++)
                q[i] = fmin(m.joints[i].upper, fmax(m.joints[i].lower, q[i]));
            hit = nc_scene_check(&m, &scene, q, &kinematics, &geometry, NULL) == NC_COLLISION_HIT;
        }
        if (status == NC_MOTION_CLEAR) {
            /* Only contact shallower than the resolution may be missed. */
            if (hit) {
                for (int k = 0; k < 2; k++) {
                    shapes[k].radius -= 0.001;
                    for (int i = 0; i < 3; i++)
                        shapes[k].half_extents[i] -= 0.001;
                    for (int v = 0; v < 12; v++)
                        for (int i = 0; i < 3; i++)
                            vertices[k][v][i] *= 0.98;
                }
                assert(nc_scene_check(&m, &scene, q, &kinematics, &geometry, NULL) ==
                       NC_COLLISION_CLEAR);
            }
            clear++;
        } else {
            assert(r.pair == 0 && r.fraction > 0.0 && r.fraction <= 1.0);
            for (uint32_t i = 0; i < m.count; i++)
                q[i] = r.fraction == 1.0 ? goal[i] : start[i] + (goal[i] - start[i]) * r.fraction;
            for (uint32_t i = 0; i < m.count; i++)
                q[i] = fmin(m.joints[i].upper, fmax(m.joints[i].lower, q[i]));
            assert(nc_scene_check(&m, &scene, q, &kinematics, &geometry, NULL) !=
                   NC_COLLISION_CLEAR);
            blocked++;
        }
    }
    fprintf(stderr, "Random motions: %u clear, %u blocked\n", clear, blocked);
    assert(clear > 500 && blocked > 100);
}

int main(void) {
    nc_model m = planar_arm();
    nc_shape shapes[2] = {{0}};
    nc_collision_pair pair = {0, 1};
    const nc_scene scene = {shapes, 2, &pair, 1};
    double start[NC_IK_MAX_DOF] = {-1.0}, goal[NC_IK_MAX_DOF] = {1.0};
    nc_motion_result r;

    /* The second link sweeps over a small obstacle between clear endpoints. */
    for (uint32_t i = 0; i < 2; i++)
        nc_pose_identity(&shapes[i].local);
    shapes[0].kind = NC_CAPSULE;
    shapes[0].link = 1;
    shapes[0].b[0] = 1.0;
    shapes[0].radius = 0.002;
    shapes[1].kind = NC_SPHERE;
    shapes[1].link = -1;
    shapes[1].a[0] = 1.9;
    shapes[1].radius = 0.002;
#define CHECK() nc_motion_check(&m, &scene, start, goal, &kinematics, &geometry, &r)
    assert(CHECK() == NC_MOTION_BLOCKED);
    assert(r.pair == 0 && r.collision == NC_COLLISION_HIT && fabs(r.fraction - 0.5) < 0.01);
    shapes[1].a[0] = 2.1;
    assert(CHECK() == NC_MOTION_CLEAR && r.sampled == 0);
    shapes[1].a[0] = 1.9;

    /* From contact, the arm may move away but not through the obstacle. */
    shapes[0].radius = shapes[1].radius = 0.05;
    start[0] = -0.0515;
    assert(nc_scene_check(&m, &scene, start, &kinematics, &geometry, NULL) == NC_COLLISION_HIT);
    goal[0] = -1.0;
    assert(CHECK() == NC_MOTION_CLEAR);
    goal[0] = 1.0;
    assert(CHECK() == NC_MOTION_BLOCKED && r.fraction < 0.1);
    goal[0] = 0.0;
    assert(CHECK() == NC_MOTION_BLOCKED && r.fraction == 1.0);

    /* A link that rests on a table may lift off, but not swing through the table. */
    {
        nc_shape table[2] = {{0}};
        const nc_scene room = {table, 2, &pair, 1};
        for (uint32_t i = 0; i < 2; i++) {
            nc_pose_identity(&table[i].local);
            table[i].kind = NC_BOX;
        }
        table[0].local.p[0] = 0.5;
        table[0].half_extents[0] = 0.5;
        table[0].half_extents[1] = table[0].half_extents[2] = 0.01;
        table[1].link = -1;
        table[1].local.p[1] = -1.4633;
        table[1].half_extents[0] = table[1].half_extents[2] = 5.0;
        table[1].half_extents[1] = 0.5;
        for (uint32_t order = 0; order < 2; order++) {
            pair.a = order;
            pair.b = 1 - order;
#define SWING(from, to)                                                                            \
    (start[0] = (from), goal[0] = (to),                                                            \
     nc_motion_check(&m, &room, start, goal, &kinematics, &geometry, &r))
            start[0] = -1.3;
            assert(nc_scene_check(&m, &room, start, &kinematics, &geometry, NULL) ==
                   NC_COLLISION_HIT);
            assert(SWING(-1.3, -1.0) == NC_MOTION_CLEAR);
            assert(SWING(-1.3, -2.0) == NC_MOTION_BLOCKED && r.fraction < 0.1);
            assert(SWING(-1.5, -1.0) == NC_MOTION_BLOCKED && r.fraction == 0.0);
        }
        pair.a = 0;
        pair.b = 1;
    }

    /* A clear goal whose motion is blocked loses to the other elbow solution. */
    {
        double seeds[2][NC_IK_MAX_DOF] = {{-0.6, 1.4}, {0.6, -1.4}};
        static nc_clear_workspace w;
        nc_clear_result c;
        nc_ik_options options;
        nc_pose target;
        nc_ik_options_default(&options);
        options.position_only = 1;
        nc_pose_identity(&target);
        target.p[0] = sqrt(2.0);
        shapes[0].link = 0;
        shapes[1].a[0] = cos(0.3);
        shapes[1].a[1] = -sin(0.3);
        start[0] = 0.0;
        start[1] = 0.0;
#define SOLVE(model, from)                                                                         \
    nc_ik_solve_clear(&m, &target, (seed_rows)seeds, 2, &options, &scene, model, from, &w, &c)
        assert(SOLVE(NULL, NULL) == NC_CLEAR_FOUND && c.seed == 0);
        assert(SOLVE(&m, start) == NC_CLEAR_FOUND && c.seed == 1 && c.checked == 2);
        seeds[1][0] = -0.6;
        seeds[1][1] = 1.4;
        assert(SOLVE(&m, start) == NC_CLEAR_BLOCKED);
        assert(c.pair == 0 && c.fraction > 0.0 && c.fraction < 1.0);
        assert(SOLVE(&m, NULL) == NC_CLEAR_INVALID);
        start[0] = 4.0;
        assert(SOLVE(&m, start) == NC_CLEAR_INVALID);
    }

    start[0] = -1.0;
    goal[0] = -0.9;
    shapes[1].kind = NC_TRIANGLE_MESH;
    assert(CHECK() != NC_MOTION_CLEAR);
    shapes[1].kind = NC_SPHERE;
    goal[0] = NAN;
    assert(CHECK() == NC_MOTION_INVALID);
    random_motions();
    puts("Motion tests passed");
    return 0;
}
