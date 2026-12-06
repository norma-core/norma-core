/*@ strategy gjk_argmax_leaf: \prover("alt-ergo","z3",5); */
/*@ strategy gjk_argmax:
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(gjk_argmax)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(gjk_argmax)),
      \tactic("Wp.unfold", \pattern(P_gjk_vector_bounded((..))), \children(gjk_argmax)),
      \tactic("Wp.split", \goal(g), \children(gjk_argmax)),
      \tactic("Wp.filter", \children(gjk_argmax_leaf)),
      \prover("alt-ergo","z3",5);
*/
