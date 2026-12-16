/* Lemmas about FK traces. Unfold the trace predicates, then compare components. */
/*@ strategy lemma_smt:
      \prover("alt-ergo","z3","cvc5","gappa",60);
*/
/*@ strategy lemma_values:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_equal((..))), \children(lemma_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_axis_equal((..))), \children(lemma_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_compose((..))), \children(lemma_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_motion((..))), \children(lemma_motion)),
      \tactic("Wp.unfold", \incontext(P_pose_numeric_frame((..))), \children(lemma_values)),
      \tactic("Wp.split", \goal(g), \children(lemma_values)),
      lemma_smt;
*/
/* The certificate in the hypotheses names the sine and cosine witnesses. */
/*@ strategy lemma_motion:
      \tactic("Wp.split", \goal(a && b), \children(lemma_motion)),
      \tactic("Wp.instance", \goal(g), \when(P_motion_trig_certificate(q,s,c)),
        \param("P1",s), \param("P2",c), \children(lemma_motion_values)),
      lemma_motion_values;
*/
/*@ strategy lemma_motion_values:
      \tactic("Wp.unfold", \incontext(P_fk_trace_equal((..))), \children(lemma_motion_values)),
      \tactic("Wp.split", \goal(g), \children(lemma_motion_values)),
      \prover("alt-ergo","z3","cvc5","gappa",150);
*/
/*@ proof lemma_values: trace_composition_projection, trace_pose_numeric_frame,
      trace_axis_pose_frame, trace_motion_projection, trace_revolute_projection; */

/* The first contraposition turns the old witnesses into variables. The second
 * restores the goal, which then takes those witnesses. */
/*@ strategy lemma_congruence:
      \tactic("Wp.contrapose", \goal(P_fk_trace_motion((..))),
        \incontext(h:P_fk_trace_motion((..))), \select(h), \children(lemma_congruence_open)),
      lemma_smt;
*/
/*@ strategy lemma_congruence_open:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_motion((..))), \children(lemma_congruence_open)),
      \tactic("Wp.split", \goal(a && b), \children(lemma_congruence_open)),
      \tactic("Wp.contrapose", \goal(g), \incontext(h:!P_fk_trace_motion((..))), \select(h),
        \children(lemma_congruence_close)),
      lemma_smt;
*/
/*@ strategy lemma_congruence_close:
      \tactic("Wp.unfold", \goal(g:P_fk_trace_motion((..))), \select(g), \children(lemma_motion)),
      lemma_smt;
*/
/*@ proof lemma_congruence: trace_motion_congruence; */

/* Keep poses folded and use the congruence lemmas for each composition. */
/*@ strategy lemma_step:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_step((..))), \select(h), \children(lemma_step)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_step((..))), \select(g), \children(lemma_step_witness)),
      lemma_smt;
*/
/*@ strategy lemma_step_witness:
      \tactic("Wp.instance", \goal(g), \when(P_fk_trace_motion(kind,x,y,z,q,delta)),
        \when(P_fk_trace_compose(middle,delta,after)),
        \param("P1",middle), \param("P2",delta), \param("P3",x), \param("P4",y), \param("P5",z),
        \children(lemma_parts)),
      lemma_smt;
*/
/*@ strategy lemma_parts:
      \prover("alt-ergo","z3","cvc5","gappa",3),
      \tactic("Wp.split", \goal(a && b), \children(lemma_parts)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_compose((..))), \select(g), \children(lemma_compose)),
      lemma_smt;
*/
/*@ strategy lemma_compose:
      \tactic("Wp.unfold", \incontext(P_fk_trace_compose((..))), \children(lemma_compose)),
      \tactic("Wp.unfold", \incontext(P_fk_trace_equal((..))), \children(lemma_compose)),
      \tactic("Wp.split", \goal(g), \children(lemma_compose)),
      \prover("gappa",20),
      lemma_smt;
*/
/*@ strategy lemma_initial:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_initial_step((..))), \select(h), \children(lemma_initial)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_initial_step((..))), \select(g), \children(lemma_initial)),
      \tactic("Wp.instance", \goal(g), \when(P_fk_trace_identity(before)), \param("P1",before),
        \children(lemma_parts)),
      lemma_smt;
*/
/*@ proof lemma_step: trace_step_congruence, trace_step_before_equal; */
/*@ proof lemma_initial: trace_initial_congruence; */

/*@ strategy lemma_members:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_cache_equal((..))), \children(lemma_members)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_model_equal((..))), \select(g), \children(lemma_model)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_prefix((..))), \select(g), \children(lemma_prefix)),
      lemma_smt;
*/
/*@ strategy lemma_model:
      \tactic("Wp.split", \goal(a && b), \children(lemma_model)),
      \tactic("Wp.lemma", \goal(P_fk_joint_numeric_equal(after,ints,before,old_ints,j)),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,out)),
        \param("lemma","fk_pose_frame_joint_equal"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc), \param("P4",before),
        \param("P5",old_ints), \param("P6",j), \param("P7",out), \children(lemma_model_part)),
      \tactic("Wp.contrapose", \goal(of_f64(before[p]) == of_f64(after[p])),
        \incontext(h:P_pose_numeric_frame((..))), \select(h), \children(lemma_frame_cell)),
      lemma_smt;
*/
/*@ strategy lemma_frame_cell:
      \tactic("Wp.unfold", \ingoal(P_pose_numeric_frame((..))), \children(lemma_frame_cell)),
      \tactic("Wp.instance", \goal(g), \incontext(of_f64(before[p]) != of_f64(after[p])),
        \select(g), \param("P1",p), \children(lemma_model_part)),
      lemma_smt;
*/
/*@ strategy lemma_model_part:
      \tactic("Wp.unfold", \incontext(P_fk_trace_model_ints((..))), \children(lemma_model_part)),
      lemma_smt;
*/
/* Use the old prefix at the first joint, or let the solvers choose a later one. */
/*@ strategy lemma_prefix:
      \tactic("Wp.split", \goal(g), \children(lemma_prefix)),
      \tactic("Wp.contrapose", \goal(P_fk_trace_initial_step((..))),
        \incontext(h:P_fk_trace_prefix((..))), \select(h), \children(lemma_prefix_first)),
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_prefix((..))), \select(h), \children(lemma_smt)),
      lemma_smt;
*/
/*@ strategy lemma_prefix_first:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_prefix((..))), \children(lemma_prefix_first)),
      \tactic("Wp.instance", \goal(g), \param("P1",0), \children(lemma_smt)),
      lemma_smt;
*/
/*@ proof lemma_members: trace_cache_pose_frame, trace_cache_vector_frame,
      trace_model_pose_frame, trace_prefix_transport; */

/* Instantiate the cache invariant at the requested joint. */
/*@ strategy lemma_cache_member:
      \tactic("Wp.split", \goal(a && b), \children(lemma_cache_member)),
      \tactic("Wp.contrapose", \goal(P_fk_current_vectors_initialized((..))),
        \incontext(h:P_fk_cache_initialized((..))), \select(h), \children(lemma_cache_witness)),
      \tactic("Wp.unfold", \incontext(h:P_fk_cache_initialized((..))), \select(h), \children(lemma_smt)),
      lemma_smt;
*/
/*@ strategy lemma_cache_witness:
      \tactic("Wp.unfold", \ingoal(P_fk_cache_initialized((..))), \children(lemma_cache_witness)),
      \tactic("Wp.instance", \goal(g), \incontext(!P_fk_current_vectors_initialized(init,w,j)),
        \select(g), \param("P1",j), \children(lemma_cache_vectors)),
      lemma_smt;
*/
/*@ strategy lemma_cache_vectors:
      \tactic("Wp.unfold", \pattern(P_fk_current_vectors_initialized((..))), \children(lemma_cache_vectors)),
      lemma_smt;
*/
/*@ strategy lemma_cache_extend:
      \tactic("Wp.unfold", \goal(g:P_fk_cache_initialized((..))), \select(g), \children(lemma_cache_extend)),
      \tactic("Wp.split", \goal(a && b), \children(lemma_cache_extend)),
      \tactic("Wp.cut", \goal(g:init[shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),i)]),
        \select(j), \param("clause",P_fk_current_vectors_initialized(init,w,j)),
        \child("Clause",lemma_smt), \child("Assume",lemma_cache_vectors)),
      \tactic("Wp.cut", \goal(g:init[shift_float64(shift_A3_float64(shiftfield_F6_origins(w),j),i)]),
        \select(j), \param("clause",P_fk_current_vectors_initialized(init,w,j)),
        \child("Clause",lemma_smt), \child("Assume",lemma_cache_vectors)),
      lemma_smt;
*/
/*@ proof lemma_cache_member: fk_cache_initialized_member; */
/*@ proof lemma_cache_extend: fk_cache_initialization_extend; */
