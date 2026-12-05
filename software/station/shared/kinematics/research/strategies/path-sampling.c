/*@ strategy path_sampling_leaf:
      \prover("alt-ergo","z3","gappa",6);
*/
/*@ strategy path_grid_body:
      \prover("alt-ergo",1),
      \tactic("Wp.unfold", \ingoal(L_path_grid_fits((..))), \children(path_grid_body)),
      \tactic("Wp.unfold", \ingoal(L_path_grid_inputs((..))), \children(path_grid_body)),
      \tactic("Wp.unfold", \ingoal(L_path_grid_spacing((..))), \children(path_grid_body)),
      \tactic("Wp.split", \goal(g), \children(path_grid_body)),
      \tactic("Wp.filter", \children(path_sampling_leaf)),
      \prover("alt-ergo","z3",6);
*/
/*@ strategy path_sample_body:
      \prover("z3",1),
      \tactic("Wp.unfold", \ingoal(L_path_fraction((..))), \children(path_sample_body)),
      \tactic("Wp.unfold", \ingoal(L_path_sample((..))), \children(path_sample_body)),
      \tactic("Wp.split", \goal(g), \children(path_sample_body)),
      \tactic("Wp.filter", \children(path_sampling_leaf)),
      \prover("alt-ergo","z3",5);
*/
/*@ strategy path_grid_definition:
      \tactic("Wp.unfold", \ingoal(L_path_grid_at((..))), \children(path_grid_definition)),
      \tactic("Wp.filter", \children(path_sampling_leaf)),
      \prover("alt-ergo","z3",5);
*/
