#ifndef NC_CLEAR_H
#define NC_CLEAR_H

#include "nc_motion.h"

#ifdef __cplusplus
extern "C" {
#endif

#define NC_CLEAR_MAX_SEEDS 11u

typedef enum {
    /* The pose converged and nc_scene_check returned CLEAR for it. With a start
     * configuration, nc_motion_check also returned CLEAR. */
    NC_CLEAR_FOUND = 0,
    /* Some seeds converged, but no solution was certified clear. */
    NC_CLEAR_BLOCKED = 1,
    /* No seed converged. This does not show that the target is unreachable. */
    NC_CLEAR_NO_CONVERGENCE = 2,
    NC_CLEAR_INVALID = 3
} nc_clear_status;

typedef struct {
    nc_ik_result results[NC_CLEAR_MAX_SEEDS]; /* one per seed */
    nc_ik_workspace kinematics;
    nc_collision_workspace geometry;
} nc_clear_workspace;

typedef struct {
    nc_clear_status status;
    /* FOUND: the chosen seed. BLOCKED: the best ranked solution. Otherwise UINT32_MAX.
     * Its joint values are in workspace.results[seed]. */
    uint32_t seed;
    /* BLOCKED: why that solution was rejected, and the index of the pair. */
    nc_collision_status collision;
    uint32_t pair;
    /* BLOCKED: where the motion was blocked, from 0 at the start to 1 at the goal. */
    double fraction;
    uint32_t converged, checked;
} nc_clear_result;

/* Solve from every seed, rank the converged solutions, and return the first one
 * that the scene check certifies as clear. An indeterminate or unsupported
 * collision result rejects a solution.
 *
 * With a start configuration, the straight joint-space motion from it must also pass
 * nc_motion_check. The start is checked against motion_model, the same chain with limits
 * that include the start and every solution. Both may be NULL to check only the goal.
 *
 * Ranking prefers distance from the joint limits, up to a tenth of each joint's
 * range, and then closeness to the first seed. Pass the current configuration
 * as the first seed. An empty pair list means no collision restrictions.
 * The ownership rules of nc_ik.h apply.
 */
nc_clear_status nc_ik_solve_clear(const nc_model *model, const nc_pose *target,
                                  const double seeds[][NC_IK_MAX_DOF], uint32_t count,
                                  const nc_ik_options *options, const nc_scene *scene,
                                  const nc_model *motion_model, const double *start,
                                  nc_clear_workspace *workspace, nc_clear_result *result);

#ifdef __cplusplus
}
#endif
#endif
