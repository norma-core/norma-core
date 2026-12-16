/*@ strategy geometry_provers:
      \prover("alt-ergo","z3","cvc5",8);
*/
/*@ strategy geometry_domain_leaf:
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(geometry_domain_leaf)),
      \tactic("Wp.unfold", \incontext(P_pose_quality((..))), \children(geometry_domain_leaf)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(geometry_domain_leaf)),
      \tactic("Wp.split", \goal(g), \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/
/* Unfold before context filtering, so the scalar row-equality cut remains
 * connected to the goal when the irrelevant FP budget context is removed. */
/*@ strategy geometry_domain:
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(geometry_domain)),
      \tactic("Wp.unfold", \incontext(P_pose_quality((..))), \children(geometry_domain)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(geometry_domain)),
      \tactic("Wp.lemma", \ingoal(L_acceptance_row_inner(memory,p,i,j)),
        \param("lemma","geometry_row_inner_equivalence"),
        \param("P1",memory), \param("P2",p), \param("P3",i), \param("P4",j),
        \children(geometry_provers)),
      \tactic("Wp.split", \goal(g), \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/
/*@ proof geometry_domain: geometry_local_domain,geometry_domain_bridge; */
/*@ strategy geometry_caller:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \incontext(P_acceptance_pose_domain((..))), \children(geometry_caller)),
      \tactic("Wp.filter", \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/

/*@ strategy geometry_definitions:
      \tactic("Wp.unfold", \ingoal(L_acceptance_row_inner((..))), \children(geometry_definitions)),
      \tactic("Wp.unfold", \ingoal(L_pose_row_inner((..))), \children(geometry_definitions)),
      \prover("alt-ergo","z3","cvc5",8);
*/
/*@ proof geometry_definitions: geometry_row_definitions; */
/*@ strategy budget_trace_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy budget_trace_focus:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_origin((..))), \children(budget_trace_focus)),
      \tactic("Wp.unfold", \ingoal(P_budget_trace_motion((..))), \children(budget_trace_focus)),
      \tactic("Wp.unfold", \ingoal(P_budget_trace_complete((..))), \children(budget_trace_focus)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(budget_trace_leaf));
*/

/* Select the actual two callee results as existential local allowances. */
/*@ strategy budget_origin_leaf:
      \tactic("Wp.clear", \incontext(P_budget_trace_chain((..))), \children(budget_origin_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy budget_origin_witness:
      \tactic("Wp.instance", \goal(g),
        \when(P_budget_trace_step(before,r,p,t,after)),
        \param("P1",r), \param("P2",t), \children(budget_origin_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy budget_origin:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_origin((..))), \children(budget_origin_witness)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ proof budget_origin: geometry_origin_trace,geometry_local_trace,
      acceptance_origin_trace,acceptance_tip_trace; */

/* Trace properties retain their witnesses; numerical goals discard the
 * unrelated inductive relation before invoking arithmetic provers. */
/*@ proof budget_trace_focus: geometry_chain_trace,geometry_motion_trace,geometry_chain_extended,geometry_complete_trace,geometry_budget_trace,
      budget_chain_trace,acceptance_motion_trace,acceptance_chain_extended,acceptance_complete_trace,budget_complete_trace,
      acceptance_motion_step,acceptance_motion_prismatic,acceptance_motion_revolute; */
/*@ strategy budget_geometry_numeric:
      \tactic("Wp.clear", \incontext(P_budget_trace_step((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_chain((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_origin((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_motion((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.clear", \incontext(P_budget_trace_complete((..))), \children(budget_geometry_numeric)),
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.unfold", \incontext(P_acceptance_pose_domain((..))), \children(budget_geometry_numeric)),
      \tactic("Wp.filter", \children(geometry_provers)),
      \prover("alt-ergo","z3","cvc5",8);
*/
