/* The column store keeps every other cell; the result and cross-product frames
 * only prove once their definitions are opened over the stored memory. */
/*@ strategy jacobian_column_default:
      \prover("alt-ergo","z3","cvc5",15),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(jacobian_column_default)),
      \tactic("Wp.unfold", \incontext(P_control_out_init((..))), \children(jacobian_column_default)),
      \tactic("Wp.unfold", \ingoal(L_jacobian_cross((..))), \children(jacobian_column_default)),
      \tactic("Wp.unfold", \ingoal(L_jacobian_cross_budget((..))), \children(jacobian_column_default)),
      \tactic("Wp.split", \goal(g), \children(jacobian_column_default)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/* In the LDL loops each initialization fact of the result only needs the
 * separation of the result from the workspace; the loop invariants around it
 * drown the provers, so each part is filtered first. Rounding range goals need
 * Gappa. */
/*@ strategy chan_init_filtered:
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ strategy chan_init_leaf:
      \tactic("Wp.filter", \children(chan_init_filtered)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ strategy chan_init_split:
      \tactic("Wp.unfold", \incontext(P_control_out_init((..))), \children(chan_init_split)),
      \tactic("Wp.split", \goal(g), \children(chan_init_leaf)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ strategy chan_default:
      \prover("gappa",5),
      \prover("alt-ergo","z3","cvc5",30),
      \tactic("Wp.unfold", \ingoal(P_control_out_init((..))), \children(chan_init_split));
*/
