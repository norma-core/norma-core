/* The column store keeps every other cell; the result and cross-product frames
 * only prove once their definitions are opened over the stored memory. */
/*@ strategy jacobian_column_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(jacobian_column_default)),
      \tactic("Wp.unfold", \incontext(P_control_out_init((..))), \children(jacobian_column_default)),
      \tactic("Wp.unfold", \ingoal(L_jacobian_cross((..))), \children(jacobian_column_default)),
      \tactic("Wp.unfold", \ingoal(L_jacobian_cross_budget((..))), \children(jacobian_column_default)),
      \tactic("Wp.split", \goal(g), \children(jacobian_column_default)),
      \prover("alt-ergo","z3","cvc5",20);
*/
