/* Unfold the finite trace prefix; equality of every joint value transfers each step. */
/*@ strategy retarget_finish:
      \prover("z3","cvc5","alt-ergo",5);
*/
/*@ strategy retarget_unfold:
      \tactic("Wp.unfold", \incontext(P_fk_trace_prefix((..))), \children(retarget_unfold)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_prefix((..))), \children(retarget_unfold)),
      \prover("z3","cvc5","alt-ergo",5);
*/
