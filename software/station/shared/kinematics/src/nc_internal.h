#ifndef NC_INTERNAL_H
#define NC_INTERNAL_H
#include "nc_ik.h"
#include "nc_libm.h"

/*@ logic real pose_row_inner{L}(nc_pose *p, integer i, integer j) =
        (real)p->r[3*i]*p->r[3*j] + (real)p->r[3*i+1]*p->r[3*j+1] +
        (real)p->r[3*i+2]*p->r[3*j+2];
    logic real pose_determinant{L}(nc_pose *p) =
        (real)p->r[0]*((real)p->r[4]*p->r[8]-(real)p->r[5]*p->r[7]) +
        (real)p->r[1]*((real)p->r[5]*p->r[6]-(real)p->r[3]*p->r[8]) +
        (real)p->r[2]*((real)p->r[3]*p->r[7]-(real)p->r[4]*p->r[6]);
    predicate pose_bounded{L}(nc_pose *p) =
        (\forall integer k; 0 <= k < 9 ==> \is_finite(p->r[k]) && -2.0 <= p->r[k] <= 2.0) &&
        (\forall integer k; 0 <= k < 3 ==> \is_finite(p->p[k]) && -1e6 <= p->p[k] <= 1e6);
    predicate pose_quality{L}(nc_pose *p) = pose_bounded(p) &&
        (\forall integer k; 0 <= k < 9 ==> -1.01 <= p->r[k] <= 1.01) &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
            \abs(pose_row_inner(p,i,j) - (i == j ? 1 : 0)) <= 1.00000001e-6) &&
        pose_determinant(p) > 0.0;
*/

/*@ predicate joint_quality{L}(nc_joint *j) = pose_quality(&j->origin) &&
        \is_finite(j->axis[0]) && \is_finite(j->axis[1]) && \is_finite(j->axis[2]) &&
        -2.0 <= j->axis[0] <= 2.0 && -2.0 <= j->axis[1] <= 2.0 && -2.0 <= j->axis[2] <= 2.0 &&
        \abs((real)j->axis[0]*j->axis[0]+(real)j->axis[1]*j->axis[1]+(real)j->axis[2]*j->axis[2]-1.0) <= 1.00000001e-6 &&
        \is_finite(j->lower) && \is_finite(j->upper) && -1e6 <= j->lower <= j->upper <= 1e6 &&
        (j->kind == NC_REVOLUTE || j->kind == NC_PRISMATIC);
    predicate model_quality{L}(nc_model *m) = 1 <= m->count <= 16 && pose_quality(&m->tip) &&
        (\forall integer i; 0 <= i < m->count ==> joint_quality(&m->joints[i]));
*/

/*@ predicate fk_cache_initialized{L}(nc_ik_workspace *w, integer count) =
        \forall integer j; 0 <= j < count ==>
            \initialized(w->links+j) && \initialized(w->axes[j]+(0..2)) &&
            \initialized(w->origins[j]+(0..2));
    predicate rotation_bounded{L}(nc_pose *pose, real bound) =
        \forall integer k; 0 <= k < 9 ==>
            \is_finite(pose->r[k]) && -bound <= pose->r[k] <= bound;
*/

double nc_clamp(double x, double low, double high);
double nc_dot(const double a[3], const double b[3]);
void nc_cross(const double a[3], const double b[3], double out[3]);
double nc_norm(const double a[3]);
void nc_normalize_axis(const double axis[3], double out[3]);
void nc_rodrigues(const double axis[3], double c, double s, nc_pose *out);
double nc_upper_add(double a, double b);
double nc_upper_mul(double a, double b);
double nc_upper_norm(const double v[3]);
double nc_chord_angle_bound(double chord);
double nc_pose_rotation_bound(const nc_pose *pose);
int nc_pose_error_bound(const nc_model *model, const double q[NC_IK_MAX_DOF], const nc_pose *target,
                        const nc_pose *actual, double *position, double *angle);
int nc_box_step(uint32_t n, nc_ik_workspace *workspace);
void nc_rotate(const nc_pose *pose, const double v[3], double out[3]);
void nc_compose(const nc_pose *a, const nc_pose *b, nc_pose *out);
int nc_vector_finite(const double *v, uint32_t count);
int nc_configuration_valid(const nc_model *model, const double q[NC_IK_MAX_DOF]);
uint32_t nc_path_steps(uint32_t count, const double *start, const double *goal,
                       const double *max_step, uint32_t budget);
void nc_path_interpolate(uint32_t count, const double *start, const double *goal, uint32_t index,
                         uint32_t steps, double *out);
int nc_geometry_pose_budget(const nc_model *model, const double q[NC_IK_MAX_DOF], uint32_t count,
                            const nc_pose *local, double *rotation, double *position);
#endif
