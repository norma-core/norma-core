/*@ strategy simplex_smt: \prover("z3","cvc5","alt-ergo",5); */
/*@ strategy advance_rows:
      \tactic("Wp.unfold", \pattern(P_simplex_input((..))), \children(advance_rows)),
      \tactic("Wp.filter", \children(simplex_smt)),
      simplex_smt;
*/
/*@ proof advance_rows:
    advance_first_points,advance_third_point,advance_fourth_point,
    advance_points,advance_direction;
*/
