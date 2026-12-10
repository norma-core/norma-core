/*@ strategy motion_smt: \prover("alt-ergo","z3","cvc5",15); */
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
    coordinate_up, coordinate_lo, coordinate_cap; */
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
/*@ strategy motion_long: \prover("alt-ergo","z3","cvc5",60); */
/*@ proof motion_long: trace_next, local_frame, world_frame, placed_world, placed_pose, placed_offset,
    origin_bounds, reach_next, step_rounding; */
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
/*@ proof motion_divide: coordinate_upper, coordinate_lower; */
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
    placed_convex, placed_storage, placed_shape, gap_first, gap_second, gap_second_output; */
/* Locals that a loop leaves alone, carried past the havoc of what it writes. */
/*@ strategy motion_frame:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \pattern(P_motion_direction((..))), \children(motion_frame)),
      \tactic("Wp.split", \goal(g), \children(motion_frame)),
      \tactic("Wp.havoc", \ingoal(e:memcpy(m,a,u,a,n)[q]), \select(e), \children(motion_frame)),
      \tactic("Wp.filter", \children(motion_smt)),
      motion_smt;
*/
/*@ proof motion_frame: gap_frame, gap_built, gap_terms, gap_point; */
