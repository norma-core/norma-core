#ifndef NC_MOTION_H
#define NC_MOTION_H

#include "nc_ik.h"

#ifdef __cplusplus
extern "C" {
#endif

/* Sampling distance in metres, used only where a pair is too close to skip ahead. */
#define NC_MOTION_RESOLUTION 0.001
/* Deepest overlap in metres from which a motion may start. */
#define NC_MOTION_START_OVERLAP 0.005

typedef enum {
    NC_MOTION_CLEAR = 0,
    NC_MOTION_BLOCKED = 1, /* includes indeterminate and unsupported results */
    NC_MOTION_INVALID = 2
} nc_motion_status;

typedef struct {
    /* BLOCKED: position of the rejected sample between start (0) and goal (1), the
     * pair index and the collision result. */
    double fraction;
    uint32_t pair;
    nc_collision_status collision;
    /* Intervals covered by samples on both sides and not by a distance bound. */
    uint32_t sampled;
} nc_motion_result;

/* Check the goal and the straight joint-space motion towards it.
 *
 * The goal must pass nc_scene_check. For each pair, a lower bound on the distance
 * between the shapes and an upper bound on their relative travel give an interval
 * without contact, and the check continues after it. Where that interval is shorter
 * than NC_MOTION_RESOLUTION of travel, the motion is sampled at that distance, so
 * contact shallower than about half of it can be missed.
 *
 * A pair in contact at the start may separate if it overlaps by at most
 * NC_MOTION_START_OVERLAP and the overlap never grows. Later contact of that pair is
 * rejected. Shapes larger than the real parts can hide new contact up to that depth
 * until the pair has separated.
 *
 * Both configurations must be within the model's limits. The joints must move in
 * proportion to each other: other motions between the same endpoints are not covered.
 * The bounds use fixed allowances for rounding and are not formally proved.
 */
nc_motion_status nc_motion_check(const nc_model *model, const nc_scene *scene,
                                 const double start[NC_IK_MAX_DOF],
                                 const double goal[NC_IK_MAX_DOF], nc_ik_workspace *kinematics,
                                 nc_collision_workspace *geometry, nc_motion_result *result);

#ifdef __cplusplus
}
#endif
#endif
