/*@ strategy pose_symmetry_leaf:
      \prover("alt-ergo","z3","cvc5",5);
*/
/*@ strategy pose_symmetry:
      \tactic("Wp.unfold", \ingoal(P_fk_pose_numeric_equal((..))), \children(pose_symmetry)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(pose_symmetry)),
      \tactic("Wp.split", \goal(g), \children(pose_symmetry)),
      \tactic("Wp.filter", \children(pose_symmetry_leaf)),
      \prover("alt-ergo","z3","cvc5",5);
*/
