#ifndef NC_MOTION_H
#define NC_MOTION_H

#include "nc_ik.h"

#ifdef __cplusplus
extern "C" {
#endif

/* A pair closer than this, in metres, at an evaluated configuration blocks the motion. This
 * limits the run time. It is not a clearance that holds along the whole path. */
#define NC_MOTION_CLEARANCE 0.0001
/* Deepest overlap in metres from which a motion may start, and the deepest on the way out. */
#define NC_MOTION_START_OVERLAP 0.005
#define NC_MOTION_MAX_OVERLAP 0.0066
/* Configurations evaluated in one call. The motion is blocked when they run out. */
#define NC_MOTION_MAX_SAMPLES 50000u

typedef enum {
    NC_MOTION_CLEAR = 0,
    NC_MOTION_BLOCKED = 1, /* includes indeterminate and unsupported results */
    NC_MOTION_INVALID = 2
} nc_motion_status;

typedef struct {
    /* BLOCKED: how far the motion was certified, from start (0) to goal (1), and the index
     * of the pair. At 1 the goal itself was rejected. */
    double fraction;
    /* CLEAR: from here to the goal no pair touches. Zero if no pair started in contact. */
    double release;
    uint32_t pair;
    /* CLEAR only if the motion is clear. The result of nc_scene_check if the goal was
     * rejected, and INDETERMINATE if the motion was. */
    nc_collision_status collision;
    uint32_t contacts; /* pairs that started in contact or closer than NC_MOTION_CLEARANCE */
    uint32_t samples;
} nc_motion_result;

/* Check the goal and the straight joint-space motion towards it.
 *
 * The goal must pass nc_scene_check. For each pair, the path is covered by intervals. An
 * interval is accepted only if a lower bound on the gap at its first point exceeds an upper
 * bound on the relative travel within it. CLEAR therefore means that no listed pair touches
 * between `release` and the goal, also between the evaluated configurations.
 *
 * A pair that starts in contact may overlap by at most NC_MOTION_START_OVERLAP. It must
 * separate along the direction of least overlap at the start, which stays fixed to the link
 * nearer to the base, so it cannot leave on the far side. Until then it overlaps by at
 * most NC_MOTION_MAX_OVERLAP. Afterwards it may not touch again.
 *
 * BLOCKED does not prove contact. See NC_MOTION_CLEARANCE and NC_MOTION_MAX_SAMPLES.
 *
 * Both configurations must be within the model's limits. The joints must move in
 * proportion to each other: other motions between the same endpoints are not covered.
 * The method is proved in research/math/MotionCertificate.lean. This C code is not
 * proved yet.
 */
nc_motion_status nc_motion_check(const nc_model *model, const nc_scene *scene,
                                 const double start[NC_IK_MAX_DOF],
                                 const double goal[NC_IK_MAX_DOF], nc_ik_workspace *kinematics,
                                 nc_collision_workspace *geometry, nc_motion_result *result);

#ifdef __cplusplus
}
#endif
#endif
