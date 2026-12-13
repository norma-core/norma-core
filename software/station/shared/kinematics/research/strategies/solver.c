/* Prover budgets in this file keep about three times the slowest closing time
 * seen while the machine was loaded; goals that sat near a smaller budget
 * missed under load. */

/* Solver frames: unfold the LDL, box, search, limit and pose predicates in the goal and hypotheses, split the
 * conjunction, split reads over writes, and give each part to the solvers without unrelated hypotheses. */
/*@ strategy solver_leaf:
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ strategy solver_part:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.filter", \goal(g), \children(solver_leaf)),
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
      \tactic("Wp.filter", \children(solve_phase_finish)),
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
/*@ proof solve_cut_result: step_boxed; */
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
