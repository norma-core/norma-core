/*@ strategy budget_transport_leaf:
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy budget_transport_unfold:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_prefix_matches((..))),
        \children(budget_transport_unfold)),
      \tactic("Wp.unfold", \incontext(P_budget_trace_inputs_match((..))),
        \children(budget_transport_unfold)),
      \tactic("Wp.unfold", \pattern(P_budget_trace_prefix_matches((..))),
        \children(budget_transport_unfold)),
      \tactic("Wp.filter", \children(budget_transport_leaf)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy budget_predecessor:
      \tactic("Wp.cut", \goal(P_budget_trace_prefix_matches(ma,ia,mb,ib,model,src,dst,n)),
        \select(n), \param("clause",P_budget_trace_prefix_matches(ma,ia,mb,ib,model,src,dst,n-1)),
        \child("Clause",budget_transport_leaf),
        \child("Assume",budget_transport_unfold)),
      budget_transport_unfold;
*/
/*@ strategy budget_transport:
      \tactic("Wp.induction", \goal(P_budget_trace_prefix_matches(ma,ia,mb,ib,model,src,dst,n)),
        \select(n), \param("base",0), \child("Induction (sup)",budget_predecessor),
        \children(budget_transport_unfold)),
      \prover("alt-ergo","cvc5","z3",5);
*/

/*@ strategy budget_origin_witness:
      \tactic("Wp.unfold", \ingoal(P_budget_trace_origin((..))),
        \children(budget_origin_witness)),
      \tactic("Wp.unfold", \pattern(P_budget_trace_origin((..))),
        \children(budget_origin_witness)),
      \tactic("Wp.instance", \goal(g),
        \when(P_budget_trace_step(b,r,zero,t,a)),
        \select(g), \param("P1",r), \param("P2",t),
        \children(budget_origin_finish)),
      \prover("alt-ergo","cvc5","z3",5);
*/
/*@ strategy budget_origin_finish:
      \tactic("Wp.split", \goal(g), \children(budget_origin_finish)),
      \tactic("Wp.lemma", \ingoal(L_acceptance_row_inner(current,p,i,j)),
        \when(P_fk_pose_numeric_equal(ma,mb,p)),
        \param("lemma","acceptance_row_inner_frame"),
        \param("P1",ma), \param("P2",mb), \param("P3",p),
        \param("P4",i), \param("P5",j),
        \children(budget_transport_leaf)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))),
        \children(budget_origin_finish)),
      \tactic("Wp.filter", \children(budget_transport_leaf)),
      \prover("alt-ergo","cvc5","z3",5);
*/
