/*@ strategy accept_domain_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy accept_domain:
      \tactic("Wp.unfold", \ingoal(P_acceptance_pose_domain((..))), \children(accept_domain)),
      \tactic("Wp.unfold", \pattern(P_pose_quality((..))), \children(accept_domain)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(accept_domain)),
      \tactic("Wp.split", \goal(g), \children(accept_domain)),
      \tactic("Wp.lemma", \ingoal(L_acceptance_row_inner(memory,p,i,j)),
        \param("lemma","geometry_row_inner_equivalence"),
        \param("P1",memory), \param("P2",p), \param("P3",i), \param("P4",j),
        \children(accept_domain_rewrite)),
      \tactic("Wp.filter", \children(accept_domain_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy accept_domain_rewrite:
      \tactic("Wp.TacRewrite.Left",
        \when(eq:L_acceptance_row_inner(f,p,i,j) == L_pose_row_inner(f,p,i,j)),
        \select(eq), \children(accept_domain_leaf)),
      \tactic("Wp.TacRewrite.Right",
        \when(eq:L_pose_row_inner(f,p,i,j) == L_acceptance_row_inner(f,p,i,j)),
        \select(eq), \children(accept_domain_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/

/*@ strategy accept_domain_row_definition:
      \tactic("Wp.unfold", \ingoal(L_acceptance_row_inner((..))),
        \children(accept_domain_row_definition)),
      \tactic("Wp.unfold", \ingoal(L_pose_row_inner((..))),
        \children(accept_domain_row_definition)),
      \prover("alt-ergo","z3",5);
*/
