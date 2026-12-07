#include "nc_ik.h"

#include <assert.h>
#include <stddef.h>
#include <stdio.h>

#define RECORD(type) printf(#type " size=%zu alignment=%zu\n", sizeof(type), _Alignof(type))
#define FIELD(type, field) printf(#type "." #field " offset=%zu\n", offsetof(type, field))

int main(void) {
    RECORD(nc_pose);
    FIELD(nc_pose, p);
    RECORD(nc_joint);
    FIELD(nc_joint, axis);
    FIELD(nc_joint, kind);
    RECORD(nc_model);
    FIELD(nc_model, joints);
    FIELD(nc_model, tip);
    RECORD(nc_ik_options);
    FIELD(nc_ik_options, max_step);
    FIELD(nc_ik_options, position_only);
    RECORD(nc_ik_result);
    FIELD(nc_ik_result, position_error);
    FIELD(nc_ik_result, status);
    RECORD(nc_ik_workspace);
    FIELD(nc_ik_workspace, end);
    FIELD(nc_ik_workspace, jacobian);
    FIELD(nc_ik_workspace, high);
    RECORD(nc_mesh);
    FIELD(nc_mesh, vertex_count);
    FIELD(nc_mesh, triangles);
    RECORD(nc_shape);
    FIELD(nc_shape, local);
    FIELD(nc_shape, mesh);
    RECORD(nc_collision_pair);
    RECORD(nc_scene);
    FIELD(nc_scene, pairs);
    RECORD(nc_collision_workspace);
    FIELD(nc_collision_workspace, a);
    RECORD(nc_path_result);
    FIELD(nc_path_result, failing_pair);
    FIELD(nc_path_result, collision);
    RECORD(nc_ik_status);
    RECORD(nc_collision_status);
    RECORD(nc_path_status);

    nc_model model = {.count = 1};
    nc_pose_identity(&model.tip);
    nc_pose_identity(&model.joints[0].origin);
    model.joints[0].kind = NC_PRISMATIC;
    model.joints[0].axis[0] = 1.0;
    model.joints[0].lower = -1.0;
    model.joints[0].upper = 1.0;
    const double start[NC_IK_MAX_DOF] = {0.0};
    const double goal[NC_IK_MAX_DOF] = {0.5};
    const double step[NC_IK_MAX_DOF] = {0.25};
    const nc_scene scene = {0};
    nc_ik_workspace kinematics;
    nc_collision_workspace geometry;
    nc_path_result result;
    assert(nc_fk(&model, goal, &kinematics) && kinematics.end.p[0] == 0.5);
    assert(nc_path_check(&model, &scene, start, goal, step, 2, &kinematics, &geometry, &result) ==
           NC_PATH_CLEAR);
    assert(result.steps == 2 && result.checked == 3 && result.collision == NC_COLLISION_CLEAR);
    return 0;
}
