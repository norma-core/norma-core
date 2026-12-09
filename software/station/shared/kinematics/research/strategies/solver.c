/* Box-solver frames: unfold the LDL and box predicates in the goal and hypotheses, split the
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
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \ingoal(P_ldl_done((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_forward((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_pivots((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_lower((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_open_rows((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_open_rhs((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_ldl_column_scaled((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_box_feasible((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \ingoal(P_box_checked((..))), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_done((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_forward((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_pivots((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_lower((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_open_rows((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_open_rhs((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_ldl_column_scaled((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_box_feasible((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.unfold", \incontext(h:P_box_checked((..))), \select(h), \children(solver_frame)),
      \tactic("Wp.split", \goal(g), \children(solver_frame)),
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(solver_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(solver_frame)),
      solver_part;
*/
