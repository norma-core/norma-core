/*@ strategy complete_budget_leaf:
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy complete_budget_witness:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_complete((..))),
        \children(complete_budget_witness)),
      \tactic("Wp.unfold", \pattern(P_budget_trace_complete((..))),
        \children(complete_budget_witness)),
      \tactic("Wp.instance", \goal(g),
        \when(P_budget_trace_origin(f,local,prefix,finished)),
        \select(g), \param("P1",prefix), \param("P2",finished),
        \children(complete_budget_finish)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy complete_budget_finish:
      \tactic("Wp.split", \goal(g), \children(complete_budget_finish)),
      \tactic("Wp.unfold", \pattern(P_budget_trace_prefix_matches((..))),
        \children(complete_budget_finish)),
      \tactic("Wp.filter", \children(complete_budget_leaf)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy complete_budget:
      \tactic("Wp.cut", \goal(P_budget_trace_complete(fb,ib,m,dst,n,local,r,p)),
        \when(P_budget_trace_inputs_match(fa,ia,fb,ib,m,src,dst)),
        \select(n),
        \param("clause",P_budget_trace_prefix_matches(fa,ia,fb,ib,m,src,dst,n)),
        \child("Clause",complete_budget_leaf), \child("Assume",complete_budget_witness)),
      complete_budget_witness;
*/
