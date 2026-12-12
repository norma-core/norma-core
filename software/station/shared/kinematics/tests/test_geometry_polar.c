#include "nc_ik.h"
#include <assert.h>
#include <stdio.h>

static void shape(nc_shape *s, nc_shape_kind kind, const double (*vertices)[3]) {
    *s = (nc_shape){0};
    s->kind = kind;
    s->link = -1;
    nc_pose_identity(&s->local);
    s->radius = 1.0;
    s->half_extents[0] = s->half_extents[1] = s->half_extents[2] = 1.0;
    if (kind == NC_CAPSULE) {
        s->a[2] = -0.2;
        s->b[2] = 0.2;
    }
    if (kind == NC_CONVEX) {
        s->mesh.vertices = vertices;
        s->mesh.vertex_count = 8;
    }
}
static void scene_cases(void) {
    const double scales[4] = {1 - 4.9e-7, 1 - 2e-7, 1 + 2e-7, 1 + 4.9e-7};
    const double radii[3] = {0.001, 0.01, 0.1};
    unsigned queries = 0;
    for (unsigned k = 0; k < 4; k++)
        for (unsigned r = 0; r < 3; r++)
            for (unsigned separated = 0; separated < 2; separated++) {
                nc_model model = {0};
                nc_shape shapes[2] = {{0}};
                nc_collision_pair pair = {0, 1};
                nc_scene scene = {shapes, 2, &pair, 1};
                nc_ik_workspace ik;
                nc_collision_workspace geometry;
                double q[NC_IK_MAX_DOF] = {1};
                uint32_t pair_index;
                model.count = 1;
                nc_pose_identity(&model.tip);
                nc_pose_identity(&model.joints[0].origin);
                model.joints[0].origin.r[0] = scales[k];
                model.joints[0].kind = NC_PRISMATIC;
                model.joints[0].axis[0] = 1;
                model.joints[0].lower = 0;
                model.joints[0].upper = 2;
                for (unsigned i = 0; i < 2; i++) {
                    nc_pose_identity(&shapes[i].local);
                    shapes[i].kind = NC_SPHERE;
                    shapes[i].radius = radii[r];
                }
                shapes[0].link = 0;
                shapes[1].link = -1;
                shapes[1].local.p[0] = 1 + 2 * radii[r] + (separated ? 1e-3 : -1e-8);
                for (unsigned reverse = 0; reverse < 2; reverse++) {
                    pair.a = reverse;
                    pair.b = 1u - reverse;
                    nc_collision_status status =
                        nc_scene_check(&model, &scene, q, &ik, &geometry, &pair_index);
                    if (separated)
                        assert(status == NC_COLLISION_CLEAR);
                    else
                        assert(status == NC_COLLISION_HIT || status == NC_COLLISION_INDETERMINATE);
                    queries++;
                }
            }
    printf("%u FK-to-rigid scene collision queries passed\n", queries);
}

int main(void) {
    const nc_shape_kind kinds[5] = {NC_SPHERE, NC_CAPSULE, NC_BOX, NC_CONVEX, NC_CYLINDER};
    const double scales[4] = {1 - 4.9e-7, 1 - 2e-7, 1 + 2e-7, 1 + 4.9e-7};
    const double distances[3] = {2 - 1e-7, 2, 2 + 1e-3};
    const double vertices[8][3] = {{-1, -1, -1}, {-1, -1, 1}, {-1, 1, -1}, {-1, 1, 1},
                                   {1, -1, -1},  {1, -1, 1},  {1, 1, -1},  {1, 1, 1}};
    nc_collision_workspace w;
    unsigned queries = 0;
    for (unsigned i = 0; i < 5; i++)
        for (unsigned j = 0; j < 5; j++)
            for (unsigned k = 0; k < 4; k++)
                for (unsigned d = 0; d < 3; d++) {
                    nc_shape a, b;
                    nc_pose pa, pb;
                    shape(&a, kinds[i], vertices);
                    shape(&b, kinds[j], vertices);
                    nc_pose_identity(&pa);
                    nc_pose_identity(&pb);
                    pa.r[0] = scales[k];
                    pb.p[0] = distances[d];
                    assert(nc_pose_valid(&pa) && nc_pose_valid(&pb));
                    nc_collision_status forward = nc_shapes_collide(&a, &pa, &b, &pb, &w);
                    nc_collision_status reverse = nc_shapes_collide(&b, &pb, &a, &pa, &w);
                    if (d < 2) {
                        assert(forward == NC_COLLISION_HIT ||
                               forward == NC_COLLISION_INDETERMINATE);
                        assert(reverse == NC_COLLISION_HIT ||
                               reverse == NC_COLLISION_INDETERMINATE);
                    } else {
                        assert(forward == NC_COLLISION_CLEAR && reverse == NC_COLLISION_CLEAR);
                    }
                    queries += 2;
                }
    printf("%u rigid-polar collision queries passed\n", queries);
    scene_cases();
    return 0;
}
