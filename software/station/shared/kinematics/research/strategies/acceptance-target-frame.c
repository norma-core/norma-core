/*@ strategy frame_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy acceptance_frame_definitions:
      \tactic("Wp.unfold", \ingoal(P_acceptance_target_bound((..))), \children(acceptance_frame_definitions)),
      \tactic("Wp.unfold", \incontext(P_acceptance_target_bound((..))), \children(acceptance_frame_definitions)),
      \tactic("Wp.lemma", \ingoal(L_acceptance_row_inner(pre,p,i,j)),
        \when(P_fk_pose_numeric_equal(m1,m2,fp)),
        \param("lemma","acceptance_row_inner_frame"),
        \param("P1",m1), \param("P2",m2), \param("P3",p), \param("P4",i), \param("P5",j),
        \children(frame_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
