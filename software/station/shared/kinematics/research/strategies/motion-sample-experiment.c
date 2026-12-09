/* Experiment for the motion proof: the FK evidence of one sample, stated by value, still
 * holds after a second nc_fk call has overwritten the workspace it was read from.
 * Replayed by research/check_motion.py. */
#include "nc_internal.h"

/* One sample of the path, by value: later FK calls overwrite the workspace it came from. */
typedef struct motion_sample {
    double q[NC_IK_MAX_DOF];
    nc_pose links[NC_IK_MAX_DOF], origins[NC_IK_MAX_DOF];
    double axes[NC_IK_MAX_DOF][3];
} motion_sample;

/*@ predicate sample_joint{L}(nc_model *m, motion_sample v, integer j) =
      j == 0 ? fk_trace_initial_step(v.origins[j],m->joints[j].kind,
          (real)v.axes[j][0],(real)v.axes[j][1],(real)v.axes[j][2],(real)v.q[j],v.links[j]) :
        fk_trace_step(v.links[j-1],v.origins[j],m->joints[j].kind,
          (real)v.axes[j][0],(real)v.axes[j][1],(real)v.axes[j][2],(real)v.q[j],v.links[j]);
    predicate sample_trace{L}(nc_model *m, motion_sample v) =
      \forall integer j; 0 <= j < m->count ==> sample_joint(m,v,j);
    predicate sample_model{L}(nc_model *m, motion_sample v) =
      \forall integer j; 0 <= j < m->count ==> fk_trace_equal(v.origins[j],m->joints[j].origin) &&
        (\forall integer i; 0 <= i < 3 ==> (real)v.axes[j][i] == (real)m->joints[j].axis[i]);
    predicate motion_fk_kept{A,B}(nc_ik_workspace *w) =
      (\forall double *p; \separated(p,w) ==> (\at(\is_finite(*p),A) <==> \at(\is_finite(*p),B)) &&
        \at((real)*p,A) == \at((real)*p,B)) &&
      (\forall char *p; \separated(p,w) ==> (\initialized{A}(p) <==> \initialized{B}(p)));
*/

/*@ axiomatic SampleValue {
    lemma sample_origin_kept{A,B}: \forall nc_model *m, nc_ik_workspace *w, integer j;
      \separated(m,w) && motion_fk_kept{A,B}(w) && 0 <= j < 16 ==>
      fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B));
    lemma sample_axis_kept{A,B}: \forall nc_model *m, nc_ik_workspace *w, integer j,i;
      \separated(m,w) && motion_fk_kept{A,B}(w) && 0 <= j < 16 && 0 <= i < 3 ==>
      \at((real)m->joints[j].axis[i],A) == \at((real)m->joints[j].axis[i],B);
    }
*/

/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires links_ready: \initialized(m->tip.r+(0..8)) && \initialized(m->tip.p+(0..2)) &&
      (\forall integer j; 0 <= j < m->count ==>
        \initialized(m->joints[j].origin.r+(0..8)) && \initialized(m->joints[j].origin.p+(0..2)) &&
        \initialized(m->joints[j].axis+(0..2)) && \initialized(&m->joints[j].kind) &&
        \initialized(&m->joints[j].lower) && \initialized(&m->joints[j].upper));
    requires \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1));
    requires \valid(w);
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q+(..),&__fc_errno) && \separated(q+(0..15),w);
    terminates \true; exits \false;
    assigns *w;
    ensures \result == 0 || \result == 1;
    ensures \result == 1 ==> fk_trace_prefix((nc_model*)m,(double*)q,w,m->count);
*/
static int motion_links(const nc_model *m, const double *q, nc_ik_workspace *w) {
    /*@ assert fk_ready: \initialized(&m->tip) &&
          \forall integer i; 0 <= i < m->count ==> \initialized(&m->joints[i]); */
    return nc_fk(m, q, w);
}

/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \initialized(m->tip.r+(0..8)) && \initialized(m->tip.p+(0..2)) &&
      (\forall integer j; 0 <= j < m->count ==>
        \initialized(m->joints[j].origin.r+(0..8)) && \initialized(m->joints[j].origin.p+(0..2)) &&
        \initialized(m->joints[j].axis+(0..2)) && \initialized(&m->joints[j].kind) &&
        \initialized(&m->joints[j].lower) && \initialized(&m->joints[j].upper));
    requires \valid_read(q1+(0..15)) && \initialized(q1+(0..m->count-1));
    requires \valid_read(q2+(0..15)) && \initialized(q2+(0..m->count-1));
    requires \valid(w);
    requires \separated(m,w) && \separated(m+(..),&__fc_errno) && \separated(w+(..),&__fc_errno);
    requires \separated(q1+(..),&__fc_errno) && \separated(q2+(..),&__fc_errno);
    requires \separated(q1+(0..15),w) && \separated(q2+(0..15),w);
    assigns *w;
    ensures kept_sample: \result == 1 ==> \exists motion_sample v;
      sample_trace{Pre}(m,v) && sample_model{Pre}(m,v) &&
      (\forall integer j; 0 <= j < \at(m->count,Pre) ==> v.q[j] == \at(q1[j],Pre));
*/
int sample_value_experiment(const nc_model *m, const double *q1, const double *q2,
                            nc_ik_workspace *w) {
    /*@ ghost motion_sample v; */
    if (!motion_links(m, q1, w))
        return 0;
    /*@ assert first_outside: motion_fk_kept{Pre,Here}(w); */
    /*@ ghost
      v.q[0] = q1[0];
      v.links[0] = w->links[0];
      v.origins[0] = m->joints[0].origin;
      v.axes[0][0] = m->joints[0].axis[0];
      v.axes[0][1] = m->joints[0].axis[1];
      v.axes[0][2] = m->joints[0].axis[2];
    */
    /*@ assert first_joint: sample_joint((nc_model*)m,v,0); */
    /*@ ghost
      /@ loop invariant 1 <= j <= m->count;
         loop invariant first_kept: sample_joint((nc_model*)m,v,0);
         loop invariant copied_q: \forall integer k; 0 <= k < j ==> v.q[k] == q1[k];
         loop invariant copied: \forall integer k; 0 <= k < j ==> v.links[k] == w->links[k];
         loop invariant copied_origin: \forall integer k; 0 <= k < j ==>
           v.origins[k] == m->joints[k].origin;
         loop invariant copied_axis: \forall integer k,i; 0 <= k < j && 0 <= i < 3 ==>
           v.axes[k][i] == m->joints[k].axis[i];
         loop invariant traced: \forall integer k; 1 <= k < j ==> sample_joint((nc_model*)m,v,k);
         loop invariant modeled: \forall integer k; 0 <= k < j ==>
           fk_trace_equal(v.origins[k],\at(m->joints[k].origin,Pre)) &&
           (\forall integer i; 0 <= i < 3 ==> (real)v.axes[k][i] == \at((real)m->joints[k].axis[i],Pre));
         loop assigns j, v;
         loop variant m->count - j; @/
      for (int j = 1; j < m->count; j++) {
        v.q[j] = q1[j];
        v.links[j] = w->links[j];
        v.origins[j] = m->joints[j].origin;
        v.axes[j][0] = m->joints[j].axis[0];
        v.axes[j][1] = m->joints[j].axis[1];
        v.axes[j][2] = m->joints[j].axis[2];
      }
    */
    /*@ assert first_sample: sample_trace((nc_model*)m,v); */
    /*@ assert first_model: sample_model{Pre}((nc_model*)m,v); */
    if (!motion_links(m, q2, w))
        return 0;
    /*@ assert second_count: m->count == \at(m->count,Pre); */
    return 1;
}
