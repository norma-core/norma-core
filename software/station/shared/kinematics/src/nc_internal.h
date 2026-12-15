#ifndef NC_INTERNAL_H
#define NC_INTERNAL_H
#include "nc_ik.h"
#include "nc_libm.h"
#include "nc_trig.h"

/* Exact decimal forms of binary64 constants: WP cannot decode hexadecimal
 * floating literals such as the DBL_EPSILON and DBL_MAX macros. */
#define NC_EPSILON 2.220446049250313080847263336181640625e-16
#define NC_HALF_EPSILON_ROOT 1.490116119384765625e-08
#define NC_DOUBLE_MAX                                                                              \
    179769313486231570814527423731704356798070567525844996598917476803157260780028538760589558632766878171540458953514382464234321326889464182768467546703537516986049910576551282076245490090389328944075868508455133942304583236903222948165808559332123348274797826204144723168738177180919299881250404026184124858368.0

/*@ predicate pose_initialization_frame{Before,After}(nc_pose *out) =
      \forall char *p; \initialized{Before}(p) ==>
        \initialized{After}(p);
    predicate pose_numeric_frame{Before,After}(nc_pose *out) =
      \forall double *p; \valid_read{Before}(p) && \separated(p,out) ==>
        (\at(\is_finite(*p),After) <==> \at(\is_finite(*p),Before)) &&
        \at((real)*p,After) == \at((real)*p,Before);
*/

/*@ predicate vector3_initialization_frame{Before,After}(double *out) =
      \forall char *p; \initialized{Before}(p) ==>
        \initialized{After}(p);
    predicate vector3_numeric_frame{Before,After}(double *out) =
      \forall double *p; \separated(p,out+(0..2)) ==>
        (\at(\is_finite(*p),After) <==> \at(\is_finite(*p),Before)) &&
        \at((real)*p,After) == \at((real)*p,Before);
*/

/*@ predicate fk_model_initialized{L}(nc_model *m, integer n) =
      0 <= n <= 16 && \initialized(&m->count) && \initialized(&m->tip) &&
      \initialized(m->joints+(0..n-1)) &&
      (\forall integer j; 0 <= j < n ==> \initialized(m->joints[j].axis+(0..2)));
    predicate fk_configuration_initialized{L}(double *q, integer n) =
      0 <= n <= 16 && \initialized(q+(0..n-1));
*/

/*@ check lemma pose_frame_model_initialization{L1,L2}: \forall nc_model *m, nc_pose *out, integer n;
      pose_initialization_frame{L1,L2}(out) && fk_model_initialized{L1}(m,n) ==>
        fk_model_initialized{L2}(m,n);
*/
/*@ check lemma pose_frame_configuration_initialization{L1,L2}: \forall double *q, nc_pose *out, integer n;
      pose_initialization_frame{L1,L2}(out) && fk_configuration_initialized{L1}(q,n) ==>
        fk_configuration_initialized{L2}(q,n);
*/
/*@ check lemma pose_frame_pose_initialization{L1,L2}: \forall nc_pose *p, nc_pose *out;
      pose_initialization_frame{L1,L2}(out) && \initialized{L1}(p) ==>
        \initialized{L2}(p);
*/
/*@ check lemma vector3_frame_model_initialization{L1,L2}: \forall nc_model *m, double *out, integer n;
      vector3_initialization_frame{L1,L2}(out) && fk_model_initialized{L1}(m,n) ==>
        fk_model_initialized{L2}(m,n);
*/
/*@ check lemma vector3_frame_configuration_initialization{L1,L2}: \forall double *q, double *out, integer n;
      vector3_initialization_frame{L1,L2}(out) && fk_configuration_initialized{L1}(q,n) ==>
        fk_configuration_initialized{L2}(q,n);
*/
/*@ check lemma vector3_frame_pose_initialization{L1,L2}: \forall nc_pose *p, double *out;
      vector3_initialization_frame{L1,L2}(out) && \initialized{L1}(p) ==>
        \initialized{L2}(p);
*/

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

/*@ logic real acceptance_row_inner{L}(nc_pose *p, integer i, integer j) =
        (real)p->r[3*i]*p->r[3*j] + (real)p->r[3*i+1]*p->r[3*j+1] +
        (real)p->r[3*i+2]*p->r[3*j+2];
*/

/*@ predicate acceptance_pose_domain{L}(nc_pose *p) =
        (\forall integer k; 0 <= k < 9 ==> \is_finite(p->r[k]) && -2 <= p->r[k] <= 2) &&
        (\forall integer k; 0 <= k < 3 ==> \is_finite(p->p[k]) && -1e6 <= p->p[k] <= 1e6) &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
            \abs(acceptance_row_inner(p,i,j)-(i==j ? 1 : 0)) <= 1.00000001e-6);
    predicate acceptance_actual_domain{L}(nc_pose *p) =
        (\forall integer k; 0 <= k < 9 ==> \is_finite(p->r[k]) && -2 <= p->r[k] <= 2) &&
        (\forall integer k; 0 <= k < 3 ==> \is_finite(p->p[k]) && -1e9 <= p->p[k] <= 1e9);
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

/*@ predicate translation_bounded{L}(nc_pose *pose, real bound) =
        \forall integer k; 0 <= k < 3 ==>
            \is_finite(pose->p[k]) && -bound <= pose->p[k] <= bound;
*/
/*@ check lemma pose_frame_rotation_bound{L1,L2}: \forall nc_pose *p, nc_pose *out, real bound;
      (\forall integer k; 0 <= k < 9 ==> \at(\valid_read(&p->r[k]),L1)) && \separated(p,out) && pose_numeric_frame{L1,L2}(out) &&
      rotation_bounded{L1}(p,bound) ==> rotation_bounded{L2}(p,bound);
*/
/*@ check lemma pose_frame_translation_bound{L1,L2}: \forall nc_pose *p, nc_pose *out, real bound;
      (\forall integer k; 0 <= k < 3 ==> \at(\valid_read(&p->p[k]),L1)) && \separated(p,out) && pose_numeric_frame{L1,L2}(out) &&
      translation_bounded{L1}(p,bound) ==> translation_bounded{L2}(p,bound);
*/
/*@ check lemma vector3_frame_rotation_bound{L1,L2}: \forall nc_pose *p, double *out, real bound;
      \separated(p,out+(0..2)) && vector3_numeric_frame{L1,L2}(out) &&
      rotation_bounded{L1}(p,bound) ==> rotation_bounded{L2}(p,bound);
*/
/*@ check lemma vector3_frame_translation_bound{L1,L2}: \forall nc_pose *p, double *out, real bound;
      \separated(p,out+(0..2)) && vector3_numeric_frame{L1,L2}(out) &&
      translation_bounded{L1}(p,bound) ==> translation_bounded{L2}(p,bound);
*/

double nc_clamp(double x, double low, double high);
/*@ logic double cross_binary64_component(double a, double b, double c, double d) =
      \sub_double(\mul_double(a,b),\mul_double(c,d));
*/
/*@ logic double dot_binary64{L}(double *a,double *b) =
      \add_double(\add_double(\mul_double(a[0],b[0]),\mul_double(a[1],b[1])),
                  \mul_double(a[2],b[2]));
*/
/*@ terminates \true; exits \false; */
double nc_dot(const double a[3], const double b[3]);
void nc_cross(const double a[3], const double b[3], double out[3]);
/*@ terminates \true; exits \false; */
double nc_norm(const double a[3]);
/*@ terminates \true; exits \false; */
void nc_normalize_axis(const double axis[3], double out[3]);
void nc_rodrigues(const double axis[3], double c, double s, nc_pose *out);
double nc_upper_add(double a, double b);
double nc_upper_mul(double a, double b);
double nc_upper_norm(const double v[3]);
double nc_chord_angle_bound(double chord);
int nc_pose_error_bound(const nc_model *model, const double q[NC_IK_MAX_DOF], const nc_pose *target,
                        const nc_pose *actual, double *position, double *angle);
int nc_box_step(uint32_t n, nc_ik_workspace *workspace);
/*@ terminates \true; exits \false; */
void nc_rotate(const nc_pose *pose, const double v[3], double out[3]);
/*@ terminates \true; exits \false; */
void nc_compose(const nc_pose *a, const nc_pose *b, nc_pose *out);
/* Used by the motion check after nc_scene_check has validated the model and the shapes.
 * nc_place_shape also bounds the rotation and position error of the pose. */
int nc_place_shape(const nc_model *model, const nc_shape *shape, const double q[NC_IK_MAX_DOF],
                   const nc_ik_workspace *workspace, nc_pose *out, double allowance[2]);
/* Upper bounds on max(d.x) over a plus max(-d.x) over b, and on the size of b. */
int nc_pair_projection(const nc_shape *a, const nc_pose *a_pose, const double a_allowance[2],
                       const nc_shape *b, const nc_pose *b_pose, const double b_allowance[2],
                       const double d[3], double *sum, double *radius);
/* Upper bound on a + b for either sign. nc_upper_add requires nonnegative operands. */
double nc_signed_upper_add(double a, double b);
int nc_vector_finite(const double *v, uint32_t count);
int nc_configuration_valid(const nc_model *model, const double q[NC_IK_MAX_DOF]);
uint32_t nc_path_steps(uint32_t count, const double *start, const double *goal,
                       const double *max_step, uint32_t budget);
void nc_path_interpolate(uint32_t count, const double *start, const double *goal, uint32_t index,
                         uint32_t steps, double *out);
double nc_pose_rotation_bound(const nc_pose *pose);

int nc_geometry_pose_budget(const nc_model *model, const double q[NC_IK_MAX_DOF], uint32_t count,
                            const nc_pose *local, double *rotation, double *position);

/* Value certificates record represented binary64 values, not ideal execution. */
/*@ predicate fk_trace_compose(nc_pose a, nc_pose b, nc_pose c) =
      \abs((real)c.r[0]-((real)a.r[0]*b.r[0]+(real)a.r[1]*b.r[3]+(real)a.r[2]*b.r[6])) <= 4e-16*(\abs((real)a.r[0]*b.r[0])+\abs((real)a.r[1]*b.r[3])+\abs((real)a.r[2]*b.r[6]))+1e-322 &&
      \abs((real)c.r[1]-((real)a.r[0]*b.r[1]+(real)a.r[1]*b.r[4]+(real)a.r[2]*b.r[7])) <= 4e-16*(\abs((real)a.r[0]*b.r[1])+\abs((real)a.r[1]*b.r[4])+\abs((real)a.r[2]*b.r[7]))+1e-322 &&
      \abs((real)c.r[2]-((real)a.r[0]*b.r[2]+(real)a.r[1]*b.r[5]+(real)a.r[2]*b.r[8])) <= 4e-16*(\abs((real)a.r[0]*b.r[2])+\abs((real)a.r[1]*b.r[5])+\abs((real)a.r[2]*b.r[8]))+1e-322 &&
      \abs((real)c.p[0]-((real)a.p[0]+(real)a.r[0]*b.p[0]+(real)a.r[1]*b.p[1]+(real)a.r[2]*b.p[2])) <= 5e-16*(\abs((real)a.p[0])+\abs((real)a.r[0]*b.p[0])+\abs((real)a.r[1]*b.p[1])+\abs((real)a.r[2]*b.p[2]))+1e-322 &&
      \abs((real)c.r[3]-((real)a.r[3]*b.r[0]+(real)a.r[4]*b.r[3]+(real)a.r[5]*b.r[6])) <= 4e-16*(\abs((real)a.r[3]*b.r[0])+\abs((real)a.r[4]*b.r[3])+\abs((real)a.r[5]*b.r[6]))+1e-322 &&
      \abs((real)c.r[4]-((real)a.r[3]*b.r[1]+(real)a.r[4]*b.r[4]+(real)a.r[5]*b.r[7])) <= 4e-16*(\abs((real)a.r[3]*b.r[1])+\abs((real)a.r[4]*b.r[4])+\abs((real)a.r[5]*b.r[7]))+1e-322 &&
      \abs((real)c.r[5]-((real)a.r[3]*b.r[2]+(real)a.r[4]*b.r[5]+(real)a.r[5]*b.r[8])) <= 4e-16*(\abs((real)a.r[3]*b.r[2])+\abs((real)a.r[4]*b.r[5])+\abs((real)a.r[5]*b.r[8]))+1e-322 &&
      \abs((real)c.p[1]-((real)a.p[1]+(real)a.r[3]*b.p[0]+(real)a.r[4]*b.p[1]+(real)a.r[5]*b.p[2])) <= 5e-16*(\abs((real)a.p[1])+\abs((real)a.r[3]*b.p[0])+\abs((real)a.r[4]*b.p[1])+\abs((real)a.r[5]*b.p[2]))+1e-322 &&
      \abs((real)c.r[6]-((real)a.r[6]*b.r[0]+(real)a.r[7]*b.r[3]+(real)a.r[8]*b.r[6])) <= 4e-16*(\abs((real)a.r[6]*b.r[0])+\abs((real)a.r[7]*b.r[3])+\abs((real)a.r[8]*b.r[6]))+1e-322 &&
      \abs((real)c.r[7]-((real)a.r[6]*b.r[1]+(real)a.r[7]*b.r[4]+(real)a.r[8]*b.r[7])) <= 4e-16*(\abs((real)a.r[6]*b.r[1])+\abs((real)a.r[7]*b.r[4])+\abs((real)a.r[8]*b.r[7]))+1e-322 &&
      \abs((real)c.r[8]-((real)a.r[6]*b.r[2]+(real)a.r[7]*b.r[5]+(real)a.r[8]*b.r[8])) <= 4e-16*(\abs((real)a.r[6]*b.r[2])+\abs((real)a.r[7]*b.r[5])+\abs((real)a.r[8]*b.r[8]))+1e-322 &&
      \abs((real)c.p[2]-((real)a.p[2]+(real)a.r[6]*b.p[0]+(real)a.r[7]*b.p[1]+(real)a.r[8]*b.p[2])) <= 5e-16*(\abs((real)a.p[2])+\abs((real)a.r[6]*b.p[0])+\abs((real)a.r[7]*b.p[1])+\abs((real)a.r[8]*b.p[2]))+1e-322;
    predicate fk_trace_identity(nc_pose p) =
      p.r[0] == 1 && p.r[1] == 0 && p.r[2] == 0 && p.r[3] == 0 && p.r[4] == 1 && p.r[5] == 0 && p.r[6] == 0 && p.r[7] == 0 && p.r[8] == 1 && p.p[0] == 0 && p.p[1] == 0 && p.p[2] == 0;
    predicate fk_trace_equal(nc_pose a, nc_pose b) =
      (real)a.r[0] == b.r[0] &&
      (real)a.r[1] == b.r[1] &&
      (real)a.r[2] == b.r[2] &&
      (real)a.r[3] == b.r[3] &&
      (real)a.r[4] == b.r[4] &&
      (real)a.r[5] == b.r[5] &&
      (real)a.r[6] == b.r[6] &&
      (real)a.r[7] == b.r[7] &&
      (real)a.r[8] == b.r[8] &&
      (real)a.p[0] == b.p[0] &&
      (real)a.p[1] == b.p[1] &&
      (real)a.p[2] == b.p[2];
    predicate fk_trace_axis(real a, real b, real c, real x, real y, real z) =
      -1.01 <= x <= 1.01 && -1.01 <= y <= 1.01 && -1.01 <= z <= 1.01 &&
      \abs(x-a/\sqrt(a*a+b*b+c*c)) <= 4e-15 &&
      \abs(y-b/\sqrt(a*a+b*b+c*c)) <= 4e-15 &&
      \abs(z-c/\sqrt(a*a+b*b+c*c)) <= 4e-15;
*/
/*@ predicate fk_trace_transport(nc_pose a,nc_pose b,nc_pose c,
        nc_pose x,nc_pose y,nc_pose z) =
      fk_trace_compose(a,b,c) && fk_trace_equal(a,x) &&
      fk_trace_equal(b,y) && fk_trace_equal(c,z);
*/
/*@ check lemma trace_identity_projection{L}: \forall nc_pose *p;
      (p->r[0] == 1 && p->r[1] == 0 && p->r[2] == 0 && p->r[3] == 0 && p->r[4] == 1 && p->r[5] == 0 && p->r[6] == 0 && p->r[7] == 0 && p->r[8] == 1 && p->p[0] == 0 && p->p[1] == 0 && p->p[2] == 0) ==> fk_trace_identity(*p);
*/
/*@ check lemma trace_composition_projection{Before,After}: \forall nc_pose *a,*b,*c;
      (\abs((real)\at(c->r[0],After)-((real)\at(a->r[0],Before)*\at(b->r[0],Before)+(real)\at(a->r[1],Before)*\at(b->r[3],Before)+(real)\at(a->r[2],Before)*\at(b->r[6],Before))) <= 4e-16*(\abs((real)\at(a->r[0],Before)*\at(b->r[0],Before))+\abs((real)\at(a->r[1],Before)*\at(b->r[3],Before))+\abs((real)\at(a->r[2],Before)*\at(b->r[6],Before)))+1e-322 &&
      \abs((real)\at(c->r[1],After)-((real)\at(a->r[0],Before)*\at(b->r[1],Before)+(real)\at(a->r[1],Before)*\at(b->r[4],Before)+(real)\at(a->r[2],Before)*\at(b->r[7],Before))) <= 4e-16*(\abs((real)\at(a->r[0],Before)*\at(b->r[1],Before))+\abs((real)\at(a->r[1],Before)*\at(b->r[4],Before))+\abs((real)\at(a->r[2],Before)*\at(b->r[7],Before)))+1e-322 &&
      \abs((real)\at(c->r[2],After)-((real)\at(a->r[0],Before)*\at(b->r[2],Before)+(real)\at(a->r[1],Before)*\at(b->r[5],Before)+(real)\at(a->r[2],Before)*\at(b->r[8],Before))) <= 4e-16*(\abs((real)\at(a->r[0],Before)*\at(b->r[2],Before))+\abs((real)\at(a->r[1],Before)*\at(b->r[5],Before))+\abs((real)\at(a->r[2],Before)*\at(b->r[8],Before)))+1e-322 &&
      \abs((real)\at(c->p[0],After)-((real)\at(a->p[0],Before)+(real)\at(a->r[0],Before)*\at(b->p[0],Before)+(real)\at(a->r[1],Before)*\at(b->p[1],Before)+(real)\at(a->r[2],Before)*\at(b->p[2],Before))) <= 5e-16*(\abs((real)\at(a->p[0],Before))+\abs((real)\at(a->r[0],Before)*\at(b->p[0],Before))+\abs((real)\at(a->r[1],Before)*\at(b->p[1],Before))+\abs((real)\at(a->r[2],Before)*\at(b->p[2],Before)))+1e-322 &&
      \abs((real)\at(c->r[3],After)-((real)\at(a->r[3],Before)*\at(b->r[0],Before)+(real)\at(a->r[4],Before)*\at(b->r[3],Before)+(real)\at(a->r[5],Before)*\at(b->r[6],Before))) <= 4e-16*(\abs((real)\at(a->r[3],Before)*\at(b->r[0],Before))+\abs((real)\at(a->r[4],Before)*\at(b->r[3],Before))+\abs((real)\at(a->r[5],Before)*\at(b->r[6],Before)))+1e-322 &&
      \abs((real)\at(c->r[4],After)-((real)\at(a->r[3],Before)*\at(b->r[1],Before)+(real)\at(a->r[4],Before)*\at(b->r[4],Before)+(real)\at(a->r[5],Before)*\at(b->r[7],Before))) <= 4e-16*(\abs((real)\at(a->r[3],Before)*\at(b->r[1],Before))+\abs((real)\at(a->r[4],Before)*\at(b->r[4],Before))+\abs((real)\at(a->r[5],Before)*\at(b->r[7],Before)))+1e-322 &&
      \abs((real)\at(c->r[5],After)-((real)\at(a->r[3],Before)*\at(b->r[2],Before)+(real)\at(a->r[4],Before)*\at(b->r[5],Before)+(real)\at(a->r[5],Before)*\at(b->r[8],Before))) <= 4e-16*(\abs((real)\at(a->r[3],Before)*\at(b->r[2],Before))+\abs((real)\at(a->r[4],Before)*\at(b->r[5],Before))+\abs((real)\at(a->r[5],Before)*\at(b->r[8],Before)))+1e-322 &&
      \abs((real)\at(c->p[1],After)-((real)\at(a->p[1],Before)+(real)\at(a->r[3],Before)*\at(b->p[0],Before)+(real)\at(a->r[4],Before)*\at(b->p[1],Before)+(real)\at(a->r[5],Before)*\at(b->p[2],Before))) <= 5e-16*(\abs((real)\at(a->p[1],Before))+\abs((real)\at(a->r[3],Before)*\at(b->p[0],Before))+\abs((real)\at(a->r[4],Before)*\at(b->p[1],Before))+\abs((real)\at(a->r[5],Before)*\at(b->p[2],Before)))+1e-322 &&
      \abs((real)\at(c->r[6],After)-((real)\at(a->r[6],Before)*\at(b->r[0],Before)+(real)\at(a->r[7],Before)*\at(b->r[3],Before)+(real)\at(a->r[8],Before)*\at(b->r[6],Before))) <= 4e-16*(\abs((real)\at(a->r[6],Before)*\at(b->r[0],Before))+\abs((real)\at(a->r[7],Before)*\at(b->r[3],Before))+\abs((real)\at(a->r[8],Before)*\at(b->r[6],Before)))+1e-322 &&
      \abs((real)\at(c->r[7],After)-((real)\at(a->r[6],Before)*\at(b->r[1],Before)+(real)\at(a->r[7],Before)*\at(b->r[4],Before)+(real)\at(a->r[8],Before)*\at(b->r[7],Before))) <= 4e-16*(\abs((real)\at(a->r[6],Before)*\at(b->r[1],Before))+\abs((real)\at(a->r[7],Before)*\at(b->r[4],Before))+\abs((real)\at(a->r[8],Before)*\at(b->r[7],Before)))+1e-322 &&
      \abs((real)\at(c->r[8],After)-((real)\at(a->r[6],Before)*\at(b->r[2],Before)+(real)\at(a->r[7],Before)*\at(b->r[5],Before)+(real)\at(a->r[8],Before)*\at(b->r[8],Before))) <= 4e-16*(\abs((real)\at(a->r[6],Before)*\at(b->r[2],Before))+\abs((real)\at(a->r[7],Before)*\at(b->r[5],Before))+\abs((real)\at(a->r[8],Before)*\at(b->r[8],Before)))+1e-322 &&
      \abs((real)\at(c->p[2],After)-((real)\at(a->p[2],Before)+(real)\at(a->r[6],Before)*\at(b->p[0],Before)+(real)\at(a->r[7],Before)*\at(b->p[1],Before)+(real)\at(a->r[8],Before)*\at(b->p[2],Before))) <= 5e-16*(\abs((real)\at(a->p[2],Before))+\abs((real)\at(a->r[6],Before)*\at(b->p[0],Before))+\abs((real)\at(a->r[7],Before)*\at(b->p[1],Before))+\abs((real)\at(a->r[8],Before)*\at(b->p[2],Before)))+1e-322) ==> fk_trace_compose(\at(*a,Before),\at(*b,Before),\at(*c,After));
*/
/*@ check lemma trace_pose_numeric_frame{Before,After}: \forall nc_pose *changed,*p;
      pose_numeric_frame{Before,After}(changed) && \valid_read{Before}(p) &&
      \separated(p,changed) ==>
      fk_trace_equal(\at(*p,Before),\at(*p,After));
*/
/*@ check lemma trace_vector_numeric_frame{Before,After}: \forall double *changed,nc_pose *p;
      vector3_numeric_frame{Before,After}(changed) && \valid_read{Before}(p) &&
      \separated(p,changed+(0..2)) ==>
      fk_trace_equal(\at(*p,Before),\at(*p,After));
*/
/*@ check lemma trace_compose_congruence: \forall nc_pose a,b,c,x,y,z;
      fk_trace_equal(a,x) && fk_trace_equal(b,y) && fk_trace_equal(c,z) &&
      fk_trace_compose(a,b,c) ==> fk_trace_compose(x,y,z);
*/
/*@ check lemma trace_compose_right_equal: \forall nc_pose a,b,c,y,z;
      fk_trace_equal(b,y) && fk_trace_equal(c,z) &&
      fk_trace_compose(a,b,c) ==> fk_trace_compose(a,y,z);
*/
/*@ check lemma trace_equal_symmetric: \forall nc_pose a,b;
      fk_trace_equal(a,b) ==> fk_trace_equal(b,a);
*/
/*@ check lemma trace_equal_transitive: \forall nc_pose a,b,c;
      fk_trace_equal(a,b) && fk_trace_equal(b,c) ==> fk_trace_equal(a,c);
*/

/*@ check lemma trace_workspace_axes_member{L}: \forall nc_ik_workspace *w,integer j,k;
      \valid_read{L}(w) && 0 <= j < 16 && 0 <= k < 3 ==> \valid_read{L}(&w->axes[j][k]);
*/
#endif

int nc_box_step_seeded(uint32_t n, nc_ik_workspace *w, const int guess[NC_IK_MAX_DOF]);

/*@ predicate control_model_init{L}(nc_model *m) =
        \initialized(&m->count) && (1 <= m->count <= 16 ==>
        \initialized(&m->tip) && \initialized(m->joints+(0..m->count-1)) &&
        (\forall integer j; 0 <= j < m->count ==> \initialized(m->joints[j].axis+(0..2))));
    predicate control_options_init{L}(nc_ik_options *o, integer n) =
        \initialized(&o->max_iterations) && \initialized(&o->position_tolerance) &&
        \initialized(&o->angle_tolerance) && \initialized(&o->orientation_scale) &&
        \initialized(&o->damping) && \initialized(&o->position_only) &&
        \initialized(o->max_step+(0..n-1));
    predicate control_options_quality{L}(nc_ik_options *o, integer n) =
        1 <= o->max_iterations <= 4096 &&
        \is_finite(o->position_tolerance) && 0 < o->position_tolerance <= 1 &&
        \is_finite(o->angle_tolerance) && 0 < o->angle_tolerance <= (double)3.141592653589794 &&
        \is_finite(o->orientation_scale) && 0 < o->orientation_scale <= 1e6 &&
        \is_finite(o->damping) && (double)1e-12 <= o->damping <= 1e12 &&
        (o->position_only == 0 || o->position_only == 1) &&
        (\forall integer j; 0 <= j < n ==>
            \is_finite(o->max_step[j]) && 0 < o->max_step[j] <= 1e6);
    predicate control_out_init{L}(nc_ik_result *out) =
        \initialized(out->q+(0..15)) && \initialized(&out->position_error) &&
        \initialized(&out->angle_error) && \initialized(&out->iterations) && \initialized(&out->status);
    predicate control_q_limits{L}(nc_model *m, double *q, integer n) =
        \forall integer j; 0 <= j < n ==> \is_finite(q[j]) &&
            m->joints[j].lower <= q[j] <= m->joints[j].upper;
    predicate control_q_domain{L}(double *q, integer n) =
        \forall integer j; 0 <= j < n ==> \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
*/

/*@ check lemma normalization_result_init_monotone{L1,L2}:
      \forall nc_ik_result *r;
      \valid_read{L1}(r) &&
      (\forall char *p; \valid_read{L1}(p) && \initialized{L1}(p) ==> \initialized{L2}(p)) &&
      control_out_init{L1}(r) ==> control_out_init{L2}(r);
*/

/*@ predicate jacobian_cache{L}(nc_ik_workspace *w, integer n) =
      0 <= n <= 16 && \initialized(w->end.p+(0..2)) &&
      (\forall integer k; 0 <= k < 3 ==>
        \is_finite(w->end.p[k]) && -1e30 <= w->end.p[k] <= 1e30) &&
      (\forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
        \initialized(&w->origins[j][k]) && \initialized(&w->axes[j][k]) &&
        \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30 &&
        \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30);
*/
/*@ logic real jacobian_cross{L}(nc_ik_workspace *w, integer j, integer k) =
      (real)w->axes[j][(k+1)%3] *
          ((real)w->end.p[(k+2)%3] - w->origins[j][(k+2)%3]) -
      (real)w->axes[j][(k+2)%3] *
          ((real)w->end.p[(k+1)%3] - w->origins[j][(k+1)%3]);
    logic real jacobian_cross_budget{L}(nc_ik_workspace *w, integer j, integer k) =
      1e-15 * (
        \abs((real)w->axes[j][(k+1)%3]) *
          (\abs((real)w->end.p[(k+2)%3]) + \abs((real)w->origins[j][(k+2)%3])) +
        \abs((real)w->axes[j][(k+2)%3]) *
          (\abs((real)w->end.p[(k+1)%3]) + \abs((real)w->origins[j][(k+1)%3]))) + 1e-290;
    predicate geometric_values{L}(nc_model *m, nc_ik_options *o,
        nc_ik_workspace *w, integer j, integer k, double linear, double angular) =
      \is_finite(linear) && -1.9e61 <= linear <= 1.9e61 &&
      \is_finite(angular) && -1.1e36 <= angular <= 1.1e36 &&
      (m->joints[j].kind == NC_PRISMATIC ==>
        linear == w->axes[j][k] && angular == 0.0) &&
      (m->joints[j].kind == NC_REVOLUTE ==>
        \abs((real)linear - jacobian_cross(w,j,k)) <=
          jacobian_cross_budget(w,j,k) &&
        \abs((real)angular -
            (o->position_only ? 0 : (real)o->orientation_scale) * w->axes[j][k]) <=
          1.12e-16 * \abs((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[j][k]) + 1e-323);
    predicate geometric_column{L}(nc_model *m, nc_ik_options *o,
                                    nc_ik_workspace *w, integer j, integer k) =
      \initialized(&w->jacobian[k][j]) && \initialized(&w->jacobian[k+3][j]) &&
      \is_finite(w->jacobian[k][j]) && -1.9e61 <= w->jacobian[k][j] <= 1.9e61 &&
      \is_finite(w->jacobian[k+3][j]) && -1.1e36 <= w->jacobian[k+3][j] <= 1.1e36 &&
      (m->joints[j].kind == NC_PRISMATIC ==>
        w->jacobian[k][j] == w->axes[j][k] && w->jacobian[k+3][j] == 0.0) &&
      (m->joints[j].kind == NC_REVOLUTE ==>
        \abs((real)w->jacobian[k][j] - jacobian_cross(w,j,k)) <=
          jacobian_cross_budget(w,j,k) &&
        \abs((real)w->jacobian[k+3][j] -
            (o->position_only ? 0 : (real)o->orientation_scale) * w->axes[j][k]) <=
          1.12e-16 * \abs((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[j][k]) + 1e-323);
*/

/*@
    check lemma jacobian_cross_component_0{L}:
      \forall nc_ik_workspace *w, integer j;
        jacobian_cross(w,j,0) ==
          (real)w->axes[j][1] * ((real)w->end.p[2] - w->origins[j][2]) -
          (real)w->axes[j][2] * ((real)w->end.p[1] - w->origins[j][1]);
    check lemma jacobian_budget_component_0{L}:
      \forall nc_ik_workspace *w, integer j;
        jacobian_cross_budget(w,j,0) ==
          1e-15 * (\abs((real)w->axes[j][1]) *
            (\abs((real)w->end.p[2]) + \abs((real)w->origins[j][2])) +
            \abs((real)w->axes[j][2]) *
            (\abs((real)w->end.p[1]) + \abs((real)w->origins[j][1]))) + 1e-290;
    check lemma jacobian_cross_component_1{L}:
      \forall nc_ik_workspace *w, integer j;
        jacobian_cross(w,j,1) ==
          (real)w->axes[j][2] * ((real)w->end.p[0] - w->origins[j][0]) -
          (real)w->axes[j][0] * ((real)w->end.p[2] - w->origins[j][2]);
    check lemma jacobian_budget_component_1{L}:
      \forall nc_ik_workspace *w, integer j;
        jacobian_cross_budget(w,j,1) ==
          1e-15 * (\abs((real)w->axes[j][2]) *
            (\abs((real)w->end.p[0]) + \abs((real)w->origins[j][0])) +
            \abs((real)w->axes[j][0]) *
            (\abs((real)w->end.p[2]) + \abs((real)w->origins[j][2]))) + 1e-290;
    check lemma jacobian_cross_component_2{L}:
      \forall nc_ik_workspace *w, integer j;
        jacobian_cross(w,j,2) ==
          (real)w->axes[j][0] * ((real)w->end.p[1] - w->origins[j][1]) -
          (real)w->axes[j][1] * ((real)w->end.p[0] - w->origins[j][0]);
    check lemma jacobian_budget_component_2{L}:
      \forall nc_ik_workspace *w, integer j;
        jacobian_cross_budget(w,j,2) ==
          1e-15 * (\abs((real)w->axes[j][0]) *
            (\abs((real)w->end.p[1]) + \abs((real)w->origins[j][1])) +
            \abs((real)w->axes[j][1]) *
            (\abs((real)w->end.p[0]) + \abs((real)w->origins[j][0]))) + 1e-290;
*/

/*@ check lemma jacobian_absolute_product:
      \forall real a,b; \abs(a*b) == \abs(a)*\abs(b);
*/

/*@ predicate jacobian_inputs_equal{A,B}(nc_ik_workspace *w, integer j) =
      \forall integer k; 0 <= k < 3 ==>
        \at((real)w->axes[j][k],A) == \at((real)w->axes[j][k],B) &&
        \at((real)w->origins[j][k],A) == \at((real)w->origins[j][k],B) &&
        \at((real)w->end.p[k],A) == \at((real)w->end.p[k],B);
    check lemma jacobian_cross_frame{A,B}:
      \forall nc_ik_workspace *w, integer j,k;
        0 <= k < 3 && jacobian_inputs_equal{A,B}(w,j) ==>
        jacobian_cross{A}(w,j,k) == jacobian_cross{B}(w,j,k);
    check lemma jacobian_budget_frame{A,B}:
      \forall nc_ik_workspace *w, integer j,k;
        0 <= k < 3 && jacobian_inputs_equal{A,B}(w,j) ==>
        jacobian_cross_budget{A}(w,j,k) == jacobian_cross_budget{B}(w,j,k);
*/

/*@ predicate jacobian_axes_values_frame{A,B}(nc_ik_workspace *w) =
      \at((\forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{A}(&w->axes[j][k]) ==> (real)w->axes[j][k] == \at((real)w->axes[j][k],A)),B);
*/

/*@ predicate jacobian_origins_values_frame{A,B}(nc_ik_workspace *w) =
      \at((\forall integer j,k; 0 <= j < 16 && 0 <= k < 3 &&
      \initialized{A}(&w->origins[j][k]) ==> (real)w->origins[j][k] == \at((real)w->origins[j][k],A)),B);
*/

/*@ predicate jacobian_other_columns_values_frame{A,B}(nc_ik_workspace *w, integer i) =
      \at((\forall integer j,k; 0 <= j < 16 && 0 <= k < 6 && j != i &&
      \initialized{A}(&w->jacobian[k][j]) ==> (real)w->jacobian[k][j] == \at((real)w->jacobian[k][j],A)),B);
*/

/*@ check lemma jacobian_angular_reference_frame{A,B}:
      \forall nc_ik_options *o, nc_ik_workspace *w, integer j,k;
        0 <= k < 3 &&
        \at(o->position_only,A) == \at(o->position_only,B) &&
        \at((real)o->orientation_scale,A) == \at((real)o->orientation_scale,B) &&
        jacobian_inputs_equal{A,B}(w,j) ==>
        \at((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[j][k],A) ==
        \at((o->position_only ? 0 : (real)o->orientation_scale) * w->axes[j][k],B);
    check lemma geometric_values_to_column{A,B}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w,
              integer j,k, double linear,angular;
        0 <= j < 16 && 0 <= k < 3 &&
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
        \at(o->position_only,A) == \at(o->position_only,B) &&
        \at((real)o->orientation_scale,A) == \at((real)o->orientation_scale,B) &&
        jacobian_inputs_equal{A,B}(w,j) &&
        \at(\initialized(&w->jacobian[k][j]),B) &&
        \at(\initialized(&w->jacobian[k+3][j]),B) &&
        \at(\is_finite(w->jacobian[k][j]),B) &&
        \at(\is_finite(w->jacobian[k+3][j]),B) &&
        geometric_values{A}(m,o,w,j,k,linear,angular) &&
        \at((real)w->jacobian[k][j],B) == (real)linear &&
        \at((real)w->jacobian[k+3][j],B) == (real)angular ==>
        geometric_column{B}(m,o,w,j,k);
    check lemma geometric_column_transport{A,B}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w, integer j,k;
        0 <= j < 16 && 0 <= k < 3 &&
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
        \at(o->position_only,A) == \at(o->position_only,B) &&
        \at((real)o->orientation_scale,A) == \at((real)o->orientation_scale,B) &&
        jacobian_inputs_equal{A,B}(w,j) &&
        \at(\initialized(&w->jacobian[k][j]),B) &&
        \at(\initialized(&w->jacobian[k+3][j]),B) &&
        \at(\is_finite(w->jacobian[k][j]),B) &&
        \at(\is_finite(w->jacobian[k+3][j]),B) &&
        geometric_column{A}(m,o,w,j,k) &&
        \at((real)w->jacobian[k][j],B) == \at((real)w->jacobian[k][j],A) &&
        \at((real)w->jacobian[k+3][j],B) == \at((real)w->jacobian[k+3][j],A) ==>
        geometric_column{B}(m,o,w,j,k);
*/

/*@ predicate jacobian_prefix_storage_frame{A,B}(nc_ik_workspace *w, integer count) =
      \at((\forall integer j,k; 0 <= j < count && 0 <= k < 6 &&
        \initialized{A}(&w->jacobian[k][j]) ==>
        \initialized(&w->jacobian[k][j]) &&
        (\is_finite(w->jacobian[k][j]) <==> \at(\is_finite(w->jacobian[k][j]),A)) &&
        (real)w->jacobian[k][j] == \at((real)w->jacobian[k][j],A)),B);
*/

/*@ predicate geometric_prefix{L}(nc_model *m, nc_ik_options *o,
                                  nc_ik_workspace *w, integer count) =
      \forall integer j,k; 0 <= j < count && 0 <= k < 3 ==>
        geometric_column(m,o,w,j,k);
    check lemma geometric_prefix_empty{L}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w;
        geometric_prefix(m,o,w,0);
    check lemma geometric_prefix_member{L}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w,
               integer count,j,k;
        geometric_prefix(m,o,w,count) && 0 <= j < count && 0 <= k < 3 ==>
        geometric_column(m,o,w,j,k);
    check lemma geometric_prefix_extend{L}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w, integer count;
        0 <= count < 16 && geometric_prefix(m,o,w,count) &&
        geometric_column(m,o,w,count,0) &&
        geometric_column(m,o,w,count,1) &&
        geometric_column(m,o,w,count,2) ==>
        geometric_prefix(m,o,w,count+1);
*/

/*@ predicate geometric_inputs_preserved{A,B}(nc_model *m, nc_ik_options *o,
        nc_ik_workspace *w, integer count) =
      0 <= count <= 16 &&
        \at(o->position_only,A) == \at(o->position_only,B) &&
        \at((real)o->orientation_scale,A) == \at((real)o->orientation_scale,B) &&
        (\forall integer j; 0 <= j < count ==>
          \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
          jacobian_inputs_equal{A,B}(w,j));
*/

/*@ predicate geometric_columns_preserved{A,B}(nc_model *m, nc_ik_options *o,
        nc_ik_workspace *w, integer count) =
      \forall integer j,k; 0 <= j < count && 0 <= k < 3 &&
        geometric_column{A}(m,o,w,j,k) ==> geometric_column{B}(m,o,w,j,k);
    check lemma geometric_columns_transport{A,B}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w, integer count;
        geometric_inputs_preserved{A,B}(m,o,w,count) &&
        jacobian_prefix_storage_frame{A,B}(w,count) ==>
        geometric_columns_preserved{A,B}(m,o,w,count);
    check lemma geometric_prefix_transport{A,B}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w, integer count;
        geometric_prefix{A}(m,o,w,count) &&
        geometric_columns_preserved{A,B}(m,o,w,count) ==>
        geometric_prefix{B}(m,o,w,count);
*/

/*@ check lemma geometric_values_frame{A,B}:
      \forall nc_model *m, nc_ik_options *o, nc_ik_workspace *w,
              integer j,k, double linear,angular;
        0 <= j < 16 && 0 <= k < 3 &&
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
        \at(o->position_only,A) == \at(o->position_only,B) &&
        \at((real)o->orientation_scale,A) == \at((real)o->orientation_scale,B) &&
        \at(\is_finite(w->axes[j][k]),A) &&
        \at(\is_finite(w->axes[j][k]),B) &&
        jacobian_inputs_equal{A,B}(w,j) &&
        geometric_values{A}(m,o,w,j,k,linear,angular) ==>
        geometric_values{B}(m,o,w,j,k,linear,angular);
*/

/*@ check lemma pose_rotation_members_readable{L}: \forall nc_pose *p; \valid_read{L}(p) ==>
      (\forall integer k; 0 <= k < 9 ==> \at(\valid_read(&p->r[k]),L));
*/

/*@ check lemma pose_translation_members_readable{L}: \forall nc_pose *p; \valid_read{L}(p) ==>
      (\forall integer k; 0 <= k < 3 ==> \at(\valid_read(&p->p[k]),L));
*/

/*@ check lemma pose_frame_rotation_whole{L1,L2}: \forall nc_pose *p, nc_pose *out, real bound;
      \valid_read{L1}(p) && \separated(p,out) && pose_numeric_frame{L1,L2}(out) &&
      rotation_bounded{L1}(p,bound) ==> rotation_bounded{L2}(p,bound);
*/

/*@ check lemma pose_frame_translation_whole{L1,L2}: \forall nc_pose *p, nc_pose *out, real bound;
      \valid_read{L1}(p) && \separated(p,out) && pose_numeric_frame{L1,L2}(out) &&
      translation_bounded{L1}(p,bound) ==> translation_bounded{L2}(p,bound);
*/

/*@ check lemma joint_origin_rotation_bound{L}: \forall nc_joint *j;
      \at(joint_quality(j),L) ==> \at(rotation_bounded(&j->origin,1.01),L);
*/
/*@ check lemma joint_origin_translation_bound{L}: \forall nc_joint *j;
      \at(joint_quality(j),L) ==> \at(translation_bounded(&j->origin,1e6),L);
*/
/*@ check lemma model_joint_quality_member{L}: \forall nc_model *m, integer j;
      \at(model_quality(m) && 0 <= j < m->count,L) ==>
      \at(joint_quality(&m->joints[j]),L);
*/
/*@ check lemma model_origin_rotation_bound{L}: \forall nc_model *m, integer j;
      \at(model_quality(m) && 0 <= j < m->count,L) ==>
      \at(rotation_bounded(&m->joints[j].origin,1.01),L);
*/

/*@ check lemma model_origin_translation_bound{L}: \forall nc_model *m, integer j;
      \at(model_quality(m) && 0 <= j < m->count,L) ==>
      \at(translation_bounded(&m->joints[j].origin,1e6),L);
*/

/*@ check lemma rotation_bounded_member{L}: \forall nc_pose *p, real bound, integer k;
      rotation_bounded{L}(p,bound) && 0 <= k < 9 ==>
      \at(\is_finite(p->r[k]) && -bound <= p->r[k] <= bound,L);
*/

/*@ check lemma translation_bounded_member{L}: \forall nc_pose *p, real bound, integer k;
      translation_bounded{L}(p,bound) && 0 <= k < 3 ==>
      \at(\is_finite(p->p[k]) && -bound <= p->p[k] <= bound,L);
*/

/*@ check lemma compose_origin_rotation_envelope: \forall real x,y,z,o,s;
      1 <= s && -(s) <= x <= (s) && -(s) <= y <= (s) && -(s) <= z <= (s) &&
      \abs(o) <= 1.02*(\abs(x)+\abs(y)+\abs(z))+1e-300 ==> -(3.1*s) <= o <= (3.1*s);
*/
/*@ check lemma compose_motion_rotation_envelope: \forall real x,y,z,o,s;
      1 <= s && -(3.1*s) <= x <= (3.1*s) && -(3.1*s) <= y <= (3.1*s) && -(3.1*s) <= z <= (3.1*s) &&
      \abs(o) <= 3.11*(\abs(x)+\abs(y)+\abs(z))+1e-300 ==> -(29*s) <= o <= (29*s);
*/
/*@ check lemma compose_origin_translation_envelope: \forall real x,y,z,p,o,s;
      1 <= s && -(s) <= x <= (s) && -(s) <= y <= (s) && -(s) <= z <= (s) && -(500000*s) <= p <= (500000*s) &&
      \abs(o) <= 1.000001*\abs(p)+1.000001e6*(\abs(x)+\abs(y)+\abs(z))+1e-300 ==> -(3.6e6*s) <= o <= (3.6e6*s);
*/
/*@ check lemma compose_motion_translation_envelope: \forall real x,y,z,p,o,s;
      1 <= s && -(3.1*s) <= x <= (3.1*s) && -(3.1*s) <= y <= (3.1*s) && -(3.1*s) <= z <= (3.1*s) && -(3.6e6*s) <= p <= (3.6e6*s) &&
      \abs(o) <= 1.000001*\abs(p)+1.1000011e6*(\abs(x)+\abs(y)+\abs(z))+1e-300 ==> -(14.5e6*s) <= o <= (14.5e6*s);
*/

/*@ check lemma compose_origin_rotation_apply{L1,L2}: \forall nc_pose *p, real bound;
      (\forall real s; 1 <= s && rotation_bounded{L1}(p,s) ==> rotation_bounded{L2}(p,3.1*s)) &&
      1 <= bound && rotation_bounded{L1}(p,bound) ==> rotation_bounded{L2}(p,3.1*bound);
*/
/*@ check lemma compose_origin_translation_apply{L1,L2}: \forall nc_pose *p, real bound;
      (\forall real s; 1 <= s && rotation_bounded{L1}(p,s) && translation_bounded{L1}(p,500000*s) ==> translation_bounded{L2}(p,3.6e6*s)) &&
      1 <= bound && rotation_bounded{L1}(p,bound) && translation_bounded{L1}(p,500000*bound) ==> translation_bounded{L2}(p,3.6e6*bound);
*/
/*@ check lemma compose_motion_rotation_apply{L1,L2}: \forall nc_pose *p, real bound;
      (\forall real s; 1 <= s && rotation_bounded{L1}(p,3.1*s) ==> rotation_bounded{L2}(p,29*s)) &&
      1 <= bound && rotation_bounded{L1}(p,3.1*bound) ==> rotation_bounded{L2}(p,29*bound);
*/
/*@ check lemma compose_motion_translation_apply{L1,L2}: \forall nc_pose *p, real bound;
      (\forall real s; 1 <= s && rotation_bounded{L1}(p,3.1*s) && translation_bounded{L1}(p,3.6e6*s) ==> translation_bounded{L2}(p,14.5e6*s)) &&
      1 <= bound && rotation_bounded{L1}(p,3.1*bound) && translation_bounded{L1}(p,3.6e6*bound) ==> translation_bounded{L2}(p,14.5e6*bound);
*/

/*@ predicate compose_envelope{L1,L2}(nc_pose *a,nc_pose *b,nc_pose *out) =
      (\is_finite(\at(out->r[0],L2)) && -3.1e60 <= \at(out->r[0],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[1],L2)) && -3.1e60 <= \at(out->r[1],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[2],L2)) && -3.1e60 <= \at(out->r[2],L2) <= 3.1e60) &&
      (\is_finite(\at(out->p[0],L2)) && -3.1e60 <= \at(out->p[0],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[3],L2)) && -3.1e60 <= \at(out->r[3],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[4],L2)) && -3.1e60 <= \at(out->r[4],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[5],L2)) && -3.1e60 <= \at(out->r[5],L2) <= 3.1e60) &&
      (\is_finite(\at(out->p[1],L2)) && -3.1e60 <= \at(out->p[1],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[6],L2)) && -3.1e60 <= \at(out->r[6],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[7],L2)) && -3.1e60 <= \at(out->r[7],L2) <= 3.1e60) &&
      (\is_finite(\at(out->r[8],L2)) && -3.1e60 <= \at(out->r[8],L2) <= 3.1e60) &&
      (\is_finite(\at(out->p[2],L2)) && -3.1e60 <= \at(out->p[2],L2) <= 3.1e60) &&
      (-1.01 <= \at(b->r[0],L1) <= 1.01 && -1.01 <= \at(b->r[3],L1) <= 1.01 && -1.01 <= \at(b->r[6],L1) <= 1.01 ==>
        \abs((real)\at(out->r[0],L2)) <= 1.02*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[0],L1) <= 3.1 && -3.1 <= \at(b->r[3],L1) <= 3.1 && -3.1 <= \at(b->r[6],L1) <= 3.1 ==>
        \abs((real)\at(out->r[0],L2)) <= 3.11*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[1],L1) <= 1.01 && -1.01 <= \at(b->r[4],L1) <= 1.01 && -1.01 <= \at(b->r[7],L1) <= 1.01 ==>
        \abs((real)\at(out->r[1],L2)) <= 1.02*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[1],L1) <= 3.1 && -3.1 <= \at(b->r[4],L1) <= 3.1 && -3.1 <= \at(b->r[7],L1) <= 3.1 ==>
        \abs((real)\at(out->r[1],L2)) <= 3.11*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[2],L1) <= 1.01 && -1.01 <= \at(b->r[5],L1) <= 1.01 && -1.01 <= \at(b->r[8],L1) <= 1.01 ==>
        \abs((real)\at(out->r[2],L2)) <= 1.02*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[2],L1) <= 3.1 && -3.1 <= \at(b->r[5],L1) <= 3.1 && -3.1 <= \at(b->r[8],L1) <= 3.1 ==>
        \abs((real)\at(out->r[2],L2)) <= 3.11*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-1e6 <= \at(b->p[0],L1) <= 1e6 && -1e6 <= \at(b->p[1],L1) <= 1e6 && -1e6 <= \at(b->p[2],L1) <= 1e6 ==>
        \abs((real)\at(out->p[0],L2)) <= 1.000001*\abs(\at((real)a->p[0],L1))+1.000001e6*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-1.1e6 <= \at(b->p[0],L1) <= 1.1e6 && -1.1e6 <= \at(b->p[1],L1) <= 1.1e6 && -1.1e6 <= \at(b->p[2],L1) <= 1.1e6 ==>
        \abs((real)\at(out->p[0],L2)) <= 1.000001*\abs(\at((real)a->p[0],L1))+1.1000011e6*(\abs(\at((real)a->r[0],L1))+\abs(\at((real)a->r[1],L1))+\abs(\at((real)a->r[2],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[0],L1) <= 1.01 && -1.01 <= \at(b->r[3],L1) <= 1.01 && -1.01 <= \at(b->r[6],L1) <= 1.01 ==>
        \abs((real)\at(out->r[3],L2)) <= 1.02*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[0],L1) <= 3.1 && -3.1 <= \at(b->r[3],L1) <= 3.1 && -3.1 <= \at(b->r[6],L1) <= 3.1 ==>
        \abs((real)\at(out->r[3],L2)) <= 3.11*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[1],L1) <= 1.01 && -1.01 <= \at(b->r[4],L1) <= 1.01 && -1.01 <= \at(b->r[7],L1) <= 1.01 ==>
        \abs((real)\at(out->r[4],L2)) <= 1.02*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[1],L1) <= 3.1 && -3.1 <= \at(b->r[4],L1) <= 3.1 && -3.1 <= \at(b->r[7],L1) <= 3.1 ==>
        \abs((real)\at(out->r[4],L2)) <= 3.11*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[2],L1) <= 1.01 && -1.01 <= \at(b->r[5],L1) <= 1.01 && -1.01 <= \at(b->r[8],L1) <= 1.01 ==>
        \abs((real)\at(out->r[5],L2)) <= 1.02*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[2],L1) <= 3.1 && -3.1 <= \at(b->r[5],L1) <= 3.1 && -3.1 <= \at(b->r[8],L1) <= 3.1 ==>
        \abs((real)\at(out->r[5],L2)) <= 3.11*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-1e6 <= \at(b->p[0],L1) <= 1e6 && -1e6 <= \at(b->p[1],L1) <= 1e6 && -1e6 <= \at(b->p[2],L1) <= 1e6 ==>
        \abs((real)\at(out->p[1],L2)) <= 1.000001*\abs(\at((real)a->p[1],L1))+1.000001e6*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-1.1e6 <= \at(b->p[0],L1) <= 1.1e6 && -1.1e6 <= \at(b->p[1],L1) <= 1.1e6 && -1.1e6 <= \at(b->p[2],L1) <= 1.1e6 ==>
        \abs((real)\at(out->p[1],L2)) <= 1.000001*\abs(\at((real)a->p[1],L1))+1.1000011e6*(\abs(\at((real)a->r[3],L1))+\abs(\at((real)a->r[4],L1))+\abs(\at((real)a->r[5],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[0],L1) <= 1.01 && -1.01 <= \at(b->r[3],L1) <= 1.01 && -1.01 <= \at(b->r[6],L1) <= 1.01 ==>
        \abs((real)\at(out->r[6],L2)) <= 1.02*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[0],L1) <= 3.1 && -3.1 <= \at(b->r[3],L1) <= 3.1 && -3.1 <= \at(b->r[6],L1) <= 3.1 ==>
        \abs((real)\at(out->r[6],L2)) <= 3.11*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[1],L1) <= 1.01 && -1.01 <= \at(b->r[4],L1) <= 1.01 && -1.01 <= \at(b->r[7],L1) <= 1.01 ==>
        \abs((real)\at(out->r[7],L2)) <= 1.02*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[1],L1) <= 3.1 && -3.1 <= \at(b->r[4],L1) <= 3.1 && -3.1 <= \at(b->r[7],L1) <= 3.1 ==>
        \abs((real)\at(out->r[7],L2)) <= 3.11*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-1.01 <= \at(b->r[2],L1) <= 1.01 && -1.01 <= \at(b->r[5],L1) <= 1.01 && -1.01 <= \at(b->r[8],L1) <= 1.01 ==>
        \abs((real)\at(out->r[8],L2)) <= 1.02*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-3.1 <= \at(b->r[2],L1) <= 3.1 && -3.1 <= \at(b->r[5],L1) <= 3.1 && -3.1 <= \at(b->r[8],L1) <= 3.1 ==>
        \abs((real)\at(out->r[8],L2)) <= 3.11*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-1e6 <= \at(b->p[0],L1) <= 1e6 && -1e6 <= \at(b->p[1],L1) <= 1e6 && -1e6 <= \at(b->p[2],L1) <= 1e6 ==>
        \abs((real)\at(out->p[2],L2)) <= 1.000001*\abs(\at((real)a->p[2],L1))+1.000001e6*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300) &&
      (-1.1e6 <= \at(b->p[0],L1) <= 1.1e6 && -1.1e6 <= \at(b->p[1],L1) <= 1.1e6 && -1.1e6 <= \at(b->p[2],L1) <= 1.1e6 ==>
        \abs((real)\at(out->p[2],L2)) <= 1.000001*\abs(\at((real)a->p[2],L1))+1.1000011e6*(\abs(\at((real)a->r[6],L1))+\abs(\at((real)a->r[7],L1))+\abs(\at((real)a->r[8],L1)))+1e-300);
*/
/*@ check lemma compose_origin_rotation_bound{L1,L2}: \forall nc_pose *a,*b,*out,real s;
      compose_envelope{L1,L2}(a,b,out) && 1 <= s && rotation_bounded{L1}(a,s) && rotation_bounded{L1}(b,1.01) ==> rotation_bounded{L2}(out,3.1*s);
*/
/*@ check lemma compose_origin_translation_bound{L1,L2}: \forall nc_pose *a,*b,*out,real s;
      compose_envelope{L1,L2}(a,b,out) && 1 <= s && rotation_bounded{L1}(a,s) && translation_bounded{L1}(b,1e6) && translation_bounded{L1}(a,500000*s) ==> translation_bounded{L2}(out,3.6e6*s);
*/
/*@ check lemma compose_motion_rotation_bound{L1,L2}: \forall nc_pose *a,*b,*out,real s;
      compose_envelope{L1,L2}(a,b,out) && 1 <= s && rotation_bounded{L1}(a,3.1*s) && rotation_bounded{L1}(b,3.1) ==> rotation_bounded{L2}(out,29*s);
*/
/*@ check lemma compose_motion_translation_bound{L1,L2}: \forall nc_pose *a,*b,*out,real s;
      compose_envelope{L1,L2}(a,b,out) && 1 <= s && rotation_bounded{L1}(a,3.1*s) && translation_bounded{L1}(b,1.1e6) && translation_bounded{L1}(a,3.6e6*s) ==> translation_bounded{L2}(out,14.5e6*s);
*/

/*@ check lemma model_tip_rotation_bound{L}: \forall nc_model *m;
      model_quality{L}(m) ==> rotation_bounded{L}(&m->tip,1.01);
*/
/*@ check lemma model_tip_translation_bound{L}: \forall nc_model *m;
      model_quality{L}(m) ==> translation_bounded{L}(&m->tip,1e6);
*/
/*@ check lemma rotation_bound_weaken{L}: \forall nc_pose *p,real smaller,larger;
      smaller <= larger && rotation_bounded{L}(p,smaller) ==>
      rotation_bounded{L}(p,larger);
*/
/*@ check lemma translation_bound_weaken{L}: \forall nc_pose *p,real smaller,larger;
      smaller <= larger && translation_bounded{L}(p,smaller) ==>
      translation_bounded{L}(p,larger);
*/

/*@ check lemma fk_pose_rotation_initialized{L}: \forall nc_pose *p;
      \initialized{L}(p) ==> \initialized{L}(p->r+(0..8));
*/
/*@ check lemma fk_pose_translation_initialized{L}: \forall nc_pose *p;
      \initialized{L}(p) ==> \initialized{L}(p->p+(0..2));
*/
/*@ check lemma fk_model_origin_initialized{L}: \forall nc_model *m,integer n,j;
      fk_model_initialized{L}(m,n) && 0 <= j < n ==>
      \initialized{L}(&m->joints[j].origin);
*/
/*@ check lemma fk_model_axis_initialized{L}: \forall nc_model *m,integer n,j;
      fk_model_initialized{L}(m,n) && 0 <= j < n ==>
      \initialized{L}(m->joints[j].axis+(0..2));
*/
/*@ check lemma fk_model_tip_initialized{L}: \forall nc_model *m,integer n;
      fk_model_initialized{L}(m,n) ==> \initialized{L}(&m->tip);
*/
/*@ check lemma fk_configuration_element_initialized{L}: \forall double *q,integer n,j;
      fk_configuration_initialized{L}(q,n) && 0 <= j < n ==>
      \initialized{L}(q+j);
*/
/*@ check lemma fk_workspace_slot_valid{L}: \forall nc_ik_workspace *w,integer j;
      \valid{L}(w) && 0 <= j < 16 ==>
      \valid{L}(w->links+j) && \valid{L}(w->axes[j]+(0..2)) &&
      \valid{L}(w->origins[j]+(0..2)) && \valid{L}(&w->end);
*/
/*@ check lemma fk_model_slot_readable{L}: \forall nc_model *m,integer j;
      \valid_read{L}(m) && 0 <= j < 16 ==>
      \valid_read{L}(&m->joints[j].origin) && \valid_read{L}(m->joints[j].axis+(0..2)) &&
      \valid_read{L}(&m->tip);
*/
/*@ check lemma fk_model_joint_kind{L}: \forall nc_model *m,integer j;
      model_quality{L}(m) && 0 <= j < \at(m->count,L) ==>
      \at(m->joints[j].kind,L) == NC_REVOLUTE || \at(m->joints[j].kind,L) == NC_PRISMATIC;
*/

/*@ check lemma fk_rotation_pair_contract{L}: \forall nc_pose *a,*b,real bound;
      (\forall integer k; 0 <= k < 9 ==>
          \is_finite(a->r[k]) && -bound <= a->r[k] <= bound &&
          \is_finite(b->r[k]) && -bound <= b->r[k] <= bound)
      <==> (rotation_bounded(a,bound) && rotation_bounded(b,bound));
*/

/*@ check lemma fk_translation_pair_contract{L}: \forall nc_pose *a,*b,real bound;
      (\forall integer k; 0 <= k < 3 ==>
          \is_finite(a->p[k]) && -bound <= a->p[k] <= bound &&
          \is_finite(b->p[k]) && -bound <= b->p[k] <= bound)
      <==> (translation_bounded(a,bound) && translation_bounded(b,bound));
*/

/*@ check lemma fk_vector3_contract{L}: \forall double *v,real bound;
      (\forall integer k; 0 <= k < 3 ==> \is_finite(v[k]) && -bound <= v[k] <= bound)
      <==> (\is_finite(v[0]) && -bound <= v[0] <= bound &&
             \is_finite(v[1]) && -bound <= v[1] <= bound &&
             \is_finite(v[2]) && -bound <= v[2] <= bound);
*/

/*@ check lemma fk_origin_r_initialized_member{L}: \forall nc_model *m,integer n,j,k;
      fk_model_initialized{L}(m,n) && 0 <= j < n && 0 <= k < 9 ==>
      \initialized{L}(m->joints[j].origin.r+k);
*/

/*@ check lemma fk_pose_r_initialized_member{L}: \forall nc_pose *p,integer k;
      \initialized{L}(p) && 0 <= k < 9 ==>
      \initialized{L}(p->r+k);
*/

/*@ check lemma fk_origin_p_initialized_member{L}: \forall nc_model *m,integer n,j,k;
      fk_model_initialized{L}(m,n) && 0 <= j < n && 0 <= k < 3 ==>
      \initialized{L}(m->joints[j].origin.p+k);
*/

/*@ check lemma fk_pose_p_initialized_member{L}: \forall nc_pose *p,integer k;
      \initialized{L}(p) && 0 <= k < 3 ==>
      \initialized{L}(p->p+k);
*/

/*@ check lemma fk_joint_axis_near_unit{L}: \forall nc_model *m,integer j;
      model_quality{L}(m) && 0 <= j < \at(m->count,L) ==>
      0.999998 <= (real)\at(m->joints[j].axis[0],L)*\at(m->joints[j].axis[0],L)+
          (real)\at(m->joints[j].axis[1],L)*\at(m->joints[j].axis[1],L)+
          (real)\at(m->joints[j].axis[2],L)*\at(m->joints[j].axis[2],L) <= 1.000002;
*/
/*@ check lemma fk_workspace_link_separation{L}: \forall nc_ik_workspace *w,nc_pose *p,integer j;
      \valid{L}(w) && \separated(w,p) && 0 <= j < 16 ==>
      \valid{L}(w->links+j) && \separated(w->links+j,p);
*/

/*@ check lemma fk_motion_rotation_call_bound{L}: \forall nc_pose *p;
      rotation_bounded{L}(p,3.1) ==> rotation_bounded{L}(p,1e30);
*/
/*@ check lemma fk_motion_translation_call_bound{L}: \forall nc_pose *p;
      translation_bounded{L}(p,1.1e6) ==> translation_bounded{L}(p,1e30);
*/

/*@ check lemma fk_rotation_array_initialized_member{L}: \forall nc_pose *p,integer k;
      \initialized{L}(p->r+(0..8)) && 0 <= k < 9 ==>
      \initialized{L}(p->r+k);
*/

/*@ predicate fk_vector_bounded{L}(double *v,integer n,real bound) =
      0 <= n <= 16 && (\forall integer k; 0 <= k < n ==>
      \is_finite(v[k]) && -bound <= v[k] <= bound);
*/
/*@ check lemma fk_vector_bounded_member{L}: \forall double *v,integer n,real bound,integer k;
      fk_vector_bounded{L}(v,n,bound) && 0 <= k < n ==>
      \is_finite(\at(v[k],L)) && -bound <= \at(v[k],L) <= bound;
*/
/*@ check lemma pose_frame_vector_bound{L1,L2}: \forall double *v,nc_pose *out,integer n,real bound;
      (\forall integer k; 0 <= k < n ==> \valid_read{L1}(v+k)) && \separated(v+(0..n-1),out) &&
      pose_numeric_frame{L1,L2}(out) && fk_vector_bounded{L1}(v,n,bound) ==>
      fk_vector_bounded{L2}(v,n,bound);
*/
/*@ check lemma vector3_frame_vector_bound{L1,L2}: \forall double *v,*out,integer n,real bound;
      \separated(v+(0..n-1),out+(0..2)) &&
      vector3_numeric_frame{L1,L2}(out) && fk_vector_bounded{L1}(v,n,bound) ==>
      fk_vector_bounded{L2}(v,n,bound);
*/

/*@ check lemma fk_axis_unit_members{L}: \forall double *v;
      fk_vector_bounded{L}(v,3,1.01) ==>
      \is_finite(v[0]) && -1.01 <= v[0] <= 1.01 && \is_finite(v[1]) && -1.01 <= v[1] <= 1.01 && \is_finite(v[2]) && -1.01 <= v[2] <= 1.01;
*/

/*@ check lemma fk_axis_input_members{L}: \forall double *v;
      fk_vector_bounded{L}(v,3,1.01) ==>
      \is_finite(v[0]) && -1e30 <= v[0] <= 1e30 && \is_finite(v[1]) && -1e30 <= v[1] <= 1e30 && \is_finite(v[2]) && -1e30 <= v[2] <= 1e30;
*/

/*@ check lemma fk_vector_members_readable{L}: \forall double *q,integer n;
      0 <= n <= 16 && \valid_read(q+(0..15)) ==>
      (\forall integer k; 0 <= k < n ==> \valid_read(q+k));
*/
/*@ check lemma fk_configuration_three_initialized{L}: \forall double *v;
      fk_configuration_initialized(v,3) ==> \initialized(v+(0..2));
*/

/*@ check lemma fk_configuration_axes_member: \forall double *q,nc_ik_workspace *w,integer row,column,index;
      0 <= row < 16 && 0 <= column < 3 && 0 <= index < 16 &&
      \separated(q+(0..15),w->axes[0..15]+(0..2)) ==>
      q+index != &w->axes[row][column];
*/
/*@ check lemma fk_configuration_axes_separated: \forall double *q,nc_ik_workspace *w,integer n,j;
      0 <= n <= 16 && 0 <= j < 16 && \separated(q+(0..15),w->axes[0..15]+(0..2)) ==>
      \separated(q+(0..n-1),w->axes[j]+(0..2));
*/

/*@ check lemma fk_configuration_origins_member: \forall double *q,nc_ik_workspace *w,integer row,column,index;
      0 <= row < 16 && 0 <= column < 3 && 0 <= index < 16 &&
      \separated(q+(0..15),w->origins[0..15]+(0..2)) ==>
      q+index != &w->origins[row][column];
*/
/*@ check lemma fk_configuration_origins_separated: \forall double *q,nc_ik_workspace *w,integer n,j;
      0 <= n <= 16 && 0 <= j < 16 && \separated(q+(0..15),w->origins[0..15]+(0..2)) ==>
      \separated(q+(0..n-1),w->origins[j]+(0..2));
*/

/*@ check lemma fk_configuration_links_separated: \forall double *q,nc_ik_workspace *w,integer n,j;
      0 <= n <= 16 && 0 <= j < 16 && \separated(q+(0..15),w->links+(0..15)) ==>
      \separated(q+(0..n-1),&w->links[j]);
*/

/*@ check lemma fk_configuration_three_array_initialized{L}: \forall double *v;
      fk_configuration_initialized(v+0,3) ==> \initialized(v+(0..2));
*/

/*@ check lemma fk_vector_member_readable{L}: \forall double *q,integer n,k;
      0 <= k < n <= 16 && \valid_read(q+(0..15)) ==> \valid_read(q+k);
*/
/*@ check lemma fk_configuration_three_array_member{L}: \forall double *v,integer k;
      fk_configuration_initialized(v+0,3) && 0 <= k < 3 ==> \initialized(v+k);
*/

/*@ check lemma fk_workspace_origin_member_valid{L}: \forall nc_ik_workspace *w,integer j,k;
      \valid(w) && 0 <= j < 16 && 0 <= k < 3 ==> \valid(&w->origins[j][k]);
*/
/*@ check lemma fk_model_kind_readable{L}: \forall nc_model *m,integer j;
      \valid_read(m) && 0 <= j < 16 ==> \valid_read(&m->joints[j].kind);
*/
/*@ check lemma fk_model_kind_initialized{L}: \forall nc_model *m,integer n,j;
      fk_model_initialized(m,n) && 0 <= j < n ==> \initialized(&m->joints[j].kind);
*/

/*@ predicate fk_current_vectors_initialized{L}(nc_ik_workspace *w, integer j) =
      \initialized(w->axes[j]+(0..2)) && \initialized(w->origins[j]+(0..2));
*/
/*@ check lemma pose_frame_current_vectors_initialization{L1,L2}: \forall nc_ik_workspace *w,nc_pose *out,integer j;
      pose_initialization_frame{L1,L2}(out) && fk_current_vectors_initialized{L1}(w,j) ==>
      fk_current_vectors_initialized{L2}(w,j);
*/
/*@ check lemma fk_cache_initialized_member{L}: \forall nc_ik_workspace *w,integer n,j;
      fk_cache_initialized(w,n) && 0 <= j < n ==>
      \initialized(w->links+j) && fk_current_vectors_initialized(w,j);
*/
/*@ check lemma vector3_frame_current_vectors_initialization{L1,L2}: \forall nc_ik_workspace *w,double *out,integer j;
      vector3_initialization_frame{L1,L2}(out) && fk_current_vectors_initialized{L1}(w,j) ==>
      fk_current_vectors_initialized{L2}(w,j);
*/
/*@ check lemma pose_frame_cache_initialization{L1,L2}: \forall nc_ik_workspace *w,nc_pose *out,integer n;
      pose_initialization_frame{L1,L2}(out) && fk_cache_initialized{L1}(w,n) ==>
      fk_cache_initialized{L2}(w,n);
*/
/*@ check lemma vector3_frame_cache_initialization{L1,L2}: \forall nc_ik_workspace *w,double *out,integer n;
      vector3_initialization_frame{L1,L2}(out) && fk_cache_initialized{L1}(w,n) ==>
      fk_cache_initialized{L2}(w,n);
*/

/*@ check lemma fk_cache_initialization_extend{L}: \forall nc_ik_workspace *w,integer n;
      0 <= n < 16 && fk_cache_initialized(w,n) && fk_current_vectors_initialized(w,n) &&
      \initialized(w->links+n) ==> fk_cache_initialized(w,n+1);
*/

/*@ check lemma fk_vector3_initialized_member{L}: \forall double *v,integer k;
      \initialized(v+(0..2)) && 0 <= k < 3 ==> \initialized(v+k);
*/
/*@ check lemma fk_current_vectors_from_members{L}: \forall nc_ik_workspace *w,integer j;
      \initialized(&w->axes[j][0]) && \initialized(&w->axes[j][1]) && \initialized(&w->axes[j][2]) &&
      \initialized(&w->origins[j][0]) && \initialized(&w->origins[j][1]) && \initialized(&w->origins[j][2]) ==>
      fk_current_vectors_initialized(w,j);
*/

/*@ check lemma fk_rotation_row_range: \forall real a0,a1,a2,value,bound;
      1 <= bound <= 1e23 && -bound <= a0 <= bound &&
      -bound <= a1 <= bound && -bound <= a2 <= bound &&
      \abs(value) <= 1.02*(\abs(a0)+\abs(a1)+\abs(a2))+1e-300 ==>
      -1e30 <= value <= 1e30;
*/

/*@ check lemma fk_rotation_scale_domain: \forall real scale;
      1 <= scale <= 1e22 ==> 1 <= 3.1*scale <= 1e23;
*/

/*@ predicate fk_cache_numeric{L}(nc_ik_workspace *w,integer n) =
      (\forall integer j,k; 0 <= j < n && 0 <= k < 9 ==>
        \is_finite(w->links[j].r[k]) && -1e30 <= w->links[j].r[k] <= 1e30) &&
      (\forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
        \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
        \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
        \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30);
*/

/*@ predicate fk_cache_readable{L}(nc_ik_workspace *w,integer n) =
      (\forall integer j,k; 0 <= j < n && 0 <= k < 9 ==>
        \valid_read(&w->links[j].r[k])) &&
      (\forall integer j,k; 0 <= j < n && 0 <= k < 3 ==>
        \valid_read(&w->links[j].p[k]) && \valid_read(&w->axes[j][k]) &&
        \valid_read(&w->origins[j][k]));
*/
/*@ check lemma fk_cache_readable_workspace{L}: \forall nc_ik_workspace *w,integer n;
      0 <= n <= 16 && \valid_read(w) ==> fk_cache_readable(w,n);
*/
/*@ check lemma fk_cache_numeric_local_pose{L1,L2}: \forall nc_ik_workspace *w,nc_pose *out,integer n;
      0 <= n <= 16 && fk_cache_readable{L1}(w,n) && \separated(w,out) &&
      pose_numeric_frame{L1,L2}(out) && fk_cache_numeric{L1}(w,n) ==>
      fk_cache_numeric{L2}(w,n);
*/
/*@ check lemma fk_cache_numeric_local_vector{L1,L2}: \forall nc_ik_workspace *w,double *out,integer n;
      0 <= n <= 16 && \separated(w,out+(0..2)) &&
      vector3_numeric_frame{L1,L2}(out) && fk_cache_numeric{L1}(w,n) ==>
      fk_cache_numeric{L2}(w,n);
*/
/*@ check lemma fk_cache_numeric_axes_write{L1,L2}: \forall nc_ik_workspace *w,integer n;
      0 <= n < 16 && vector3_numeric_frame{L1,L2}(\at(&w->axes[n][0],L1)) &&
      fk_cache_numeric{L1}(w,n) ==> fk_cache_numeric{L2}(w,n);
*/
/*@ check lemma fk_cache_numeric_origins_write{L1,L2}: \forall nc_ik_workspace *w,integer n;
      0 <= n < 16 && vector3_numeric_frame{L1,L2}(\at(&w->origins[n][0],L1)) &&
      fk_cache_numeric{L1}(w,n) ==> fk_cache_numeric{L2}(w,n);
*/
/*@ check lemma fk_cache_numeric_link_write{L1,L2}: \forall nc_ik_workspace *w,integer n;
      0 <= n < 16 && fk_cache_readable{L1}(w,n) && pose_numeric_frame{L1,L2}(\at(&w->links[n],L1)) &&
      fk_cache_numeric{L1}(w,n) ==> fk_cache_numeric{L2}(w,n);
*/
/*@ check lemma fk_cache_numeric_end_write{L1,L2}: \forall nc_ik_workspace *w,integer n;
      0 <= n <= 16 && fk_cache_readable{L1}(w,n) && pose_numeric_frame{L1,L2}(\at(&w->end,L1)) &&
      fk_cache_numeric{L1}(w,n) ==> fk_cache_numeric{L2}(w,n);
*/
/*@ check lemma fk_cache_numeric_extend{L}: \forall nc_ik_workspace *w,integer n;
      0 <= n < 16 && fk_cache_numeric(w,n) &&
      rotation_bounded(&w->links[n],1e30) && translation_bounded(&w->links[n],1e30) &&
      fk_vector_bounded(&w->axes[n][0],3,1e30) && fk_vector_bounded(&w->origins[n][0],3,1e30) ==>
      fk_cache_numeric(w,n+1);
*/
/*@ check lemma fk_cache_numeric_rotation_member{L}: \forall nc_ik_workspace *w,integer n,j,k;
      fk_cache_numeric(w,n) && 0 <= j < n && 0 <= k < 9 ==>
      \is_finite(w->links[j].r[k]) && -1e30 <= w->links[j].r[k] <= 1e30;
*/
/*@ check lemma fk_cache_numeric_vectors_member{L}: \forall nc_ik_workspace *w,integer n,j,k;
      fk_cache_numeric(w,n) && 0 <= j < n && 0 <= k < 3 ==>
      \is_finite(w->links[j].p[k]) && -1e30 <= w->links[j].p[k] <= 1e30 &&
      \is_finite(w->axes[j][k]) && -1e30 <= w->axes[j][k] <= 1e30 &&
      \is_finite(w->origins[j][k]) && -1e30 <= w->origins[j][k] <= 1e30;
*/

/*@ check lemma fk_vector_three_from_members{L}: \forall double *v,real bound;
      \is_finite(v[0]) && -bound <= v[0] <= bound &&
      \is_finite(v[1]) && -bound <= v[1] <= bound &&
      \is_finite(v[2]) && -bound <= v[2] <= bound ==>
      fk_vector_bounded(v,3,bound);
*/

/*@ check lemma fk_row_region_self: \forall integer n;
      0 <= n <= 16 ==>
      (\forall integer row,col; 0 <= row < n && 0 <= col <= 2 ==>
        (\exists integer witness; 0 <= witness < n &&
          3*witness <= col+3*row <= 2+3*witness));
*/
/*@ check lemma fk_row_region_cell: \forall integer n,row,col;
      0 <= row < n && 0 <= col <= 2 ==>
      (\exists integer witness; 0 <= witness < n &&
        3*witness <= col+3*row <= 2+3*witness);
*/
/*@ check lemma fk_completed_row_member: \forall integer n,completed;
      1 <= completed <= n ==>
      (\exists integer witness; 0 <= witness < completed && witness < n &&
        completed <= 1+witness);
*/

/*@ check lemma fk_initialized_configuration_domain{L}: \forall nc_model *m, double *q, integer n;
      fk_model_initialized(m,n) && fk_vector_bounded(q,n,1e6) ==>
      (\forall integer j; 0 <= j < n ==>
        \initialized(m->joints[j].axis+(0..2)) &&
        \is_finite(q[j]) && -1e6 <= q[j] <= 1e6);
*/

/*@ check lemma fk_initialized_configuration_domain_member{L}: \forall nc_model *m, double *q, integer n,j;
      fk_model_initialized(m,n) && fk_vector_bounded(q,n,1e6) && 0 <= j < n ==>
      \initialized(m->joints[j].axis+(0..2)) &&
      \is_finite(q[j]) && -1e6 <= q[j] <= 1e6;
*/

/*@ predicate fk_pose_numeric_equal{A,B}(nc_pose *p) =
      (\forall integer k; 0 <= k < 9 ==>
        (\at(\is_finite(p->r[k]),A) <==> \at(\is_finite(p->r[k]),B)) &&
        \at((real)p->r[k],A) == \at((real)p->r[k],B)) &&
      (\forall integer k; 0 <= k < 3 ==>
        (\at(\is_finite(p->p[k]),A) <==> \at(\is_finite(p->p[k]),B)) &&
        \at((real)p->p[k],A) == \at((real)p->p[k],B));
    predicate fk_pose_numeric_readable{L}(nc_pose *p) =
      (\forall integer k; 0 <= k < 9 ==> \valid_read(&p->r[k])) &&
      (\forall integer k; 0 <= k < 3 ==> \valid_read(&p->p[k]));
*/
/*@ check lemma fk_pose_equal_rows{A,B}: \forall nc_pose *p, integer i,j;
      fk_pose_numeric_equal{A,B}(p) && 0 <= i < 3 && 0 <= j < 3 ==>
      pose_row_inner{A}(p,i,j) == pose_row_inner{B}(p,i,j);
*/
/*@ check lemma fk_pose_equal_determinant{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==>
      pose_determinant{A}(p) == pose_determinant{B}(p);
*/
/*@ check lemma fk_pose_equal_bounded{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && pose_bounded{A}(p) ==> pose_bounded{B}(p);
*/
/*@ check lemma fk_pose_equal_quality{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) && pose_quality{A}(p) ==> pose_quality{B}(p);
*/
/*@ check lemma fk_pose_readable_from_object{L}: \forall nc_pose *p;
      \valid_read(p) ==> fk_pose_numeric_readable(p);
*/
/*@ check lemma fk_pose_frame_pose_equal{A,B}: \forall nc_pose *p, nc_pose *out;
      fk_pose_numeric_readable{A}(p) && \separated(p,out) &&
      pose_numeric_frame{A,B}(out) ==> fk_pose_numeric_equal{A,B}(p);
*/
/*@ check lemma fk_vector_frame_pose_equal{A,B}: \forall nc_pose *p, double *out;
      \separated(p,out+(0..2)) && vector3_numeric_frame{A,B}(out) ==>
      fk_pose_numeric_equal{A,B}(p);
*/

/*@ predicate fk_joint_numeric_equal{A,B}(nc_joint *j) =
      fk_pose_numeric_equal{A,B}(\at(&j->origin,A)) &&
      (\forall integer k; 0 <= k < 3 ==>
        (\at(\is_finite(j->axis[k]),A) <==> \at(\is_finite(j->axis[k]),B)) &&
        \at((real)j->axis[k],A) == \at((real)j->axis[k],B)) &&
      (\at(\is_finite(j->lower),A) <==> \at(\is_finite(j->lower),B)) &&
      (\at(\is_finite(j->upper),A) <==> \at(\is_finite(j->upper),B)) &&
      \at((real)j->lower,A) == \at((real)j->lower,B) &&
      \at((real)j->upper,A) == \at((real)j->upper,B) &&
      \at(j->kind,A) == \at(j->kind,B);
    predicate fk_joint_numeric_readable{L}(nc_joint *j) =
      fk_pose_numeric_readable(&j->origin) &&
      (\forall integer k; 0 <= k < 3 ==> \valid_read(&j->axis[k])) &&
      \valid_read(&j->lower) && \valid_read(&j->upper);
*/
/*@ check lemma fk_joint_equal_quality{A,B}: \forall nc_joint *j;
      fk_joint_numeric_equal{A,B}(j) && joint_quality{A}(j) ==> joint_quality{B}(j);
*/
/*@ check lemma fk_joint_readable_from_object{L}: \forall nc_joint *j;
      \valid_read(j) ==> fk_joint_numeric_readable(j);
*/
/*@ check lemma fk_pose_frame_joint_equal{A,B}: \forall nc_joint *j, nc_pose *out;
      fk_joint_numeric_readable{A}(j) && \separated(j,out) &&
      \at(j->kind,A) == \at(j->kind,B) && pose_numeric_frame{A,B}(out) ==>
      fk_joint_numeric_equal{A,B}(j);
*/
/*@ check lemma fk_vector_frame_joint_equal{A,B}: \forall nc_joint *j, double *out;
      \separated(j,out+(0..2)) && \at(j->kind,A) == \at(j->kind,B) &&
      vector3_numeric_frame{A,B}(out) ==> fk_joint_numeric_equal{A,B}(j);
*/

/*@ check lemma fk_pose_frame_pose_quality{A,B}: \forall nc_pose *p, nc_pose *out;
      \valid_read{A}(p) && \separated(p,out) && pose_numeric_frame{A,B}(out) &&
      pose_quality{A}(p) ==> pose_quality{B}(p);
*/
/*@ check lemma fk_vector_frame_pose_quality{A,B}: \forall nc_pose *p, double *out;
      \separated(p,out+(0..2)) && vector3_numeric_frame{A,B}(out) &&
      pose_quality{A}(p) ==> pose_quality{B}(p);
*/
/*@ check lemma fk_pose_frame_joint_quality{A,B}: \forall nc_joint *j, nc_pose *out;
      \valid_read{A}(j) && \separated(j,out) &&
      \at(j->kind,A) == \at(j->kind,B) && pose_numeric_frame{A,B}(out) &&
      joint_quality{A}(j) ==> joint_quality{B}(j);
*/
/*@ check lemma fk_vector_frame_joint_quality{A,B}: \forall nc_joint *j, double *out;
      \separated(j,out+(0..2)) && \at(j->kind,A) == \at(j->kind,B) &&
      vector3_numeric_frame{A,B}(out) && joint_quality{A}(j) ==> joint_quality{B}(j);
*/

/*@ check lemma fk_model_readable_member{L}: \forall nc_model *m, integer j;
      \valid_read(m) && 0 <= j < 16 ==> fk_joint_numeric_readable(&m->joints[j]);
*/
/*@ check lemma fk_model_readable_tip{L}: \forall nc_model *m;
      \valid_read(m) ==> fk_pose_numeric_readable(&m->tip);
*/
/*@ check lemma fk_pose_frame_model_quality{A,B}: \forall nc_model *m, nc_pose *out;
      \valid_read{A}(m) && \separated(m,out) &&
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < \at(m->count,A) ==>
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B)) &&
      pose_numeric_frame{A,B}(out) && model_quality{A}(m) ==>
      model_quality{B}(m);
*/
/*@ check lemma fk_vector_frame_model_quality{A,B}: \forall nc_model *m, double *out;
      \valid_read{A}(m) && \separated(m,out+(0..2)) &&
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < \at(m->count,A) ==>
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B)) &&
      vector3_numeric_frame{A,B}(out) && model_quality{A}(m) ==>
      model_quality{B}(m);
*/

/*@ check lemma fk_model_axes_separated{L}: \forall nc_model *m, nc_ik_workspace *w, integer j;
      \separated(m,w) && 0 <= j < 16 ==> \separated(m,w->axes[j]+(0..2));
*/
/*@ check lemma fk_model_origins_separated{L}: \forall nc_model *m, nc_ik_workspace *w, integer j;
      \separated(m,w) && 0 <= j < 16 ==> \separated(m,w->origins[j]+(0..2));
*/
/*@ check lemma fk_model_link_separated{L}: \forall nc_model *m, nc_ik_workspace *w, integer j;
      \separated(m,w) && 0 <= j < 16 ==> \separated(m,&w->links[j]);
*/

/*@ check lemma fk_identity_rotation_member{L}: \forall nc_pose *p, integer k;
      (\forall integer j; 0 <= j < 9 ==> \is_finite(p->r[j])) &&
      (\forall integer j; 0 <= j < 9 ==> p->r[j] == (j % 4 == 0 ? 1.0 : 0.0)) &&
      0 <= k < 9 ==>
      \is_finite(p->r[k]) && -3.1 <= p->r[k] <= 3.1;
*/

/*@ logic real acceptance_position_square{L}(nc_pose *a,nc_pose *t) =
      ((real)a->p[0]-t->p[0])*((real)a->p[0]-t->p[0]) +
      ((real)a->p[1]-t->p[1])*((real)a->p[1]-t->p[1]) +
      ((real)a->p[2]-t->p[2])*((real)a->p[2]-t->p[2]);
    logic real acceptance_position_l1{L}(double *r,nc_pose *a,nc_pose *t,integer count) =
      (count > 0 ? \abs((real)r[0]-((real)a->p[0]-t->p[0])) : 0) +
      (count > 1 ? \abs((real)r[1]-((real)a->p[1]-t->p[1])) : 0) +
      (count > 2 ? \abs((real)r[2]-((real)a->p[2]-t->p[2])) : 0);
*/

/*@ predicate fk_trace_model_ints{A,B}(nc_model *m,integer n) =
      \at(m->count,A) == \at(m->count,B) &&
      (\forall integer j; 0 <= j < n ==>
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B));
    predicate fk_trace_model_equal{A,B}(nc_model *m,double *q,integer n) =
      fk_trace_model_ints{A,B}(m,n) && fk_pose_numeric_equal{A,B}(\at(&m->tip,A)) &&
      (\forall integer j; 0 <= j < n ==>
        fk_joint_numeric_equal{A,B}(\at(&m->joints[j],A))) &&
      (\forall integer j; 0 <= j < n ==>
        \at((real)q[j],A) == \at((real)q[j],B));
    predicate fk_trace_cache_equal{A,B}(nc_ik_workspace *w,integer n) =
      \forall integer j; 0 <= j < n ==>
        fk_trace_equal(\at(w->links[j],A),\at(w->links[j],B));
*/
/*@ check lemma trace_model_quality_transport{A,B}: \forall nc_model *m,double *q,integer n;
      \at(m->count,A) == n && fk_trace_model_equal{A,B}(m,q,n) &&
      model_quality{A}(m) ==> model_quality{B}(m);
*/
/*@ check lemma trace_cache_equal_transitive{A,B,C}: \forall nc_ik_workspace *w,integer n;
      fk_trace_cache_equal{A,B}(w,n) && fk_trace_cache_equal{B,C}(w,n) ==>
      fk_trace_cache_equal{A,C}(w,n);
*/
/*@ check lemma trace_cache_pose_frame{A,B}: \forall nc_ik_workspace *w,nc_pose *out,integer n;
      0 <= n <= 16 && \valid_read{A}(w) &&
      \separated(\at(&w->links[0],A)+(0..n-1),out) && pose_numeric_frame{A,B}(out) ==>
      fk_trace_cache_equal{A,B}(w,n);
*/
/*@ check lemma trace_cache_vector_frame{A,B}: \forall nc_ik_workspace *w,double *out,integer n;
      0 <= n <= 16 && \valid_read{A}(w) &&
      \separated(\at(&w->links[0],A)+(0..n-1),out+(0..2)) && vector3_numeric_frame{A,B}(out) ==>
      fk_trace_cache_equal{A,B}(w,n);
*/
/*@ check lemma trace_model_equal_projection{A,B}: \forall nc_model *m,double *q,integer n,j;
      fk_trace_model_equal{A,B}(m,q,n) && 0 <= j < n ==>
      fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B)) &&
      \at((real)m->joints[j].axis[0],A) == \at((real)m->joints[j].axis[0],B) &&
      \at((real)m->joints[j].axis[1],A) == \at((real)m->joints[j].axis[1],B) &&
      \at((real)m->joints[j].axis[2],A) == \at((real)m->joints[j].axis[2],B) &&
      \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B) &&
      \at((real)q[j],A) == \at((real)q[j],B);
*/
/*@ check lemma trace_model_equal_transitive{A,B,C}: \forall nc_model *m,double *q,integer n;
      fk_trace_model_equal{A,B}(m,q,n) && fk_trace_model_equal{B,C}(m,q,n) ==>
      fk_trace_model_equal{A,C}(m,q,n);
*/
/*@ check lemma trace_model_pose_frame{A,B}: \forall nc_model *m,double *q,nc_pose *out,integer n;
      0 <= n <= 16 && \valid_read{A}(m) && \valid_read{A}(q+(0..15)) &&
      \separated(m,out) && \separated(q+(0..15),out) &&
      fk_trace_model_ints{A,B}(m,n) && pose_numeric_frame{A,B}(out) ==>
      fk_trace_model_equal{A,B}(m,q,n);
*/
/*@ check lemma trace_model_vector_frame{A,B}: \forall nc_model *m,double *q,*out,integer n;
      0 <= n <= 16 && \valid_read{A}(m) && \valid_read{A}(q+(0..15)) &&
      \separated(m,out+(0..2)) && \separated(q+(0..15),out+(0..2)) &&
      fk_trace_model_ints{A,B}(m,n) && vector3_numeric_frame{A,B}(out) ==>
      fk_trace_model_equal{A,B}(m,q,n);
*/

/*@ check lemma trace_cache_equal_member{A,B}: \forall nc_ik_workspace *w,integer n,j;
      fk_trace_cache_equal{A,B}(w,n) && 0 <= j < n ==>
      fk_trace_equal(\at(w->links[j],A),\at(w->links[j],B));
*/

/*@ predicate fk_trace_axis_equal{A,B}(double *p) =
      \at((real)p[0],A) == \at((real)p[0],B) &&
      \at((real)p[1],A) == \at((real)p[1],B) &&
      \at((real)p[2],A) == \at((real)p[2],B);
*/
/*@ check lemma trace_axis_pose_frame{A,B}: \forall double *p,nc_pose *out;
      \valid_read{A}(p+(0..2)) && \separated(p+(0..2),out) && pose_numeric_frame{A,B}(out) ==>
      fk_trace_axis_equal{A,B}(p);
*/
/*@ check lemma trace_axis_vector_frame{A,B}: \forall double *p,*out;
      \separated(p+(0..2),out+(0..2)) && vector3_numeric_frame{A,B}(out) ==>
      fk_trace_axis_equal{A,B}(p);
*/
/*@ check lemma trace_axis_equal_transitive{A,B,C}: \forall double *p;
      fk_trace_axis_equal{A,B}(p) && fk_trace_axis_equal{B,C}(p) ==> fk_trace_axis_equal{A,C}(p);
*/

/*@ check lemma trace_pose_separation_symmetric: \forall nc_pose *a,*b;
      \separated(a,b) ==> \separated(b,a);
*/

/*@ check lemma flat_axes_index: \forall nc_ik_workspace *w,integer n,index;
      0 <= n <= 16 && 0 <= index < 3*n ==>
      0 <= index/3 < n && 0 <= index%3 < 3 &&
      ((double *)w->axes)+index == &w->axes[index/3][index%3];
*/

/*@ check lemma flat_axes_row: \forall nc_ik_workspace *w,integer row,col;
      0 <= row < 16 && 0 <= col < 3 ==>
      &w->axes[row][col] == ((double *)w->axes)+(3*row+col);
*/

/*@ check lemma flat_origins_index: \forall nc_ik_workspace *w,integer n,index;
      0 <= n <= 16 && 0 <= index < 3*n ==>
      0 <= index/3 < n && 0 <= index%3 < 3 &&
      ((double *)w->origins)+index == &w->origins[index/3][index%3];
*/

/*@ check lemma flat_origins_row: \forall nc_ik_workspace *w,integer row,col;
      0 <= row < 16 && 0 <= col < 3 ==>
      &w->origins[row][col] == ((double *)w->origins)+(3*row+col);
*/

/*@ check lemma target_p_workspace_separation: \forall nc_pose *p,nc_ik_workspace *w,integer n,k;
      \separated(w,p) && 0 <= n <= 16 && 0 <= k < 3 ==>
      \separated(&p->p[k],w->links+(0..n-1)) &&
      \separated(&p->p[k],&w->end) &&
      \separated(&p->p[k],((double *)w->axes)+(0..3*n-1)) &&
      \separated(&p->p[k],((double *)w->origins)+(0..3*n-1));
*/

/*@ check lemma target_r_workspace_separation: \forall nc_pose *p,nc_ik_workspace *w,integer n,k;
      \separated(w,p) && 0 <= n <= 16 && 0 <= k < 9 ==>
      \separated(&p->r[k],w->links+(0..n-1)) &&
      \separated(&p->r[k],&w->end) &&
      \separated(&p->r[k],((double *)w->axes)+(0..3*n-1)) &&
      \separated(&p->r[k],((double *)w->origins)+(0..3*n-1));
*/

/*@ check lemma acceptance_pose_numeric_symmetric{A,B}: \forall nc_pose *p;
      fk_pose_numeric_equal{A,B}(p) ==> fk_pose_numeric_equal{B,A}(p);
*/

/* Frama-C merges the inductive definition below only if this struct has a tag. */
typedef struct pose_budget {
    double rotation, position, travel;
} pose_budget;

/* A trace records the actual represented budget values and only the lower
 * bounds already established by extend_budget. It is an inductive definition,
 * not an assumption that the C loop constructs a trace. */
/*@ predicate budget_trace_step(pose_budget before, real r, real p, real t,
                              pose_budget after) =
      (real)before.rotation+(1+(real)before.rotation)*r+
        (1/70368744177664.0)*(1+(real)before.rotation)*(1+r) <= after.rotation &&
      (real)before.position+(real)before.rotation*t+(1+(real)before.rotation)*p+
        (1/70368744177664.0)*(1+(real)before.travel+(real)before.position+
          (1+(real)before.rotation)*(t+p)) <= after.position &&
      (real)before.travel+t <= after.travel;
    predicate budget_trace_origin{L}(nc_pose *pose, pose_budget before, pose_budget after) =
      \exists real r,t;
        0 <= r && 0 <= t &&
        (\forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
          4*\abs(acceptance_row_inner(pose,i,j)-(i==j ? 1 : 0)) <= r) &&
        \abs((real)pose->p[0])+\abs((real)pose->p[1])+\abs((real)pose->p[2]) <= t &&
        budget_trace_step(before,r,0,t,after);
    predicate budget_trace_motion(integer kind, real q, pose_budget before, pose_budget after) =
      kind == 1 ? (\exists real p;
        (1/70368744177664.0)*\abs(q)+1e-301 <= p &&
        budget_trace_step(before,0,p,\abs(q),after)) :
        budget_trace_step(before,1/1099511627776.0,0,0,after);
*/
/*@ inductive budget_trace_chain{L}(nc_model *model, double *q, integer n, pose_budget last) {
      case budget_trace_empty{L}: \forall nc_model *model, double *q, pose_budget last;
        last.rotation == 0 && last.position == 0 && last.travel == 0 ==>
        budget_trace_chain(model,q,0,last);
      case budget_trace_append{L}:
        \forall nc_model *model, double *q, integer n, pose_budget before,middle,after;
        0 <= n < model->count && n < 16 &&
        budget_trace_chain(model,q,n,before) &&
        budget_trace_origin(&model->joints[n].origin,before,middle) &&
        budget_trace_motion(model->joints[n].kind,(real)q[n],middle,after) ==>
        budget_trace_chain(model,q,n+1,after);
    }
*/
/*@ predicate budget_trace_complete{L}(nc_model *model, double *q, integer n,
                                      nc_pose *local, real rotation, real position) =
      \exists pose_budget prefix,finished;
        budget_trace_chain(model,q,n,prefix) &&
        budget_trace_origin(local,prefix,finished) &&
        rotation == (real)finished.rotation && position == (real)finished.position;
*/

/* Transport the executed chain budget across numerically equal inputs. */
/*@ predicate budget_trace_inputs_match{A,B}(
        nc_model *model, double *source, double *result) =
      \at(model->count,A) == \at(model->count,B) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \at(model->joints[k].kind,A) == \at(model->joints[k].kind,B) &&
         \at((real)source[k],A) == \at((real)result[k],B)) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \forall pose_budget before,after;
           budget_trace_origin{A}(\at(&model->joints[k].origin,A),before,after) ==>
           budget_trace_origin{B}(\at(&model->joints[k].origin,B),before,after));
    predicate budget_trace_prefix_matches{A,B}(
        nc_model *model, double *source, double *result, integer n) =
      \forall pose_budget last;
        budget_trace_chain{A}(model,source,n,last) ==>
        budget_trace_chain{B}(model,result,n,last);
*/

/*@ predicate fk_trace_motion(nc_joint_kind kind, real x, real y, real z, real q, nc_pose d) =
      (kind == NC_PRISMATIC && d.r[0] == 1 && d.r[1] == 0 && d.r[2] == 0 && d.r[3] == 0 && d.r[4] == 1 && d.r[5] == 0 && d.r[6] == 0 && d.r[7] == 0 && d.r[8] == 1 &&
      \abs((real)d.p[0]-x*q) <= 3e-16*\abs(q)+1e-323 &&
      \abs((real)d.p[1]-y*q) <= 3e-16*\abs(q)+1e-323 &&
      \abs((real)d.p[2]-z*q) <= 3e-16*\abs(q)+1e-323) ||
      (kind == NC_REVOLUTE && d.p[0] == 0 && d.p[1] == 0 && d.p[2] == 0 &&
        (\exists real sw,cw; motion_trig_certificate(q,sw,cw) &&
        \abs((real)d.r[0]-(cw+x*x*(1-cw))) <= 8e-15 &&
        \abs((real)d.r[1]-(x*y*(1-cw)-z*sw)) <= 8e-15 &&
        \abs((real)d.r[2]-(x*z*(1-cw)+y*sw)) <= 8e-15 &&
        \abs((real)d.r[3]-(y*x*(1-cw)+z*sw)) <= 8e-15 &&
        \abs((real)d.r[4]-(cw+y*y*(1-cw))) <= 8e-15 &&
        \abs((real)d.r[5]-(y*z*(1-cw)-x*sw)) <= 8e-15 &&
        \abs((real)d.r[6]-(z*x*(1-cw)-y*sw)) <= 8e-15 &&
        \abs((real)d.r[7]-(z*y*(1-cw)+x*sw)) <= 8e-15 &&
        \abs((real)d.r[8]-(cw+z*z*(1-cw))) <= 8e-15));
*/

/*@ predicate fk_trace_step(nc_pose before, nc_pose origin, nc_joint_kind kind,
        real a, real b, real c, real q, nc_pose after) =
      \exists nc_pose middle, delta; \exists real x,y,z;
        fk_trace_axis(a,b,c,x,y,z) &&
        fk_trace_motion(kind,x,y,z,q,delta) &&
        fk_trace_compose(before,origin,middle) &&
        fk_trace_compose(middle,delta,after);
*/

/*@ predicate fk_trace_initial_step(nc_pose origin,nc_joint_kind kind,
        real a,real b,real c,real q,nc_pose after) =
      \exists nc_pose before;
        fk_trace_identity(before) && fk_trace_step(before,origin,kind,a,b,c,q,after);
    predicate fk_trace_prefix{L}(nc_model *m,double *q,nc_ik_workspace *w,integer n) =
      \forall integer j; 0 <= j < n ==>
        (j == 0 ? fk_trace_initial_step(m->joints[j].origin,m->joints[j].kind,
          (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
          (real)q[j],w->links[j]) :
          fk_trace_step(w->links[j-1],m->joints[j].origin,m->joints[j].kind,
          (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
          (real)q[j],w->links[j]));
*/

/* The FK trace with its links as a value, so that a returned result keeps it
 * after the workspace that held the links is reused. The value has the
 * workspace's type only so that a stored workspace can witness it; only its
 * links are read. */
/*@ predicate fk_links_prefix{L}(nc_model *m,double *q,nc_ik_workspace l,integer n) =
      \forall integer j; 0 <= j < n ==>
        (j == 0 ? fk_trace_initial_step(m->joints[j].origin,m->joints[j].kind,
          (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
          (real)q[j],l.links[j]) :
          fk_trace_step(l.links[j-1],m->joints[j].origin,m->joints[j].kind,
          (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],(real)m->joints[j].axis[2],
          (real)q[j],l.links[j]));
    predicate fk_endpoint_trace{L}(nc_model *m,double *q,nc_pose *e) =
      \exists nc_ik_workspace l;
        fk_links_prefix(m,q,l,m->count) && fk_trace_compose(l.links[m->count-1],m->tip,*e);
*/

/* nc_acceptance.c's acceptance_result_trace with the endpoint as a pose
 * value; each definition repeats its pointer form term by term. */
/*@ logic real acceptance_position_value{L}(nc_pose a,nc_pose *t) =
      ((real)a.p[0]-t->p[0])*((real)a.p[0]-t->p[0]) +
      ((real)a.p[1]-t->p[1])*((real)a.p[1]-t->p[1]) +
      ((real)a.p[2]-t->p[2])*((real)a.p[2]-t->p[2]);
    logic real acceptance_rotation_value{L}(nc_pose a,nc_pose *t) =
      ((real)a.r[0]-t->r[0])*((real)a.r[0]-t->r[0]) +
      ((real)a.r[1]-t->r[1])*((real)a.r[1]-t->r[1]) +
      ((real)a.r[2]-t->r[2])*((real)a.r[2]-t->r[2]) +
      ((real)a.r[3]-t->r[3])*((real)a.r[3]-t->r[3]) +
      ((real)a.r[4]-t->r[4])*((real)a.r[4]-t->r[4]) +
      ((real)a.r[5]-t->r[5])*((real)a.r[5]-t->r[5]) +
      ((real)a.r[6]-t->r[6])*((real)a.r[6]-t->r[6]) +
      ((real)a.r[7]-t->r[7])*((real)a.r[7]-t->r[7]) +
      ((real)a.r[8]-t->r[8])*((real)a.r[8]-t->r[8]);
    predicate acceptance_target_value{L}(nc_pose *p, real bound) =
      \forall integer i,j; 0 <= i < 3 && 0 <= j < 3 ==>
        4*\abs(acceptance_row_inner(p,i,j)-(i==j ? 1 : 0)) <= bound;
    predicate acceptance_result_value{L}(nc_model *model, double *q,
      nc_pose *target, nc_pose actual, real chain_rotation, real chain_position,
      real target_rotation, real chord, real position, real angle) =
      budget_trace_complete{L}(model,q,model->count,&model->tip,chain_rotation,chain_position) &&
      0 <= chain_rotation && 0 <= chain_position && 0 <= target_rotation &&
      acceptance_target_value(target,target_rotation) &&
      0 <= position-chain_position &&
      acceptance_position_value(actual,target) <=
        (position-chain_position)*(position-chain_position) &&
      0 <= chord-chain_rotation-target_rotation &&
      acceptance_rotation_value(actual,target) <=
        (chord-chain_rotation-target_rotation)*(chord-chain_rotation-target_rotation) &&
      (chord <= 2 ==> chord*(6369051672525773.0/9007199254740992.0)*
        (1+chord*chord*(3002399751580331.0/72057594037927936.0)) <= angle) &&
      (chord > 2 ==> angle == 3537118876014221.0/1125899906842624.0);
*/

/* ConvergedTrace of AcceptanceTrace.lean: a represented FK chain for q whose
 * endpoint meets the acceptance bounds position and angle. The step from
 * represented to ideal FK is acceptance_converged_bounds in Lean. */
/*@ predicate solve_converged_trace{L}(nc_model *m, double *q, nc_pose *target,
      real position, real angle) =
      \exists nc_ik_workspace l; \exists nc_pose actual; \exists real cr,cp,tr,chord;
        fk_links_prefix(m,q,l,m->count) && fk_trace_compose(l.links[m->count-1],m->tip,actual) &&
        acceptance_result_value(m,q,target,actual,cr,cp,tr,chord,position,angle);
*/

/* The converged trace of a result held by value. A result copied out of the
 * workspace, or stored in a caller's array, keeps this fact through later
 * writes to memory: only the model and the target are read through memory,
 * and callers state them at a fixed label. Each predicate is its pointer
 * form above with q[j] read as r.q[j]. */
/*@ inductive budget_result_chain{L}(nc_model *model, nc_ik_result r, integer n,
        pose_budget last) {
      case budget_result_empty{L}: \forall nc_model *model, nc_ik_result r, pose_budget last;
        last.rotation == 0 && last.position == 0 && last.travel == 0 ==>
        budget_result_chain(model,r,0,last);
      case budget_result_append{L}:
        \forall nc_model *model, nc_ik_result r, integer n, pose_budget before,middle,after;
        0 <= n < model->count && n < 16 &&
        budget_result_chain(model,r,n,before) &&
        budget_trace_origin(&model->joints[n].origin,before,middle) &&
        budget_trace_motion(model->joints[n].kind,(real)r.q[n],middle,after) ==>
        budget_result_chain(model,r,n+1,after);
    }
*/
/*@ predicate budget_result_complete{L}(nc_model *model, nc_ik_result r, integer n,
                                       nc_pose *local, real rotation, real position) =
      \exists pose_budget prefix,finished;
        budget_result_chain(model,r,n,prefix) &&
        budget_trace_origin(local,prefix,finished) &&
        rotation == (real)finished.rotation && position == (real)finished.position;
    predicate acceptance_result_held{L}(nc_model *model, nc_ik_result r,
      nc_pose *target, nc_pose actual, real chain_rotation, real chain_position,
      real target_rotation, real chord, real position, real angle) =
      budget_result_complete{L}(model,r,model->count,&model->tip,chain_rotation,chain_position) &&
      0 <= chain_rotation && 0 <= chain_position && 0 <= target_rotation &&
      acceptance_target_value(target,target_rotation) &&
      0 <= position-chain_position &&
      acceptance_position_value(actual,target) <=
        (position-chain_position)*(position-chain_position) &&
      0 <= chord-chain_rotation-target_rotation &&
      acceptance_rotation_value(actual,target) <=
        (chord-chain_rotation-target_rotation)*(chord-chain_rotation-target_rotation) &&
      (chord <= 2 ==> chord*(6369051672525773.0/9007199254740992.0)*
        (1+chord*chord*(3002399751580331.0/72057594037927936.0)) <= angle) &&
      (chord > 2 ==> angle == 3537118876014221.0/1125899906842624.0);
    predicate fk_links_result{L}(nc_model *m,nc_ik_result r,nc_ik_workspace l,integer n) =
      \forall integer j; 0 <= j < n ==>
        (j == 0 ? fk_trace_initial_step(m->joints[j].origin,m->joints[j].kind,
                    (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],
                    (real)m->joints[j].axis[2],(real)r.q[j],l.links[j])
                : fk_trace_step(l.links[j-1],m->joints[j].origin,m->joints[j].kind,
                    (real)m->joints[j].axis[0],(real)m->joints[j].axis[1],
                    (real)m->joints[j].axis[2],(real)r.q[j],l.links[j]));
    predicate solve_converged_held{L}(nc_model *m, nc_ik_result r, nc_pose *target) =
      \exists nc_ik_workspace l; \exists nc_pose actual; \exists real cr,cp,tr,chord;
        fk_links_result(m,r,l,m->count) && fk_trace_compose(l.links[m->count-1],m->tip,actual) &&
        acceptance_result_held(m,r,target,actual,cr,cp,tr,chord,
          r.position_error,r.angle_error);
*/
/* A converged result: its configuration within the limits, its reported
 * errors within the tolerances, and its pose fact. */
/*@ predicate solve_converged_result{L}(nc_model *m, nc_pose *target, nc_ik_options *o,
        nc_ik_result r) =
      r.status == NC_IK_CONVERGED &&
      (\forall integer j; 0 <= j < m->count ==>
        \is_finite(r.q[j]) && m->joints[j].lower <= r.q[j] <= m->joints[j].upper) &&
      \is_finite(r.position_error) && 0 <= r.position_error <= o->position_tolerance &&
      \is_finite(r.angle_error) && 0 <= r.angle_error &&
      (o->position_only == 0 ==> r.angle_error <= o->angle_tolerance) &&
      solve_converged_held(m,r,target);
*/

/* The solver's model kept between two states, and the model inputs of a
 * trace that this gives; nc_clear.c moves solve results with them. */
/*@ predicate solve_model_frame{A,B}(nc_model *m) =
      \forall double *p; !\separated(p,m) ==>
        (\at(\is_finite(*p),B) <==> \at(\is_finite(*p),A)) &&
        \at((real)*p,B) == \at((real)*p,A);
    predicate fk_model_match{A,B}(nc_model *m) =
      1 <= \at(m->count,A) <= 16 && \at(m->count,A) == \at(m->count,B) &&
      fk_trace_equal(\at(m->tip,A),\at(m->tip,B)) &&
      (\forall integer j; 0 <= j < \at(m->count,A) ==>
        fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B)) &&
        \at((real)m->joints[j].axis[0],A) == \at((real)m->joints[j].axis[0],B) &&
        \at((real)m->joints[j].axis[1],A) == \at((real)m->joints[j].axis[1],B) &&
        \at((real)m->joints[j].axis[2],A) == \at((real)m->joints[j].axis[2],B) &&
        \at(m->joints[j].kind,A) == \at(m->joints[j].kind,B));
    predicate budget_model_match{A,B}(nc_model *model) =
      \at(model->count,A) == \at(model->count,B) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \at(model->joints[k].kind,A) == \at(model->joints[k].kind,B)) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \forall pose_budget before,after;
           budget_trace_origin{A}(\at(&model->joints[k].origin,A),before,after) ==>
           budget_trace_origin{B}(\at(&model->joints[k].origin,B),before,after));
    predicate solve_model_inputs{A,B}(nc_model *m) =
      fk_model_match{A,B}(m) && budget_model_match{A,B}(m) &&
      fk_pose_numeric_equal{A,B}(\at(&m->tip,A));
*/

/* The exact path point and the bound that sample_path keeps the joint value within. */
/*@ logic real path_point(real start, real goal, real s) = start+s*(goal-start);
    logic real path_size(real start, real goal) = \max(\abs(start),\abs(goal));
    logic real path_slack(real start, real goal) = 1e-15*path_size(start,goal)+1e-301;
*/

/* TravelTrace of MotionCertificate.lean. A norm is any n with n*n above the squared length,
 * so a trace here implies the Lean one. */
/*@ predicate travel_norm(real x, real y, real z, real n) = 0 <= n && x*x+y*y+z*z <= n*n;
    logic real travel_lever(integer kind, real reach) = kind == NC_PRISMATIC ? 1 : reach;
    inductive travel_trace{L}(nc_model *m, double *start, double *goal, integer far, real seed,
                              integer j, real reach, real rate, real drift) {
      case travel_base{L}: \forall nc_model *m, double *start, *goal, integer far, real seed;
        travel_trace(m,start,goal,far,seed,far,seed,0,0);
      case travel_joint{L}: \forall nc_model *m, double *start, *goal, integer far, j,
          real seed, old_reach, old_rate, old_drift, reach, rate, drift, n;
        0 <= j < far ==>
        travel_trace(m,start,goal,far,seed,j+1,old_reach,old_rate,old_drift) ==>
        travel_norm(m->joints[j].origin.p[0],m->joints[j].origin.p[1],
          m->joints[j].origin.p[2],n) ==>
        old_reach+n+(m->joints[j].kind == NC_PRISMATIC ?
          path_size(start[j],goal[j]) : 0) <= reach ==>
        old_rate+\abs((real)goal[j]-start[j])*travel_lever(m->joints[j].kind,old_reach) <= rate ==>
        old_drift+path_slack(start[j],goal[j])*travel_lever(m->joints[j].kind,old_reach) <= drift ==>
        travel_trace(m,start,goal,far,seed,j,reach,rate,drift);
    }
*/
