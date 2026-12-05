/* Keep the nine component certificate factored; no recursive case splitting. */
/*@ strategy rotation_chord_finish:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_chord_unfold:
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_row_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_l1((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_rounded((..))), \children(rotation_chord_unfold)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy rotation_chord:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_row_square((..))), \children(rotation_chord_unfold)),
      \tactic("Wp.unfold", \ingoal(L_acceptance_rotation_rounded((..))), \children(rotation_chord_unfold)),
      \prover("alt-ergo",15);
*/
/*@ proof rotation_chord: rotation_chord_lower,rotation_chord_ranges,rotation_representation_0,rotation_representation_1,rotation_representation_2,rotation_representation_3,rotation_representation_4,rotation_representation_5,rotation_representation_6,rotation_representation_7,rotation_representation_8,rotation_rows_combined,rotation_rounded_vector_rows,rotation_rounded_vector_norm,rotation_residual_joined,rotation_residual_budget_margin; */

/* Expand only the completed nine-component accumulator fact. */
/*@ strategy rotation_l1_expanded:
      \tactic("Wp.filter", \children(rotation_chord_finish)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ strategy rotation_l1_complete:
      \tactic("Wp.unfold", \incontext(L_acceptance_rotation_l1(memory,a,t,9)), \children(rotation_l1_expanded)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ proof rotation_l1_complete: rotation_subtraction_vector; */

/* Keep arithmetic RTE proofs independent of unrelated nonlinear matrix facts. */
/*@ strategy rotation_certificate_leaf:
      \prover("alt-ergo","z3","cvc5","gappa",5);
*/
/*@ strategy rotation_certificate:
      \prover("alt-ergo","z3","cvc5","gappa",3),
      \tactic("Wp.filter", \children(rotation_certificate_leaf)),
      \prover("alt-ergo","z3","cvc5","gappa",5);
*/
