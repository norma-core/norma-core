#ifndef NC_IK_H
#define NC_IK_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* No allocator, recursion, VLA, global mutable state, or internal threads.
 * Workspaces are supplied by the caller; helpers also use bounded stack locals.
 * Do not compile with -ffast-math. Mutable workspace/result objects must not
 * overlap each other or the inputs. Every pointer must reference the full
 * declared object/array extent. Pure query inputs may alias each other.
 * A model is an independent serial chain; the parser folds fixed joints into
 * origins/tip. Coupled joints must be reduced before passing this model.
 * Arithmetic requires IEEE binary64, round-to-nearest/ties-to-even, gradual
 * underflow and correctly rounded sqrt. The pose error budget additionally
 * requires absolute sin/cos error <= 1e-14 for arguments in [-1e6,1e6]. This
 * is a platform qualification requirement, not a universal C/libm guarantee.
 */
#define NC_IK_MAX_DOF 16u
#define NC_IK_MAX_ITERATIONS 4096u
#define NC_PATH_MAX_STEPS 1048576u

typedef struct {
    /* A validated near-orthogonal matrix represents its closest proper
     * rotation (polar factor). Translation uses the represented values.
     * Evaluation may use the supplied matrix, but acceptance accounts for
     * its distance from that rigid interpretation. */
    double r[9];
    double p[3];
} nc_pose;
typedef enum { NC_REVOLUTE = 0, NC_PRISMATIC = 1 } nc_joint_kind;
typedef struct {
    nc_pose origin;
    /* A near-unit direction, normalized by FK before motion and Jacobian use.
     * The validator allows squared-length error of approximately 1e-6;
     * that input tolerance must not scale prismatic travel or joint rotation. */
    double axis[3];
    double lower, upper;
    nc_joint_kind kind;
} nc_joint;
typedef struct {
    uint32_t count;
    nc_joint joints[NC_IK_MAX_DOF];
    nc_pose tip;
} nc_model;
typedef struct {
    uint32_t max_iterations;
    double position_tolerance, angle_tolerance;
    double orientation_scale, damping;
    double max_step[NC_IK_MAX_DOF]; /* radians or metres, according to joint */
    int position_only;
} nc_ik_options;
typedef enum {
    NC_IK_CONVERGED = 0,      /* Pose only: does not certify a collision-free path. */
    NC_IK_NO_CONVERGENCE = 1, /* Also includes insufficient numerical certainty; not unreachable. */
    NC_IK_INVALID = 2,
    NC_IK_NUMERIC = 3
} nc_ik_status;
typedef struct {
    double q[NC_IK_MAX_DOF];
    /* CONVERGED reports conservative error budgets under the platform
     * requirements above; other statuses report best computed residuals.
     * Full acceptance verification is still tracked in research/status.json. */
    double position_error, angle_error;
    uint32_t iterations;
    nc_ik_status status;
} nc_ik_result;
typedef struct {
    nc_pose links[NC_IK_MAX_DOF], end;
    double axes[NC_IK_MAX_DOF][3], origins[NC_IK_MAX_DOF][3];
    double jacobian[6][NC_IK_MAX_DOF], error[6];
    double h[NC_IK_MAX_DOF][NC_IK_MAX_DOF], rhs[NC_IK_MAX_DOF];
    double q[NC_IK_MAX_DOF], trial[NC_IK_MAX_DOF], step[NC_IK_MAX_DOF];
    double low[NC_IK_MAX_DOF], high[NC_IK_MAX_DOF];
} nc_ik_workspace;

void nc_pose_identity(nc_pose *pose);
void nc_ik_options_default(nc_ik_options *options);
int nc_model_valid(const nc_model *model);
int nc_pose_valid(const nc_pose *pose);
int nc_fk(const nc_model *model, const double q[NC_IK_MAX_DOF], nc_ik_workspace *workspace);
nc_ik_status nc_ik_solve(const nc_model *model, const nc_pose *target,
                         const double seed[NC_IK_MAX_DOF], const nc_ik_options *options,
                         nc_ik_workspace *workspace, nc_ik_result *result);

/* Geometry is immutable during a query. Boxes use half-extents in local axes;
 * capsules have endpoints a/b and radius; spheres use a as their centre;
 * cylinders lie along local Z, with radius and half_extents[2] as half-height.
 * Convex support uses caller-owned vertices (a convex hull of these points).
 * Triangle mesh fields reserve an explicit future extension: the current
 * implementation reports NC_COLLISION_UNSUPPORTED rather than skipping it.
 */
typedef enum {
    NC_SPHERE,
    NC_CAPSULE,
    NC_BOX,
    NC_CONVEX,
    NC_TRIANGLE_MESH,
    NC_CYLINDER
} nc_shape_kind;
typedef struct {
    const double (*vertices)[3];
    uint32_t vertex_count;
    const uint32_t (*triangles)[3];
    uint32_t triangle_count;
} nc_mesh;
typedef struct {
    nc_shape_kind kind;
    int32_t link; /* -1 = world, otherwise model joint/link index */
    nc_pose local;
    double a[3], b[3], radius, half_extents[3];
    nc_mesh mesh;
} nc_shape;
typedef struct {
    uint32_t a, b;
} nc_collision_pair;
typedef struct {
    const nc_shape *shapes;
    uint32_t shape_count;
    /* Caller supplies the complete set of pairs to test; an empty set means
     * no collision restrictions. Exclusions are decided at model setup. */
    const nc_collision_pair *pairs;
    uint32_t pair_count;
} nc_scene;
typedef enum {
    NC_COLLISION_CLEAR = 0,
    NC_COLLISION_HIT = 1,
    NC_COLLISION_INVALID = 2,
    NC_COLLISION_UNSUPPORTED = 3,
    NC_COLLISION_INDETERMINATE = 4
} nc_collision_status;
typedef struct {
    double simplex[4][3];
    nc_pose a, b;
} nc_collision_workspace;

/* A clear pair requires a separating projection bound which includes
 * floating-point and near-rigid rotation uncertainty. Sphere/capsule endpoints
 * and convex vertices outside [-1e12,1e12] cannot produce a CLEAR certificate;
 * these queries may return INDETERMINATE. Scene queries also include the
 * accumulated FK and local-transform error allowances for attached shapes.
 * Complete geometry, scene/FK and path proof coverage remains an acceptance requirement.
 */
nc_collision_status nc_shapes_collide(const nc_shape *a, const nc_pose *world_a, const nc_shape *b,
                                      const nc_pose *world_b, nc_collision_workspace *workspace);
nc_collision_status nc_scene_check(const nc_model *model, const nc_scene *scene,
                                   const double q[NC_IK_MAX_DOF], nc_ik_workspace *kinematics,
                                   nc_collision_workspace *geometry, uint32_t *pair_index);

typedef enum {
    NC_PATH_CLEAR = 0,
    NC_PATH_BLOCKED,
    NC_PATH_INVALID,
    NC_PATH_BUDGET,
    NC_PATH_INDETERMINATE
} nc_path_status;
typedef struct {
    uint32_t steps, checked, failing_sample, failing_pair;
    nc_collision_status collision;
} nc_path_result;
/* Includes both endpoints and never coarsens spacing to fit the budget.
 * A detected contact returns BLOCKED; an uncertain sample, unsupported shape
 * or unverified interval returns INDETERMINATE. Malformed input returns INVALID.
 * Successful samples alone do not certify a continuous path: with any collision
 * pairs this implementation returns INDETERMINATE even if all samples are clear.
 * CLEAR is currently possible only for a valid scene with no collision pairs
 * (the caller explicitly requested no collision restrictions).
 * result.collision describes the last sampled configuration, not the intervals.
 * When checked is zero, collision is NC_COLLISION_INDETERMINATE.
 */
nc_path_status nc_path_check(const nc_model *model, const nc_scene *scene,
                             const double start[NC_IK_MAX_DOF], const double goal[NC_IK_MAX_DOF],
                             const double max_step[NC_IK_MAX_DOF], uint32_t budget,
                             nc_ik_workspace *kinematics, nc_collision_workspace *geometry,
                             nc_path_result *result);

#ifdef __cplusplus
}
#endif
#endif
