/* Prover budgets in this file keep about three times the slowest closing time
 * seen while the machine was loaded; goals that sat near a smaller budget
 * missed under load. */

/* Solver frames: unfold the LDL, box, search, limit and pose predicates in the goal and hypotheses, split the
 * conjunction, split reads over writes, and give each part to the solvers without unrelated hypotheses. */
/*@ strategy solver_leaf:
      \prover("alt-ergo","z3","cvc5",20);
*/
/* The converged-pose trace facts quantify over memory and the FK chain; goals
 * that do not use them time out with them in context. They are dropped only
 * after the filtered context has failed, so no goal that closes with them
 * loses them. */
/*@ strategy solver_untraced:
      \tactic("Wp.clear", \incontext(h:P_fk_endpoint_trace((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_converged_trace((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_traced((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_trial_traced((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_trace_inputs((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_inputs_match((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_model_frame((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_pose_real_equal((..))), \select(h), \children(solver_untraced)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ strategy solver_filtered:
      \prover("alt-ergo","z3","cvc5",20),
      \tactic("Wp.clear", \incontext(h:P_fk_endpoint_trace((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_converged_trace((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_traced((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_trial_traced((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_trace_inputs((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_inputs_match((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_model_frame((..))), \select(h), \children(solver_untraced)),
      \tactic("Wp.clear", \incontext(h:P_pose_real_equal((..))), \select(h), \children(solver_untraced));
*/
/*@ strategy solver_part:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.filter", \goal(g), \children(solver_filtered)),
      solver_leaf;
*/
/*@ strategy solver_frame:
      \prover("alt-ergo","z3","cvc5",9),
      \tactic("Wp.unfold", \ingoal(P_solve_state_ok((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_solve_modelled((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_solve_cost_valid((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_solve_state_init((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_solve_stepped((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_evaluated((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_reused((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_solve_state_ok((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_solve_modelled((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_solve_cost_valid((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_solve_state_init((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_solve_stepped((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_evaluated((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_reused((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_control_out_init((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_done((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_forward((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_pivots((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_lower((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_open_rows((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_open_rhs((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_column_scaled((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_box_feasible((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_box_checked((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_control_q_limits((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_box_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_step_boxed((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_box_entry((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_pose_quality((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_pose_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_fk_model_initialized((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_jacobian_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_column_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_row_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_system_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_rows_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_linear_inputs((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_evaluate_cache((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_column_inputs((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_hessian_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_search_diagonal_bounded((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_done((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_forward((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_pivots((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_lower((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_open_rows((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_open_rhs((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_column_scaled((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_box_feasible((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_box_checked((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_control_q_limits((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_box_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_step_boxed((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_box_entry((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_pose_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_control_model_init((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_jacobian_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_column_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_row_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_system_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_rows_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_linear_inputs((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_evaluate_cache((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_fk_cache_initialized((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_column_inputs((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_hessian_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_search_diagonal_bounded((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.split", \goal(g), \children(solver_frame)),
      \prover("alt-ergo","z3","cvc5",45),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(solver_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(solver_frame)),
      solver_part;
*/

/* forward's postconditions are large: unfold only the evaluate facts, split, and
 * filter the context before the solvers run. */
/*@ strategy evaluate_forward_leaf:
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ strategy evaluate_forward_frame:
      \tactic("Wp.unfold", \ingoal(P_evaluate_cache((..))), \children(evaluate_forward_frame)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(evaluate_forward_frame)),
      \tactic("Wp.unfold", \incontext(h:P_pose_bounded((..))), \select(h), \children(evaluate_forward_frame)),
      \tactic("Wp.unfold", \incontext(h:P_fk_cache_initialized((..))), \select(h), \children(evaluate_forward_frame)),
      \tactic("Wp.unfold", \incontext(h:IsInit_S1((..))), \select(h), \children(evaluate_forward_frame)),
      \tactic("Wp.unfold", \ingoal(IsInitArray_float64((..))), \children(evaluate_forward_frame)),
      \tactic("Wp.unfold", \incontext(h:IsInitArray_float64((..))), \select(h), \children(evaluate_forward_frame)),
      \tactic("Wp.split", \goal(g), \children(evaluate_forward_frame)),
      \tactic("Wp.filter", \children(evaluate_forward_leaf)),
      evaluate_forward_leaf;
*/

/* A sum of rounded nonnegative products: a range fact for gappa. */
/*@ strategy solver_range:
      \prover("gappa","alt-ergo","z3",20),
      \tactic("Wp.split", \goal(g), \children(solver_range));
*/
/*@ proof solver_range: cost_total; */

/* Provers do not chain a frame lemma into fk_pose_equal_quality by themselves;
 * the instance puts the equality they need into the goal. */
/*@ strategy solve_quality_finish: \prover("alt-ergo","z3","cvc5",30); */
/*@ strategy solve_pose_quality_use:
      \tactic("Wp.lemma", \goal(P_pose_quality(after,p)),
        \incontext(P_pose_quality(before,p)),
        \param("lemma","fk_pose_equal_quality"),
        \param("P1",after), \param("P2",before), \param("P3",p),
        \children(solve_quality_finish)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ proof solve_pose_quality_use: solve_frame_origin_quality; */

/* nc_ik_solve's phases: a goal is one clause, about memory the phase's
 * callees did not write. Unfold the clause and the matching hypotheses,
 * step each read through the callees' block writes, and drop the rest of
 * the context before the provers. The wrappers step the read before the split,
 * so that both sides of an input frame's equivalence see the same memory; in the
 * phases that order multiplies the branches past the memory cap. */
/*@ strategy solve_phase_finish: \prover("alt-ergo","z3","cvc5",60); */
/* As solver_filtered, for the phases. */
/*@ strategy solve_phase_untraced:
      \tactic("Wp.clear", \incontext(h:P_fk_endpoint_trace((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_converged_trace((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_traced((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_trial_traced((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_trace_inputs((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_inputs_match((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_model_frame((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_pose_real_equal((..))), \select(h), \children(solve_phase_untraced)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy solve_phase_filtered:
      \prover("alt-ergo","z3","cvc5",60),
      \tactic("Wp.clear", \incontext(h:P_fk_endpoint_trace((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_converged_trace((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_traced((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_search_trial_traced((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_trace_inputs((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_inputs_match((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_solve_model_frame((..))), \select(h), \children(solve_phase_untraced)),
      \tactic("Wp.clear", \incontext(h:P_pose_real_equal((..))), \select(h), \children(solve_phase_untraced));
*/
/*@ strategy solve_phase_context:
      \tactic("Wp.unfold", \incontext(h:P_solve_kept((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_control_out_init((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_control_q_limits((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_control_q_domain((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_evaluated((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_reused((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_linear_inputs((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_jacobian_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_box_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_step_boxed((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_diagonal_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_hessian_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_system_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_rows_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_row_bounded((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_search_box_entry((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_model_frame((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_pose_frame((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_options_frame((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_model_init_frame((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_pose_init_frame((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_options_init_frame((..))), \select(h), \children(solve_phase_context)),
      \tactic("Wp.unfold", \incontext(h:P_solve_int_frame((..))), \select(h), \children(solve_phase_context)),
      \prover("alt-ergo","z3","cvc5",30),
      \tactic("Wp.filter", \children(solve_phase_filtered)),
      solve_phase_finish;
*/
/*@ strategy solve_phase_goal:
      \tactic("Wp.unfold", \ingoal(P_solve_kept((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_q_limits((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_q_domain((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_evaluated((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_reused((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_linear_inputs((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_jacobian_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_box_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_step_boxed((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_diagonal_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_hessian_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_system_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_rows_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_row_bounded((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_box_entry((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_init_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_init_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_init_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_int_frame((..))), \children(solve_phase_goal)),
      \tactic("Wp.split", \goal(g), \children(solve_phase_goal)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(solve_phase_goal)),
      \prover("alt-ergo","z3","cvc5",15),
      solve_phase_context;
*/
/*@ strategy solve_wrap_goal:
      \tactic("Wp.unfold", \ingoal(P_solve_kept((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_q_limits((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_q_domain((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_evaluated((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_reused((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_linear_inputs((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_jacobian_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_box_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_step_boxed((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_diagonal_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_hessian_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_system_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_rows_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_row_bounded((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_box_entry((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_init_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_init_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_init_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_int_frame((..))), \children(solve_wrap_goal)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(solve_wrap_goal)),
      \tactic("Wp.split", \goal(g), \children(solve_wrap_goal)),
      \prover("alt-ergo","z3","cvc5",15),
      solve_phase_context;
*/
/*@ strategy solve_phase:
      \prover("alt-ergo","z3","cvc5",15),
      solve_phase_goal;
*/
/*@ strategy solve_wrap:
      \prover("alt-ergo","z3","cvc5",15),
      solve_wrap_goal;
*/

/* A phase's callee can state the clause about the memory it wrote; stepping
 * that read first would orphan it from the callee's postcondition, so the
 * filtered context gets a try before the step. */
/*@ strategy solve_cut_try:
      \prover("alt-ergo","z3","cvc5",30),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(solve_cut_goal)),
      solve_phase_context;
*/
/*@ strategy solve_cut_goal:
      \tactic("Wp.unfold", \ingoal(P_solve_kept((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_q_limits((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_control_q_domain((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_evaluated((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_reused((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_linear_inputs((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_jacobian_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_box_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_step_boxed((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_diagonal_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_hessian_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_system_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_rows_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_row_bounded((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_search_box_entry((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_init_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_init_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_init_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.unfold", \ingoal(P_solve_int_frame((..))), \children(solve_cut_goal)),
      \tactic("Wp.split", \goal(g), \children(solve_cut_goal)),
      \tactic("Wp.filter", \children(solve_cut_try)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(solve_cut_goal)),
      \prover("alt-ergo","z3","cvc5",15),
      solve_phase_context;
*/
/*@ strategy solve_cut:
      \prover("alt-ergo","z3","cvc5",15),
      solve_cut_goal;
*/
/* The boxed step is the box call's postcondition, restated in the source
 * before it is folded. With the phase's whole state in context Alt-Ergo
 * needs about 2 s and has once given up; without the unrelated hypotheses
 * Z3 closes it at once. */
/*@ strategy solve_cut_result:
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.filter", \children(solver_leaf));
*/
/*@ proof solve_cut_result: step_boxed, evaluate_traced_q, evaluate_traced_end, evaluate_traced,
      converged_copied_q, converged_out_q, converge_copied_q, converge_out_q; */
/* solve_converged's frame from the bound call to its stores is a phase
 * frame: the callees write only the result and the bound locals. */
/*@ proof solve_phase: converged_out_kept, evaluate_rotated_model, evaluate_errors_call, evaluate_errors_model,
      evaluate_traced_model, evaluate_traced_ints, converge_out_kept, accept_current_kept; */
/* A trace's inputs kept across a phase step: the model frame lemma with its
 * operands named from the goal, its premises from the unfolded solve_kept. */
/*@ strategy trace_inputs_apply:
      \tactic("Wp.lemma", \goal(P_solve_trace_inputs(fb,ib,fa,ia,m,s,d)),
        \param("lemma","solve_model_trace_inputs"), \param("P1",fb), \param("P2",ib),
        \param("P3",fa), \param("P4",ia), \param("P5",m), \param("P6",s), \param("P7",d),
        \children(trace_inputs_premises)),
      solver_leaf;
*/
/*@ strategy trace_inputs_premises:
      \tactic("Wp.unfold", \incontext(h:P_solve_kept((..))), \select(h),
        \children(trace_inputs_premises)),
      \tactic("Wp.unfold", \incontext(h:P_solve_int_frame((..))), \select(h),
        \children(trace_inputs_premises)),
      \tactic("Wp.split", \goal(g), \children(trace_inputs_premises)),
      \prover("alt-ergo","z3","cvc5",20),
      \tactic("Wp.filter", \children(solver_leaf)),
      solver_leaf;
*/
/*@ proof trace_inputs_apply: converged_bound_inputs, converged_out_inputs,
      converge_out_inputs, accept_current_inputs,
      evaluate_traced_inputs, record_trace_inputs, finish_trace_inputs, model_trace_inputs,
      decide_taken_inputs, decide_switched_inputs, step_boxed_trace_inputs,
      step_retry_trace_inputs, solve_mark_inputs; */
/* A pose kept as reals across calls that write elsewhere: entrywise, with
 * only the frame facts for that entry. */
/*@ strategy end_frame:
      \tactic("Wp.unfold", \ingoal(P_pose_real_equal((..))), \children(end_frame)),
      \tactic("Wp.split", \goal(g), \children(end_frame)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.filter", \children(end_frame_leaf)),
      end_frame_leaf;
*/
/*@ strategy end_frame_leaf:
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ proof end_frame: evaluate_traced_end, record_trace_end, finish_trace_end,
      model_trace_end, decide_taken_end, decide_switched_end, step_boxed_trace_end,
      step_retry_trace_end, take_model_kept, take_model_step, take_trace_end; */
/* A read past one block copy: step the read through the copy, then the
 * separation of the two blocks decides it. */
/*@ strategy copy_frame:
      \tactic("Wp.split", \goal(g), \children(copy_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(copy_frame)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.filter", \children(end_frame_leaf)),
      end_frame_leaf;
*/
/*@ proof copy_frame: converged_copy_source; */
/* The by-value result: each clause is one of the asserts just before it. */
/*@ strategy result_open:
      \tactic("Wp.unfold", \ingoal(P_solve_converged_result((..))), \children(result_open)),
      \tactic("Wp.split", \goal(g), \children(result_open)),
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.filter", \children(end_frame_leaf)),
      end_frame_leaf;
*/
/*@ proof result_open: solve_end_result; */
/* The model inputs from return back to entry: the frame lemma with its
 * operands named from the goal; the solver frame gives its premises. */
/*@ strategy model_inputs_apply:
      \tactic("Wp.lemma", \goal(P_solve_model_inputs(fb,ib,fa,ia,m)),
        \param("lemma","solve_frame_model_inputs"), \param("P1",fb), \param("P2",ib),
        \param("P3",fa), \param("P4",ia), \param("P5",m),
        \children(trace_inputs_premises)),
      solver_leaf;
*/
/*@ proof model_inputs_apply: solve_end_inputs; */
/*@ strategy solve_cut_long:
      \prover("alt-ergo","z3","cvc5",60),
      solve_cut_goal;
*/

/* Acceptance frame lemmas whose definitions SMT does not unfold by itself;
 * the frame predicates stay folded so the frame lemmas still match. */
/*@ strategy accept_frame_unfold:
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_l1((..))), \children(accept_frame_unfold)),
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(accept_frame_unfold)),
      \tactic("Wp.split", \goal(g), \children(accept_frame_unfold)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/* fast_converge's result from its parts: the stores, the copied limits and
 * the held fact, one conjunct at a time without the frame's hypotheses. */
/*@ strategy converge_result:
      \tactic("Wp.unfold", \ingoal(P_solve_converged_result((..))),
        \children(converge_result_parts)),
      solver_leaf;
*/
/*@ strategy converge_result_parts:
      \tactic("Wp.split", \goal(g), \children(converge_result_parts)),
      \prover("alt-ergo","cvc5","z3",10),
      \tactic("Wp.filter", \children(solver_leaf)),
      solver_leaf;
*/
/*@ proof converge_result: converge_result; */
/* A result past solve_evaluate: block frames, one cell predicate at a time
 * without the trace hypotheses. */
/*@ strategy accept_out_frame:
      \tactic("Wp.unfold", \ingoal(P_solve_out_bounded((..))), \children(accept_out_frame)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(accept_out_frame)),
      \tactic("Wp.unfold", \ingoal(P_control_q_limits((..))), \children(accept_out_frame)),
      \tactic("Wp.unfold", \ingoal(P_control_q_domain((..))), \children(accept_out_frame)),
      \tactic("Wp.split", \goal(g), \children(accept_out_frame)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.filter", \children(solver_leaf)),
      solver_leaf;
*/
/*@ proof accept_out_frame: evaluate_result_frame, fast_evaluate_result_frame,
      advance_result_frame, advance_out_kept, advance_stepped_out, fail_out, open_out, fast_keep_out,
      evaluate_bounded_frame, fast_evaluate_bounded_frame, mark_bounded, fail_bounded,
      advance_bounded, fast_keep_bounded, measure_bounded, model_bounded, step_bounded,
      decide_bounded, attempt_bounded, fast_step_bounded, accept_bounded, seed_bounded, open_bounded; */
/*@ proof solver_frame: accept_model_init, accept_tip_init; */
/* nc_ik_solve_fast's step: its frames across each call, with the wrappers'
 * strategy; the rest of the step needs only the provers, and the frame
 * strategies' unfolding of its large context does not finish. */
/* nc_ik_batch_continue: its loop stores state fields one by one after the slot
 * call, and the provers do not see past a read through those stores or through
 * the call's assigns: each read is split (Wp.array, Wp.havoc on the call's
 * 1- and 20-cell assigns) before the full prover attempt. */
/*@ strategy cont_plain:
      \prover("alt-ergo",5),
      \tactic("Wp.array", \ingoal(e:m[k[v]][q]), \select(e), \children(cont_plain)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(memcpy(m,a,u,a,20),b,v,b,754)[q]), \select(e), \children(cont_plain)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,20)[q]), \select(e), \children(cont_plain)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,1)[q]), \select(e), \children(cont_plain)),
      \tactic("Wp.split", \goal(g), \children(cont_plain)),
      \prover("alt-ergo","cvc5","z3",120);
*/
/* batch_options_copy's later max_step entries across this entry's store. */
/*@ proof cont_plain: copy_loop_rest; */
/*@ strategy fast_plain:
      \prover("alt-ergo","z3","cvc5",20);
*/
/* The batch functions' goals with no strategy of their own: single SMT calls
 * that take up to 25 s at load 10. */
/*@ strategy batch_entry:
      \prover("alt-ergo","z3","cvc5",80);
*/
/* The batch kept clauses whose frame members take over a third of
 * solve_wrap_goal's 15 s (up to 12 s at load 10): the same unfolding, with
 * room for that member. */
/*@ strategy batch_wrap:
      \tactic("Wp.unfold", \ingoal(P_solve_kept((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_frame((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_frame((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_frame((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_init_frame((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_init_frame((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_init_frame((..))), \children(batch_wrap)),
      \tactic("Wp.unfold", \ingoal(P_solve_int_frame((..))), \children(batch_wrap)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(batch_wrap)),
      \tactic("Wp.split", \goal(g), \children(batch_wrap)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof batch_wrap: batch_copy_kept, begin_slots, cs_kept; */
/*@ proof solve_wrap: fast_counted_kept, fast_failed_kept, fast_evaluated_kept,
      fast_recorded_kept, fast_accepted_kept, fast_open_kept, fast_stuck_kept,
      fast_advanced_kept, advance_kept, advance_stepped_kept, advance_loop_kept,
      fast_checked_kept, fast_seeded_kept, fast_kept, fast_stepped_kept,
      plain_kept, plain_call_kept, fast_loop_kept, fast_call_kept, recover_loop_kept,
      impl_kept, impl_fast_kept, batch_fast_kept, solve_inputs_kept, fast_inputs_kept,
      slot_before_kept, slot_call_kept, slot_count_kept, batch_count_kept, batch_mark_kept,
      spend_kept, restore_kept, copy_fields_kept, restore_loop_kept, call_kept, call_caller_kept,
      fast_wrap_kept, fast_wrap_caller_kept, plain_done, plain_found, fast_loop_options,
      slot_result, slot_recovered, slot_count_same, slot_seed, recover_loop_count,
      plain_count_same, plain_call_result, plain_call_pre, slot_budget,
      plain_budget_before, plain_budget_after, bf_count_same, bf_budget_before,
      bf_budget_after, bf_call_pre, impl_reset_frames, begin_fields,
      begin_zero_kept, cont_kept, cs_before_kept, cs_call_kept, cs_count_same, cs_seed,
      cs_budget, cs_result, cs_spend_kept, cont_call_kept; */
/* batch_plain: the earlier result slots across one call, one field at a time. */
/*@ strategy batch_prefix:
      \tactic("Wp.unfold", \goal(g:P_batch_prefix_kept((..))), \select(g), \children(batch_prefix)),
      \tactic("Wp.split", \goal(g), \children(batch_prefix)),
      \prover("alt-ergo","cvc5","z3",60);
*/
/*@ strategy batch_prefix_use:
      \prover("alt-ergo","cvc5","z3",20),
      \tactic("Wp.split", \goal(g), \children(batch_prefix_use)),
      \tactic("Wp.unfold", \incontext(h:P_batch_prefix_kept((..))), \select(h), \children(batch_prefix_open)),
      \prover("alt-ergo","cvc5","z3",20);
*/
/*@ strategy batch_prefix_open:
      \prover("alt-ergo","cvc5","z3",20),
      \tactic("Wp.split", \goal(g), \children(batch_prefix_open)),
      \prover("alt-ergo","cvc5","z3",20);
*/
/*@ proof batch_prefix: plain_prefix, bf_prefix; */
/* batch_recover: the later slots across one recovery call. The patterns name
 * the call's stores (the slot's 20 cells, the workspace's 754 above them, the
 * counters' single cells); the loop's own stores are never peeled, so each
 * read meets its counterpart before the deeper chain. The is_finite directions
 * whose call-side read sits in a hypothesis are not peeled and take up to 24 s
 * at load 7-8 and up to 35 s at load 10; 120 s keeps 3x. */
/*@ strategy recover_rest:
      \tactic("Wp.unfold", \goal(g:P_batch_rest_kept((..))), \select(g), \children(recover_rest)),
      \tactic("Wp.unfold", \goal(g:P_batch_prefix_kept((..))), \select(g), \children(recover_rest)),
      \tactic("Wp.split", \goal(g), \children(recover_rest)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(memcpy(m,a,u,a,20),b,v,b,754)[q]), \select(e), \children(recover_rest)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,20)[q]), \select(e), \children(recover_rest)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,1)[q]), \select(e), \children(recover_rest)),
      \prover("alt-ergo","cvc5","z3",120);
*/
/*@ proof recover_rest: br_rest_kept, br_before_kept, cont_call_others; */
/* nc_ik_batch_continue: the other slots from the loop body to its end. The
 * goal and the call step are unfolded, so each field chains through one
 * instance at the goal's slot, and each read through a store is split into the
 * stored address and the others (Wp.array); cont_apart_fields refutes the first. */
/*@ strategy rest_chain:
      \tactic("Wp.unfold", \goal(g:P_batch_rest_kept((..))), \select(g), \children(rest_chain)),
      \tactic("Wp.unfold", \incontext(h:P_batch_rest_kept((..))), \select(h), \children(rest_chain)),
      \tactic("Wp.split", \goal(g), \children(rest_chain)),
      \tactic("Wp.array", \ingoal(e:m[k[v]][q]), \select(e), \children(rest_chain)),
      \prover("alt-ergo","cvc5","z3",90);
*/
/*@ proof rest_chain: cont_others, continue_invalid, cont_rest_entry, cont_store_slot; */
/* nc_ik_batch_continue's mask and counter stores: the frames of the model,
 * pose and options are unfolded and each read through a store is split; one
 * member takes up to 25 s at load 10. */
/*@ strategy kept_stores:
      \tactic("Wp.unfold", \ingoal(P_solve_kept((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_frame((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_frame((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_frame((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_model_init_frame((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_pose_init_frame((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_options_init_frame((..))), \children(kept_stores)),
      \tactic("Wp.unfold", \ingoal(P_solve_int_frame((..))), \children(kept_stores)),
      \tactic("Wp.split", \goal(g), \children(kept_stores)),
      \tactic("Wp.array", \ingoal(e:m[k[v]][q]), \select(e), \children(kept_stores)),
      \prover("alt-ergo","cvc5","z3",90);
*/
/*@ proof kept_stores: cont_store_kept; */
/*@ proof batch_prefix_use: bf_others_counts; */
/* batch_prefix_converged: solve_converged_result_same at the two slot values. */
/*@ strategy prefix_converged:
      \tactic("Wp.lemma", \goal(P_solve_converged_result(f,i1,i2,m,t,o,b)),
        \when(P_solve_converged_result(f,i1,i2,m,t,o,a)),
        \param("lemma","solve_converged_result_same"), \param("P1",f), \param("P2",i1),
        \param("P3",i2), \param("P4",m), \param("P5",t), \param("P6",o), \param("P7",a),
        \param("P8",b), \children(prefix_converged_leaf)),
      \prover("alt-ergo","cvc5","z3",20);
*/
/*@ strategy prefix_converged_leaf:
      \prover("alt-ergo","cvc5","z3",20),
      \tactic("Wp.split", \goal(g), \children(prefix_converged_leaf)),
      \prover("alt-ergo","cvc5","z3",20);
*/
/*@ proof prefix_converged: batch_prefix_converged, batch_rest_converged; */
/* batch_fast: the done slots are the earlier ones (bf_others) and this one
 * (bf_slot); the deep solve_wrap search only loses time on that split.
 * The other bound goals are single SMT calls that take 12-26 s at load 8
 * and up to 38 s at load 10. */
/*@ strategy fast_done:
      \prover("alt-ergo","z3","cvc5",120);
*/
/*@ proof fast_done: fast_loop_done, bf_bounded, bf_others_init, fast_loop_found,
      fast_call_result, bf_others, plain_others, br_rest_init, br_rest_bounded, br_before_init,
      br_before_conv, br_rest_conv, recover_loop_done, recover_loop_found, recover_loop_open, br_call_pre, br_apart_fields,
      slot_counters, impl_reset_model, impl_reset_target, impl_reset_options, begin_call_pre,
      cont_inputs, cont_slots_init, cont_done, cont_rest, cont_apart_fields, continue_kept_slots,
      cont_slot_open, cont_slot_done, cont_end_kept, cont_end_slot; */
/* nc_ik_batch_continue's earlier and later slots at the end of a pass: two
 * lemma steps per slot; these take up to 39 s at load 7-10. */
/*@ strategy cont_long:
      \prover("alt-ergo","z3","cvc5",150);
*/
/*@ proof cont_long: cont_end_before, cont_end_rest; */
/* batch_recover's pending bit: the provers know no bound on a variable shift,
 * and the slot index and the count take only the values 0 to NC_IK_BATCH_MAX_SEEDS. */
/*@ strategy recover_bit:
      \tactic("Wp.range", \ingoal(lsl(1,x)), \select(x), \param("inf",0), \param("sup",11),
        \children(recover_bit_leaf)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ strategy recover_bit_leaf:
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ proof recover_bit: br_bit, cont_count_bit, check_bit, cont_bit; */
/* The seed row read across the options copy and the earlier calls: peel the
 * stores first; one SMT call on the whole read runs past 90 s. */
/*@ strategy batch_seed:
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(batch_seed)),
      \tactic("Wp.split", \goal(g), \children(batch_seed)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof batch_seed: bf_seed, plain_seed, br_seed, slot_call_counters, cont_seed; */
