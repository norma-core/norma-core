/*@ strategy shape_validation_leaf:
      \prover("alt-ergo","z3",5);
*/
/*@ strategy shape_validation:
      \prover("alt-ergo",1),
      \tactic("Wp.unfold", \ingoal(P_shape_parameters_valid((..))), \children(shape_validation)),
      \tactic("Wp.unfold", \ingoal(P_shape_parameters_numeric((..))), \children(shape_validation)),
      \tactic("Wp.unfold", \ingoal(P_shape_extent((..))), \children(shape_validation)),
      \tactic("Wp.unfold", \ingoal(P_shape_coordinate_vector((..))), \children(shape_validation)),
      \tactic("Wp.unfold", \ingoal(P_readable_convex_vertices((..))), \children(shape_validation)),
      \tactic("Wp.split", \goal(g), \children(shape_validation)),
      \tactic("Wp.filter", \children(shape_validation_leaf)),
      \prover("alt-ergo","z3",5);
*/
