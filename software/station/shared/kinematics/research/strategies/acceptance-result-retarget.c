/*@ strategy acceptance_retarget_leaf:
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy acceptance_retarget_split:
      \tactic("Wp.unfold", \ingoal(P_acceptance_result_trace((..))),
        \children(acceptance_retarget_split)),
      \tactic("Wp.unfold", \pattern(P_acceptance_result_trace((..))),
        \children(acceptance_retarget_split)),
      \tactic("Wp.split", \goal(g), \children(acceptance_retarget_split)),
      \tactic("Wp.filter", \children(acceptance_retarget_leaf)),
      \prover("alt-ergo","cvc5","z3",5);
*/
