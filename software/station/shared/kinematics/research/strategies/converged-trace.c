/* The by-value FK trace of a converged result (solve_converged_trace). */
/*@ strategy trace_leaf:
      \prover("alt-ergo","z3","cvc5",15);
*/
/* A workspace value witnesses the trace: name it, then compare the prefixes
 * index by index. */
/*@ strategy trace_capture:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \goal(g:P_fk_endpoint_trace((..))), \select(g),
        \children(trace_capture_witness)),
      \tactic("Wp.unfold", \goal(g:P_fk_links_prefix((..))), \select(g),
        \children(trace_capture_prefix)),
      trace_leaf;
*/
/*@ strategy trace_capture_witness:
      \tactic("Wp.instance", \goal(g), \when(P_fk_links_prefix(f,i,m,q,l,n)),
        \param("P1",l), \children(trace_leaf)),
      trace_leaf;
*/
/*@ strategy trace_capture_prefix:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_prefix((..))), \select(h),
        \children(trace_leaf)),
      trace_leaf;
*/
/*@ proof trace_capture: capture_prefix, capture_traced; */

/* Retarget a by-value prefix: each joint's step follows from the old one by
 * the step and initial congruence lemmas, the links being the same. */
/*@ strategy trace_retarget:
      \tactic("Wp.unfold", \goal(g:P_fk_links_prefix((..))), \select(g),
        \children(trace_retarget_open)),
      \tactic("Wp.unfold", \goal(g:P_fk_endpoint_trace((..))), \select(g),
        \children(trace_retarget_endpoint)),
      trace_leaf;
*/
/*@ strategy trace_retarget_open:
      \tactic("Wp.unfold", \incontext(h:P_fk_links_prefix((..))), \select(h),
        \children(trace_retarget_open)),
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_inputs_match((..))), \select(h),
        \children(trace_retarget_open)),
      \tactic("Wp.split", \goal(g), \children(trace_retarget_open)),
      trace_leaf;
*/
/*@ strategy trace_retarget_endpoint:
      \tactic("Wp.unfold", \incontext(h:P_fk_endpoint_trace((..))), \select(h),
        \children(trace_retarget_endpoint)),
      \tactic("Wp.instance", \goal(g), \when(P_fk_links_prefix(f,i,m,q,l,n)),
        \param("P1",l), \children(trace_endpoint_parts)),
      trace_leaf;
*/
/*@ strategy trace_endpoint_parts:
      \tactic("Wp.split", \goal(a && b), \children(trace_endpoint_parts)),
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a,y,z)),
        \incontext(P_fk_trace_compose(x,b,c)),
        \param("lemma","trace_compose_right_equal"), \param("P1",a), \param("P2",b),
        \param("P3",c), \param("P4",y), \param("P5",z), \children(trace_leaf)),
      \tactic("Wp.lemma", \goal(P_fk_links_prefix(f,i,mm,d,l,n)),
        \when(P_fk_trace_inputs_match(a1,a2,a3,a4,m,q0,q1)),
        \param("lemma","fk_links_full_retarget"), \param("P1",a1), \param("P2",a2),
        \param("P3",a3), \param("P4",a4), \param("P5",m), \param("P6",q0),
        \param("P7",q1), \param("P8",l), \children(trace_leaf)),
      trace_leaf;
*/
/*@ strategy trace_endpoint_leaf:
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ proof trace_retarget: fk_links_prefix_retarget, fk_endpoint_trace_retarget; */

/* A composition with equal-valued operands: unfold it on both sides, compare
 * component by component. */
/*@ strategy trace_congruence:
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_inputs_match((..))), \select(h),
        \children(trace_congruence)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_compose((..))), \select(g),
        \children(trace_congruence)),
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_compose((..))), \select(h),
        \children(trace_congruence)),
      \tactic("Wp.unfold", \incontext(h:P_fk_trace_equal((..))), \select(h),
        \children(trace_congruence)),
      \tactic("Wp.split", \goal(a && b), \children(trace_congruence)),
      \tactic("Wp.filter", \children(trace_leaf)),
      trace_leaf;
*/

/* The endpoint composition with an equal-valued tip and endpoint: name the
 * congruence lemma's operands, which its conclusion alone does not fix. */
/*@ strategy trace_tip:
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a,y,z)),
        \incontext(P_fk_trace_compose(x,b,c)),
        \param("lemma","trace_compose_right_equal"), \param("P1",a), \param("P2",b),
        \param("P3",c), \param("P4",y), \param("P5",z), \children(trace_leaf)),
      trace_leaf;
*/

/*@ strategy value_frame_definitions:
      \tactic("Wp.unfold", \ingoal(L_acceptance_position_value((..))), \children(value_frame_definitions)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_value((..))), \children(value_frame_definitions)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_target_value((..))), \children(value_frame_definitions)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_target_bound((..))), \children(value_frame_definitions)),
      \tactic("Wp.unfold", \incontext(P_fk_pose_numeric_equal((..))), \children(value_frame_definitions)),
      \prover("alt-ergo","z3","cvc5",10);
*/

/*@ strategy value_retarget_split:
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_value((..))),
        \children(value_retarget_split)),
      \tactic("Wp.unfold", \pattern(P_acceptance_result_value((..))),
        \children(value_retarget_split)),
      \tactic("Wp.split", \goal(g), \children(value_retarget_split)),
      \tactic("Wp.filter", \children(value_retarget_leaf)),
      \prover("alt-ergo","cvc5","z3",10);
*/
/*@ strategy value_retarget_leaf:
      \prover("alt-ergo","cvc5","z3",10);
*/

/* Input frames: open the predicates, split per conjunct, and per joint. */
/*@ strategy inputs_open:
      \tactic("Wp.unfold", \ingoal(P_solve_trace_inputs((..))), \children(inputs_open)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_inputs_match((..))), \children(inputs_open)),
      \tactic("Wp.unfold", \ingoal(P_budget_trace_inputs_match((..))), \children(inputs_open)),
      \tactic("Wp.unfold", \incontext(P_solve_trace_inputs((..))), \children(inputs_open)),
      \tactic("Wp.unfold", \incontext(P_solve_kept((..))), \children(inputs_open)),
      \tactic("Wp.unfold", \incontext(P_solve_int_frame((..))), \children(inputs_open)),
      \tactic("Wp.split", \goal(g), \children(inputs_open)),
      \tactic("Wp.filter", \children(inputs_leaf)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_equal((..))), \children(inputs_equal)),
      inputs_leaf;
*/
/*@ strategy inputs_leaf:
      \prover("alt-ergo","cvc5","z3",15);
*/
/*@ strategy inputs_equal:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_equal((..))), \children(inputs_equal)),
      \tactic("Wp.unfold", \incontext(P_fk_pose_numeric_equal((..))), \children(inputs_equal)),
      \tactic("Wp.split", \goal(g), \children(inputs_equal)),
      inputs_leaf;
*/
/*@ strategy inputs_direct:
      \tactic("Wp.unfold", \ingoal(P_solve_trace_inputs((..))), \children(inputs_direct)),
      \tactic("Wp.unfold", \incontext(P_solve_kept((..))), \children(inputs_direct)),
      \tactic("Wp.unfold", \incontext(P_solve_int_frame((..))), \children(inputs_direct)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_inputs_match((..))), \children(inputs_direct)),
      \tactic("Wp.unfold", \ingoal(P_budget_trace_inputs_match((..))), \children(inputs_direct)),
      \tactic("Wp.unfold", \incontext(P_solve_trace_inputs((..))), \children(inputs_direct)),
      \tactic("Wp.split", \goal(g), \children(inputs_direct)),
      \prover("alt-ergo","cvc5","z3",15),
      \tactic("Wp.filter", \children(inputs_leaf)),
      inputs_leaf;
*/

/* One frame lemma applied with the operands named, its premise left to the
 * solver frame lemmas. */
/*@ strategy frame_values:
      \tactic("Wp.lemma", \goal(P_budget_trace_origin(mb,p,b,a)),
        \when(P_budget_trace_origin(ma,p,b,a)),
        \param("lemma","budget_trace_origin_frame"), \param("P1",ma), \param("P2",mb),
        \param("P3",p), \param("P4",b), \param("P5",a), \children(inputs_leaf)),
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(Load_S1(p,ma),Load_S1(p,mb))),
        \param("lemma","solve_pose_value"), \param("P1",ma), \param("P2",mb),
        \param("P3",p), \children(inputs_leaf)),
      inputs_leaf;
*/

/*@ strategy traced_open:
      \tactic("Wp.unfold", \ingoal(P_search_traced((..))), \children(traced_open)),
      \tactic("Wp.unfold", \ingoal(P_search_trial_traced((..))), \children(traced_open)),
      \tactic("Wp.unfold", \incontext(P_search_traced((..))), \children(traced_open)),
      \tactic("Wp.unfold", \incontext(P_search_trial_traced((..))), \children(traced_open)),
      \tactic("Wp.unfold", \incontext(P_solve_trace_inputs((..))), \children(traced_open)),
      \prover("alt-ergo","cvc5","z3",20),
      \tactic("Wp.filter", \children(inputs_leaf)),
      inputs_leaf;
*/

/* The converged trace under kept inputs: the context's witnesses serve the
 * goal; each part has its retarget lemma. */
/*@ strategy converged_retarget:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_trace((..))), \select(g),
        \children(converged_retarget)),
      \tactic("Wp.unfold", \incontext(h:P_solve_converged_trace((..))), \select(h),
        \children(converged_retarget)),
      \tactic("Wp.unfold", \incontext(h:P_solve_trace_inputs((..))), \select(h),
        \children(converged_retarget)),
      \tactic("Wp.instance", \goal(g),
        \when(P_fk_links_prefix(f,i,m,q,l,n)),
        \when(P_acceptance_result_value(f2,i2,mo,q2,t,a,cr,cp,tr,ch,pos,ang)),
        \param("P1",l), \param("P2",a), \param("P3",cr), \param("P4",cp), \param("P5",tr),
        \param("P6",ch), \children(converged_parts)),
      trace_leaf;
*/
/*@ strategy converged_parts:
      \tactic("Wp.split", \goal(a && b), \children(converged_parts)),
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a,y,z)),
        \incontext(P_fk_trace_compose(x,b,c)),
        \param("lemma","trace_compose_right_equal"), \param("P1",a), \param("P2",b),
        \param("P3",c), \param("P4",y), \param("P5",z), \children(trace_leaf)),
      \tactic("Wp.lemma", \goal(P_fk_links_prefix(f,i,mm,d,l,n)),
        \when(P_fk_trace_inputs_match(a1,a2,a3,a4,m,q0,q1)),
        \param("lemma","fk_links_full_retarget"), \param("P1",a1), \param("P2",a2),
        \param("P3",a3), \param("P4",a4), \param("P5",m), \param("P6",q0),
        \param("P7",q1), \param("P8",l), \children(trace_leaf)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_value((..))),
        \children(converged_value)),
      trace_leaf;
*/
/*@ strategy converged_value:
      \tactic("Wp.clear", \incontext(h:P_fk_links_prefix((..))), \select(h),
        \children(converged_value)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h),
        \children(converged_value)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_inputs_match((..))), \select(h),
        \children(converged_value)),
      value_retarget_split;
*/

/*@ strategy converged_intro:
      \tactic("Wp.unfold", \goal(g:P_solve_converged_trace((..))), \select(g),
        \children(converged_intro)),
      \tactic("Wp.unfold", \incontext(h:P_fk_endpoint_trace((..))), \select(h),
        \children(converged_intro)),
      \tactic("Wp.instance", \goal(g),
        \when(P_fk_links_prefix(f,i,m,q,l,n)),
        \when(P_fk_trace_compose(x,tp,a)),
        \when(P_acceptance_result_trace(f2,i2,mo,q2,t,e,cr,cp,tr,ch,pos,ang)),
        \param("P1",l), \param("P2",a), \param("P3",cr), \param("P4",cp), \param("P5",tr),
        \param("P6",ch), \children(converged_intro_parts)),
      trace_leaf;
*/
/*@ strategy converged_intro_parts:
      \tactic("Wp.split", \goal(a && b), \children(converged_intro_parts)),
      \tactic("Wp.clear", \incontext(h:P_fk_links_prefix((..))), \select(h),
        \children(converged_intro_parts)),
      trace_leaf;
*/
