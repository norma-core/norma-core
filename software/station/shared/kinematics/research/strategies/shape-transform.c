/*@ strategy shape_pose_leaf:
      \prover("alt-ergo","z3",5);
*/
/* The world-frame copy leaves EqS1 of two loads that a hypothesis already
 * equates. Unfolded to its fields it is immediate; left whole, the search
 * runs past five seconds once later lemmas in other files join every goal's
 * context. */
/*@ strategy shape_pose_core:
      \prover("alt-ergo",1),
      \tactic("Wp.unfold", \ingoal(IsInit_S1((..))), \children(shape_pose_core)),
      \tactic("Wp.range",
        \ingoal(memcpy((..))[shift_float64(shiftfield_F1_p((..)),slot)]),
        \select(slot), \param("inf",0), \param("sup",2), \children(shape_pose_leaf)),
      \tactic("Wp.range",
        \ingoal(memcpy((..))[shift_float64(shiftfield_F1_r((..)),slot)]),
        \select(slot), \param("inf",0), \param("sup",8), \children(shape_pose_leaf)),
      \tactic("Wp.unfold", \ingoal(P_rotation_bounded((..))), \children(shape_pose_core)),
      \tactic("Wp.unfold", \ingoal(P_translation_bounded((..))), \children(shape_pose_core)),
      \tactic("Wp.unfold", \incontext(P_pose_quality((..))), \children(shape_pose_core)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(shape_pose_core)),
      \tactic("Wp.split", \goal(g), \children(shape_pose_core)),
      \tactic("Wp.lemma", \ingoal(init[shift_float64(p,slot)]),
        \when(valid_rd(alloc,p,12)),
        \param("lemma","pose_translation_slots_initialized"),
        \param("P1",init), \param("P2",alloc), \param("P3",p), \param("P4",slot-9),
        \children(shape_pose_leaf)),
      \tactic("Wp.unfold", \ingoal(EqS1((..))), \children(shape_pose_leaf)),
      \tactic("Wp.filter", \children(shape_pose_leaf)),
      \prover("alt-ergo","z3",5);
*/
