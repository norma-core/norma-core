/*@ strategy motion_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy motion_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(motion_smt)),
      motion_smt;
*/
