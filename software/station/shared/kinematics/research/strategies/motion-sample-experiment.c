/* Experiment for the motion proof: the FK evidence of one sample, stated by value, still
 * holds after a second nc_fk call has overwritten the workspace it was read from.
 * Replayed by research/check_motion.py. */
#include "nc_scene.h"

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
    predicate sample_model_kept{A,B}(nc_model *m) =
      \forall integer j; 0 <= j < \at(m->count,B) ==>
        fk_trace_equal(\at(m->joints[j].origin,A),\at(m->joints[j].origin,B)) &&
        (\forall integer i; 0 <= i < 3 ==>
          \at((real)m->joints[j].axis[i],B) == \at((real)m->joints[j].axis[i],A));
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

/* budget_trace_chain over the joint values of a sample instead of a q array. */
/*@ inductive budget_value_chain{L}(nc_model *model, motion_sample v, integer n, pose_budget last) {
      case budget_value_empty{L}: \forall nc_model *model, motion_sample v, pose_budget last;
        last.rotation == 0 && last.position == 0 && last.travel == 0 ==>
        budget_value_chain(model,v,0,last);
      case budget_value_append{L}:
        \forall nc_model *model, motion_sample v, integer n, pose_budget before,middle,after;
        0 <= n < model->count && n < 16 &&
        budget_value_chain(model,v,n,before) &&
        budget_trace_origin(&model->joints[n].origin,before,middle) &&
        budget_trace_motion(model->joints[n].kind,(real)v.q[n],middle,after) ==>
        budget_value_chain(model,v,n+1,after);
    }
    predicate budget_value_complete{L}(nc_model *model, motion_sample v, integer n,
                                       nc_pose *local, real rotation, real position) =
      \exists pose_budget prefix,finished;
        budget_value_chain(model,v,n,prefix) &&
        budget_trace_origin(local,prefix,finished) &&
        rotation == (real)finished.rotation && position == (real)finished.position;
    predicate budget_value_inputs{A,B}(nc_model *model, double *q, motion_sample v) =
      \at(model->count,A) == \at(model->count,B) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \at(model->joints[k].kind,A) == \at(model->joints[k].kind,B) &&
         \at((real)q[k],A) == (real)v.q[k]) &&
      (\forall integer k; 0 <= k < \at(model->count,A) && k < 16 ==>
         \forall pose_budget before,after;
           budget_trace_origin{A}(\at(&model->joints[k].origin,A),before,after) ==>
           budget_trace_origin{B}(\at(&model->joints[k].origin,B),before,after));
    predicate budget_value_matches{A,B}(nc_model *model, double *q, motion_sample v, integer n) =
      \forall pose_budget last;
        budget_trace_chain{A}(model,q,n,last) ==> budget_value_chain{B}(model,v,n,last);
*/

/* scene_placement with the link pose and joint values of a sample in place of the
 * workspace and the q array. */
/*@ predicate sample_placement{L}(nc_model *m, motion_sample v, nc_shape *s, nc_pose t,
                                 real rotation, real position) =
      pose_quality(&s->local) &&
      (s->link == -1 || 0 <= s->link < m->count) &&
      (s->link == -1 ==> fk_trace_equal(s->local,t) && rotation == 0 && position == 0) &&
      (s->link != -1 ==> fk_trace_compose(v.links[s->link],s->local,t) &&
        budget_value_complete(m,v,s->link+1,&s->local,rotation,position));
*/

/*@ axiomatic SampleBudget {
    lemma budget_value_capture{A,B}: \forall nc_model *model, double *q, motion_sample v,
        integer n;
      0 <= n <= 16 && budget_value_inputs{A,B}(model,q,v) ==>
      budget_value_matches{A,B}(model,q,v,n);
    lemma budget_value_complete_capture{A,B}: \forall nc_model *model, double *q,
        motion_sample v, integer n, nc_pose *local, real rotation,position;
      0 <= n <= 16 && budget_value_inputs{A,B}(model,q,v) &&
      fk_pose_numeric_equal{A,B}(local) &&
      budget_trace_complete{A}(model,q,n,local,rotation,position) ==>
      budget_value_complete{B}(model,v,n,local,rotation,position);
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
    /* Stated once here so that the copying loop below need not look back across motion_links. */
    /*@ assert model_unchanged: sample_model_kept{Pre,Here}((nc_model*)m); */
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
    /*@ assert first_witness: sample_trace{Pre}((nc_model*)m,v) && sample_model{Pre}((nc_model*)m,v) &&
          (\forall integer k; 0 <= k < \at(m->count,Pre) ==> v.q[k] == \at(q1[k],Pre)); */
    if (!motion_links(m, q2, w))
        return 0;
    /*@ assert second_count: m->count == \at(m->count,Pre); */
    return 1;
}

/* Placement of one shape at a sample, stated over the sample's values: it no longer reads the
 * workspace or the q array that the next sample overwrites. */
/*@ requires \valid_read(m) && \initialized(&m->count) && 1 <= m->count <= 16;
    requires \forall integer k; 0 <= k < m->count ==>
      pose_quality((nc_pose*)&m->joints[k].origin) && \initialized(&m->joints[k].kind) &&
      \initialized(m->joints[k].origin.r+(0..8)) && \initialized(m->joints[k].origin.p+(0..2));
    requires \valid_read(q+(0..15)) && \initialized(q+(0..m->count-1)) &&
      (\forall integer k; 0 <= k < m->count ==> \is_finite(q[k]) && -1e6 <= q[k] <= 1e6);
    requires \valid_read(w) && (\forall integer k; 0 <= k < m->count ==>
      \initialized(w->links[k].r+(0..8)) && \initialized(w->links[k].p+(0..2)) &&
      rotation_bounded(&w->links[k],1e30) && translation_bounded(&w->links[k],1e30));
    requires \separated(m+(..),&__fc_errno) && \separated(q+(..),&__fc_errno);
    requires scene_local_pose((nc_shape*)s);
    requires \valid_read(v) && \initialized(v);
    requires value_q: \forall integer k; 0 <= k < m->count ==> v->q[k] == q[k];
    requires value_links: \forall integer k; 0 <= k < m->count ==>
      fk_trace_equal(w->links[k],v->links[k]);
    assigns \nothing;
    ensures placement_value: \result == 1 ==> \exists nc_pose t, real r, p;
      sample_placement{Pre}((nc_model*)m,\at(*v,Pre),(nc_shape*)s,t,r,p);
*/
int placement_value_experiment(const nc_model *m, const nc_shape *s, const double *q,
                               const nc_ik_workspace *w, const motion_sample *v) {
    nc_pose t;
    double allowance[2];
    /*@ assert placed_inputs: budget_value_inputs{Pre,Pre}((nc_model*)m,(double*)q,\at(*v,Pre)); */
    /*@ assert placed_local: fk_pose_numeric_equal{Pre,Pre}(&s->local); */
    /*@ assert placed_copy: 0 <= s->link < m->count ==>
          fk_trace_equal(w->links[s->link],v->links[s->link]); */
    if (!nc_place_shape(m, s, q, w, &t, allowance))
        return 0;
    /*@ assert placed_traced: scene_placement{Pre}((nc_model*)m,(double*)q,(nc_ik_workspace*)w,
          (nc_shape*)s,t,allowance[0],allowance[1]); */
    /*@ assert placed_world: \at(s->link,Pre) == -1 ==>
          fk_trace_equal(\at(s->local,Pre),t) && allowance[0] == 0 && allowance[1] == 0; */
    /*@ assert placed_compose: \at(s->link,Pre) != -1 ==>
          fk_trace_compose(\at(v->links[s->link],Pre),\at(s->local,Pre),t); */
    /*@ assert placed_budget: \at(s->link,Pre) != -1 ==>
          budget_value_complete{Pre}((nc_model*)m,\at(*v,Pre),\at(s->link,Pre)+1,&s->local,
            allowance[0],allowance[1]); */
    /*@ assert placed_value:
          sample_placement{Pre}((nc_model*)m,\at(*v,Pre),(nc_shape*)s,t,allowance[0],allowance[1]); */
    return 1;
}

/* IntervalCertified of MotionCertificate.lean for one pair and [left, right]. Norms appear
 * squared: 0 <= dn && |d|^2 <= dn^2 is norm d <= dn, and 0 <= dl && dl^2 <= |d|^2 is
 * dl <= norm d. travel_norm(p,n) only bounds the norm of high->local.p from above, so the
 * seed clause implies the Lean one. */
/*@ predicate motion_anchor_bound{L}(double *start, double *goal, motion_sample v, real anchor,
                                     integer j) =
      \abs(path_point(start[j],goal[j],anchor)-v.q[j]) <= path_slack(start[j],goal[j]);
    predicate motion_interval_at{L}(nc_model *m, double *start, double *goal, nc_shape *low,
        nc_shape *high, real depth, real left, real right, motion_sample v, real anchor,
        nc_pose tl, nc_pose th, real rl, real pl, real rh, real ph, real dx, real dy, real dz,
        real ul, real ral, real uh, real rah, real seed, real n, real reach, real rate,
        real drift, real dn, real dl) =
      sample_trace(m,v) && sample_model(m,v) &&
      left <= anchor <= right &&
      (\forall integer j; 0 <= j < m->count ==> motion_anchor_bound(start,goal,v,anchor,j)) &&
      sample_placement(m,v,low,tl,rl,pl) && sample_placement(m,v,high,th,rh,ph) &&
      projection_value_certificate(low,tl,dx,dy,dz,rl,pl,ul,ral) &&
      projection_value_certificate(high,th,-dx,-dy,-dz,rh,ph,uh,rah) &&
      travel_norm(high->local.p[0],high->local.p[1],high->local.p[2],n) && rah+n <= seed &&
      travel_trace(m,start,goal,high->link+1,seed,low->link+1,reach,rate,drift) &&
      0 <= dn && dx*dx+dy*dy+dz*dz <= dn*dn && 0 <= dl && dl*dl <= dx*dx+dy*dy+dz*dz &&
      ul+uh+((right-left)*rate+drift)*dn < depth*dl;
    predicate motion_interval{L}(nc_model *m, double *start, double *goal, nc_shape *low,
                                 nc_shape *high, real depth, real left, real right) =
      \exists motion_sample v, real anchor, nc_pose tl, th, real rl, pl, rh, ph, dx, dy, dz,
          ul, ral, uh, rah, seed, n, reach, rate, drift, dn, dl;
        motion_interval_at(m,start,goal,low,high,depth,left,right,v,anchor,tl,th,rl,pl,rh,ph,
          dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,dn,dl);
*/

/* What check_pair holds for one interval, each clause in the form its source ensures:
 * sample_trace and sample_model from the FK copy, the path bound from sample_path with v.q
 * equal to the sampled q, sample_placement from placement_value_experiment, the two
 * certificates and ua+ub <= sum from nc_pair_projection, radius <= pair_radius from the
 * check in check_pair, the seed and travel_trace from bound_travel, the norm of d from
 * nc_upper_norm, the interval bound from interval_certified, and limit <= depth*dl from
 * the phase (dl = 0 and limit = 0 when free). */
/*@ axiomatic MotionInterval {
    lemma motion_interval_parts{L}: \forall nc_model *m, double *start, *goal, *q,
        nc_shape *low, *high, motion_sample v, nc_pose tl, th,
        real depth, left, right, rl, pl, rh, ph, dx, dy, dz, ul, ral, uh, rah, sum, radius,
          seed, n, reach, rate, drift, norm, limit, dl;
      sample_trace(m,v) && sample_model(m,v) &&
      0 <= left <= right &&
      (\forall integer j; 0 <= j < m->count ==> (real)v.q[j] == q[j] &&
        \abs(path_point(start[j],goal[j],left)-q[j]) <= path_slack(start[j],goal[j])) &&
      sample_placement(m,v,low,tl,rl,pl) && sample_placement(m,v,high,th,rh,ph) &&
      projection_value_certificate(low,tl,dx,dy,dz,rl,pl,ul,ral) &&
      projection_value_certificate(high,th,-dx,-dy,-dz,rh,ph,uh,rah) && ul+uh <= sum &&
      rah <= radius &&
      travel_norm(high->local.p[0],high->local.p[1],high->local.p[2],n) && radius+n <= seed &&
      travel_trace(m,start,goal,high->link+1,seed,low->link+1,reach,rate,drift) &&
      0 <= norm && dx*dx+dy*dy+dz*dz <= norm*norm &&
      sum+((right-left)*rate+drift)*norm < limit &&
      0 <= dl && dl*dl <= dx*dx+dy*dy+dz*dz && limit <= depth*dl ==>
      motion_interval_at(m,start,goal,low,high,depth,left,right,v,left,tl,th,rl,pl,rh,ph,
        dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,norm,dl);
    lemma motion_interval_intro{L}: \forall nc_model *m, double *start, *goal,
        nc_shape *low, *high, motion_sample v, nc_pose tl, th, real depth, left, right, anchor,
        rl, pl, rh, ph, dx, dy, dz, ul, ral, uh, rah, seed, n, reach, rate, drift, dn, dl;
      motion_interval_at(m,start,goal,low,high,depth,left,right,v,anchor,tl,th,rl,pl,rh,ph,
        dx,dy,dz,ul,ral,uh,rah,seed,n,reach,rate,drift,dn,dl) ==>
      motion_interval(m,start,goal,low,high,depth,left,right);
    }
*/
