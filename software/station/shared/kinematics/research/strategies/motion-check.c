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
/*@ proof motion_world: pair_gap_world, axis_world, turn_world, aim_world; */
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
