/* Budgets are about three times the slowest proof seen at load 15 to 20: 45 s for a goal
 * after the filter, 180 s for motion_long, 20 s for a leaf of a frame strategy. */
/*@ strategy motion_smt: \prover("alt-ergo","z3","cvc5",45); */
/*@ strategy motion_default:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.filter", \children(motion_smt)),
      motion_smt;
*/
/*@ strategy motion_part:
      \tactic("Wp.split", \goal(a && b), \children(motion_part)),
      \tactic("Wp.lemma", \goal(-1*z*y <= x*z), \param("lemma","path_monotonic"),
        \param("P1",-y), \param("P2",x), \param("P3",z), \children(motion_default)),
      \tactic("Wp.lemma", \goal(x*z <= y*z), \param("lemma","path_monotonic"),
        \param("P1",x), \param("P2",y), \param("P3",z), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_part: start_part, goal_part, rate_term, drift_term, slack_term, gap_term,
    coordinate_up, coordinate_lo, coordinate_cap, moved_up, moved_lo,
    moved_scaled_up, moved_scaled_lo, product_up, product_lo; */
/*@ strategy motion_product:
      \tactic("Wp.lemma", \goal(0 <= x*y), \param("lemma","path_product"),
        \param("P1",x), \param("P2",y), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_product: goal_low, change_upper, change_lower, change_rest, span_low,
    span_high; */
/*@ strategy motion_size:
      \tactic("Wp.unfold", \pattern(L_path_size((..))), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_size: size_bounds, change_abs; */
/*@ strategy motion_norm:
      \tactic("Wp.split", \goal(a && b), \children(motion_norm)),
      \tactic("Wp.unfold", \goal(P_travel_norm((..))), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_norm: offset_norm; */
/*@ strategy motion_ready:
      \tactic("Wp.split", \goal(a && b), \children(motion_ready)),
      \prover("alt-ergo","z3","cvc5",30);
*/
/*@ proof motion_ready: pair_ready; */
/* Alt-Ergo needs 3-12 s for each of these, too close to motion_default's limits under load. */
/* Z3 closes some of these in a second where Alt-Ergo takes minutes, and Alt-Ergo the others. */
/*@ strategy motion_long: \prover("z3","cvc5",15), \prover("alt-ergo",180); */
/*@ proof motion_long: trace_next, local_frame, world_frame, placed_world, placed_pose, placed_offset,
    origin_bounds, reach_next, step_rounding, coordinate_rounded; */
/*@ strategy motion_root:
      \tactic("Wp.lemma", \goal(a <= \sqrt(s)), \param("lemma","motion_root_lower"),
        \param("P1",a), \param("P2",s), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_root: cylinder_x_root, cylinder_y_root; */
/* x/r <= k from x <= k*r, scaled by 1/r: a global quotient lemma slows bound_travel. */
/*@ strategy motion_divide:
      \tactic("Wp.lemma", \goal(x/r <= k), \param("lemma","path_monotonic"), \param("P1",x),
        \param("P2",k*r), \param("P3",1/r), \children(motion_default)),
      \tactic("Wp.lemma", \goal(k <= x/r), \param("lemma","path_monotonic"), \param("P1",k*r),
        \param("P2",x), \param("P3",1/r), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_divide: coordinate_upper, coordinate_lower, unit_upper, unit_lower,
    fraction_upper, fraction_lower, turn_upper, turn_lower; */
/* Local arrays change the allocation table and local_direction havocs l, so the shape facts
 * are moved over cell by cell. */
/*@ strategy motion_kept:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(motion_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_output((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_valid((..))), \select(h),
        \children(motion_kept)),
      \tactic("Wp.unfold", \goal(g:P_shape_parameters_valid((..))), \select(g), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(P_shape_parameters_numeric((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(IsInit_S8((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(motion_kept)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(motion_kept)),
      \tactic("Wp.split", \goal(g), \children(motion_kept)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(motion_kept)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(motion_kept)),
      \tactic("Wp.filter", \children(motion_smt)),
      motion_smt;
*/
/*@ proof motion_kept: placed_init, placed_kind, placed_round, placed_box, placed_cylinder,
    placed_convex, placed_storage, placed_shape, gap_first, gap_second, gap_second_output,
    find_entry_first, find_entry_second, round_init, overlap_entry_first, overlap_entry_second; */
/* Locals that a loop leaves alone, carried past the havoc of what it writes. */
/*@ strategy motion_frame:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \pattern(P_motion_direction((..))), \children(motion_frame_open)),
      \tactic("Wp.split", \goal(g), \children(motion_frame_open)),
      motion_smt;
*/
/*@ strategy motion_frame_open:
      \tactic("Wp.unfold", \pattern(P_motion_direction((..))), \children(motion_frame_open)),
      \tactic("Wp.split", \goal(g), \children(motion_frame_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(motion_frame_open)),
      \tactic("Wp.filter", \children(motion_smt)),
      motion_smt;
*/
/*@ proof motion_frame: gap_frame, gap_kept, gap_built, gap_terms, gap_point, gap_inputs, gap_after,
    difference_vector, find_result, find_vector, find_start, find_range; */
/* What a helper has just written, read off its ensures without peeling the store. */
/*@ strategy motion_post:
      \tactic("Wp.unfold", \pattern(P_motion_direction((..))), \children(motion_post)),
      \tactic("Wp.split", \goal(g), \children(motion_post)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_post: moved_vector, point_cells, moved_cells, difference_cells; */
/*@ strategy motion_abs:
      \tactic("Wp.lemma", \goal(x <= c), \param("lemma","motion_abs_from_square"),
        \param("P1",x), \param("P2",c), \children(motion_smt)),
      motion_default;
*/
/*@ proof motion_abs: unit_abs; */

/* The shape facts of one operand across the stores of a search helper: the separation is a
 * hypothesis of the helper, so each read of the goal is peeled off the stores by Wp.array. */
/*@ strategy motion_store_kept:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(motion_store_open));
*/
/*@ strategy motion_store_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(motion_store_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(motion_store_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_slot((..))), \select(h), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S8((..))), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(motion_store_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(motion_store_open)),
      \tactic("Wp.split", \goal(g), \children(motion_store_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(motion_store_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(motion_store_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(motion_store_open)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_store_kept: scaled_first, scaled_second, search_first, search_second,
    best_first, best_second, point_first, point_second, difference_first, difference_second,
    moved_first, moved_second, start_first, start_second; */
/* As motion_store_kept for pair_gap and the least_overlap helpers, whose contexts also hold
 * the pose facts and the slots.
 * shape_extent reads a value, so the store is peeled off its argument instead of unfolding
 * it: the instances would exceed the depth. */
/*@ strategy motion_gap_kept:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(motion_gap_open));
*/
/*@ strategy motion_gap_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(motion_gap_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_slot((..))), \select(h), \children(motion_gap_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(motion_gap_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(motion_gap_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(motion_gap_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(motion_gap_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(motion_gap_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S8((..))), \children(motion_gap_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(motion_gap_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(motion_gap_open)),
      \tactic("Wp.split", \goal(g), \children(motion_gap_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(motion_gap_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(motion_gap_open)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_gap_kept: pair_gap_first, pair_gap_second, axis_first, axis_second, turn_first,
    turn_second, aim_first, aim_second; */
/* As motion_gap_kept across least_overlap's final store of the sum, with readiness and a
 * longer last try. */
/*@ strategy overlap_kept:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \goal(g:P_motion_ready((..))), \select(g), \children(overlap_kept_open));
*/
/*@ strategy overlap_kept_open:
      \tactic("Wp.unfold", \goal(g:P_motion_ready((..))), \select(g), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_ready((..))), \select(h), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(P_pose_quality((..))), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_slot((..))), \select(h), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S8((..))), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(overlap_kept_open)),
      \tactic("Wp.split", \goal(g), \children(overlap_kept_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(overlap_kept_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(overlap_kept_open)),
      \prover("alt-ergo","z3","cvc5",20),
      \prover("alt-ergo","z3","cvc5",180);
*/
/* As motion_gap_kept for overlap_store. The provers come before the split on the written
 * index: in the equal case Qed reduces the separation of the cell from the shape's own
 * vertices to a quantified order of two indices with no term to instantiate it on. */
/*@ strategy keep_store:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(keep_store_open));
*/
/*@ strategy keep_store_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(keep_store_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_slot((..))), \select(h), \children(keep_store_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(keep_store_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(keep_store_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(keep_store_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(keep_store_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(keep_store_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S8((..))), \children(keep_store_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(keep_store_open)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(keep_store_open)),
      \tactic("Wp.split", \goal(g), \children(keep_store_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(keep_store_open)),
      \prover("alt-ergo","z3","cvc5",30),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(keep_store_open)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof keep_store: keep_placed_low, keep_placed_high; */
/* Placement at least_overlap's exit, from the asserts after overlap_store: only the end of
 * the local state's scope lies between. */
/*@ strategy overlap_exit:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(overlap_exit)),
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(overlap_exit)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(overlap_exit)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(overlap_exit)),
      \tactic("Wp.split", \goal(a && b), \children(overlap_exit)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",90);
*/
/*@ proof overlap_exit: overlap_kept_low, overlap_kept_high; */
/* A local against a formal: the regions differ, so only the definition is needed. */
/*@ strategy motion_local_apart:
      \tactic("Wp.split", \goal(g), \children(motion_local_apart)),
      \tactic("Wp.unfold", \goal(g:P_motion_apart((..))), \select(g), \children(motion_local_apart)),
      \tactic("Wp.unfold", \goal(g:P_search_outside((..))), \select(g), \children(motion_local_apart)),
      \tactic("Wp.unfold", \goal(g:P_motion_slot((..))), \select(g), \children(motion_local_apart)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_local_apart: find_locals_first, find_locals_second, find_state_apart,
    overlap_locals_low, overlap_locals_high, overlap_state_apart; */
/* A range kept across a helper's stores: the separation is a hypothesis between formals, so
 * each read of the goal is peeled off the stores by Wp.array. */
/*@ strategy motion_keep:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(motion_keep_open));
*/
/*@ strategy motion_keep_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h), \children(motion_keep_open)),
      \tactic("Wp.unfold", \incontext(h:P_search_outside((..))), \select(h), \children(motion_keep_open)),
      \tactic("Wp.split", \goal(g), \children(motion_keep_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(motion_keep_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(motion_keep_open)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_keep: scaled_vector, scaled_kept, search_start, search_vector, search_kept,
    best_range, best_start, best_vector, best_point, point_range, point_kept, difference_value,
    difference_point, difference_kept, moved_kept, start_range, start_vector, start_kept,
    difference_point_kept, turn_result, axis_kept, turn_kept; */
/* The pose cells of both operands across the stores of nc_pair_projection or a least_overlap
 * helper, which the slots keep apart from the operands. motion_ready_transfer then carries
 * the pose facts. */
/*@ strategy motion_world:
      \tactic("Wp.unfold", \incontext(h:P_motion_slot((..))), \select(h), \children(motion_world)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(motion_world)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(motion_world)),
      \tactic("Wp.split", \goal(g), \children(motion_world)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(motion_world)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(motion_world)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(motion_world)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_world: pair_gap_world, axis_world, turn_world, aim_world, direction_world,
    contact_world; */
/* The pose facts read only cells that fk_pose_numeric_equal equates; the Gram entries go
 * through motion_row_transfer. */
/*@ strategy motion_ready_lemma:
      \tactic("Wp.unfold", \goal(g:P_motion_ready((..))), \select(g), \children(motion_ready_lemma)),
      \tactic("Wp.unfold", \incontext(h:P_motion_ready((..))), \select(h), \children(motion_ready_lemma)),
      \tactic("Wp.unfold", \pattern(P_pose_quality((..))), \children(motion_ready_lemma)),
      \tactic("Wp.split", \goal(g), \children(motion_ready_parts));
*/
/*@ strategy motion_ready_parts:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(after,p,i,j)), \when(P_fk_pose_numeric_equal(before,after,p)),
        \param("lemma","motion_row_transfer"), \param("P1",before), \param("P2",after),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(motion_smt)),
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(motion_ready_cells));
*/
/*@ strategy motion_ready_cells:
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(motion_ready_cells)),
      \tactic("Wp.unfold", \pattern(L_pose_determinant((..))), \children(motion_ready_cells)),
      \tactic("Wp.split", \goal(g), \children(motion_ready_cells)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_ready_lemma: motion_ready_transfer; */
/*@ strategy motion_row_lemma:
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(motion_row_lemma)),
      \tactic("Wp.unfold", \pattern(L_pose_row_inner((..))), \children(motion_row_lemma)),
      \prover("alt-ergo","z3","cvc5",20);
*/
/*@ proof motion_row_lemma: motion_row_transfer; */
/* The axis of each of the 27 codes, with its cells as constants. */
/*@ strategy motion_axis:
      \tactic("Wp.unfold", \goal(g:P_overlap_axis_cells((..))), \select(g), \children(motion_axis)),
      \tactic("Wp.range", \ingoal(x % 3), \select(x), \param("inf",0), \param("sup",26),
        \children(motion_smt)),
      motion_default;
*/
/*@ proof motion_axis: axis_cells; */
/* The cells of an axis, opened for the bounds that nc_norm and nc_dot need. */
/*@ strategy motion_axis_open:
      \tactic("Wp.unfold", \incontext(h:P_overlap_axis_cells((..))), \select(h), \children(motion_axis_open)),
      motion_default;
*/
/*@ proof motion_axis_open: length_cells, turn_cells; */
/* |row[i]*l[i]| from the bounds of each factor. */
/*@ strategy motion_products:
      \tactic("Wp.split", \goal(g), \children(motion_products)),
      \tactic("Wp.lemma", \goal(\abs(x*y) <= k), \param("lemma","overlap_product"), \param("P1",x),
        \param("P2",y), \children(motion_default)),
      motion_default;
*/
/*@ proof motion_products: turn_products; */
/* The kept lemmas: open the kept inputs and the predicates that read them, then split. */
/*@ strategy kept_leaf: \prover("alt-ergo","z3","cvc5",20); */
/*@ strategy kept_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_kept((..))), \select(h), \children(kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_path_kept((..))), \select(h), \children(kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_sample_trace((..))), \select(h), \children(kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_sample_model((..))), \select(h), \children(kept_open)),
      \tactic("Wp.unfold", \goal(g:P_sample_trace((..))), \select(g), \children(kept_open)),
      \tactic("Wp.unfold", \goal(g:P_sample_model((..))), \select(g), \children(kept_open)),
      \tactic("Wp.split", \goal(g), \children(kept_open)),
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(kept_open)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(kept_open)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(kept_open)),
      kept_leaf;
*/
/*@ strategy kept_joint:
      \tactic("Wp.unfold", \goal(g:P_sample_joint((..))), \select(g), \children(kept_joint)),
      \tactic("Wp.unfold", \incontext(h:P_sample_joint((..))), \select(h), \children(kept_joint)),
      kept_leaf;
*/
/*@ proof kept_joint: motion_joint_kept; */
/*@ strategy kept_sample:
      \tactic("Wp.split", \goal(g), \children(kept_sample)),
      \tactic("Wp.unfold", \goal(g:P_sample_trace((..))), \select(g), \children(kept_trace)),
      kept_open;
*/
/*@ strategy kept_trace:
      \tactic("Wp.lemma", \goal(P_sample_joint(ib,m,v,j)), \incontext(P_sample_trace(ia,m,v)),
        \param("lemma","motion_joint_kept"), \param("P1",ib), \param("P2",ia), \param("P3",m),
        \param("P4",v), \param("P5",j), \children(kept_open)),
      kept_open;
*/
/*@ proof kept_sample: motion_sample_kept; */
/*@ strategy kept_origin:
      \tactic("Wp.lemma", \goal(P_budget_trace_origin(fb,p,before,after)),
        \incontext(P_fk_pose_numeric_equal(fa,fb,p)), \param("lemma","scene_budget_origin"),
        \param("P1",fa), \param("P2",fb), \param("P3",p), \param("P4",before), \param("P5",after),
        \children(kept_leaf)),
      \tactic("Wp.lemma", \goal(P_budget_trace_origin(fb,p,before,after)),
        \incontext(P_fk_pose_numeric_equal(fa,fb,p)), \param("lemma","scene_budget_origin"),
        \param("P1",fb), \param("P2",fa), \param("P3",p), \param("P4",before), \param("P5",after),
        \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_origin: motion_origin_kept; */
/* The chain over n joints, by induction from the chain over n-1. */
/*@ strategy kept_budget:
      \tactic("Wp.induction", \goal(P_motion_budget_matches(fa,ia,fb,ib,m,v,n)), \select(n),
        \param("base",0), \child("Induction (sup)",kept_budget_step), \children(kept_budget_open)),
      kept_leaf;
*/
/*@ strategy kept_budget_step:
      \tactic("Wp.cut", \goal(P_motion_budget_matches(fa,ia,fb,ib,m,v,n)), \select(n),
        \param("clause",P_motion_budget_matches(fa,ia,fb,ib,m,v,n-1)),
        \child("Clause",kept_leaf), \child("Assume",kept_budget_open)),
      kept_budget_open;
*/
/*@ strategy kept_budget_open:
      \tactic("Wp.unfold", \goal(g:P_motion_budget_matches((..))), \select(g), \children(kept_budget_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_budget_matches((..))), \select(h), \children(kept_budget_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_kept((..))), \select(h), \children(kept_budget_open)),
      \tactic("Wp.filter", \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_budget: motion_budget_kept; */
/*@ strategy kept_quality:
      \tactic("Wp.lemma", \goal(P_pose_quality(fb,p)), \incontext(P_fk_pose_numeric_equal(fa,fb,p)),
        \param("lemma","scene_local_quality"), \param("P1",fa), \param("P2",fb), \param("P3",p),
        \children(kept_leaf)),
      \tactic("Wp.lemma", \goal(P_pose_quality(fb,p)), \incontext(P_fk_pose_numeric_equal(fa,fb,p)),
        \param("lemma","scene_local_quality"), \param("P1",fb), \param("P2",fa), \param("P3",p),
        \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_quality: motion_quality_kept; */
/* motion_quality_back as scene_local_quality is proved in scene-check.c: the rows by
 * scene_local_row in either direction of the equality, the rest cell by cell. */
/*@ strategy kept_quality_back:
      \tactic("Wp.unfold", \goal(g:P_pose_quality((..))), \select(g), \children(kept_quality_back)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(kept_quality_back)),
      \tactic("Wp.split", \goal(g), \children(kept_back_part)),
      kept_back_part;
*/
/*@ strategy kept_back_part:
      \prover("alt-ergo","cvc5",5),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(f,p,i,j)), \when(P_fk_pose_numeric_equal(f,g,p)),
        \param("lemma","scene_local_row"), \param("P1",f), \param("P2",g),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(kept_back_leaf)),
      \tactic("Wp.lemma", \ingoal(L_pose_row_inner(f,p,i,j)), \when(P_fk_pose_numeric_equal(g,f,p)),
        \param("lemma","scene_local_row"), \param("P1",g), \param("P2",f),
        \param("P3",p), \param("P4",i), \param("P5",j), \children(kept_back_leaf)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(kept_back_part)),
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(kept_back_part)),
      \tactic("Wp.split", \goal(a && b), \children(kept_back_leaf)),
      kept_back_leaf;
*/
/*@ strategy kept_back_leaf:
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof kept_quality_back: motion_quality_back; */
/*@ strategy kept_model_quality:
      \tactic("Wp.unfold", \goal(g:P_model_quality((..))), \select(g), \children(kept_model_quality)),
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h), \children(kept_model_quality)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_kept((..))), \select(h), \children(kept_model_quality)),
      \tactic("Wp.split", \goal(a && b), \children(kept_model_quality)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof kept_model_quality: motion_model_quality_kept; */
/* motion_joint_quality_kept: each field of joint_quality from its kept value. */
/*@ strategy kept_joint_quality:
      \tactic("Wp.unfold", \goal(g:P_joint_quality((..))), \select(g), \children(kept_joint_quality)),
      \tactic("Wp.unfold", \incontext(h:P_joint_quality((..))), \select(h), \children(kept_joint_quality)),
      \tactic("Wp.split", \goal(a && b), \children(kept_joint_quality)),
      \tactic("Wp.unfold", \incontext(h:P_motion_value_kept((..))), \select(h), \children(kept_joint_quality)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof kept_joint_quality: motion_joint_quality_kept; */
/*@ strategy kept_complete:
      \tactic("Wp.unfold", \goal(g:P_budget_value_complete((..))), \select(g), \children(kept_complete)),
      \tactic("Wp.instance", \goal(g), \when(P_budget_trace_origin(f,local,prefix,finished)),
        \select(g), \param("P1",prefix), \param("P2",finished), \children(kept_complete_parts)),
      kept_leaf;
*/
/*@ strategy kept_complete_parts:
      \tactic("Wp.split", \goal(g), \children(kept_complete_parts)),
      \tactic("Wp.lemma", \goal(P_budget_value_chain(fb,ib,m,v,n,last)),
        \incontext(P_motion_model_kept(fa,ia,fb,ib,m)), \param("lemma","motion_budget_kept"),
        \param("P1",fa), \param("P2",ia), \param("P3",fb), \param("P4",ib), \param("P5",m),
        \param("P6",v), \param("P7",n), \children(kept_complete_chain)),
      kept_leaf;
*/
/*@ strategy kept_complete_chain:
      \tactic("Wp.unfold", \incontext(h:P_motion_budget_matches((..))), \select(h), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_complete: motion_complete_kept; */
/*@ strategy kept_completed:
      \tactic("Wp.unfold", \incontext(h:P_budget_value_complete((..))), \select(h), \children(kept_completed)),
      \tactic("Wp.filter", \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_completed: motion_completed_kept; */
/*@ strategy kept_placement:
      \tactic("Wp.unfold", \goal(g:P_sample_placement((..))), \select(g), \children(kept_placement)),
      \tactic("Wp.unfold", \incontext(h:P_sample_placement((..))), \select(h), \children(kept_placement)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(kept_placement)),
      \tactic("Wp.split", \goal(g), \children(kept_placement_part)),
      kept_leaf;
*/
/*@ strategy kept_placement_part:
      \tactic("Wp.split", \goal(g), \children(kept_placement_part)),
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(x,y,c)), \when(P_fk_trace_compose(a,b,c)),
        \param("lemma","scene_compose_values"), \param("P1",a), \param("P2",b), \param("P3",c),
        \param("P4",x), \param("P5",y), \children(kept_leaf)),
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(b,c)), \when(P_fk_trace_equal(a,c)),
        \param("lemma","scene_equal_values"), \param("P1",a), \param("P2",b), \param("P3",c),
        \children(kept_leaf)),
      kept_leaf;
*/
/*@ strategy kept_pose_value:
      \tactic("Wp.unfold", \goal(g:P_fk_trace_equal((..))), \select(g), \children(kept_pose_value)),
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(kept_pose_value)),
      \tactic("Wp.split", \goal(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_pose_value: motion_pose_value; */
/*@ proof kept_placement: motion_placement_kept; */
/*@ strategy kept_cells:
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(kept_cells)),
      \tactic("Wp.split", \goal(g), \children(kept_cells)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(kept_cells)),
      kept_leaf;
*/
/*@ proof kept_cells: motion_shape_cells; */
/*@ strategy kept_shape:
      \tactic("Wp.lemma", \goal(g), \incontext(P_motion_shape_kept(pa,fa,ia,ja,pb,fb,ib,jb,s)),
        \param("lemma","motion_shape_cells"), \param("P1",pa), \param("P2",fa), \param("P3",ia),
        \param("P4",ja), \param("P5",pb), \param("P6",fb), \param("P7",ib), \param("P8",jb),
        \param("P9",s), \children(kept_shape_open)),
      kept_shape_open;
*/
/*@ strategy kept_shape_open:
      \tactic("Wp.unfold", \goal(g:P_shape_radius_covers((..))), \select(g), \children(kept_shape_open)),
      \tactic("Wp.unfold", \incontext(h:P_shape_radius_covers((..))), \select(h), \children(kept_shape_open)),
      \tactic("Wp.unfold", \goal(g:P_nominal_projection_covers((..))), \select(g), \children(kept_shape_open)),
      \tactic("Wp.unfold", \incontext(h:P_nominal_projection_covers((..))), \select(h), \children(kept_shape_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(kept_shape_open)),
      \tactic("Wp.split", \goal(g), \children(kept_shape_open)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(kept_shape_open)),
      \tactic("Wp.unfold", \pattern(L_represented_norm((..))), \children(kept_shape_open)),
      \tactic("Wp.unfold", \pattern(L_represented_dot((..))), \children(kept_shape_open)),
      \tactic("Wp.unfold", \pattern(L_project_components((..))), \children(kept_shape_open)),
      kept_leaf;
*/
/*@ proof kept_shape: motion_radius_kept, motion_nominal_kept; */
/*@ strategy kept_terms:
      \tactic("Wp.unfold", \goal(g:P_projection_value_terms((..))), \select(g), \children(kept_terms)),
      \tactic("Wp.unfold", \incontext(h:P_projection_value_terms((..))), \select(h), \children(kept_terms)),
      \tactic("Wp.split", \goal(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_terms: motion_terms_kept; */
/*@ strategy kept_certificate:
      \tactic("Wp.unfold", \goal(g:P_projection_value_certificate((..))), \select(g), \children(kept_certificate)),
      \tactic("Wp.unfold", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(kept_certificate)),
      \tactic("Wp.filter", \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_certificate: motion_certificate_kept; */
/*@ strategy kept_compose:
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(x,y,c)), \when(P_fk_trace_compose(x,b,c)),
        \param("lemma","scene_compose_values"), \param("P1",x), \param("P2",b), \param("P3",c),
        \param("P4",x), \param("P5",y), \children(kept_compose_equal)),
      kept_leaf;
*/
/*@ strategy kept_compose_equal:
      \tactic("Wp.split", \goal(g), \children(kept_compose_equal)),
      \tactic("Wp.unfold", \goal(g:P_fk_trace_equal(x,x)), \select(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_compose: motion_compose_kept; */
/* The trace from far down to far-k, by induction on k. */
/*@ strategy kept_travel:
      \tactic("Wp.induction", \goal(P_motion_travel_down(fa,ia,fb,ib,m,s,g,far,seed,k)),
        \select(k), \param("base",0), \child("Induction (sup)",kept_travel_step),
        \children(kept_travel_open)),
      kept_leaf;
*/
/*@ strategy kept_travel_step:
      \tactic("Wp.cut", \goal(P_motion_travel_down(fa,ia,fb,ib,m,s,g,far,seed,k)), \select(k),
        \param("clause",P_motion_travel_down(fa,ia,fb,ib,m,s,g,far,seed,k-1)),
        \child("Clause",kept_leaf), \child("Assume",kept_travel_cells)),
      kept_travel_open;
*/
/*@ strategy kept_travel_cells:
      \tactic("Wp.lemma", \goal(P_motion_travel_down(fa,ia,fb,ib,m,s,g,far,seed,k)),
        \param("lemma","motion_joint_cells"), \param("P1",fa), \param("P2",ia), \param("P3",fb),
        \param("P4",ib), \param("P5",m), \param("P6",s), \param("P7",g), \param("P8",far-k),
        \children(kept_travel_open)),
      kept_travel_open;
*/
/*@ strategy kept_joint_cells:
      \tactic("Wp.unfold", \incontext(h:P_motion_model_kept((..))), \select(h), \children(kept_joint_cells)),
      \tactic("Wp.unfold", \incontext(h:P_motion_path_kept((..))), \select(h), \children(kept_joint_cells)),
      \tactic("Wp.split", \goal(g), \children(kept_joint_cells)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(kept_joint_cells)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(kept_joint_cells)),
      kept_leaf;
*/
/*@ proof kept_joint_cells: motion_joint_cells; */
/*@ strategy kept_travel_open:
      \tactic("Wp.unfold", \goal(g:P_motion_travel_down((..))), \select(g), \children(kept_travel_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_travel_down((..))), \select(h), \children(kept_travel_open)),
      \tactic("Wp.unfold", \goal(g:P_motion_travel_matches((..))), \select(g), \children(kept_travel_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_travel_matches((..))), \select(h), \children(kept_travel_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_kept((..))), \select(h), \children(kept_travel_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_path_kept((..))), \select(h), \children(kept_travel_open)),
      \tactic("Wp.filter", \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_travel: motion_travel_kept; */
/*@ strategy kept_trace_direct:
      \tactic("Wp.lemma", \goal(P_travel_trace(fb,ib,m,s,g,far,seed,j,reach,rate,drift)),
        \incontext(P_motion_model_kept(fa,ia,fb,ib,m)),
        \param("lemma","motion_travel_kept"), \param("P1",fa), \param("P2",ia), \param("P3",fb),
        \param("P4",ib), \param("P5",m), \param("P6",s), \param("P7",g), \param("P8",far),
        \param("P9",far-j), \param("P10",seed), \children(kept_travel_open)),
      kept_leaf;
*/
/*@ proof kept_trace_direct: motion_trace_kept; */
/*@ strategy kept_interval:
      \tactic("Wp.unfold", \goal(g:P_motion_interval_at((..))), \select(g), \children(kept_interval)),
      \tactic("Wp.unfold", \incontext(h:P_motion_interval_at((..))), \select(h), \children(kept_interval)),
      \tactic("Wp.unfold", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(kept_interval)),
      \tactic("Wp.split", \goal(g), \children(kept_interval_part)),
      kept_leaf;
*/
/*@ strategy kept_path_cells:
      \tactic("Wp.unfold", \incontext(h:P_motion_path_kept((..))), \select(h), \children(kept_path_cells)),
      \tactic("Wp.split", \goal(g), \children(kept_path_cells)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(kept_path_cells)),
      kept_leaf;
*/
/*@ proof kept_path_cells: motion_path_cells; */
/*@ strategy kept_anchor:
      \tactic("Wp.lemma", \goal(P_motion_anchor_bound(f,s,g,v,a,j)), \incontext(P_motion_path_kept(x,y,s,g)),
        \param("lemma","motion_path_cells"), \param("P1",x), \param("P2",y), \param("P3",s),
        \param("P4",g), \param("P5",j), \children(kept_anchor_open)),
      kept_leaf;
*/
/*@ strategy kept_anchor_open:
      \tactic("Wp.unfold", \goal(g:P_motion_anchor_bound((..))), \select(g), \children(kept_anchor_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_anchor_bound((..))), \select(h), \children(kept_anchor_open)),
      \tactic("Wp.filter", \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_anchor: motion_anchor_kept; */
/*@ strategy kept_anchors:
      \tactic("Wp.unfold", \goal(g:P_motion_anchors((..))), \select(g), \children(kept_anchors)),
      \tactic("Wp.unfold", \incontext(h:P_motion_anchors((..))), \select(h), \children(kept_anchors)),
      \tactic("Wp.lemma", \goal(P_motion_anchor_bound(fg,s,g,v,a,j)),
        \when(P_motion_path_kept(fg,fb,s,g)),
        \param("lemma","motion_anchor_kept"), \param("P1",fg), \param("P2",fb), \param("P3",s),
        \param("P4",g), \param("P5",v), \param("P6",a), \param("P7",j),
        \children(motion_default)),
      motion_default;
*/
/*@ proof kept_anchors: motion_anchors_kept; */
/*@ strategy kept_interval_part:
      \prover("alt-ergo","z3","cvc5",20),
      \tactic("Wp.lemma", \goal(P_travel_trace(fb,ib,m,s,g,far,seed,j,reach,rate,drift)),
        \incontext(P_motion_model_kept(fa,ia,fb,ib,m)), \param("lemma","motion_trace_kept"),
        \param("P1",fa), \param("P2",ia), \param("P3",fb), \param("P4",ib), \param("P5",m),
        \param("P6",s), \param("P7",g), \param("P8",far), \param("P9",j), \param("P10",seed),
        \children(kept_interval_leaf)),
      \tactic("Wp.lemma", \goal(P_motion_anchor_bound(f,s,g,v,a,j)), \incontext(P_motion_path_kept(x,y,s,g)),
        \param("lemma","motion_anchor_kept"), \param("P1",x), \param("P2",y), \param("P3",s),
        \param("P4",g), \param("P5",v), \param("P6",a), \param("P7",j),
        \children(kept_interval_leaf)),
      \tactic("Wp.unfold", \incontext(h:P_motion_path_kept((..))), \select(h), \children(kept_interval_part)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(kept_interval_part)),
      \tactic("Wp.unfold", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(kept_interval_part)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(kept_interval_part)),
      \tactic("Wp.unfold", \pattern(P_travel_norm((..))), \children(kept_interval_part)),
      \tactic("Wp.filter", \children(kept_leaf)),
      kept_leaf;
*/
/*@ strategy kept_interval_leaf:
      kept_leaf,
      \tactic("Wp.filter", \children(kept_leaf));
*/
/*@ proof kept_interval: motion_interval_at_kept; */
/*@ strategy kept_cover:
      \tactic("Wp.unfold", \goal(g:P_motion_cover((..))), \select(g), \children(kept_cover)),
      \tactic("Wp.unfold", \incontext(h:P_motion_cover((..))), \select(h), \children(kept_cover)),
      \tactic("Wp.unfold", \goal(g:P_motion_interval((..))), \select(g), \children(kept_cover)),
      \tactic("Wp.unfold", \incontext(h:P_motion_interval((..))), \select(h), \children(kept_cover)),
      kept_leaf;
*/
/*@ strategy kept_point:
      \tactic("Wp.unfold", \goal(g:P_motion_point((..))), \select(g), \children(kept_point)),
      \tactic("Wp.unfold", \incontext(h:P_motion_point((..))), \select(h), \children(kept_point)),
      kept_leaf;
*/
/*@ proof kept_point: motion_point_kept; */
/*@ strategy kept_use:
      \tactic("Wp.unfold", \incontext(h:P_motion_cover((..))), \select(h), \children(kept_leaf)),
      \tactic("Wp.unfold", \incontext(h:P_motion_point((..))), \select(h), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof kept_use: motion_cover_use, motion_point_use; */
/*@ proof kept_cover: motion_interval_kept, motion_cover_kept; */
/* A direction below the search's length threshold already has every component within 2. */
/*@ strategy find_small_open:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(find_small_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h),
        \children(find_small_open)),
      \tactic("Wp.split", \goal(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof find_small_open: find_small_result; */
/*@ strategy walk_assembled:
      \tactic("Wp.unfold", \goal(g:P_motion_interval_at((..))), \select(g),
        \children(walk_assembled)),
      \tactic("Wp.split", \goal(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof walk_assembled: motion_interval_assembled; */
/*@ strategy walk_from_at:
      \tactic("Wp.unfold", \goal(g:P_motion_interval((..))), \select(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof walk_from_at: motion_interval_from_at; */
/*@ strategy walk_point:
      \tactic("Wp.unfold", \incontext(h:P_motion_point((..))), \select(h),
        \children(walk_point)),
      \tactic("Wp.unfold", \goal(g:P_motion_point((..))), \select(g), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof walk_point: motion_point_widen, motion_point_interval; */
/*@ strategy walk_cover:
      \tactic("Wp.unfold", \goal(g:P_motion_cover((..))), \select(g), \children(walk_cover)),
      \tactic("Wp.split", \goal(g), \children(walk_cover)),
      kept_leaf;
*/
/*@ proof walk_cover: motion_cover_single, motion_cover_extend; */
/*@ strategy walk_point_side:
      \tactic("Wp.unfold", \incontext(h:P_motion_cover((..))), \select(h), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof walk_point_side: motion_point_after; */
/* The cover at t, with the lemma's memory and first binders named: P1-P4 are the memory. */
/*@ strategy walk_before:
      \tactic("Wp.lemma", \goal(P_motion_point(p,f,i,j,mm,s,gg,lo,hi,d,l,r,t)),
        \incontext(P_motion_cover(p,f,i,j,mm,s,gg,lo,hi,d,l,mid)),
        \param("lemma","motion_cover_use"), \param("P1",p), \param("P2",f), \param("P3",i),
        \param("P4",j), \param("P5",t), \param("P6",l), \param("P7",mid), \param("P8",mm),
        \param("P9",s), \param("P10",gg), \children(kept_leaf)),
      kept_leaf;
*/
/*@ proof walk_before: motion_point_before; */
/* A placement read at an equal world pose: the compose clause by scene_compose_result, the
 * others cell by cell. */
/*@ strategy walk_world:
      \tactic("Wp.unfold", \goal(g:P_sample_placement((..))), \select(g), \children(walk_world)),
      \tactic("Wp.unfold", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_world)),
      \tactic("Wp.split", \goal(g), \children(walk_world_leaf)),
      walk_world_leaf;
*/
/*@ strategy walk_world_leaf:
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a,b,d)), \when(P_fk_trace_compose(a,b,c)),
        \param("lemma","scene_compose_result"), \param("P1",a), \param("P2",b), \param("P3",c),
        \param("P4",d), \children(walk_world_equal)),
      walk_world_equal;
*/
/*@ strategy walk_world_equal:
      \tactic("Wp.split", \goal(g), \children(walk_world_equal)),
      \tactic("Wp.unfold", \pattern(P_fk_trace_equal((..))), \children(walk_world_equal)),
      motion_default;
*/
/*@ proof walk_world: motion_placement_world; */
/* Path values kept over two steps: cell by cell. */
/*@ strategy walk_chain:
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(walk_chain)),
      \tactic("Wp.unfold", \incontext(h:P_motion_path_kept((..))), \select(h), \children(walk_chain)),
      \tactic("Wp.split", \goal(g), \children(walk_chain)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(walk_chain)),
      walk_chain_leaf;
*/
/*@ strategy walk_chain_leaf:
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(walk_chain_leaf)),
      \prover("alt-ergo","z3","cvc5",10);
*/
/*@ proof walk_chain: motion_path_chain, motion_path_sampled_kept; */
/* The whole-inputs chain from the chains of its three parts. */
/*@ strategy inputs_chain:
      \tactic("Wp.unfold", \pattern(P_motion_inputs_kept((..))), \children(inputs_chain)),
      \tactic("Wp.split", \goal(a && b), \children(inputs_chain)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof inputs_chain: motion_inputs_chain; */
/* The inputs across a call that writes vectors or cells apart from them. */
/*@ strategy kept_frame:
      \tactic("Wp.unfold", \goal(g:P_motion_inputs_kept((..))), \select(g), \children(kept_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(kept_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(kept_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(kept_frame)),
      \tactic("Wp.unfold", \incontext(h:P_walk_track((..))), \select(h), \children(kept_frame)),
      \tactic("Wp.unfold", \incontext(h:P_inputs_cells_apart((..))), \select(h), \children(kept_frame)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells_apart((..))), \select(h), \children(kept_frame)),
      \tactic("Wp.split", \goal(a && b), \children(kept_frame)),
      \tactic("Wp.unfold", \goal(g:P_motion_value_kept((..))), \select(g), \children(kept_frame)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(kept_frame)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(kept_frame)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy cells_range:
      \tactic("Wp.unfold", \goal(g:P_inputs_cells_apart((..))), \select(g), \children(cells_range)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells_apart((..))), \select(g), \children(cells_range)),
      \tactic("Wp.split", \goal(a && b), \children(cells_range)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof cells_range: cells_range_out, shape_range_out; */
/*@ strategy walk_range:
      \tactic("Wp.unfold", \incontext(h:P_walk_track((..))), \select(h), \children(walk_range)),
      \tactic("Wp.unfold", \incontext(h:P_shape_rows_walk((..))), \select(h), \children(walk_range)),
      \tactic("Wp.split", \goal(a && b), \children(walk_range)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof kept_frame: direction_inputs_here, direction_inputs, release_inputs, contact_inputs, advance_inputs, pair_gap_inputs, trip_inputs_here,
    trip_inputs, overlap_inputs; */

/* The walk helpers: their goals are small but sit under the whole axiom set, so the provers
 * get a longer first try before the filter. */
/*@ strategy helper_default:
      \prover("alt-ergo","cvc5",30),
      motion_default;
*/
/* walk_phase after the stores to least and s: both sides unfolded, so each field is read
 * through the stores on its own. */
/*@ strategy walk_phase_kept:
      \tactic("Wp.unfold", \goal(g:P_walk_phase((..))), \select(g), \children(walk_phase_kept)),
      \tactic("Wp.unfold", \incontext(h:P_walk_phase((..))), \select(h),
        \children(walk_phase_kept)),
      \tactic("Wp.split", \goal(a && b), \children(walk_phase_kept)),
      helper_default;
*/
/*@ proof walk_phase_kept: advance_phase; */
/* walk_side and walk_direction: the shape facts across the local arrays and the stores go
 * through motion_kept, the locals apart through motion_local_apart; the direction cells are read
 * through the stores and havocs cell by cell. */
/* As motion_kept, but every definition is opened before any prover runs: the context holds
 * the shape facts of both operands at three states, and a prover try at each level costs
 * more than the whole proof. What is left goes to motion_kept. */
/*@ strategy walk_kept:
      \tactic("Wp.split", \goal(a && b), \children(walk_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(walk_kept_open));
*/
/*@ strategy walk_kept_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(walk_kept_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(walk_kept_open)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(walk_kept_open)),
      \tactic("Wp.split", \goal(g), \children(walk_kept_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_kept_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_kept_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_kept_open)),
      \prover("alt-ergo","cvc5",10),
      motion_kept;
*/
/*@ proof walk_kept: find_first, find_second; */
/* The shape facts at the end of walk_direction, past a store and two havocs. Only the shape
 * hypothesis of the operand in the goal is opened and the others are cleared: opening them
 * all exceeds the depth. The requires list high before low, and \incontext takes the first. */
/*@ strategy walk_end_first:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(walk_end_drop));
*/
/*@ strategy walk_end_drop:
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_hyp));
*/
/*@ strategy walk_end_hyp:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_strip));
*/
/*@ strategy walk_end_second:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(walk_end_keep));
*/
/*@ strategy walk_end_keep:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_strip));
*/
/* The other shape facts that are left, including the preconditions of the calls, are cleared,
 * so that motion_kept at the leaves opens nothing more than the cells. */
/*@ strategy walk_end_strip:
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(walk_end_strip)),
      walk_end_open;
*/
/*@ strategy walk_end_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(walk_end_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(walk_end_open)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(walk_end_open)),
      \tactic("Wp.split", \goal(g), \children(walk_end_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_end_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_end_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_end_open)),
      \prover("alt-ergo","cvc5",10),
      motion_kept;
*/
/*@ proof walk_end_first: direction_first; */
/*@ proof walk_end_second: direction_second; */
/* walk_side's shape facts across the local initializers and the first gap, one shape per
 * goal as at the end of walk_direction (requires high before low). Only the apart facts of
 * the point are opened, not the outputs of the side; not filtered, as Wp.filter drops the
 * allocation facts of the local point. */
/*@ strategy side_end_first:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(side_end_drop));
*/
/*@ strategy side_end_drop:
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(side_end_hyp));
*/
/*@ strategy side_end_hyp:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(side_end_strip));
*/
/*@ strategy side_end_second:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(side_end_keep));
*/
/*@ strategy side_end_keep:
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(side_end_strip));
*/
/*@ strategy side_end_strip:
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(side_end_strip)),
      side_end_open;
*/
/*@ strategy side_end_open:
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(side_end_open)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(side_end_open)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(side_end_open)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(side_end_open)),
      \tactic("Wp.unfold", \pattern(P_shape_extent((..))), \children(side_end_open)),
      \tactic("Wp.split", \goal(g), \children(side_end_open)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(side_end_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(side_end_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(side_end_open)),
      side_end_leaf;
*/
/*@ strategy side_end_leaf:
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof side_end_first: walk_gap_low, walk_gap_second_low; */
/*@ proof side_end_second: walk_gap_high, walk_gap_second_high; */
/*@ proof motion_local_apart: walk_gap_point; */
/*@ strategy walk_cells:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(walk_cells)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h), \children(walk_cells)),
      \tactic("Wp.split", \goal(g), \children(walk_cells)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_cells)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_cells)),
      helper_default;
*/
/*@ proof walk_cells: direction_cells, direction_copied, direction_result; */
/* The direction cells across a call or the loop, which havoc other cells. */
/*@ strategy walk_kept_cells:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(walk_kept_cells)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h),
        \children(walk_kept_cells)),
      \tactic("Wp.split", \goal(g), \children(walk_kept_cells)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(walk_kept_cells)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(walk_kept_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_kept_cells)),
      helper_default;
*/
/*@ proof walk_kept_cells: direction_kept, find_buffer; */
/* The base rows and the fixed direction across the loop's havoc of d. */
/*@ strategy walk_products:
      \tactic("Wp.unfold", \incontext(h:P_walk_base((..))), \select(h), \children(walk_products)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h),
        \children(walk_products)),
      \tactic("Wp.split", \goal(g), \children(walk_products)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(walk_products)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(walk_products)),
      helper_default;
*/
/*@ proof walk_products: direction_products; */
/* The quotient lemmas: a/b-c has the sign of (a/b-c)*b = a-c*b once b > 0. */
/*@ strategy motion_quotient:
      \tactic("Wp.unfold", \pattern(P_motion_quotient_below((..))), \children(motion_quotient)),
      \tactic("Wp.unfold", \pattern(P_motion_quotient_above((..))), \children(motion_quotient)),
      \tactic("Wp.lemma", \goal(x/y <= z), \param("lemma","motion_quotient_sign"),
        \param("P1",x/y-z), \param("P2",y), \children(motion_quotient_gap)),
      \tactic("Wp.lemma", \goal(z <= x/y), \param("lemma","motion_quotient_sign"),
        \param("P1",z-x/y), \param("P2",y), \children(motion_quotient_gap)),
      \prover("alt-ergo","cvc5",20);
*/
/*@ strategy motion_quotient_gap:
      \tactic("Wp.lemma", \goal(x/y <= z), \param("lemma","motion_quotient_gap"),
        \param("P1",x), \param("P2",y), \param("P3",z), \children(motion_quotient_leaf)),
      \tactic("Wp.lemma", \goal(z <= x/y), \param("lemma","motion_quotient_gap"),
        \param("P1",x), \param("P2",y), \param("P3",z), \children(motion_quotient_leaf)),
      motion_quotient_leaf;
*/
/*@ strategy motion_quotient_leaf:
      \prover("alt-ergo","cvc5",20);
*/
/*@ proof motion_quotient: motion_quotient_upper, motion_quotient_lower; */
/* The walk fields across one write group of check_pair's iteration: the out stores, the q of
 * sample_path, the stores of nc_fk, one placement. Then chained and transferred by lemma. Not
 * filtered: Wp.filter drops the allocation facts that keep the local walk apart from out. */
/*@ strategy walk_seg:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_seg)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(walk_seg)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(walk_seg)),
      \tactic("Wp.clear", \incontext(h:P_placed_compose_if((..))), \select(h), \children(walk_seg)),
      \tactic("Wp.clear", \incontext(h:P_placed_budget_if((..))), \select(h), \children(walk_seg)),
      \tactic("Wp.unfold", \goal(g:P_walk_fields_kept((..))), \select(g), \children(walk_seg)),
      walk_seg_peel;
*/
/*@ strategy walk_seg_peel:
      \tactic("Wp.havoc", \ingoal(e:memcpy(memcpy(m,a,u,a,2),b,v,b,12)[q]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(walk_seg_peel)),
      \tactic("Wp.split", \goal(g), \children(walk_seg_peel)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_seg: seg_out_walk, seg_q_walk, low_walk, high_walk; */
/* Across nc_fk the walk is kept apart by walk_fk_apart, one fact per cell and store region,
 * asserted once before the loop; each cell is peeled off the three store sizes of nc_fk with
 * its separation side goal closed by one of these facts. */
/*@ strategy walk_fk_seg:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_fk_seg)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(walk_fk_seg)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(walk_fk_seg)),
      \tactic("Wp.clear", \incontext(h:P_placed_compose_if((..))), \select(h), \children(walk_fk_seg)),
      \tactic("Wp.clear", \incontext(h:P_placed_budget_if((..))), \select(h), \children(walk_fk_seg)),
      \tactic("Wp.unfold", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(walk_fk_seg)),
      \tactic("Wp.unfold", \goal(g:P_walk_fields_kept((..))), \select(g), \children(walk_fk_peel)),
      walk_fk_peel;
*/
/*@ strategy walk_fk_peel:
      \tactic("Wp.split", \goal(a && b), \children(walk_fk_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(walk_fk_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(walk_fk_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(walk_fk_peel)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_fk_seg: seg_fk_walk; */
/*@ strategy walk_fk_cells:
      \tactic("Wp.lemma", \goal(P_walk_fk_apart(w,k)), \param("lemma","walk_fk_apart_cells"),
        \param("P1",w), \param("P2",k), \children(walk_fk_cells)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_fk_cells: pair_walk_fk_apart; */
/*@ strategy walk_fk_apart_lemma:
      \tactic("Wp.unfold", \goal(g:P_walk_fk_apart((..))), \select(g), \children(walk_fk_apart_lemma)),
      \tactic("Wp.split", \goal(a && b), \children(walk_fk_apart_lemma)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_fk_apart_lemma: walk_fk_apart_cells; */
/* The walk facts of the iteration head carried to here. walk_fields_kept is opened in the
 * context, so that Qed reduces its reads through the constant-offset stores of the placement
 * calls, and the goal is opened and split cell by cell. Wp.filter would drop the facts at the
 * earlier labels, so the sequent is only cleared of the placement facts. */
/*@ strategy walk_carry:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.clear", \incontext(h:P_placed_compose_if((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.clear", \incontext(h:P_placed_budget_if((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.clear", \incontext(h:P_budget_value_complete((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.unfold", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.unfold", \incontext(h:P_walk_cells((..))), \select(h), \children(walk_carry)),
      \tactic("Wp.unfold", \goal(g:P_walk_cells((..))), \select(g), \children(walk_carry)),
      \tactic("Wp.unfold", \goal(g:P_walk_fields_kept((..))), \select(g), \children(walk_carry)),
      \tactic("Wp.unfold", \goal(g:P_walk_phase((..))), \select(g), \children(walk_carry)),
      \tactic("Wp.unfold", \goal(g:P_walk_pair((..))), \select(g), \children(walk_carry)),
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(walk_carry)),
      \tactic("Wp.split", \goal(a && b), \children(walk_carry)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_carry: step_walk, walk_iter_kept, walk_iter_cells; */
/* The walk state as flat cell facts at the iteration head, and back from the cells at the
 * placement end, both at one label, by walk_cells_from_state and walk_state_from_cells. */
/*@ strategy walk_cells_label:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(walk_cells_label)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(walk_cells_label)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(walk_cells_label)),
      \tactic("Wp.clear", \incontext(h:P_placed_compose_if((..))), \select(h), \children(walk_cells_label)),
      \tactic("Wp.clear", \incontext(h:P_placed_budget_if((..))), \select(h), \children(walk_cells_label)),
      \tactic("Wp.clear", \incontext(h:P_budget_value_complete((..))), \select(h), \children(walk_cells_label)),
      \tactic("Wp.split", \goal(a && b), \children(walk_cells_label)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_cells_label: walk_iter_state; */
/*@ strategy walk_cells_head:
      \tactic("Wp.lemma", \goal(P_walk_cells(i,f,n,k,c)), \param("lemma","walk_cells_from_state"),
        \param("P1",i), \param("P2",f), \param("P3",n), \param("P4",k), \param("P5",c),
        \children(walk_cells_parts)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ strategy walk_cells_parts:
      \tactic("Wp.split", \goal(a && b), \children(walk_cells_parts)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_cells_head: iter_cells; */
/* Finiteness of the free step's division and product: the asserted bounds state that they
 * fit, and motion_division_finite / motion_product_finite conclude. */
/*@ strategy advance_finite:
      \prover("alt-ergo","cvc5",10),
      helper_default;
*/
/*@ proof advance_finite: advance_contact_fits, advance_difference_fits, advance_division_fits,
      advance_scaled_finite, advance_step_fits, advance_step_finite; */
/* walk_contact's frame and cells, one cell per goal. */
/*@ strategy contact_split:
      \tactic("Wp.split", \goal(a && b), \children(contact_split)),
      \prover("alt-ergo","cvc5",30),
      helper_default;
*/
/*@ proof contact_split: contact_cells, contact_frame, contact_base, contact_inputs,
      contact_stored; */
/* The inputs of walk_direction restated after the pose checks of the placed shapes. Every
 * one closes by Qed from facts at the same memory state, so no prover sees this context, in
 * which the trace compositions of the placements send Alt-Ergo into a matching loop. The
 * contact flag comes from walk_cells, the outputs from placed_outputs, and the placed shapes
 * from placed_both and nc_pose_valid's pose_quality by placed_from_parts. */
/*@ strategy walk_call_inputs:
      \tactic("Wp.unfold", \incontext(h:L_motion_low((..))), \select(h), \children(walk_call_inputs)),
      \tactic("Wp.unfold", \incontext(h:L_motion_high((..))), \select(h), \children(walk_call_inputs)),
      \tactic("Wp.unfold", \incontext(h:P_walk_cells((..))), \select(h), \children(walk_call_inputs)),
      \tactic("Wp.lemma", \goal(P_motion_placed(i,ma,p,f,n,s)), \param("lemma","placed_from_parts"),
        \param("P1",i), \param("P2",ma), \param("P3",p), \param("P4",f), \param("P5",n),
        \param("P6",s), \children(walk_call_parts));
*/
/*@ strategy walk_call_parts:
      \tactic("Wp.split", \goal(a && b), \children(walk_call_parts)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_call_inputs: walk_contact_state; */
/* The case of the pair order that the branch before the loop excludes: the link order at Pre
 * against the shape order kept by walk_shapes, with the context filtered to those facts. */
/*@ strategy place_case_open:
      \tactic("Wp.split", \goal(a && b), \children(place_case_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ strategy place_case_leaf:
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof place_case_open: place_low_cells_0, place_low_cells_1, place_low_cells; */
/* The placed shapes, outputs and apart facts of the walk from the four cases above and place_pick. */
/*@ strategy walk_call_cases:
      \tactic("Wp.split", \goal(a && b), \children(walk_call_cases)),
      \tactic("Wp.unfold", \incontext(h:P_walk_cells((..))), \select(h), \children(walk_call_cases)),
      \tactic("Wp.lemma", \goal(P_motion_placed(i,ma,p,f,n,s)), \param("lemma","placed_from_parts"),
        \param("P1",i), \param("P2",ma), \param("P3",p), \param("P4",f), \param("P5",n),
        \param("P6",s), \children(walk_call_cases)),
      \tactic("Wp.unfold", \goal(g:P_motion_output((..))), \select(g), \children(walk_call_cases)),
      \tactic("Wp.unfold", \goal(g:P_motion_apart((..))), \select(g), \children(walk_call_cases)),
      \tactic("Wp.unfold", \goal(g:P_placed_parts((..))), \select(g), \children(walk_call_cases)),
      \prover("alt-ergo","cvc5",10),
      \tactic("Wp.filter", \children(place_case_leaf));
*/
/*@ proof walk_call_cases: walk_low_placed, walk_high_placed, walk_output, walk_d_apart; */
/* The pair at the out stores of the iteration head: the walk's shape pointers there. */
/*@ strategy shape_cells_open:
      \tactic("Wp.unfold", \goal(g:P_walk_shape_pick((..))), \select(g), \children(shape_cells_open)),
      \tactic("Wp.split", \goal(a && b), \children(shape_cells_open)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof shape_cells_open: sample_shape_pick; */
/* At the start the shape parts are those of the preconditions, by placed_shape_from_scene:
 * the provers see the cells only as the lemma states them, not the quantified initialisation
 * ranges of \initialized(s), which they do not instantiate in this context. */
/*@ strategy shape_start:
      \tactic("Wp.split", \goal(a && b), \children(shape_start)),
      \tactic("Wp.lemma", \goal(P_placed_shape_parts(i,ma,p,f,n,s)), \param("lemma","placed_shape_from_scene"),
        \param("P1",i), \param("P2",ma), \param("P3",p), \param("P4",f), \param("P5",n),
        \param("P6",s), \children(shape_start_side));
*/
/*@ strategy shape_start_side:
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof shape_start: pair_shape_start; */
/* The separation facts of the shapes, from the preconditions and the walk and q being locals,
 * stated where no placement is in the context yet. */
/*@ strategy shape_apart_open:
      \tactic("Wp.unfold", \goal(g:P_shape_apart((..))), \select(g), \children(shape_apart_open)),
      \tactic("Wp.unfold", \goal(g:P_shape_apart_q((..))), \select(g), \children(shape_apart_open)),
      \tactic("Wp.unfold", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_apart_open)),
      \tactic("Wp.split", \goal(a && b), \children(shape_apart_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof shape_apart_open: pair_shape_apart, sample_shape_apart; */
/* From the preconditions' shape parts to the cells at the walk's start, across the walk's
 * initialisation: in the entry context the provers take the few cases the peel leaves. */
/*@ strategy shape_entry:
      \tactic("Wp.unfold", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_entry)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_entry)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_entry((..))), \select(g), \children(shape_entry)),
      \tactic("Wp.split", \goal(a && b), \children(shape_entry)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_entry)),
      \tactic("Wp.unfold", \goal(g:P_shape_out((..))), \select(g), \children(shape_entry)),
      shape_seg_peel_prove;
*/
/*@ proof shape_entry: pair_shape_cells; */
/*@ strategy shape_seg_sample:
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart_q((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \incontext(h:P_shape_out((..))), \select(h), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_sample((..))), \select(g), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_cells((..))), \select(g), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_entry((..))), \select(g), \children(shape_seg_sample)),
      \tactic("Wp.split", \goal(a && b), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_seg_sample)),
      \tactic("Wp.unfold", \goal(g:P_shape_out((..))), \select(g), \children(shape_seg_sample)),
      shape_seg_peel_prove;
*/
/*@ proof shape_seg_sample: sample_shape_cells; */
/*@ strategy shape_seg_q:
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart_q((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_sample((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \incontext(h:P_shape_out((..))), \select(h), \children(shape_seg_q)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_q((..))), \select(g), \children(shape_seg_q)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_cells((..))), \select(g), \children(shape_seg_q)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_entry((..))), \select(g), \children(shape_seg_q)),
      \tactic("Wp.split", \goal(a && b), \children(shape_seg_q)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_seg_q)),
      \tactic("Wp.unfold", \goal(g:P_shape_out((..))), \select(g), \children(shape_seg_q)),
      shape_seg_peel;
*/
/*@ proof shape_seg_q: q_shape_cells; */
/*@ strategy shape_seg_fk:
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart_q((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_q((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \incontext(h:P_shape_out((..))), \select(h), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_fk((..))), \select(g), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_cells((..))), \select(g), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_entry((..))), \select(g), \children(shape_seg_fk)),
      \tactic("Wp.split", \goal(a && b), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_seg_fk)),
      \tactic("Wp.unfold", \goal(g:P_shape_out((..))), \select(g), \children(shape_seg_fk)),
      shape_seg_peel;
*/
/*@ proof shape_seg_fk: fk_shape_cells; */
/*@ strategy shape_seg_low:
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart_q((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_fk((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \incontext(h:P_shape_out((..))), \select(h), \children(shape_seg_low)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_low((..))), \select(g), \children(shape_seg_low)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_cells((..))), \select(g), \children(shape_seg_low)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_entry((..))), \select(g), \children(shape_seg_low)),
      \tactic("Wp.split", \goal(a && b), \children(shape_seg_low)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_seg_low)),
      \tactic("Wp.unfold", \goal(g:P_shape_out((..))), \select(g), \children(shape_seg_low)),
      shape_seg_peel;
*/
/*@ proof shape_seg_low: low_shape_cells; */
/*@ strategy shape_seg_high:
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart_q((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_low((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \incontext(h:P_shape_out((..))), \select(h), \children(shape_seg_high)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_high((..))), \select(g), \children(shape_seg_high)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_cells((..))), \select(g), \children(shape_seg_high)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_entry((..))), \select(g), \children(shape_seg_high)),
      \tactic("Wp.split", \goal(a && b), \children(shape_seg_high)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_seg_high)),
      \tactic("Wp.unfold", \goal(g:P_shape_out((..))), \select(g), \children(shape_seg_high)),
      shape_seg_peel;
*/
/*@ proof shape_seg_high: high_shape_cells; */
/* One step of the iteration peeled off each cell: the step's writes are the havocs and stores
 * of the goal's memory, and each case in which a cell would be written is refuted by Qed with
 * one shape_apart fact. Within the loop no prover is called. */
/*@ strategy shape_seg_peel:
      \tactic("Wp.split", \goal(g), \children(shape_seg_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(shape_seg_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(shape_seg_peel));
*/
/*@ strategy shape_seg_peel_prove:
      \tactic("Wp.split", \goal(g), \children(shape_seg_peel_prove)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(shape_seg_peel_prove)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(shape_seg_peel_prove)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/* The world pose cells from the placement's whole-pose initialisation, right after the call. */
/*@ strategy placed_world_cells:
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(placed_world_cells)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h), \children(placed_world_cells)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h), \children(placed_world_cells)),
      \tactic("Wp.clear", \incontext(h:P_placed_compose_if((..))), \select(h), \children(placed_world_cells)),
      \tactic("Wp.clear", \incontext(h:P_placed_budget_if((..))), \select(h), \children(placed_world_cells)),
      \tactic("Wp.clear", \incontext(h:P_budget_value_complete((..))), \select(h), \children(placed_world_cells)),
      \tactic("Wp.split", \goal(a && b), \children(placed_world_cells)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof placed_world_cells: low_world_cells, high_world_cells; */
/*@ strategy shape_placed:
      \tactic("Wp.split", \goal(a && b), \children(shape_placed)),
      \tactic("Wp.lemma", \goal(P_walk_shape_placed(i,ma,p,f,n,k)),
        \incontext(P_walk_shape_high(i0,ma0,p0,f0,n0,a,va,b,vb,k0,d0)), \param("lemma","walk_shape_picked"),
        \param("P1",i), \param("P2",ma), \param("P3",p), \param("P4",f), \param("P5",n),
        \param("P6",a), \param("P7",va), \param("P8",b), \param("P9",vb), \param("P10",k),
        \children(shape_placed_side)),
      \tactic("Wp.lemma", \goal(P_walk_shape_placed_d(p,n,k,d)),
        \incontext(P_walk_shape_high(i0,ma0,p0,f0,n0,a,va,b,vb,k0,d0)), \param("lemma","walk_shape_picked_d"),
        \param("P1",p), \param("P2",n), \param("P3",a), \param("P4",va), \param("P5",b),
        \param("P6",vb), \param("P7",k), \param("P8",d), \children(shape_placed_side));
*/
/*@ strategy shape_placed_side:
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_high((..))), \select(h), \children(shape_placed_side)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(shape_placed_side)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_placed_side));
*/
/*@ proof shape_placed: high_shape_placed; */
/* placed_both and placed_outputs open to cells that the statements just before close by Qed:
 * the shape parts from high_shape_placed, the world cells from low_world_cells and
 * high_world_cells, whose reads Qed takes past the constant-offset stores of the second
 * placement. */
/*@ strategy placed_parts_after:
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_placed((..))), \select(h), \children(placed_parts_after)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_placed_d((..))), \select(h), \children(placed_parts_after)),
      \tactic("Wp.unfold", \goal(g:P_placed_parts((..))), \select(g), \children(placed_parts_after)),
      \tactic("Wp.unfold", \goal(g:P_motion_output((..))), \select(g), \children(placed_parts_after)),
      \tactic("Wp.unfold", \goal(g:P_motion_apart((..))), \select(g), \children(placed_parts_after)),
      \tactic("Wp.unfold", \incontext(h:P_placed_shape_out((..))), \select(h), \children(placed_parts_after)),
      \tactic("Wp.split", \goal(a && b), \children(placed_parts_after));
*/
/*@ proof placed_parts_after: placed_both, placed_outputs; */
/*@ strategy placed_lemma_open:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_cases((..))), \select(g), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_placed((..))), \select(g), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_placed_parts((..))), \select(h), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_pick((..))), \select(h), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(placed_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_pose_bounded((..))), \select(h), \children(placed_lemma_open)),
      \tactic("Wp.split", \goal(a && b), \children(placed_lemma_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof placed_lemma_open: placed_shape_whole; */
/*@ strategy placed_scene_open:
      \tactic("Wp.unfold", \goal(g:P_placed_shape_parts((..))), \select(g), \children(placed_scene_open)),
      \tactic("Wp.unfold", \incontext(h:P_scene_local_pose((..))), \select(h), \children(placed_scene_open)),
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(placed_scene_open)),
      \tactic("Wp.unfold", \incontext(h:P_readable_convex_vertices((..))), \select(h), \children(placed_scene_open)),
      \tactic("Wp.split", \goal(a && b), \children(placed_scene_open)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof placed_scene_open: placed_shape_from_scene; */
/*@ strategy walk_pick_open:
      \tactic("Wp.unfold", \goal(g:P_walk_shape_placed((..))), \select(g), \children(walk_pick_open)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape_placed_d((..))), \select(g), \children(walk_pick_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_entry((..))), \select(h), \children(walk_pick_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_cells((..))), \select(h), \children(walk_pick_open)),
      \tactic("Wp.split", \goal(a && b), \children(walk_pick_open)),
      \tactic("Wp.split", \incontext(h:a || b), \select(h), \children(walk_pick_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape_pick((..))), \select(h), \children(walk_pick_open)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof walk_pick_open: walk_shape_picked, walk_shape_picked_d; */
/*@ strategy placed_from_open:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(placed_from_open)),
      \tactic("Wp.unfold", \incontext(h:P_placed_parts((..))), \select(h), \children(placed_from_open)),
      \tactic("Wp.unfold", \incontext(h:P_pose_quality((..))), \select(h), \children(placed_from_open)),
      \tactic("Wp.unfold", \incontext(h:P_pose_bounded((..))), \select(h), \children(placed_from_open)),
      \tactic("Wp.split", \goal(a && b), \children(placed_from_open)),
      \tactic("Wp.lemma", \goal(P_motion_shape_cases(i,ma,p,f,n,s)), \param("lemma","placed_shape_whole"),
        \param("P1",i), \param("P2",ma), \param("P3",p), \param("P4",f), \param("P5",n),
        \param("P6",s), \children(placed_from_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",30);
*/
/*@ proof placed_from_open: placed_from_parts; */
/*@ strategy shape_lemma_open:
      \tactic("Wp.unfold", \goal(g:P_placed_shape_parts((..))), \select(g), \children(shape_lemma_open)),
      \tactic("Wp.unfold", \goal(g:P_placed_shape_out((..))), \select(g), \children(shape_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_lemma_open)),
      \tactic("Wp.unfold", \incontext(h:P_shape_out((..))), \select(h), \children(shape_lemma_open)),
      \tactic("Wp.split", \goal(a && b), \children(shape_lemma_open)),
      \prover("alt-ergo","cvc5",10);
*/
/*@ proof shape_lemma_open: shape_cells_parts, shape_out_parts; */
/* out->fraction from the out store to the return: each write of the sample and of both
 * placements is peeled off it with one place_fraction_apart fact. */
/*@ strategy place_fraction_peel:
      \tactic("Wp.split", \goal(a && b), \children(place_fraction_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(place_fraction_peel)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof place_fraction_peel: place_fraction, place_samples_init, place_samples_bound,
      place_contacts_kept, place_release_kept; */
/* The result fields of check_pair through walk_place: walk_out_state opened in the goal and
 * in the requires, then each field peeled as for place_fraction; walk->s the same way from
 * walk_phase. */
/*@ strategy place_out_peel:
      \tactic("Wp.unfold", \goal(g:P_walk_out_state((..))), \select(g), \children(place_out_peel)),
      \tactic("Wp.unfold", \incontext(h:P_walk_out_state((..))), \select(h), \children(place_out_peel)),
      place_fraction_peel;
*/
/*@ strategy place_s_peel:
      \tactic("Wp.unfold", \goal(g:P_walk_s_state((..))), \select(g), \children(place_s_peel)),
      \tactic("Wp.unfold", \incontext(h:P_walk_phase((..))), \select(h), \children(place_s_peel)),
      place_fraction_peel;
*/
/* The link poses that nc_fk initializes, opened per link for the low link, which both
 * placements keep (place_links_kept). */
/*@ strategy place_links_open:
      \tactic("Wp.unfold", \incontext(h:P_fk_cache_initialized((..))), \select(h),
        \children(place_links_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof place_links_open: place_links_init; */
/*@ strategy link_apart_open:
      \tactic("Wp.split", \goal(a && b), \children(link_apart_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof link_apart_open: link_apart_out; */
/*@ strategy place_link_step:
      \tactic("Wp.split", \goal(a && b), \children(place_link_step)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof place_link_step: place_link_pre, place_low_apart, place_link_low, place_high_apart,
      place_link_init; */
/*@ proof place_out_peel: place_out_state; */
/*@ proof place_s_peel: place_s; */
/* The result fields of check_pair through walk_advance, which writes only walk->s and
 * walk->least: walk_out_state opened in the goal and in the requires, each field read past
 * the stores and the calls. */
/*@ strategy advance_out_peel:
      \tactic("Wp.unfold", \goal(g:P_walk_out_state((..))), \select(g), \children(advance_out_peel)),
      \tactic("Wp.unfold", \incontext(h:P_walk_out_state((..))), \select(h), \children(advance_out_peel)),
      \tactic("Wp.split", \goal(a && b), \children(advance_out_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(advance_out_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(advance_out_peel)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof advance_out_peel: advance_out_state; */
/* The shape parts after walk_place, from those at Pre: the loop and the call write only the
 * walk, the workspace and the out fields, which shape_apart separates from each cell. */
/*@ strategy place_shapes_frame:
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(place_shapes_frame)),
      \tactic("Wp.unfold", \incontext(h:P_shape_apart((..))), \select(h), \children(place_shapes_frame)),
      \tactic("Wp.split", \goal(a && b), \children(place_shapes_frame)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(place_shapes_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(place_shapes_frame)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(place_shapes_frame)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof place_shapes_frame: place_shape_a, place_shape_b; */
/* At the start the shape cells on the vertex parameters are the shape parts of the
 * preconditions, with pair_vertices. */
/*@ strategy shape_cells_start:
      \tactic("Wp.split", \goal(a && b), \children(shape_cells_start)),
      \tactic("Wp.unfold", \goal(g:P_shape_cells((..))), \select(g), \children(shape_cells_start)),
      \tactic("Wp.unfold", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_cells_start)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof shape_cells_start: pair_shape_cells_start; */
/* The convex rows of the pair apart from the iteration's block locals, in the small context
 * at the top of the loop body: the vertex arrays are those of the ghost parameters. */
/*@ strategy iter_rows_open:
      \tactic("Wp.split", \goal(a && b), \children(iter_rows_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof iter_rows_open: iter_rows_apart; */
/* The pick identities in flat form, from the code and the walk_shapes invariant. */
/*@ strategy pick_open:
      \tactic("Wp.unfold", \incontext(h:L_motion_low((..))), \select(h), \children(pick_open)),
      \tactic("Wp.unfold", \incontext(h:L_motion_high((..))), \select(h), \children(pick_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof pick_open: pick_start, pick_shapes, iter_pick, pair_link, iter_distinct; */
/* The convex rows readable in the iteration's allocation: the rows of shape_cells at Pre,
 * on the vertex parameters, which are no block local. */
/*@ strategy iter_rows_valid_open:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(iter_rows_valid_open)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(iter_rows_valid_open)),
      \tactic("Wp.split", \goal(a && b), \children(iter_rows_valid_open)),
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(iter_rows_valid_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof iter_rows_valid_open: iter_rows_valid; */
/* The operands of the placement call at the head of an iteration, from the contract at Pre
 * across the loop's havoc, which writes none of them. call_shapes follows from call_shape_a
 * and call_shape_b, which shape_head proves, by iter_pick. */
/*@ strategy call_open:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(call_open)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(call_open)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(call_open)),
      \tactic("Wp.split", \goal(a && b), \children(call_open)),
      \prover("alt-ergo","cvc5",10),
      \tactic("Wp.unfold", \goal(g:P_walk_path((..))), \select(g), \children(call_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_ready((..))), \select(h), \children(call_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(call_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(call_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(call_open)),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof call_open: call_model_cells, call_path, call_operands, call_walk_apart, call_shapes,
    call_result; */
/* The shapes' cells initialized at the head of an iteration: each cell's read is peeled
 * down to the function's entry, where placed_shape_parts states it. */
/*@ strategy shape_init_hop:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_value_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.clear", \incontext(h:P_joints_ready((..))), \select(h), \children(shape_init_hop)),
      \tactic("Wp.unfold", \goal(g:P_shape_fields_init((..))), \select(g),
        \children(shape_init_hop)),
      \tactic("Wp.unfold", \incontext(h:P_placed_shape_parts((..))), \select(h),
        \children(shape_init_hop)),
      \tactic("Wp.split", \goal(a && b), \children(shape_init_hop)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(shape_init_hop)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(shape_init_hop)),
      \prover("alt-ergo",2),
      \prover("cvc5",20),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","z3","cvc5",180);
*/
/*@ proof shape_init_hop: iter_shape_init; */
/* The shape facts at the head of an iteration: the shapes are not written, so each read of
 * the goal is peeled down to the function's entry, where the preconditions and the first
 * assertions state it. */
/*@ strategy shape_head:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_value_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(shape_head)),
      \tactic("Wp.clear", \incontext(h:P_joints_ready((..))), \select(h), \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_walk_shape((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_scene_local_pose((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_cases((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_shape_coordinate_vector((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_shape_extent((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_readable_convex_vertices((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_fk_apart((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_fk_apart((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_walk_apart((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_out_apart((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_vertices_out_apart((..))), \select(g),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_scene_local_pose((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_cases((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_shape_coordinate_vector((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_shape_extent((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_readable_convex_vertices((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_fk_apart((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_fk_apart((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_out_apart((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_motion_shape_vertices_out_apart((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_valid((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_shape_parameters_numeric((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.unfold", \incontext(h:P_shape_fields_init((..))), \select(h),
        \children(shape_head)),
      \tactic("Wp.split", \goal(a && b), \children(shape_head)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(shape_head)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(shape_head)),
      \prover("alt-ergo",2),
      \prover("cvc5",20),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","z3","cvc5",180);
*/
/*@ proof shape_head: call_shape_a, call_shape_b; */
/* The model's tip and joint limits at the head of an iteration, cell by cell across the
 * loop's havoc, apart from its writes by motion_model_apart. */
/*@ strategy call_frame:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(call_frame)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(call_frame)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(call_frame)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(call_frame)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(call_frame)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(call_frame)),
      \tactic("Wp.split", \goal(a && b), \children(call_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(call_frame)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(call_frame)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \tactic("Wp.filter", \children(call_filtered));
*/
/*@ strategy call_filtered:
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof call_frame: call_tip_kept, call_limits_kept; */
/* The model's quality at the head of an iteration by motion_model_quality_kept: the
 * unrelated facts are cleared first, or the lemma step does not fire in the full context. */
/*@ strategy call_quality:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_scene_local_pose((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(call_quality)),
      \tactic("Wp.clear", \incontext(h:P_joints_ready((..))), \select(h), \children(call_quality)),
      \tactic("Wp.unfold", \incontext(h:P_motion_inputs_kept((..))), \select(h),
        \children(call_quality)),
      \tactic("Wp.split", \goal(a && b), \children(call_quality)),
      \tactic("Wp.lemma", \goal(P_model_quality(fb,ib,m)), \incontext(P_model_quality(fa,ia,m)),
        \param("lemma","motion_model_quality_kept"), \param("P1",fa), \param("P2",ia),
        \param("P3",fb), \param("P4",ib), \param("P5",m), \children(call_quality_leaf)),
      call_quality_leaf;
*/
/*@ strategy call_quality_leaf:
      \tactic("Wp.split", \goal(a && b), \children(call_quality_leaf)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","z3","cvc5",180);
*/
/*@ proof call_quality: call_model_quality; */
/* The result fields and walk->s from one step of the iteration to the next: walk_out_state and
 * walk_s_state opened in the goal and in the step before, and the calls between them peeled
 * off each field. Only the havocs of the calls are peeled: those of the loop, over the whole
 * walk (44) and workspace (754), would lead past the invariants at the head of the iteration
 * to unknowns. Three clears only: each tactic is one level of -wp-auto-depth, and a longer
 * list of clears used it up before the unfold. Also the flip: walk_out_state split into its
 * fields before the stores, and flip_release closes from them in step_out_call. */
/*@ strategy step_out:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(step_out)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(step_out)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(step_out)),
      \tactic("Wp.unfold", \goal(g:P_walk_out_state((..))), \select(g), \children(step_out)),
      \tactic("Wp.unfold", \incontext(h:P_walk_out_state((..))), \select(h), \children(step_out)),
      \tactic("Wp.unfold", \goal(g:P_walk_s_state((..))), \select(g), \children(step_out)),
      \tactic("Wp.unfold", \incontext(h:P_walk_s_state((..))), \select(h), \children(step_out)),
      \tactic("Wp.split", \goal(a && b), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,1)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,3)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,6)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,9)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(step_out)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(step_out)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(step_out)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof step_out: step_out_start, step_out_gap, step_out_first, step_s_place, step_s_gap,
    step_s_first, flip_init, flip_counts, flip_fraction, flip_value, flip_out,
    step_out_flip, step_out_advance, pair_counts, pair_fraction, pair_release; */
/* The walk's phase, directions and d from call to call through an iteration, each from the
 * call's postconditions or across the writes of a call that leaves them alone. */
/*@ strategy step_walk:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(step_walk)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(step_walk)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \goal(g:P_walk_out_state((..))), \select(g), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_out_state((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \goal(g:P_walk_s_state((..))), \select(g), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_s_state((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \goal(g:P_walk_phase((..))), \select(g), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_phase((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \goal(g:P_walk_pair((..))), \select(g), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_pair((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \goal(g:P_vec_cells((..))), \select(g), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_vec_cells((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_cells((..))), \select(h), \children(step_walk)),
      \tactic("Wp.unfold", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(step_walk)),
      \tactic("Wp.split", \goal(a && b), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,1)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,3)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,6)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,9)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(step_walk)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(step_walk)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/


/*@ strategy step_near:
      \tactic("Wp.split", \goal(a && b), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,1)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,3)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,6)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,9)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(step_near)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(step_near)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(step_near)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/

/* The cell form of a vector across a few writes, without opening the walk predicates. */
/*@ strategy step_cells:
      \tactic("Wp.unfold", \goal(g:P_vec_cells((..))), \select(g), \children(step_cells)),
      \tactic("Wp.unfold", \incontext(h:P_vec_cells((..))), \select(h), \children(step_cells)),
      \tactic("Wp.split", \goal(a && b), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,1)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,2)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,3)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,6)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,9)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,12)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,16)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,48)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,192)[q]), \select(e), \children(step_cells)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(step_cells)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof step_walk: step_walk_place, step_vec_place, step_walk_direction, step_vec_direction,
    step_walk_gap, step_vec_gap, step_walk_travel, step_vec_travel,
    step_walk_overlap, step_vec_overlap, step_walk_first, step_vec_first,
    step_walk_flip, step_vec_flip, step_walk_contact, step_vec_contact,
    step_cells_gap, step_d_overlap, step_vec_advance, fold_cells; */
/* The shape facts of the walk across the radius store and bound_travel's writes of rate and
 * drift: the slots keep the three cells apart from the shapes. */
/*@ strategy travel_kept:
      \tactic("Wp.unfold", \goal(g:P_motion_placed((..))), \select(g), \children(travel_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_output((..))), \select(g), \children(travel_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_slot((..))), \select(g), \children(travel_kept)),
      \tactic("Wp.unfold", \goal(g:P_fk_pose_numeric_equal((..))), \select(g), \children(travel_kept)),
      \tactic("Wp.unfold", \incontext(h:P_walk_shape((..))), \select(h), \children(travel_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_placed((..))), \select(h), \children(travel_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_slot((..))), \select(h), \children(travel_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_apart((..))), \select(h), \children(travel_kept)),
      \tactic("Wp.unfold", \incontext(h:P_motion_output((..))), \select(h), \children(travel_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_cases((..))), \children(travel_kept)),
      \tactic("Wp.unfold", \pattern(P_readable_convex_vertices((..))), \children(travel_kept)),
      \tactic("Wp.unfold", \pattern(P_shape_coordinate_vector((..))), \children(travel_kept)),
      \tactic("Wp.unfold", \pattern(IsInit_S8((..))), \children(travel_kept)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(travel_kept)),
      \tactic("Wp.unfold", \pattern(IsInit_S7((..))), \children(travel_kept)),
      \tactic("Wp.split", \goal(g), \children(travel_kept)),
      \tactic("Wp.unfold", \goal(g:IsInitArray_float64((..))), \select(g), \children(travel_kept)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(travel_kept)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(travel_kept)),
      \prover("alt-ergo","z3","cvc5",20),
      \prover("alt-ergo","z3","cvc5",180);
*/
/*@ proof travel_kept: travel_slots_low, travel_slots_high, stored_placed_low, stored_placed_high,
    travel_placed_low, travel_placed_high, travel_world, travel_output, trip_stored_low,
    trip_stored_high, trip_placed_low, trip_placed_high, trip_world,
    keep_world; */
/* motion_ready after the radius store and bound_travel: ready_carry gathers the state before
 * the store and the unchanged pose cells under one name, so ready_carried has one instance
 * per shape to find. */
/*@ strategy travel_carry:
      \tactic("Wp.split", \goal(a && b), \children(travel_carry)),
      \tactic("Wp.unfold", \goal(g:P_ready_carry((..))), \select(g), \children(travel_carry)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof travel_carry: travel_carry, trip_carry, keep_carry; */
/* The model, the path and the joint facts across the radius store in walk_travel. */
/*@ strategy trip_kept:
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(trip_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(trip_kept)),
      \tactic("Wp.unfold", \goal(g:P_travel_joints((..))), \select(g), \children(trip_kept)),
      \tactic("Wp.unfold", \incontext(h:P_travel_joints((..))), \select(h), \children(trip_kept)),
      \tactic("Wp.split", \goal(a && b), \children(trip_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(trip_kept)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(trip_kept)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(trip_kept)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",120);
*/
/*@ proof trip_kept: trip_kept, trip_joints; */
/* The inputs unchanged between two states: every cell of the model, the shapes and the path,
 * one by one. */
/*@ strategy inputs_kept:
      \tactic("Wp.unfold", \goal(g:P_motion_inputs_kept((..))), \select(g), \children(inputs_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_model_kept((..))), \select(g), \children(inputs_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_shape_kept((..))), \select(g), \children(inputs_kept)),
      \tactic("Wp.unfold", \goal(g:P_motion_path_kept((..))), \select(g), \children(inputs_kept)),
      \tactic("Wp.split", \goal(a && b), \children(inputs_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_value_kept((..))), \children(inputs_kept)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(inputs_kept)),
      \prover("alt-ergo", "cvc5", "z3", 10),
      \prover("alt-ergo", "cvc5", "z3", 60);
*/
/*@ proof inputs_kept: pair_kept; */
/* One hop of the inputs: the callee's postcondition and the fact before the call, by
 * motion_inputs_chain. */
/*@ strategy kept_hop:
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",90);
*/
/*@ proof kept_hop: kept_iter, kept_place, kept_direction, kept_gap, kept_travel,
    kept_overlap, kept_contact, kept_first, first_shapes, first_track, first_snap, flip_snap, pair_snap, flip_cells_in, advance_snap, flip_shapes, kept_flip, flip_hop, flip_track, kept_advance, contact_in_track, advance_in_track; */
/*@ strategy ready_carried:
      \tactic("Wp.unfold", \incontext(h:P_ready_carry((..))), \select(h), \children(ready_carried)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof ready_carried: ready_carried; */
/*@ proof step_near: step_near_direction, step_near_gap, step_c_iter, step_c_place, step_c_gap,
    step_c_travel, step_c_overlap, contact_in_6; */
/*@ proof step_cells: again_d, contact_in_3; */
/* The base rows of the lower link and the contact count from step to step of the first
 * iteration, and walk_contact's preconditions after the second pair_gap. */
/*@ strategy step_base:
      \tactic("Wp.unfold", \goal(g:P_base_rows((..))), \select(g), \children(step_base)),
      \tactic("Wp.unfold", \incontext(h:P_base_rows((..))), \select(h), \children(step_base)),
      \tactic("Wp.split", \goal(a && b), \children(step_base)),
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.unfold", \goal(g:P_base_cell((..))), \select(g), \children(step_base_cell)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy step_base_cell:
      \tactic("Wp.unfold", \incontext(h:P_base_cell((..))), \select(h), \children(step_base_cell)),
      \tactic("Wp.split", \goal(a && b), \children(step_base_cell)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof step_base: step_base_open, step_base_gap, step_base_travel, step_base_overlap,
    contact_in_2, trip_rows, trip_base, trip_in_base, gap_in_base, pair_gap_base, overlap_in_base,
    overlap_base, overlap_rows, overlap_done_rows, direction_base, direction_rows; */
/* Before walk_place: walk_out_state from the invariants at the head of the iteration, with
 * s0, c0 and rel0 the values at Pre; the call hands it back in place_out_state. At the flip,
 * walk_out_state from its fields. */
/*@ strategy step_out_call:
      \tactic("Wp.unfold", \goal(g:P_walk_out_state((..))), \select(g), \children(step_out_call)),
      \tactic("Wp.split", \goal(a && b), \children(step_out_call)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof step_out_call: step_out_iter, flip_release; */
/* The walk's position before the placement call, from the phase invariant. */
/*@ strategy step_s_open:
      \tactic("Wp.unfold", \goal(g:P_walk_s_state((..))), \select(g), \children(step_s_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_phase((..))), \select(h), \children(step_s_open)),
      \tactic("Wp.unfold", \incontext(h:P_walk_cells((..))), \select(h), \children(step_s_open)),
      \tactic("Wp.split", \goal(a && b), \children(step_s_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof step_s_open: step_s_iter; */
/* The invariants on the result fields at the end of an iteration: step_out_advance opened, with
 * s0, c0 and rel0 the values at Pre. */
/*@ strategy step_out_loop:
      \tactic("Wp.unfold", \incontext(h:P_walk_out_state((..))), \select(h), \children(step_out_loop)),
      \tactic("Wp.split", \goal(a && b), \children(step_out_loop)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof step_out_loop: walk_out_init, walk_counts, walk_out, walk_release; */
/* The shape cells after the placement call, opened to the vertex parameters and the shape parts. */
/*@ strategy place_cells_open:
      \tactic("Wp.unfold", \incontext(h:P_shape_cells((..))), \select(h), \children(place_cells_open)),
      \tactic("Wp.split", \goal(a && b), \children(place_cells_open)),
      \tactic("Wp.unfold", \goal(g:P_placed_shape_parts((..))), \select(g), \children(place_cells_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/

/* The rows of the placed pair apart from the walk's direction and the block's d: the vertex
 * parameters are formals and the two cells are locals. */
/*@ strategy place_rows_open:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(place_rows_open)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(place_rows_open)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(place_rows_open)),
      \tactic("Wp.split", \goal(a && b), \children(place_rows_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof place_rows_open: place_rows_apart; */
/*@ proof place_cells_open: place_low_vertices, place_low_parts; */
/* placed_side's precondition at its two calls in check_pair: the world cells and pose quality
 * from walk_place's ensures, the shape parts from place_low_parts. */
/*@ strategy side_call:
      \tactic("Wp.split", \goal(a && b), \children(side_call)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(side_call)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(side_call)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof side_call: side_low, side_high, walk_shape_init; */
/* placed_side and pick_rows in their own context. */
/*@ strategy side_placed_open:
      \tactic("Wp.lemma", \goal(P_motion_placed(i,ma,p,f,n,s)), \param("lemma","placed_from_parts"),
        \param("P1",i), \param("P2",ma), \param("P3",p), \param("P4",f), \param("P5",n),
        \param("P6",s), \children(side_placed_open)),
      \tactic("Wp.split", \goal(a && b), \children(side_placed_open)),
      \tactic("Wp.unfold", \goal(g:P_placed_parts((..))), \select(g), \children(side_placed_open)),
      \tactic("Wp.unfold", \incontext(h:P_world_cells((..))), \select(h), \children(side_placed_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof side_placed_open: side_placed, pick_result; */
/* walk_place's world cells, one per goal: the low cells of low_world_cells past the second
 * placement and the pose checks, the high cells of high_world_cells. */
/*@ strategy world_cells_open:
      \tactic("Wp.unfold", \goal(g:P_world_cells((..))), \select(g), \children(world_cells_open)),
      \tactic("Wp.split", \goal(a && b), \children(world_cells_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(world_cells_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(world_cells_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof world_cells_open: place_world_cells; */
/* Helper-call preconditions restated before the call: the goal's predicates opened, then the
 * provers. After the call the helper hands motion_ready back, and the slots, which it does not
 * write, close by Qed. */
/*@ strategy call_pre:
      \tactic("Wp.split", \goal(a && b), \children(call_pre)),
      \tactic("Wp.unfold", \goal(g:P_walk_base((..))), \select(g), \children(call_pre)),
      \tactic("Wp.unfold", \goal(g:P_motion_slot((..))), \select(g), \children(call_pre)),
      \tactic("Wp.unfold", \goal(g:P_motion_ready((..))), \select(g), \children(call_pre)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof call_pre: call_gap_slots, call_gap_ready; */
/* The direction d, a local of the iteration: apart from the walk, the base and errno before
 * walk_direction, then its cells from direction_result, each part by the provers. */
/*@ strategy call_d:
      \tactic("Wp.split", \goal(a && b), \children(call_d)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof call_d: iter_d_apart, iter_d_path, iter_slots_path, call_direction_path, call_direction_d, call_link_in, call_base_in,
      call_direction_base; */
/* bound_travel's requires, each restated before the call, over the pair that iter_pick
 * ties to a and b. */

/* bound_travel's requires that hold by addresses and values (the pair's validity and
 * separation, the link order, the path's validity), each restated before the call: split,
 * each read peeled off the havoc of the calls before, then the context filtered to what the
 * goal reads. */
/*@ strategy call_leaf:
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/* A step meant to close by a lemma must reach the prover unfiltered: Wp.filter keeps the
 * lemma but drops the typing hypotheses of the goal (is_uint32_chunk, is_uint32), which the
 * lemma's instance needs, so the instance no longer applies. */
/*@ strategy call_peel:
      \tactic("Wp.split", \goal(a && b), \children(call_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(call_peel)),
      \tactic("Wp.filter", \children(call_leaf));
*/
/*@ proof call_peel: call_travel_1, call_travel_6, call_travel_10, call_travel_12,
      call_travel_count; */
/* The model's count at bound_travel's call: its initialization is in joints_ready. */
/*@ strategy count_call:
      \tactic("Wp.split", \goal(a && b), \children(count_call)),
      \tactic("Wp.unfold", \incontext(h:P_joints_ready((..))), \select(h), \children(count_call)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(count_call)),
      \tactic("Wp.filter", \children(call_leaf));
*/
/*@ proof count_call: call_travel_5; */
/* joints_ready from the model's quality: opened and split, so that the count's cell and the
 * joints go to the provers apart. */
/*@ strategy joints_ready_open:
      \tactic("Wp.unfold", \goal(g:P_joints_ready((..))), \select(g), \children(joints_ready_open)),
      \tactic("Wp.unfold", \incontext(h:P_model_quality((..))), \select(h),
        \children(joints_ready_open)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g),
        \children(joints_ready_open)),
      \tactic("Wp.split", \goal(a && b), \children(joints_ready_open)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof joints_ready_open: joints_ready_from; */
/* The pair's initialization, from walk_shape_init at the iteration head: each store to
 * another field stepped over by Wp.array, each havoc peeled. */
/*@ strategy call_frame_peel:
      \tactic("Wp.split", \goal(a && b), \children(call_frame_peel)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(call_frame_peel)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e),
        \children(call_frame_peel)),
      \tactic("Wp.filter", \children(call_leaf));
*/
/*@ proof call_frame_peel: call_travel_2; */
/* walk_direction's d without contact: the negated direction that find_direction bounds,
 * through direction_copied; motion_direction opened in the goal and in the context. */
/*@ strategy direction_near_open:
      \tactic("Wp.unfold", \goal(g:P_motion_direction((..))), \select(g),
        \children(direction_near_open)),
      \tactic("Wp.unfold", \incontext(h:P_motion_direction((..))), \select(h),
        \children(direction_near_open)),
      \tactic("Wp.split", \goal(a && b), \children(direction_near_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof direction_near_open: direction_near; */
/* joints_ready carried over a call or a store: opened on both sides with the model's
 * separations, the shape facts cleared as in call_open, the origin's bound opened in the
 * goal, each read peeled off the stores and havocs, then the provers unfiltered. */
/*@ strategy joints_hop:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(joints_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(joints_hop)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(joints_hop)),
      \tactic("Wp.unfold", \goal(g:P_joints_ready((..))), \select(g), \children(joints_hop)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g),
        \children(joints_hop)),
      \tactic("Wp.unfold", \incontext(h:P_joints_ready((..))), \select(h), \children(joints_hop)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_apart((..))), \select(h), \children(joints_hop)),
      \tactic("Wp.unfold", \incontext(h:P_motion_model_walk_apart((..))), \select(h),
        \children(joints_hop)),
      \tactic("Wp.split", \goal(a && b), \children(joints_hop)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(joints_hop)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(joints_hop)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof joints_hop: joints_place, joints_direction, joints_gap; */
/* The joints facts at the calls: joints_ready by Qed from the callee before; the count and
 * the separations of the locals from the model, and travel_joints opened against
 * joints_ready opened in the context, each by the provers on what the goal reads. */
/*@ strategy joints_call:
      \tactic("Wp.split", \goal(a && b), \children(joints_call)),
      \tactic("Wp.unfold", \goal(g:P_travel_joints((..))), \select(g), \children(joints_call)),
      \tactic("Wp.unfold", \incontext(h:P_joints_ready((..))), \select(h), \children(joints_call)),
      \tactic("Wp.filter", \children(call_leaf));
*/
/*@ proof joints_call: iter_joints, call_travel_9, direction_in_8, gap_in_11, pose_apart_in,
      pair_apart_in, links_apart_in, cells_apart_in, path_apart_in, value_apart_in,
      path_cells_in; */
/*@ proof call_leaf: joints_out; */
/* walk_direction and pair_gap keep joints_ready across their writes, all apart from the
 * model: opened on both sides, each read peeled off the stores and havocs, then the provers
 * unfiltered. */
/*@ strategy gap_joints:
      \tactic("Wp.unfold", \goal(g:P_joints_ready((..))), \select(g), \children(gap_joints)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g), \children(gap_joints)),
      \tactic("Wp.unfold", \incontext(h:P_joints_ready((..))), \select(h), \children(gap_joints)),
      \tactic("Wp.split", \goal(a && b), \children(gap_joints)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(gap_joints)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(gap_joints)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof gap_joints: pair_gap_joints, direction_joints; */
/* walk_place's joints_ready: as gap_joints, with the joint cells' separation from the written
 * regions opened, so that a cell read under a write is set apart by one instance, and every
 * other fact of the context cleared: none of them bears on the joint cells, and with them in
 * the context a leaf that is one instance of the joints hypothesis does not close (the
 * determinant bounds and the fk trace facts each hold it up past 60 s). A clear removes one
 * occurrence, so this takes more steps than the usual depth: the replay runs it at 400. */
/*@ strategy place_joints_open:
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_budget_value_inputs((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_fk_cache_initialized((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_fk_cache_numeric((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_compose((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_equal((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_fk_trace_prefix((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_axes_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_origins_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_scalars_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_sampled((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_sample_ends_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_kept_at((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_placed_budget_if((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_placed_compose_if((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_pose_bounded((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_scene_chain((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_scene_local_pose((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_walk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_scene_placement((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.clear", \incontext(h:x < L_pose_determinant((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \goal(g:P_joints_ready((..))), \select(g), \children(place_joints_open)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_ready((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_pose_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_pair_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_links_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_cells_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_path_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.unfold", \incontext(h:P_joints_value_apart((..))), \select(h),
        \children(place_joints_open)),
      \tactic("Wp.split", \goal(a && b), \children(place_joints_open)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e),
        \children(place_joints_open)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e),
        \children(place_joints_open)),
      \prover("alt-ergo","cvc5",30),
      \prover("alt-ergo","cvc5",90);
*/
/*@ proof place_joints_open: place_joints; */
/* The store of the pair's radius: the goal and the hypothesis read the same memory but for
 * that one cell, so nothing is peeled; the cell is set apart by one instance. */
/*@ strategy joints_store:
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_scene_local_pose((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_value_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(joints_store)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(joints_store)),
      \tactic("Wp.unfold", \goal(g:P_joints_ready((..))), \select(g), \children(joints_store)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g),
        \children(joints_store)),
      \tactic("Wp.unfold", \incontext(h:P_joints_ready((..))), \select(h), \children(joints_store)),
      \tactic("Wp.unfold", \incontext(h:P_joints_value_apart((..))), \select(h),
        \children(joints_store)),
      \tactic("Wp.split", \goal(a && b), \children(joints_store)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof joints_store: call_travel_joints; */
/* The path cells at the iteration's head, from walk_path: both opened. */
/*@ strategy path_open:
      \tactic("Wp.unfold", \incontext(h:P_walk_path((..))), \select(h), \children(path_open)),
      \tactic("Wp.unfold", \goal(g:P_path_ready((..))), \select(g), \children(path_open)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60),
      \tactic("Wp.filter", \children(call_leaf));
*/
/*@ proof path_open: iter_path; */
/* The path cells at bound_travel's call: neither array is written in the iteration, so each
 * read is peeled off the calls' havocs and the radius store, with the unrelated facts of the
 * context cleared as for joints_store. */
/*@ strategy path_hop:
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_scene_local_pose((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_value_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_joints_ready((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_base_rows((..))), \select(h), \children(path_hop)),
      \tactic("Wp.clear", \incontext(h:P_vec_cells((..))), \select(h), \children(path_hop)),
      \tactic("Wp.unfold", \goal(g:P_path_ready((..))), \select(g), \children(path_hop)),
      \tactic("Wp.unfold", \incontext(h:P_path_ready((..))), \select(h), \children(path_hop)),
      \tactic("Wp.split", \goal(a && b), \children(path_hop)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(path_hop)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(path_hop)),
      \prover("alt-ergo",2),
      \prover("cvc5",20),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof path_hop: call_travel_path; */
/* The shapes' link and local point at bound_travel's call: the shapes are not written, so
 * each read is peeled down to the function's entry, where the preconditions state it. */
/*@ strategy shape_hop:
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_value_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.clear", \incontext(h:P_joints_ready((..))), \select(h), \children(shape_hop)),
      \tactic("Wp.unfold", \incontext(h:P_scene_local_pose((..))), \select(h),
        \children(shape_hop)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g), \children(shape_hop)),
      \tactic("Wp.unfold", \incontext(h:P_translation_bounded((..))), \select(h),
        \children(shape_hop)),
      \tactic("Wp.split", \goal(a && b), \children(shape_hop)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(shape_hop)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(shape_hop)),
      \prover("alt-ergo",2),
      \prover("cvc5",20),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof shape_hop: call_travel_3, call_travel_4, call_travel_8; */
/* The pair's shape pointers and their link order across an iteration: the calls of the body
 * write neither the pointers nor the shapes, so each read is peeled down to the loop head. */
/*@ strategy shapes_kept:
      \tactic("Wp.clear", \incontext(h:P_motion_direction((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_vertices_walk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_out_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_ready((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_placed((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_shape((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_out_state((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_placed_shape_parts((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_slot((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_fields_walk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_phase((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_pose_quality((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_world_cells((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_s_state((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_path((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_cover((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_cells((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_shape_parameters_valid((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_shape_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_sample_placement((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_projection_value_certificate((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_value_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_layout_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_shape_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_output((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_out_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_ready((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_cells((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_inputs_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_fk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_model_quality((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_fk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_fields_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_base_cells((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_walk_base((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_sample_trace((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_sample_model((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_path_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_walk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_kept((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_fk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_model_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_links_walk_apart((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_motion_anchors((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_fk_pose_numeric_equal((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.clear", \incontext(h:P_joints_ready((..))), \select(h), \children(shapes_kept)),
      \tactic("Wp.unfold", \incontext(h:P_scene_local_pose((..))), \select(h),
        \children(shapes_kept)),
      \tactic("Wp.unfold", \goal(g:P_translation_bounded((..))), \select(g), \children(shapes_kept)),
      \tactic("Wp.unfold", \incontext(h:P_translation_bounded((..))), \select(h),
        \children(shapes_kept)),
      \tactic("Wp.split", \goal(a && b), \children(shapes_kept)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(shapes_kept)),
      \tactic("Wp.array", \ingoal(e:memory[index[value]][other]), \select(e), \children(shapes_kept)),
      \prover("alt-ergo",2),
      \prover("cvc5",20),
      \prover("alt-ergo","cvc5",60),
      \prover("alt-ergo","cvc5",180);
*/
/*@ proof shapes_kept: walk_shapes; */
/* The path values over the pair's links: instances of path_ready. */
/*@ strategy path_call:
      \tactic("Wp.unfold", \incontext(h:P_path_ready((..))), \select(h), \children(path_call)),
      \prover("alt-ergo","cvc5",10),
      \tactic("Wp.filter", \children(call_leaf));
*/
/*@ proof path_call: call_travel_11; */
/* The joint cells apart from a pose or a pair of values, from the model's separation from
 * it: the offset arithmetic, in a context of its own. */
/* A whole shape's initialization from its cells. */
/*@ strategy shape_whole:
      \tactic("Wp.unfold", \incontext(h:P_shape_fields_init((..))), \select(h),
        \children(shape_whole)),
      \tactic("Wp.split", \goal(a && b), \children(shape_whole)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof shape_whole: shape_whole_out; */
/*@ strategy joints_apart_open:
      \tactic("Wp.unfold", \goal(g:P_joints_pose_apart((..))), \select(g),
        \children(joints_apart_open)),
      \tactic("Wp.unfold", \goal(g:P_joints_pair_apart((..))), \select(g),
        \children(joints_apart_open)),
      \tactic("Wp.unfold", \goal(g:P_joints_links_apart((..))), \select(g),
        \children(joints_apart_open)),
      \tactic("Wp.unfold", \goal(g:P_joints_cells_apart((..))), \select(g),
        \children(joints_apart_open)),
      \tactic("Wp.unfold", \goal(g:P_joints_path_apart((..))), \select(g),
        \children(joints_apart_open)),
      \tactic("Wp.unfold", \goal(g:P_joints_value_apart((..))), \select(g),
        \children(joints_apart_open)),
      \tactic("Wp.split", \goal(a && b), \children(joints_apart_open)),
      \prover("alt-ergo","cvc5",10),
      \prover("alt-ergo","cvc5",60);
*/
/*@ proof joints_apart_open: pose_apart_out, pair_apart_out, links_apart_out, cells_apart_out,
      path_apart_out, value_apart_out, path_cells_out; */
/*@ strategy range_plain:
      \tactic("Wp.clear", \incontext(h:P_inputs_cells_apart((..))), \select(h), \children(range_plain)),
      \tactic("Wp.clear", \incontext(h:P_shape_cells_apart((..))), \select(h), \children(range_plain)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",90);
*/
/*@ proof range_plain: overlap_range; */
/*@ strategy track_kept:
      \tactic("Wp.unfold", \pattern(P_walk_track((..))), \children(track_kept)),
      \tactic("Wp.unfold", \pattern(P_shape_rows_walk((..))), \children(track_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_inputs_kept((..))), \children(track_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_kept((..))), \children(track_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_model_kept((..))), \children(track_kept)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof track_kept: walk_track_kept; */
/*@ strategy track_start:
      \tactic("Wp.unfold", \goal(g:P_walk_track((..))), \select(g), \children(track_start)),
      \tactic("Wp.unfold", \goal(g:P_shape_rows_walk((..))), \select(g), \children(track_start)),
      \tactic("Wp.split", \goal(a && b), \children(track_start)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",120);
*/
/*@ proof track_start: pair_track; */
/*@ strategy snaps_kept:
      \tactic("Wp.unfold", \pattern(P_shape_snaps((..))), \children(snaps_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_inputs_kept((..))), \children(snaps_kept)),
      \tactic("Wp.unfold", \pattern(P_motion_shape_kept((..))), \children(snaps_kept)),
      \prover("alt-ergo","z3","cvc5",10),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof snaps_kept: shape_snaps_kept; */
