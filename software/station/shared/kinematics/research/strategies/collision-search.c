/*@ strategy search_smt: \prover("z3","cvc5","alt-ergo",8); */
/*@ strategy search_rows:
      \tactic("Wp.unfold", \pattern(P_simplex_input((..))), \children(search_rows)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(search_rows)),
      \tactic("Wp.filter", \children(search_smt)),
      search_smt;
*/
/*@ strategy kept_smt: \prover("alt-ergo",60), \prover("z3","cvc5",5); */
/*@ strategy kept_parts: kept_smt, \tactic("Wp.split", \goal(g), \children(kept_part)); */
/*@ strategy kept_bound_smt: \prover("alt-ergo",60); */
/*@ strategy kept_bound_parts: \tactic("Wp.split", \goal(g), \children(kept_bound_smt)), kept_bound_smt; */
/*@ strategy kept_bound:
      \tactic("Wp.unfold", \goal(g:P_rotation_bounded((..))), \select(g), \children(kept_bound_parts)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g), \children(kept_bound_parts));
*/
/*@ strategy kept_part:
      \tactic("Wp.unfold", \goal(P_rotation_bounded(memcpy(memcpy(before,d1,u1,s1,n1),d2,u2,s2,n2),t,b)), \incontext(h:P_rotation_bounded(before,t,b)),
        \select(h), \children(kept_bound)),
      \tactic("Wp.unfold", \goal(P_translation_bounded(memcpy(memcpy(before,d1,u1,s1,n1),d2,u2,s2,n2),t,b)), \incontext(h:P_translation_bounded(before,t,b)),
        \select(h), \children(kept_bound)),
      \prover("alt-ergo",60);
*/
/*@ strategy kept_pose:
      \tactic("Wp.unfold", \incontext(h:P_search_pose((..))), \select(h), \children(kept_pose_other));
*/
/*@ strategy kept_pose_other:
      \tactic("Wp.unfold", \incontext(h:P_search_pose((..))), \select(h), \children(kept_pose_goal));
*/
/*@ strategy kept_pose_goal:
      \tactic("Wp.unfold", \goal(g:P_search_pose((..))), \select(g), \children(kept_parts));
*/
/*@ strategy kept_numeric:
      \tactic("Wp.unfold", \incontext(h:P_search_shape((..))), \select(h), \children(kept_numeric_other));
*/
/*@ strategy kept_numeric_other:
      \tactic("Wp.unfold", \incontext(h:P_search_shape((..))), \select(h), \children(kept_numeric_source));
*/
/*@ strategy kept_numeric_source:
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_numeric((..))), \select(h), \children(kept_numeric_source_other));
*/
/*@ strategy kept_numeric_source_other:
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_numeric((..))), \select(h), \children(kept_numeric_goal));
*/
/*@ strategy kept_numeric_goal:
      \tactic("Wp.unfold", \goal(g:P_shape_parameters_numeric((..))), \select(g), \children(kept_smt));
*/
/*@ strategy kept_vertices:
      \tactic("Wp.unfold", \incontext(h:P_search_shape((..))), \select(h), \children(kept_vertices)),
      \tactic("Wp.unfold", \goal(g:P_readable_convex_vertices((..))), \select(g), \children(kept_smt)),
      kept_smt;
*/
/*@ strategy kept_join:
      \tactic("Wp.unfold", \goal(P_search_shape(i,m,p,f,k,s)), \incontext(h:P_search_shape(i0,m0,p0,f0,k0,s)),
        \select(h), \children(kept_join_goal));
*/
/*@ strategy kept_join_goal:
      \tactic("Wp.unfold", \goal(g:P_search_shape((..))), \select(g), \children(kept_smt));
*/
/*@ strategy kept_translation:
      \tactic("Wp.unfold", \pattern(P_search_pose((..))), \children(kept_translation)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(kept_translation)),
      \tactic("Wp.unfold", \pattern(P_support_vector_bounded((..))), \children(kept_translation)),
      kept_smt;
*/
/*@ strategy search_disjoint:
      \tactic("Wp.unfold", \pattern(P_search_simplex_separated((..))), \children(search_disjoint)),
      \tactic("Wp.unfold", \pattern(P_search_direction_separated((..))), \children(search_disjoint)),
      \tactic("Wp.unfold", \pattern(P_search_count_separated((..))), \children(search_disjoint)),
      \tactic("Wp.unfold", \pattern(P_search_layout((..))), \children(search_disjoint)),
      \tactic("Wp.filter", \children(search_smt)),
      search_smt;
*/
/*@ strategy kept_disjoint:
      \tactic("Wp.unfold", \pattern(P_search_simplex_separated((..))), \children(kept_disjoint)),
      \tactic("Wp.unfold", \pattern(P_search_direction_separated((..))), \children(kept_disjoint)),
      \tactic("Wp.unfold", \pattern(P_search_count_separated((..))), \children(kept_disjoint)),
      kept_smt;
*/
/*@ strategy cell_smt: \prover("alt-ergo",30), \prover("z3","cvc5",10); */
/*@ strategy cell_kept:
      \tactic("Wp.unfold", \goal(g:P_search_cell_kept((..))), \select(g), \children(cell_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_direction_separated((..))), \select(h), \children(cell_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_count_separated((..))), \select(h), \children(cell_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_simplex_separated((..))), \select(h), \children(cell_kept)),
      \tactic("Wp.split", \goal(g), \children(cell_kept)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(cell_kept)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(cell_kept)),
      \tactic("Wp.filter", \children(cell_smt)),
      cell_smt;
*/
/*@ strategy transfer_smt: \prover("alt-ergo","z3","cvc5",15); */
/*@ strategy transfer_lemma:
      \tactic("Wp.unfold", \pattern(P_search_pose_cells((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_search_shape_cells((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_search_layout((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_search_pose((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_pose_quality((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_shape_parameters_numeric((..))), \children(transfer_lemma)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(transfer_lemma)),
      transfer_smt;
*/
/*@ strategy transfer_pack:
      \tactic("Wp.unfold", \goal(g:P_pose_transferred((..))), \select(g), \children(transfer_pack)),
      \tactic("Wp.unfold", \goal(g:P_search_pose_cells((..))), \select(g), \children(transfer_parts)),
      \tactic("Wp.unfold", \goal(g:P_search_shape_cells((..))), \select(g), \children(transfer_parts));
*/
/*@ strategy transfer_parts: transfer_smt, \tactic("Wp.split", \goal(g), \children(transfer_smt)); */
/*@ strategy transfer_numeric:
      \tactic("Wp.unfold", \goal(P_shape_parameters_numeric(p,f,k,s)),
        \incontext(h:P_search_shape(i0,m0,p0,before,k0,s)), \select(h), \children(transfer_numeric)),
      transfer_smt;
*/
/* A pattern variable shared between \goal and \incontext is not held to one
 * term, so the first shape's hypothesis used to be opened for the second
 * shape's goal. Both are opened instead. */
/*@ strategy peel_struct:
      \tactic("Wp.unfold", \incontext(h:P_search_shape((..))), \select(h), \children(peel_struct_other));
*/
/*@ strategy peel_struct_other:
      \tactic("Wp.unfold", \incontext(h:P_search_shape((..))), \select(h), \children(peel_struct_source));
*/
/*@ strategy peel_struct_source:
      \tactic("Wp.unfold", \incontext(h:IsInit_S8((..))), \select(h), \children(peel_struct_source_other));
*/
/*@ strategy peel_struct_source_other:
      \tactic("Wp.unfold", \incontext(h:IsInit_S8((..))), \select(h), \children(peel_struct_goal));
*/
/*@ strategy peel_struct_goal:
      \tactic("Wp.unfold", \goal(g:IsInit_S8((..))), \select(g), \children(peel_struct_open));
*/
/*@ strategy peel_struct_open:
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(peel_struct_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(peel_struct_open)),
      \tactic("Wp.split", \goal(g), \children(peel_struct_cell));
*/
/*@ strategy peel_struct_cell:
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(peel_struct_cell)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(peel_struct_cell)),
      \tactic("Wp.filter", \children(transfer_smt)),
      transfer_smt;
*/
/*@ strategy transfer_vertices:
      \tactic("Wp.unfold", \incontext(h:P_search_shape((..))), \select(h), \children(transfer_vertices)),
      \tactic("Wp.unfold", \incontext(h:P_search_layout((..))), \select(h), \children(transfer_vertices)),
      transfer_smt;
*/
/*@ strategy search_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(transfer_smt)),
      transfer_smt;
*/
/*@ strategy pair_unfold:
      \tactic("Wp.unfold", \goal(g:P_readable_convex_vertices((..))), \select(g), \children(pair_unfold)),
      \tactic("Wp.unfold", \goal(g:P_search_simplex_separated((..))), \select(g), \children(pair_unfold)),
      \tactic("Wp.unfold", \goal(g:P_search_direction_separated((..))), \select(g), \children(pair_unfold)),
      \tactic("Wp.unfold", \goal(g:P_search_count_separated((..))), \select(g), \children(pair_unfold)),
      \tactic("Wp.unfold", \goal(g:P_projection_shape_input((..))), \select(g), \children(pair_unfold)),
      \tactic("Wp.unfold", \goal(g:P_shape_parameters_valid((..))), \select(g), \children(pair_unfold)),
      \tactic("Wp.unfold", \incontext(h:P_pair_operand((..))), \select(h), \children(pair_unfold)),
      \tactic("Wp.unfold", \incontext(h:P_projection_shape_input((..))), \select(h), \children(pair_unfold)),
      \tactic("Wp.unfold", \incontext(h:P_readable_convex_vertices((..))), \select(h), \children(pair_unfold)),
      \tactic("Wp.unfold", \incontext(h:P_search_layout((..))), \select(h), \children(pair_unfold)),
      \tactic("Wp.split", \goal(g), \children(pair_leaf)),
      pair_leaf;
*/
/*@ strategy pair_leaf:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(transfer_smt)),
      transfer_smt;
*/
/*@ strategy pair_cell_kept:
      \tactic("Wp.unfold", \incontext(h:P_search_layout((..))), \select(h), \children(pair_cell_kept)),
      \tactic("Wp.unfold", \goal(g:P_search_cell_kept((..))), \select(g), \children(pair_cell_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_direction_separated((..))), \select(h), \children(pair_cell_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_count_separated((..))), \select(h), \children(pair_cell_kept)),
      \tactic("Wp.unfold", \incontext(h:P_search_simplex_separated((..))), \select(h), \children(pair_cell_kept)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(pair_cell_kept)),
      \tactic("Wp.split", \goal(g), \children(pair_cell_kept)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(pair_cell_kept)),
      \tactic("Wp.filter", \children(cell_smt)),
      cell_smt;
*/
/*@ strategy pair_ready:
      \tactic("Wp.unfold", \goal(g:P_projection_shape_input((..))), \select(g), \children(pair_ready)),
      \tactic("Wp.unfold", \incontext(h:P_pair_operand((..))), \select(h), \children(pair_ready)),
      \tactic("Wp.split", \goal(g), \children(pair_ready_leaf)),
      pair_ready_leaf;
*/
/*@ strategy pair_ready_leaf:
      \prover("alt-ergo","cvc5",3),
      \tactic("Wp.unfold", \incontext(h:IsInit_S1((..))), \select(h), \children(pair_ready_leaf)),
      \tactic("Wp.unfold", \incontext(h:IsInitArray_float64((..))), \select(h), \children(pair_ready_leaf)),
      \tactic("Wp.filter", \children(transfer_smt)),
      transfer_smt;
*/
/*@ strategy pair_parameters:
      \tactic("Wp.unfold", \incontext(h:P_projection_shape_input((..))), \select(h), \children(pair_parameters)),
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(pair_parameters)),
      pair_leaf;
*/
/*@ strategy pose_lemma_smt: \prover("alt-ergo","z3","cvc5",45); */
/*@ strategy pose_cells_lemma:
      \tactic("Wp.unfold", \pattern(P_search_pose_cells((..))), \children(pose_cells_lemma)),
      pose_lemma_smt;
*/
/*@ strategy pose_gram_lemma:
      \tactic("Wp.unfold", \pattern(L_pose_row_inner((..))), \children(pose_gram_lemma)),
      \tactic("Wp.unfold", \pattern(L_pose_determinant((..))), \children(pose_gram_lemma)),
      pose_lemma_smt;
*/
/*@ strategy pose_quality_lemma:
      \tactic("Wp.unfold", \incontext(h:P_pose_transferred((..))), \select(h), \children(pose_quality_lemma)),
      \tactic("Wp.unfold", \goal(g:P_pose_quality((..))), \select(g), \children(pose_quality_split)),
      pose_lemma_smt;
*/
/*@ strategy pose_quality_split:
      \tactic("Wp.split", \goal(g), \children(pose_quality_first)),
      pose_quality_first;
*/
/*@ strategy pose_quality_first:
      \prover("alt-ergo","cvc5","z3",15),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(pose_quality_parts)),
      pose_quality_parts;
*/
/*@ strategy pose_quality_parts:
      \prover("alt-ergo",60),
      pose_quality_scalar;
*/
/*@ strategy pose_quality_scalar:
      \prover("alt-ergo","cvc5",10),
      \tactic("Wp.unfold", \goal(g:P_pose_bounded((..))), \select(g), \children(pose_quality_bounds)),
      pose_quality_bounds;
*/
/*@ strategy pose_quality_bounds:
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(pose_quality_bounds)),
      pose_lemma_smt;
*/
/*@ strategy pose_gram_case:
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(pose_lemma_smt)),
      pose_lemma_smt;
*/
/*@ strategy pose_bounds_lemma:
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(pose_bounds_lemma)),
      \tactic("Wp.unfold", \pattern(P_search_pose_cells((..))), \children(pose_bounds_lemma)),
      \tactic("Wp.split", \goal(g), \children(pose_lemma_smt)),
      pose_lemma_smt;
*/
/*@ proof search_rows:
    probe_direction_domain, probe_point_ready, probe_direction_components, probe_point,
    insertion_extended, insertion_points, insertion_direction, seed_points, seed_direction,
    step_normalized_points, step_probed_points, step_points, step_direction, step_proposed,
    direction_search_ready, seed_point;
*/
/*@ proof kept_translation:
    seed_translations;
*/
/*@ proof kept_pose:
    seed_axis_first_pose, seed_axis_second_pose, seed_support_first_pose,
    seed_negated_first_pose, seed_support_second_pose, seed_negated_second_pose,
    step_normalized_first_pose, step_normalized_second_pose, step_probed_first_pose,
    step_probed_second_pose;
*/
/*@ proof kept_numeric:
    seed_axis_first_numeric, seed_axis_second_numeric, seed_support_first_numeric,
    seed_negated_first_numeric, seed_support_second_numeric, seed_negated_second_numeric,
    step_normalized_first_numeric, step_normalized_second_numeric, step_probed_first_numeric,
    step_probed_second_numeric;
*/
/*@ proof kept_vertices:
    seed_axis_first_vertices, seed_axis_second_vertices, seed_support_first_vertices,
    seed_negated_first_vertices, seed_support_second_vertices, seed_negated_second_vertices,
    step_normalized_first_vertices, step_normalized_second_vertices, step_probed_first_vertices,
    step_probed_second_vertices;
*/
/*@ proof kept_join:
    seed_axis_first_shape, seed_axis_second_shape, seed_support_first_shape,
    seed_negated_first_shape, seed_support_second_shape, seed_negated_second_shape,
    step_normalized_first_shape, step_normalized_second_shape, step_probed_first_shape,
    step_probed_second_shape, step_inserted_first_shape, step_inserted_second_shape;
*/
/*@ proof search_disjoint:
    search_first_layout, search_second_layout, search_simplex_disjoint,
    search_direction_disjoint, search_point_disjoint, search_count_disjoint, step_first_layout,
    step_second_layout;
*/
/*@ proof kept_disjoint:
    step_first_pose_disjoint, step_first_shape_disjoint, step_second_pose_disjoint,
    step_second_shape_disjoint;
*/
/*@ proof cell_kept:
    step_first_rotation_cells, step_first_translation_cells, step_first_radius_cell,
    step_first_extent_cells, step_first_start_cells, step_first_end_cells,
    step_first_vertex_cells, step_second_rotation_cells, step_second_translation_cells,
    step_second_radius_cell, step_second_extent_cells, step_second_start_cells,
    step_second_end_cells, step_second_vertex_cells;
*/
/*@ proof transfer_lemma:
    search_pose_transfer, search_numeric_transfer, search_vertex_transfer;
*/
/*@ proof transfer_pack:
    step_first_pose_kept, step_first_shape_kept, step_second_pose_kept, step_second_shape_kept,
    pair_first_pose_kept, pair_second_pose_kept;
*/
/*@ proof transfer_smt:
    step_inserted_first_pose, step_inserted_second_pose;
*/
/*@ proof transfer_numeric:
    step_inserted_first_numeric, step_inserted_second_numeric;
*/
/*@ proof peel_struct:
    seed_axis_first_initialized, seed_axis_second_initialized, seed_support_first_initialized,
    seed_support_second_initialized, seed_negated_first_initialized,
    seed_negated_second_initialized, step_normalized_first_initialized,
    step_normalized_second_initialized, step_probed_first_initialized,
    step_probed_second_initialized, step_inserted_first_initialized,
    step_inserted_second_initialized;
*/
/*@ proof transfer_vertices:
    step_inserted_first_vertices, step_inserted_second_vertices;
*/
/*@ proof pair_unfold:
    pair_first_vertices_ready, pair_second_vertices_ready, pair_first_simplex_disjoint,
    pair_first_direction_disjoint, pair_first_point_disjoint, pair_first_count_disjoint,
    pair_second_simplex_disjoint, pair_second_direction_disjoint, pair_second_point_disjoint,
    pair_second_count_disjoint, pair_first_input, pair_second_input;
*/
/*@ proof pair_cell_kept:
    pair_first_rotation_cells, pair_first_translation_cells, pair_second_rotation_cells,
    pair_second_translation_cells;
*/
/*@ proof pair_ready:
    pair_first_ready, pair_second_ready;
*/
/*@ proof pair_parameters:
    pair_first_parameters, pair_second_parameters;
*/
/*@ proof pose_cells_lemma:
    search_rotation_transfer;
*/
/*@ proof pose_gram_lemma:
    search_gram_transfer, search_determinant_transfer;
*/
/*@ proof pose_quality_lemma:
    search_quality_transfer;
*/
/*@ proof pose_gram_case:
    search_gram_diagonal, search_gram_off_diagonal;
*/
/*@ proof pose_bounds_lemma:
    search_bounds_transfer;
*/
