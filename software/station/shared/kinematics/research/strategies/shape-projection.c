/*@ strategy projection_smt: \prover("alt-ergo","z3","cvc5",45); */
/*@ strategy projection_covers:
      \tactic("Wp.unfold", \goal(g:P_local_projection_covers((..))), \select(g), \children(projection_covers)),
      \tactic("Wp.unfold", \goal(g:P_nominal_projection_covers((..))), \select(g), \children(projection_covers)),
      \tactic("Wp.split", \goal(g), \children(projection_covers_terms)),
      projection_covers_terms;
*/
/*@ strategy projection_covers_terms:
      \tactic("Wp.unfold", \goal(g:P_nominal_projection_covers((..))), \select(g), \children(projection_covers)),
      \prover("alt-ergo","cvc5",3),
      \tactic("Wp.unfold", \pattern(L_represented_norm((..))), \children(projection_covers_terms)),
      \tactic("Wp.unfold", \pattern(L_represented_dot((..))), \children(projection_covers_terms)),
      \tactic("Wp.unfold", \pattern(L_project_components((..))), \children(projection_covers_terms)),
      \tactic("Wp.unfold", \pattern(L_component_square_sum((..))), \children(projection_covers_terms)),
      \tactic("Wp.unfold", \pattern(L_box_projection_prefix((..))), \children(projection_covers_terms)),
      \tactic("Wp.filter", \children(projection_smt)),
      projection_smt;
*/
/*@ proof projection_covers: local_covered; */
/*@ strategy projection_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(projection_smt)),
      projection_smt;
*/
/*@ strategy projection_gram_smt: \prover("alt-ergo","z3","cvc5",60); */
/*@ strategy projection_gram:
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(projection_gram_smt)),
      projection_gram_smt;
*/
/*@ proof projection_gram: projection_gram_source; */
/*@ strategy projection_allowance:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \pattern(L_acceptance_row_inner((..))), \children(projection_smt)),
      projection_smt;
*/
/*@ proof projection_allowance: projection_gram_bounded; */
/*@ strategy projection_column_map:
      \prover("alt-ergo","cvc5",2),
      \tactic("Wp.unfold", \pattern(L_pose_column_error_sum((..))), \children(projection_column_map)),
      \tactic("Wp.unfold", \pattern(L_component_column_error_sum((..))), \children(projection_column_map)),
      \tactic("Wp.unfold", \pattern(L_pose_column_projection((..))), \children(projection_column_map)),
      \tactic("Wp.unfold", \pattern(L_exact_column_components((..))), \children(projection_column_map)),
      \tactic("Wp.unfold", \pattern(Load_S1((..))), \children(projection_column_map)),
      projection_smt;
*/
/*@ proof projection_column_map: projection_column_value_map; */
/*@ strategy projection_pack:
      \tactic("Wp.unfold", \goal(g:P_projection_value_terms((..))), \select(g), \children(projection_pack)),
      \tactic("Wp.unfold", \incontext(h:P_projection_gram_value_covers((..))), \select(h), \children(projection_pack)),
      \tactic("Wp.split", \goal(g), \children(projection_smt)),
      projection_smt;
*/
/*@ proof projection_pack: projection_terms_match; */
/*@ strategy projection_storage:
      \prover("alt-ergo","cvc5",3),
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(projection_storage)),
      \tactic("Wp.filter", \children(projection_smt)),
      projection_smt;
*/
/*@ proof projection_storage: local_shape_convex_storage; */
