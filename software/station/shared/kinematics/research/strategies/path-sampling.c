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
/* The IEEE spacing identity is the slowest planner assertion on CI runners. */
/*@ strategy path_grid_spacing_leaf:
      \prover("alt-ergo","z3","gappa",20);
*/
/*@ strategy path_grid_spacing_exact:
      \tactic("Wp.unfold", \ingoal(L_path_grid_spacing((..))), \children(path_grid_spacing_exact)),
      \tactic("Wp.filter", \children(path_grid_spacing_leaf)),
      path_grid_spacing_leaf;
*/
/*@ proof path_grid_spacing_exact: grid_spacing_evaluated; */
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
