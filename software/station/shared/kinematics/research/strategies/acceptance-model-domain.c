/*@ strategy accept_model_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy accept_model_domain:
      \tactic("Wp.unfold", \pattern(P_model_quality((..))), \children(accept_model_domain)),
      \tactic("Wp.split", \goal(g), \children(accept_model_domain)),
      \tactic("Wp.lemma", \goal(P_acceptance_pose_domain(memory,p)),
        \param("lemma","validated_pose_in_acceptance_domain"),
        \param("P1",memory), \param("P2",p), \children(accept_model_leaf)),
      \tactic("Wp.filter", \children(accept_model_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
