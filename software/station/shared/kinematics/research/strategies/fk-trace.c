/*@ strategy step_focus:
    \prover("alt-ergo","z3","cvc5",3),
    \tactic("Wp.unfold", \ingoal(P_control_out_init(a,b)), \children(step_focus)),
    \tactic("Wp.unfold", \pattern(P_control_out_init(a,b)), \children(step_focus)),
    \tactic("Wp.unfold", \pattern(P_geometric_column(a,b,c,d,e,f,g,h,i)), \children(step_focus)),
    \tactic("Wp.unfold", \pattern(P_jacobian_cache(a,b,c,d)), \children(step_focus));
*/

/*@ strategy trig_polynomial_finish:
      \prover("gappa","alt-ergo","z3","cvc5",60);
*/
/*@ strategy trig_polynomial_expand:
      \tactic("Wp.unfold", \ingoal(L_kernel_sine_poly(r)), \children(trig_polynomial_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_poly(r)), \children(trig_polynomial_finish));
*/
/*@ proof trig_polynomial_expand: sine_polynomial_error, cosine_polynomial_error; */

/*@ strategy trig_tail_expand:
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_tail(z)), \children(trig_polynomial_finish));
*/
/*@ proof trig_tail_expand: cosine_tail_error; */

/*@ strategy trig_cosine_expand:
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_poly(rr)), \children(trig_polynomial_finish));
*/
/*@ proof trig_cosine_expand: cosine_polynomial_error; */

/*@ strategy trig_horner_finish:
      \prover("gappa","alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h16(x16)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h14(x14)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h12(x12)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h10(x10)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h8(x8)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h6(x6)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h4(x4)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_h2(x2)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h16(y16)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h14(y14)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h12(y12)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h10(y10)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h8(y8)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h6(y6)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h4(y4)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_h2(y2)), \children(trig_horner_finish)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_tail(z)), \children(trig_horner_finish));
*/
/*@ proof trig_horner_finish: cosine_h16_error, cosine_h14_error, cosine_h12_error, cosine_h10_error, cosine_h8_error, cosine_h6_error, cosine_h4_error, cosine_h2_error, cosine_tail_error; */

/*@ strategy trig_exact_expand:
      \tactic("Wp.unfold", \ingoal(L_kernel_sine_fp(r,z)), \children(trig_exact_expand)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_fp(z)), \children(trig_exact_expand)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_tail_fp(z)), \children(trig_exact_expand)),
      \tactic("Wp.unfold", \pattern(L_kernel_cosine_tail_fp(v)), \children(trig_exact_expand)),
      \prover("gappa","alt-ergo","z3","cvc5",60);
*/
/*@ proof trig_exact_expand: exact_sine, exact_cosine, exact_cosine_tail; */

/*@ strategy trig_certificate_expand:
      \tactic("Wp.split", \goal(g), \children(trig_certificate_expand)),
      \tactic("Wp.unfold", \ingoal(L_kernel_sine_reference(q)), \children(trig_certificate_expand)),
      \tactic("Wp.unfold", \ingoal(L_kernel_cosine_reference(q)), \children(trig_certificate_expand)),
      \tactic("Wp.unfold", \ingoal(L_kernel_positive_sine_reference(a)), \children(trig_certificate_expand)),
      \tactic("Wp.unfold", \ingoal(L_kernel_positive_cosine_reference(a)), \children(trig_certificate_expand)),
      \prover("gappa","alt-ergo","z3","cvc5",60);
*/
/*@ proof trig_certificate_expand: kernel_sine_error, kernel_cosine_error, positive_sine_error, positive_cosine_error, signed_sine_error, signed_cosine_error, fallback_sine_reference, fallback_cosine_reference, tiny_sine_reference, tiny_cosine_reference; */

/*@ strategy trig_reduction_expand:
      \tactic("Wp.unfold", \ingoal(L_kernel_reduced_angle(a)), \children(trig_reduction_expand)),
      \prover("gappa","alt-ergo","z3","cvc5",60);
*/
/*@ proof trig_reduction_expand: reduction_model; */

/*@ strategy motion_certificate_expand:
      \tactic("Wp.unfold", \ingoal(P_motion_trig_certificate(q,s,c)), \children(motion_certificate_expand)),
      \tactic("Wp.unfold", \pattern(P_motion_trig_certificate(q,s,c)), \children(motion_certificate_expand)),
      \prover("alt-ergo","z3","cvc5","gappa",60);
*/
/*@ proof motion_certificate_expand: motion_trig_values; */

/*@ strategy motion_fast_finish:
      \prover("gappa","alt-ergo","z3","cvc5",60);
*/
/*@ strategy motion_certificate_witness:
      \tactic("Wp.instance", \goal(g),
        \when(P_motion_trig_certificate(q,sw,cw)),
        \param("P1",sw), \param("P2",cw),
        \children(motion_fast_finish));
*/
/*@ proof motion_certificate_witness: revolute_certificate; */
/*@ strategy motion_initialization_unfold:
      \tactic("Wp.unfold", \ingoal(IsInit_S1(p,m)), \children(motion_initialization_unfold)),
      \tactic("Wp.unfold", \ingoal(IsInitArray_float64(p,n,m)), \children(motion_initialization_unfold)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof motion_initialization_unfold: aggregate_initialized; */
/*@ strategy motion_numeric_finish:
      \prover("gappa","alt-ergo","z3","cvc5",90);
*/
/*@ proof motion_numeric_finish: motion_range_0, motion_range_1, motion_range_2, motion_range_3, motion_range_4, motion_range_5, motion_range_6, motion_range_7, motion_range_8; */

/*@ strategy motion_frame_expand:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \ingoal(P_pose_initialization_frame((..))), \children(motion_frame_expand)),
      \tactic("Wp.unfold", \ingoal(P_pose_numeric_frame((..))), \children(motion_frame_expand)),
      \tactic("Wp.unfold", \incontext(P_pose_initialization_frame((..))), \children(motion_frame_expand)),
      \tactic("Wp.unfold", \incontext(P_pose_numeric_frame((..))), \children(motion_frame_expand));
*/
/*@ proof motion_frame_expand: motion_frame_initialization, motion_frame_numeric; */

/*@ strategy fk_frame_expand:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \ingoal(P_pose_initialization_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \ingoal(P_pose_numeric_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \ingoal(P_vector3_initialization_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \ingoal(P_vector3_numeric_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \incontext(P_pose_initialization_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \incontext(P_pose_numeric_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \incontext(P_vector3_initialization_frame((..))), \children(fk_frame_expand)),
      \tactic("Wp.unfold", \incontext(P_vector3_numeric_frame((..))), \children(fk_frame_expand));
*/
/*@ proof fk_frame_expand: fk_frame_initialization,fk_frame_numeric; */

/*@ strategy fk_forward_structure:
      \tactic("Wp.unfold", \ingoal(P_fk_model_initialized((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(P_fk_configuration_initialized((..))), \children(fk_forward_structure)),
      \tactic("Wp.split", \goal(g), \children(fk_forward_structure)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(P_model_quality((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(P_joint_quality((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(P_pose_quality((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(P_pose_bounded((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(P_fk_cache_initialized((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(IsInit_S2((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(IsInit_S1((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \ingoal(IsInitArray_float64((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \incontext(P_pose_initialization_frame((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \incontext(P_pose_numeric_frame((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \incontext(P_vector3_initialization_frame((..))), \children(fk_forward_structure)),
      \tactic("Wp.unfold", \incontext(P_vector3_numeric_frame((..))), \children(fk_forward_structure));
*/

/*@ strategy fk_forward_initialization:
      \tactic("Wp.filter", \goal(g), \children(fk_forward_structure));
*/
/*@ proof fk_forward_initialization: fk_model_init,fk_q_init,fk_pose_init; */

/*@ strategy fk_compose_output_values:
      \tactic("Wp.TacRewrite.Left",
        \incontext(of_f64(memory[address]) == of_f64(value)),
        \ingoal(of_f64(memory[address])),
        \children(fk_compose_output_values)),
      \tactic("Wp.TacRewrite.Right",
        \incontext(of_f64(value) == of_f64(memory[address])),
        \ingoal(of_f64(memory[address])),
        \children(fk_compose_output_values)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_compose_output_values: compose_finite_r0; */

/*@ proof fk_compose_output_values: compose_finite_r0, compose_numeric_01, compose_numeric_02, compose_numeric_03, compose_numeric_04, compose_numeric_05, compose_numeric_06, compose_numeric_07, compose_numeric_08, compose_numeric_09, compose_numeric_10, compose_numeric_11, compose_numeric_12, compose_numeric_13, compose_numeric_14, compose_numeric_15, compose_numeric_16, compose_numeric_17, compose_numeric_18, compose_numeric_19, compose_numeric_20, compose_numeric_21, compose_numeric_22, compose_numeric_23, compose_numeric_24, compose_numeric_25, compose_numeric_26, compose_numeric_27, compose_numeric_28, compose_numeric_29, compose_numeric_30, compose_numeric_31, compose_numeric_32, compose_numeric_33, compose_numeric_34, compose_numeric_35, compose_numeric_36, compose_numeric_37, compose_numeric_38, compose_numeric_39, compose_numeric_40, compose_numeric_41, compose_numeric_42, compose_numeric_43, compose_numeric_44, compose_numeric_45, compose_numeric_46, compose_numeric_47; */
/*@ proof motion_numeric_finish: motion_unit_range_0, motion_unit_range_1, motion_unit_range_2, motion_unit_range_3, motion_unit_range_4, motion_unit_range_5, motion_unit_range_6, motion_unit_range_7, motion_unit_range_8; */

/*@ strategy fk_initialization_transport:
      \tactic("Wp.unfold", \pattern(P_fk_cache_initialized((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(P_fk_current_vectors_initialized((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(P_pose_initialization_frame((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(P_vector3_initialization_frame((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(P_fk_model_initialized((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(P_fk_configuration_initialized((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(IsInit_S2((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(fk_initialization_transport)),
      \tactic("Wp.unfold", \pattern(IsInitArray_float64((..))), \children(fk_initialization_transport)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_initialization_transport: pose_frame_model_initialization,pose_frame_configuration_initialization,pose_frame_pose_initialization,vector3_frame_model_initialization,vector3_frame_configuration_initialization,vector3_frame_pose_initialization; */

/*@ strategy fk_transport_finish:
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_model_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_model_initialized(after:memcpy(memcpy(before,d0,u0,s0,3),d1,u1,s1,9),m,n)),
        \param("lemma","pose_frame_model_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",m), \param("P4",n),
        \children(fk_transport_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_model_initialized(after:memcpy(before,d,u,s,12),m,n)),
        \param("lemma","pose_frame_model_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",m), \param("P4",n),
        \children(fk_transport_finish));
*/
/*@ strategy fk_q_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_configuration_initialized(after:memcpy(memcpy(before,d0,u0,s0,3),d1,u1,s1,9),q,n)),
        \param("lemma","pose_frame_configuration_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",q), \param("P4",n),
        \children(fk_transport_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_configuration_initialized(after:memcpy(before,d,u,s,12),q,n)),
        \param("lemma","pose_frame_configuration_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",q), \param("P4",n),
        \children(fk_transport_finish));
*/
/*@ proof fk_model_pose_transport: fk_model_identity; */
/*@ proof fk_q_pose_transport: fk_q_identity; */

/*@ strategy fk_link_copy:
      \tactic("Wp.unfold", \pattern(Load_Init_S1((..))), \children(fk_link_copy)),
      \tactic("Wp.unfold", \pattern(Load_S1((..))), \children(fk_link_copy)),
      \tactic("Wp.unfold", \pattern(IsInit_S1((..))), \children(fk_link_copy)),
      \tactic("Wp.unfold", \pattern(IsInitArray_float64((..))), \children(fk_link_copy)),
      \tactic("Wp.unfold", \pattern(P_pose_initialization_frame((..))), \children(fk_link_copy)),
      \tactic("Wp.unfold", \pattern(P_pose_numeric_frame((..))), \children(fk_link_copy)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy fk_model_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_model_initialized(after:memcpy(before,d,u,s,3),m,n)),
        \param("lemma","vector3_frame_model_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",m), \param("P4",n),
        \children(fk_transport_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_model_initialized(after:before[a0[_]][a1[_]][a2[_]],m,n)),
        \param("lemma","vector3_frame_model_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",m), \param("P4",n),
        \children(fk_transport_finish));
*/

/*@ strategy fk_q_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_configuration_initialized(after:memcpy(before,d,u,s,3),q,n)),
        \param("lemma","vector3_frame_configuration_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",q), \param("P4",n),
        \children(fk_transport_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_configuration_initialized(after:before[a0[_]][a1[_]][a2[_]],q,n)),
        \param("lemma","vector3_frame_configuration_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",q), \param("P4",n),
        \children(fk_transport_finish));
*/

/*@ strategy fk_pose_vector_transport:
      \tactic("Wp.lemma",
        \goal(IsInit_S1(p,after:memcpy(before,d,u,s,3))),
        \param("lemma","vector3_frame_pose_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",p),
        \children(fk_transport_finish)),
      \tactic("Wp.lemma",
        \goal(IsInit_S1(p,after:before[a0[_]][a1[_]][a2[_]])),
        \param("lemma","vector3_frame_pose_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",p),
        \children(fk_transport_finish));
*/

/*@ strategy fk_pose_pose_transport:
      \tactic("Wp.lemma",
        \goal(IsInit_S1(p,after:memcpy(memcpy(before,d0,u0,s0,3),d1,u1,s1,9))),
        \param("lemma","pose_frame_pose_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",p),
        \children(fk_transport_finish)),
      \tactic("Wp.lemma",
        \goal(IsInit_S1(p,after:memcpy(before,d,u,s,12))),
        \param("lemma","pose_frame_pose_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",p),
        \children(fk_transport_finish));
*/
/*@ proof fk_model_vector_transport: fk_model_normalize,fk_model_rotate,fk_model_origins; */
/*@ proof fk_q_vector_transport: fk_q_normalize,fk_q_rotate,fk_q_origins; */
/*@ proof fk_pose_vector_transport: fk_pose_normalize,fk_pose_rotate,fk_pose_origins; */
/*@ proof fk_model_pose_transport: fk_model_origin,fk_model_motion,fk_model_composed,fk_model_link; */
/*@ proof fk_q_pose_transport: fk_q_origin,fk_q_motion,fk_q_composed,fk_q_link; */
/*@ proof fk_pose_pose_transport: fk_pose_motion,fk_pose_link; */


/*@ proof fk_initialization_transport: fk_model_init_before,fk_q_init_before; */

/*@ strategy fk_origin_store_transport:
      \tactic("Wp.unfold", \goal(P_vector3_initialization_frame((..))),
        \children(fk_transport_finish));
*/

/*@ proof fk_origin_store_transport: fk_origin_store_frame; */

/*@ strategy fk_numeric_transport_lemma:
      \tactic("Wp.unfold", \pattern(P_pose_numeric_frame((..))), \children(fk_numeric_transport_lemma)),
      \tactic("Wp.unfold", \pattern(P_vector3_numeric_frame((..))), \children(fk_numeric_transport_lemma)),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(fk_numeric_transport_lemma)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(fk_numeric_transport_lemma)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_numeric_transport_lemma: pose_frame_rotation_bound,pose_frame_translation_bound,vector3_frame_rotation_bound,vector3_frame_translation_bound; */

/*@ proof fk_numeric_transport_lemma: pose_rotation_members_readable,pose_translation_members_readable; */

/*@ strategy fk_numeric_finish:
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_rotation_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(after:memcpy(before,d,u,s,3),p,b)),
        \param("lemma","vector3_frame_rotation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",d), \param("P5",b),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(after:before[a0[_]][a1[_]][a2[_]],p,b)),
        \param("lemma","vector3_frame_rotation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",a0), \param("P5",b),
        \children(fk_numeric_finish));
*/
/*@ proof fk_rotation_vector_transport: fk_rotation_normalize,fk_rotation_rotate,fk_rotation_origins; */
/*@ strategy fk_rotation_pose_members:
      \tactic("Wp.lemma", \goal(P_rotation_bounded(memory,p,b)),
        \incontext(P_pose_numeric_frame(alloc,unused_before,unused_after,unused_out)),
        \param("lemma","pose_rotation_members_readable"), \param("P1",alloc), \param("P2",p),
        \children(fk_numeric_finish));
*/
/*@ strategy fk_rotation_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(after:memcpy(before,d,u,s,12),p,b)),
        \incontext(P_pose_numeric_frame(alloc,unused_before,unused_after,unused_out)),
        \param("lemma","pose_frame_rotation_whole"),
        \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",p), \param("P5",d), \param("P6",b),
        \children(fk_numeric_finish));
*/
/*@ proof fk_rotation_pose_transport: fk_rotation_motion,fk_rotation_link; */
/*@ strategy fk_translation_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(after:memcpy(before,d,u,s,3),p,b)),
        \param("lemma","vector3_frame_translation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",d), \param("P5",b),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(after:before[a0[_]][a1[_]][a2[_]],p,b)),
        \param("lemma","vector3_frame_translation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",a0), \param("P5",b),
        \children(fk_numeric_finish));
*/
/*@ proof fk_translation_vector_transport: fk_translation_normalize,fk_translation_rotate,fk_translation_origins; */
/*@ strategy fk_translation_pose_members:
      \tactic("Wp.lemma", \goal(P_translation_bounded(memory,p,b)),
        \incontext(P_pose_numeric_frame(alloc,unused_before,unused_after,unused_out)),
        \param("lemma","pose_translation_members_readable"), \param("P1",alloc), \param("P2",p),
        \children(fk_numeric_finish));
*/
/*@ strategy fk_translation_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(after:memcpy(before,d,u,s,12),p,b)),
        \incontext(P_pose_numeric_frame(alloc,unused_before,unused_after,unused_out)),
        \param("lemma","pose_frame_translation_whole"),
        \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",p), \param("P5",d), \param("P6",b),
        \children(fk_numeric_finish));
*/
/*@ proof fk_translation_pose_transport: fk_translation_motion,fk_translation_link; */

/*@ strategy fk_origin_numeric_arrays:
      \tactic("Wp.array", \ingoal(memory[index[value]][other]), \children(fk_origin_numeric_arrays)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_origin_numeric_filtered:
      \tactic("Wp.filter", \goal(g), \children(fk_origin_numeric_arrays));
*/
/*@ strategy fk_origin_numeric_expand:
      \tactic("Wp.unfold", \goal(P_vector3_numeric_frame((..))), \children(fk_origin_numeric_filtered));
*/
/*@ proof fk_origin_numeric_expand: fk_origin_numeric_frame; */

/*@ strategy fk_bound_expand:
      \tactic("Wp.unfold", \ingoal(P_rotation_bounded((..))), \children(fk_bound_expand)),
      \tactic("Wp.unfold", \ingoal(P_translation_bounded((..))), \children(fk_bound_expand)),
      \tactic("Wp.split", \goal(g), \children(fk_bound_expand)),
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \incontext(P_rotation_bounded((..))), \children(fk_bound_expand)),
      \tactic("Wp.unfold", \incontext(P_translation_bounded((..))), \children(fk_bound_expand));
*/


/*@ proof fk_numeric_transport_lemma: pose_frame_rotation_whole,pose_frame_translation_whole; */

/*@ strategy fk_input_bound_expand:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \ingoal(P_rotation_bounded((..))), \children(fk_input_bound_expand)),
      \tactic("Wp.unfold", \ingoal(P_translation_bounded((..))), \children(fk_input_bound_expand)),
      \tactic("Wp.unfold", \incontext(P_model_quality((..))), \children(fk_input_bound_expand)),
      \tactic("Wp.unfold", \incontext(P_joint_quality((..))), \children(fk_input_bound_expand)),
      \tactic("Wp.unfold", \incontext(P_pose_quality((..))), \children(fk_input_bound_expand)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(fk_input_bound_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_input_bound_expand: fk_origin_rotation_input,fk_origin_translation_input; */
/*@ proof fk_rotation_vector_transport: fk_origin_rotation_normalized; */
/*@ proof fk_translation_vector_transport: fk_origin_translation_normalized; */
/*@ strategy fk_motion_bound_expand:
      \prover("alt-ergo","z3","cvc5",5),
      \tactic("Wp.unfold", \ingoal(P_translation_bounded((..))), \children(fk_motion_bound_expand));
*/
/*@ proof fk_motion_bound_expand: fk_motion_rotation_operand; */

/*@ proof fk_input_bound_expand: model_origin_rotation_bound,model_origin_translation_bound; */

/*@ proof fk_input_bound_expand: joint_origin_rotation_bound,joint_origin_translation_bound,model_joint_quality_member; */

/*@ strategy fk_coordinate_finish:
      \prover("z3","alt-ergo","cvc5",60);
*/
/*@ strategy fk_rotation_cases:
      \tactic("Wp.range", \ingoal(is_finite_f64(memory[shift_float64(shiftfield_F1_r(p),index)])),
        \select(index), \param("inf",0), \param("sup",8), \children(fk_coordinate_finish));
*/
/*@ strategy fk_translation_cases:
      \tactic("Wp.range", \ingoal(is_finite_f64(memory[shift_float64(shiftfield_F1_p(p),index)])),
        \select(index), \param("inf",0), \param("sup",2), \children(fk_coordinate_finish));
*/
/*@ strategy fk_rotation_explicit:
      \tactic("Wp.unfold", \goal(P_rotation_bounded((..))), \children(fk_rotation_cases));
*/
/*@ strategy fk_translation_explicit:
      \tactic("Wp.unfold", \goal(P_translation_bounded((..))), \children(fk_translation_cases));
*/

/*@ proof motion_fast_finish: fk_motion_translation_operand; */

/*@ proof fk_numeric_transport_lemma: rotation_bounded_member,translation_bounded_member; */

/*@ strategy motion_identity_member:
      \tactic("Wp.lemma", \ingoal(is_finite_f64(memory[shift_float64(shiftfield_F1_r(pose),index)])),
        \incontext(P_pose_numeric_frame(alloc,before,after,frame_out)),
        \param("lemma","fk_identity_rotation_member"), \param("P1",after), \param("P2",pose), \param("P3",index),
        \children(fk_coordinate_finish));
*/
/*@ strategy motion_identity_cases:
      \tactic("Wp.range", \ingoal(is_finite_f64(memory[shift_float64(shiftfield_F1_r(pose),index)])),
        \select(index), \param("inf",0), \param("sup",8), \children(motion_identity_member));
*/
/*@ strategy motion_rotation_finish:
      \tactic("Wp.unfold", \goal(P_rotation_bounded((..))), \children(motion_identity_cases)),
      \prover("gappa","alt-ergo","z3","cvc5",60);
*/
/*@ proof motion_rotation_finish: motion_rotation_summary; */
/*@ proof fk_translation_explicit: motion_translation_summary; */

/*@ strategy fk_compose_rotation_cases:
      \tactic("Wp.range", \ingoal(is_finite_f64(memory[shift_float64(shiftfield_F1_r(p),index)])),
        \select(index), \param("inf",0), \param("sup",8), \children(fk_coordinate_finish));
*/
/*@ strategy fk_compose_translation_cases:
      \tactic("Wp.range", \ingoal(is_finite_f64(memory[shift_float64(shiftfield_F1_p(p),index)])),
        \select(index), \param("inf",0), \param("sup",2), \children(fk_coordinate_finish));
*/

/*@ strategy fk_compose_expand_inputs:
      \tactic("Wp.unfold", \incontext(P_rotation_bounded((..))), \children(fk_compose_expand_inputs)),
      \tactic("Wp.unfold", \incontext(P_translation_bounded((..))), \children(fk_compose_expand_inputs)),
      \tactic("Wp.unfold", \goal(P_rotation_bounded((..))), \children(fk_compose_rotation_cases)),
      \tactic("Wp.unfold", \goal(P_translation_bounded((..))), \children(fk_compose_translation_cases));
*/


/*@ proof fk_numeric_finish: compose_origin_rotation_envelope,compose_motion_rotation_envelope,compose_origin_translation_envelope,compose_motion_translation_envelope; */

/*@ proof fk_numeric_finish: compose_origin_rotation_apply,compose_origin_translation_apply,compose_motion_rotation_apply,compose_motion_translation_apply; */
/*@ strategy compose_origin_rotation_apply_tactic:
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(after:memcpy(before,d,u,source,12),p,bound)),
        \ingoal(scale:L_fk_scale(i)),
        \param("lemma","compose_origin_rotation_apply"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",scale),
        \children(fk_numeric_finish));
*/
/*@ proof compose_origin_rotation_apply_tactic: fk_rotation_origin; */
/*@ strategy compose_origin_translation_apply_tactic:
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(after:memcpy(before,d,u,source,12),p,bound)),
        \ingoal(scale:L_fk_scale(i)),
        \param("lemma","compose_origin_translation_apply"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",scale),
        \children(fk_numeric_finish));
*/
/*@ proof compose_origin_translation_apply_tactic: fk_translation_origin; */
/*@ strategy compose_motion_rotation_apply_tactic:
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(after:memcpy(before,d,u,source,12),p,bound)),
        \ingoal(scale:L_fk_scale(i)),
        \param("lemma","compose_motion_rotation_apply"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",scale),
        \children(fk_numeric_finish));
*/
/*@ proof compose_motion_rotation_apply_tactic: fk_rotation_composed; */
/*@ strategy compose_motion_translation_apply_tactic:
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(after:memcpy(before,d,u,source,12),p,bound)),
        \ingoal(scale:L_fk_scale(i)),
        \param("lemma","compose_motion_translation_apply"),
        \param("P1",after), \param("P2",before), \param("P3",p), \param("P4",scale),
        \children(fk_numeric_finish));
*/
/*@ proof compose_motion_translation_apply_tactic: fk_translation_composed; */

/*@ proof fk_compose_output_values: compose_cut_finite_r0,compose_cut_numeric_02,compose_cut_numeric_04,compose_cut_numeric_06,compose_cut_numeric_08,compose_cut_numeric_10,compose_cut_numeric_12,compose_cut_numeric_14,compose_cut_numeric_16,compose_cut_numeric_18,compose_cut_numeric_20,compose_cut_numeric_22,compose_cut_numeric_24,compose_cut_numeric_25,compose_cut_numeric_26,compose_cut_numeric_27,compose_cut_numeric_28,compose_cut_numeric_29,compose_cut_numeric_30,compose_cut_numeric_31,compose_cut_numeric_32,compose_cut_numeric_33,compose_cut_numeric_34,compose_cut_numeric_35,compose_cut_numeric_36,compose_cut_numeric_37,compose_cut_numeric_38,compose_cut_numeric_39,compose_cut_numeric_40,compose_cut_numeric_41,compose_cut_numeric_42,compose_cut_numeric_43,compose_cut_numeric_44,compose_cut_numeric_45,compose_cut_numeric_46,compose_cut_numeric_47; */

/*@ strategy fk_compose_envelope_cut:
      \tactic("Wp.unfold", \goal(P_compose_envelope((..))), \children(fk_numeric_finish));
*/
/*@ proof fk_compose_envelope_cut: compose_envelope_cut; */
/*@ strategy fk_compose_envelope_lemma:
      \tactic("Wp.unfold", \incontext(P_compose_envelope((..))), \children(fk_compose_expand_inputs));
*/
/*@ proof fk_compose_envelope_lemma: compose_origin_rotation_bound,compose_origin_translation_bound,compose_motion_rotation_bound,compose_motion_translation_bound; */

/*@ strategy compose_origin_rotation_bound_use:
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(goalheap,goalout,bound)),
        \when(P_compose_envelope(after,before,a,b,out)),
        \param("lemma","compose_origin_rotation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",a), \param("P4",b),
        \param("P5",out), \param("P6",10*bound/31), \children(fk_numeric_finish));
*/
/*@ proof compose_origin_rotation_bound_use: compose_origin_rotation; */

/*@ strategy compose_origin_translation_bound_use:
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(goalheap,goalout,bound)),
        \when(P_compose_envelope(after,before,a,b,out)),
        \param("lemma","compose_origin_translation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",a), \param("P4",b),
        \param("P5",out), \param("P6",bound/3600000), \children(fk_numeric_finish));
*/
/*@ proof compose_origin_translation_bound_use: compose_origin_translation; */

/*@ strategy compose_motion_rotation_bound_use:
      \tactic("Wp.lemma",
        \goal(P_rotation_bounded(goalheap,goalout,bound)),
        \when(P_compose_envelope(after,before,a,b,out)),
        \param("lemma","compose_motion_rotation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",a), \param("P4",b),
        \param("P5",out), \param("P6",bound/29), \children(fk_numeric_finish));
*/
/*@ proof compose_motion_rotation_bound_use: compose_motion_rotation; */

/*@ strategy compose_motion_translation_bound_use:
      \tactic("Wp.lemma",
        \goal(P_translation_bounded(goalheap,goalout,bound)),
        \when(P_compose_envelope(after,before,a,b,out)),
        \param("lemma","compose_motion_translation_bound"),
        \param("P1",after), \param("P2",before), \param("P3",a), \param("P4",b),
        \param("P5",out), \param("P6",bound/14500000), \children(fk_numeric_finish));
*/
/*@ proof compose_motion_translation_bound_use: compose_motion_translation; */

/*@ proof fk_input_bound_expand: model_tip_rotation_bound,model_tip_translation_bound,fk_tip_rotation_operand,fk_tip_translation_operand; */
/*@ proof fk_numeric_transport_lemma: rotation_bound_weaken,translation_bound_weaken; */
/*@ proof compose_origin_rotation_bound_use: fk_rotation_end; */
/*@ proof compose_origin_translation_bound_use: fk_translation_end; */
/*@ strategy fk_end_rotation_weaken:
      \tactic("Wp.lemma", \goal(P_rotation_bounded(memory,p,bound)),
        \incontext(P_rotation_bounded(context_memory,shiftfield_F6_end(w),smaller)), \param("lemma","rotation_bound_weaken"),
        \param("P1",memory), \param("P2",p), \param("P3",smaller),
        \param("P4",bound), \children(fk_numeric_finish));
*/
/*@ strategy fk_end_translation_weaken:
      \tactic("Wp.lemma", \goal(P_translation_bounded(memory,p,bound)),
        \incontext(P_translation_bounded(context_memory,shiftfield_F6_end(w),smaller)), \param("lemma","translation_bound_weaken"),
        \param("P1",memory), \param("P2",p), \param("P3",smaller),
        \param("P4",bound), \children(fk_numeric_finish));
*/
/*@ proof fk_end_rotation_weaken: fk_end_rotation_domain; */
/*@ proof fk_end_translation_weaken: fk_end_translation_domain; */

/*@ strategy fk_end_rotation_output_expand:
      \tactic("Wp.unfold", \incontext(P_rotation_bounded(memory,shiftfield_F6_end(w),bound)), \children(fk_end_rotation_output_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_end_translation_output_expand:
      \tactic("Wp.unfold", \incontext(P_translation_bounded(memory,shiftfield_F6_end(w),bound)), \children(fk_end_translation_output_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/


/*@ proof fk_numeric_finish: fk_final_index,fk_final_rotation_input,fk_final_translation_input; */


/*@ strategy fk_end_rotation_output_member:
      \tactic("Wp.lemma",
        \ingoal(of_f64(memory[shift_float64(shiftfield_F1_r(p),index)]) <= bound),
        \param("lemma","rotation_bounded_member"), \param("P1",memory), \param("P2",p),
        \param("P3",bound), \param("P4",index), \children(fk_numeric_finish));
*/
/*@ proof fk_end_rotation_output_member: fk_end_rotation_output; */

/*@ strategy fk_end_translation_output_member:
      \tactic("Wp.lemma",
        \ingoal(of_f64(memory[shift_float64(shiftfield_F1_p(p),index)]) <= bound),
        \param("lemma","translation_bounded_member"), \param("P1",memory), \param("P2",p),
        \param("P3",bound), \param("P4",index), \children(fk_numeric_finish));
*/
/*@ proof fk_end_translation_output_member: fk_end_translation_output; */

/*@ proof fk_initialization_transport: fk_pose_rotation_initialized,fk_pose_translation_initialized,fk_model_origin_initialized,fk_model_axis_initialized,fk_model_tip_initialized,fk_configuration_element_initialized; */
/*@ proof fk_numeric_finish: fk_workspace_slot_valid,fk_model_slot_readable; */
/*@ proof fk_input_bound_expand: fk_model_joint_kind; */

/*@ strategy fk_callee_premise:
      \prover("z3","alt-ergo","cvc5",60);
*/
/*@ strategy fk_callee_requires:
      \tactic("Wp.lemma",
        \goal(valid_rw(h, shift_float64(shift_A3_float64(shiftfield_F6_axes(w), j), 0), 3)),
        \param("lemma","fk_workspace_slot_valid"),
        \param("P1",w), \param("P2",j),
        \children(fk_callee_premise)),
      \tactic("Wp.lemma",
        \goal(valid_rw(h, shift_S1(shiftfield_F6_links(w), j), 12)),
        \param("lemma","fk_workspace_slot_valid"),
        \param("P1",w), \param("P2",j),
        \children(fk_callee_premise)),
      \tactic("Wp.lemma",
        \goal((memory[shiftfield_F2_kind(shift_S2(shiftfield_F3_joints(m), j))] == 0) || (memory[shiftfield_F2_kind(shift_S2(shiftfield_F3_joints(m), j))] == 1)),
        \param("lemma","fk_model_joint_kind"),
        \param("P1",m), \param("P2",j),
        \children(fk_input_bound_expand)),
      \tactic("Wp.lemma",
        \goal(IsInitArray_float64(shiftfield_F1_r(p), 0, 8)),
        \param("lemma","fk_pose_rotation_initialized"),
        \param("P1",p),
        \children(fk_input_bound_expand)),
      \tactic("Wp.lemma",
        \goal(IsInitArray_float64(shiftfield_F1_p(p), 0, 2)),
        \param("lemma","fk_pose_translation_initialized"),
        \param("P1",p),
        \children(fk_input_bound_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy fk_kind_direct:
      \tactic("Wp.unfold", \incontext(P_model_quality((..))), \children(fk_kind_direct)),
      \tactic("Wp.unfold", \incontext(P_joint_quality((..))), \children(fk_kind_direct)),
      \prover("z3","alt-ergo","cvc5",60);
*/
/*@ proof fk_kind_direct: motion_requires; */

/*@ strategy fk_callee_assertions:
      \tactic("Wp.unfold", \incontext(P_model_quality((..))), \children(fk_callee_assertions)),
      \tactic("Wp.unfold", \incontext(P_joint_quality((..))), \children(fk_callee_assertions)),
      \tactic("Wp.unfold", \incontext(P_fk_model_initialized((..))), \children(fk_callee_assertions)),
      \tactic("Wp.unfold", \incontext(P_fk_configuration_initialized((..))), \children(fk_callee_assertions)),
      \tactic("Wp.unfold", \incontext(P_rotation_bounded((..))), \children(fk_callee_assertions)),
      \tactic("Wp.unfold", \incontext(P_translation_bounded((..))), \children(fk_callee_assertions)),
      \tactic("Wp.unfold", \incontext(P_pose_bounded((..))), \children(fk_callee_assertions)),
      \prover("z3","alt-ergo","cvc5",60);
*/

/*@ proof fk_numeric_transport_lemma: fk_rotation_pair_contract,fk_translation_pair_contract,fk_vector3_contract; */

/*@ strategy numeric_without_trace:
      \tactic("Wp.clear", \when(h:P_fk_trace_prefix((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_equal((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_compose((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_identity((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_axis((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_motion((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_step((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_witness((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_initial_step((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_transport((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_model_equal((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_cache_equal((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_axis_equal((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.clear", \when(h:P_fk_trace_model_ints((..))), \select(h), \children(numeric_without_trace)),
      \tactic("Wp.filter", \children(trace_logical_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy fk_t_rot_bounded_1e30_weaken:
      \tactic("Wp.lemma", \goal(P_rotation_bounded(memory,p,larger)),
        \incontext(P_rotation_bounded(context_memory,context_pose,coefficient*L_fk_scale(i))),
        \param("lemma","rotation_bound_weaken"), \param("P1",memory), \param("P2",p),
        \param("P3",31*L_fk_scale(i)/10), \param("P4",larger),
        \children(fk_numeric_finish));
*/
/*@ proof fk_t_rot_bounded_1e30_weaken: fk_t_rot_bounded_1e30; */

/*@ strategy fk_t_rot_bounded_1e30_2_weaken:
      \tactic("Wp.lemma", \goal(P_rotation_bounded(memory,p,larger)),
        \incontext(P_rotation_bounded(context_memory,context_pose,coefficient*L_fk_scale(i))),
        \param("lemma","rotation_bound_weaken"), \param("P1",memory), \param("P2",p),
        \param("P3",31*L_fk_scale(i)/10), \param("P4",larger),
        \children(fk_numeric_finish));
*/
/*@ proof fk_t_rot_bounded_1e30_2_weaken: fk_t_rot_bounded_1e30_2; */

/*@ strategy fk_t_rot_bounded_1e30_3_weaken:
      \tactic("Wp.lemma", \goal(P_rotation_bounded(memory,p,larger)),
        \incontext(P_rotation_bounded(context_memory,context_pose,coefficient*L_fk_scale(i))),
        \param("lemma","rotation_bound_weaken"), \param("P1",memory), \param("P2",p),
        \param("P3",29*L_fk_scale(i)), \param("P4",larger),
        \children(numeric_without_trace));
*/
/*@ proof fk_t_rot_bounded_1e30_3_weaken: fk_t_rot_bounded_1e30_3; */

/*@ strategy fk_t_trans_bounded_1e30_2_weaken:
      \tactic("Wp.lemma", \goal(P_translation_bounded(memory,p,larger)),
        \incontext(P_rotation_bounded(context_memory,context_pose,coefficient*L_fk_scale(i))),
        \param("lemma","translation_bound_weaken"), \param("P1",memory), \param("P2",p),
        \param("P3",3600000*L_fk_scale(i)), \param("P4",larger),
        \children(fk_numeric_finish));
*/
/*@ proof fk_t_trans_bounded_1e30_2_weaken: fk_t_trans_bounded_1e30_2; */

/*@ strategy fk_t_trans_bounded_1e30_3_weaken:
      \tactic("Wp.lemma", \goal(P_translation_bounded(memory,p,larger)),
        \incontext(P_rotation_bounded(context_memory,context_pose,coefficient*L_fk_scale(i))),
        \param("lemma","translation_bound_weaken"), \param("P1",memory), \param("P2",p),
        \param("P3",14500000*L_fk_scale(i)), \param("P4",larger),
        \children(numeric_without_trace));
*/
/*@ proof fk_t_trans_bounded_1e30_3_weaken: fk_t_trans_bounded_1e30_3; */

/*@ proof fk_initialization_transport: fk_origin_r_initialized_member,fk_pose_r_initialized_member,fk_origin_p_initialized_member,fk_pose_p_initialized_member; */

/*@ proof fk_numeric_finish: fk_workspace_link_separation; */

/*@ strategy fk_axes_valid_explicit:
      \tactic("Wp.lemma",
        \goal(valid_rw(h,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),0),3)),
        \param("lemma","fk_workspace_slot_valid"),
        \param("P1",h), \param("P2",w), \param("P3",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_axes_valid_explicit: fk_axes_slot_valid; */
/*@ strategy fk_link_valid_explicit:
      \tactic("Wp.lemma",
        \ingoal(valid_rw(h,slot:shift_S1(shiftfield_F6_links(w),j),12)),
        \ingoal(separated(other_slot,12,p,12)),
        \param("lemma","fk_workspace_link_separation"),
        \param("P1",h), \param("P2",w), \param("P3",p), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_link_valid_explicit: fk_link_slot_valid; */
/*@ strategy fk_kind_explicit:
      \tactic("Wp.lemma",
        \ingoal(ints[shiftfield_F2_kind(shift_S2(shiftfield_F3_joints(m),j))]),
        \incontext(P_model_quality(floats,other_ints,other_model)),
        \param("lemma","fk_model_joint_kind"),
        \param("P1",floats), \param("P2",ints), \param("P3",m), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_kind_explicit: fk_kind_valid; */
/*@ strategy fk_axis_unit_explicit:
      \tactic("Wp.lemma",
        \ingoal(of_f64(floats[shift_float64(shiftfield_F2_axis(shift_S2(shiftfield_F3_joints(m),j)),0)])),
        \incontext(P_model_quality(other_floats,ints,other_model)),
        \param("lemma","fk_joint_axis_near_unit"),
        \param("P1",floats), \param("P2",ints), \param("P3",m), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_axis_unit_explicit: fk_axis_near_unit; */

/*@ strategy fk_origin_init_explicit:
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_r(shiftfield_F2_origin(shift_S2(shiftfield_F3_joints(m),j))),k)] == \true),
        \incontext(P_fk_model_initialized(other_memory,other_model,n)),
        \param("lemma","fk_origin_r_initialized_member"),
        \param("P1",memory), \param("P2",m), \param("P3",n), \param("P4",j), \param("P5",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_p(shiftfield_F2_origin(shift_S2(shiftfield_F3_joints(m),j))),k)] == \true),
        \incontext(P_fk_model_initialized(other_memory,other_model,n)),
        \param("lemma","fk_origin_p_initialized_member"),
        \param("P1",memory), \param("P2",m), \param("P3",n), \param("P4",j), \param("P5",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.split", \goal(g), \children(fk_origin_init_explicit));
*/
/*@ proof fk_origin_init_explicit: fk_origin_init; */

/*@ strategy fk_pose_init_explicit:
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_r(p),k)] == \true),
        \param("lemma","fk_pose_r_initialized_member"),
        \param("P1",memory), \param("P2",p), \param("P3",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_p(p),k)] == \true),
        \param("lemma","fk_pose_p_initialized_member"),
        \param("P1",memory), \param("P2",p), \param("P3",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.split", \goal(g), \children(fk_pose_init_explicit));
*/
/*@ proof fk_pose_init_explicit: fk_t_init_2; */

/*@ strategy fk_joint_unit_expand:
      \tactic("Wp.unfold", \incontext(P_joint_quality((..))), \children(fk_joint_unit_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_joint_unit_member_use:
      \tactic("Wp.lemma",
        \ingoal(of_f64(floats[shift_float64(shiftfield_F2_axis(shift_S2(shiftfield_F3_joints(m),j)),0)])),
        \incontext(P_model_quality(other_floats,ints,other_model)),
        \param("lemma","model_joint_quality_member"),
        \param("P1",floats), \param("P2",ints), \param("P3",m), \param("P4",j),
        \children(fk_joint_unit_expand));
*/

/*@ proof fk_joint_unit_member_use: fk_joint_axis_near_unit; */

/*@ proof fk_pose_init_explicit: fk_t_init_1; */
/*@ proof fk_numeric_transport_lemma: fk_motion_rotation_call_bound,fk_motion_translation_call_bound; */

/*@ strategy fk_motion_rotation_call_use:
      \tactic("Wp.lemma", \goal(P_rotation_bounded(memory,p,bound)),
        \param("lemma","fk_motion_rotation_call_bound"),
        \param("P1",memory), \param("P2",p), \children(fk_numeric_finish));
*/
/*@ proof fk_motion_rotation_call_use: fk_motion_rotation_call_domain; */

/*@ strategy fk_motion_translation_call_use:
      \tactic("Wp.lemma", \goal(P_translation_bounded(memory,p,bound)),
        \param("lemma","fk_motion_translation_call_bound"),
        \param("P1",memory), \param("P2",p), \children(fk_numeric_finish));
*/
/*@ proof fk_motion_translation_call_use: fk_motion_translation_call_domain; */

/*@ strategy fk_pose_whole_arrays:
      \tactic("Wp.lemma",
        \ingoal(shiftfield_F1_r(p)), \ingoal(memory:before[a0[_]][a1[_]][a2[_]]),
        \param("lemma","fk_pose_rotation_initialized"), \param("P1",memory), \param("P2",p),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \ingoal(shiftfield_F1_r(p)), \ingoal(memory:memcpy(before,d,u,src,_)),
        \param("lemma","fk_pose_rotation_initialized"), \param("P1",memory), \param("P2",p),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \ingoal(shiftfield_F1_p(p)), \ingoal(memory:before[a0[_]][a1[_]][a2[_]]),
        \param("lemma","fk_pose_translation_initialized"), \param("P1",memory), \param("P2",p),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \ingoal(shiftfield_F1_p(p)), \ingoal(memory:memcpy(before,d,u,src,_)),
        \param("lemma","fk_pose_translation_initialized"), \param("P1",memory), \param("P2",p),
        \children(fk_numeric_finish)),
      \tactic("Wp.split", \goal(g), \children(fk_pose_whole_arrays));
*/
/*@ proof fk_pose_whole_arrays: fk_t_init_1,fk_t_init_2; */
/*@ proof motion_initialization_unfold: nc_rotate; */

/*@ proof fk_initialization_transport: fk_rotation_array_initialized_member; */
/*@ strategy fk_rotation_array_init_use:
      \tactic("Wp.lemma",
        \goal(memory[shift_float64(shiftfield_F1_r(p),k)]),
        \param("lemma","fk_rotation_array_initialized_member"),
        \param("P1",memory), \param("P2",p), \param("P3",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_rotation_array_init_use: nc_rotate; */

/*@ strategy fk_vector_bound_expand:
      \tactic("Wp.unfold", \pattern(P_fk_vector_bounded((..))), \children(fk_vector_bound_expand)),
      \tactic("Wp.unfold", \pattern(P_pose_numeric_frame((..))), \children(fk_vector_bound_expand)),
      \tactic("Wp.unfold", \pattern(P_vector3_numeric_frame((..))), \children(fk_vector_bound_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_vector_bound_expand: fk_vector_bounded_member,pose_frame_vector_bound,vector3_frame_vector_bound,fk_axis_unit_members,fk_axis_input_members; */
/*@ proof fk_vector_bound_expand: fk_q_bound_before,fk_axis_domain_normalize,fk_q_vector_bound; */

/*@ strategy fk_configuration_goal_expand:
      \tactic("Wp.unfold", \goal(P_fk_configuration_initialized((..))), \children(fk_numeric_finish));
*/
/*@ proof fk_configuration_goal_expand: fk_axis_initialized_normalize; */

/*@ proof fk_q_pose_transport: fk_axis_initialized_origin; */
/*@ proof fk_q_vector_transport: fk_axis_initialized_rotate,fk_axis_initialized_origins; */

/*@ strategy fk_vector_bound_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_vector_bounded(after:memcpy(before,out,u,src,12),v,n,bound)),
        \incontext(P_pose_numeric_frame(alloc,unused_before,unused_after,unused_out)),
        \param("lemma","pose_frame_vector_bound"),
        \param("P1",after), \param("P2",alloc), \param("P3",before),
        \param("P4",v), \param("P5",out), \param("P6",n), \param("P7",bound),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_vector_bounded(after:memcpy(memcpy(before,shift_float64(shiftfield_F1_p(out),0),u0,s0,3),shift_float64(shiftfield_F1_r(other_out),0),u1,s1,9),v,n,bound)),
        \incontext(P_pose_numeric_frame(alloc,unused_before,unused_after,unused_out)),
        \param("lemma","pose_frame_vector_bound"),
        \param("P1",after), \param("P2",alloc), \param("P3",before),
        \param("P4",v), \param("P5",out), \param("P6",n), \param("P7",bound),
        \children(fk_numeric_finish));
*/
/*@ proof fk_vector_bound_pose_transport: fk_q_bound_identity,fk_q_bound_origin,fk_q_bound_motion,fk_q_bound_composed,fk_q_bound_link,fk_axis_domain_origin; */
/*@ strategy fk_vector_bound_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_vector_bounded(after:memcpy(before,out,u,src,3),v,n,bound)),
        \param("lemma","vector3_frame_vector_bound"),
        \param("P1",after), \param("P2",before), \param("P3",v),
        \param("P4",out), \param("P5",n), \param("P6",bound),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_vector_bounded(after:before[a0[_]][a1[_]][a2[_]],v,n,bound)),
        \param("lemma","vector3_frame_vector_bound"),
        \param("P1",after), \param("P2",before), \param("P3",v),
        \param("P4",a0), \param("P5",n), \param("P6",bound),
        \children(fk_numeric_finish));
*/
/*@ proof fk_vector_bound_vector_transport: fk_q_bound_normalize,fk_q_bound_rotate,fk_q_bound_origins,fk_axis_domain_rotate,fk_axis_domain_origins; */
/*@ strategy fk_axis_init_current:
      \tactic("Wp.lemma", \goal(memory[shift_float64(v,k)]),
        \param("lemma","fk_configuration_three_array_member"),
        \param("P1",memory), \param("P2",v), \param("P3",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_axis_init_current: fk_axis_init; */
/*@ strategy fk_axis_input_current:
      \tactic("Wp.lemma",
        \when(P_fk_vector_bounded(after:memcpy(before,out,u,src,12),v,3,bound)),
        \param("lemma","fk_axis_input_members"), \param("P1",after), \param("P2",v),
        \children(fk_numeric_finish));
*/
/*@ proof fk_axis_input_current: fk_axis_bounded_1e30; */
/*@ strategy fk_axis_unit_current:
      \tactic("Wp.lemma",
        \when(P_fk_vector_bounded(after:before[a0[_]][a1[_]][a2[_]],v:shift_float64(global(local_axis),0),3,bound)),
        \param("lemma","fk_axis_unit_members"), \param("P1",after), \param("P2",v),
        \children(fk_numeric_finish));
*/
/*@ proof fk_axis_unit_current: fk_axis_bounded_101; */
/*@ strategy fk_q_value_current:
      \tactic("Wp.lemma",
        \ingoal(of_f64(memory[shift_float64(v,k)]) <= bound),
        \incontext(P_fk_configuration_initialized(other_memory,other_pointer,n)),
        \param("lemma","fk_vector_bounded_member"), \param("P1",memory), \param("P2",v),
        \param("P3",n), \param("P4",bound), \param("P5",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_q_value_current: fk_q_bounded; */

/*@ proof fk_numeric_finish: fk_vector_members_readable,fk_configuration_axes_separated,fk_configuration_origins_separated,fk_configuration_links_separated; */
/*@ proof fk_configuration_goal_expand: fk_configuration_three_initialized; */
/*@ strategy fk_q_readability_instance:
      \tactic("Wp.lemma", \goal(valid_rd(h,shift_float64(q,k),1)),
        \incontext(P_fk_configuration_initialized(other_memory,other_pointer,n)),
        \param("lemma","fk_vector_member_readable"),
        \param("P1",h), \param("P2",q), \param("P3",n), \param("P4",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_q_readability_instance: fk_q_readable; */

/*@ strategy fk_q_axes_separation_instance:
      \tactic("Wp.lemma",
        \goal(separated(shift_float64(q,0),n,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),0),3)),
        \param("lemma","fk_configuration_axes_separated"),
        \param("P1",q), \param("P2",w), \param("P3",n), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_q_axes_separation_instance: fk_q_axes_separation; */

/*@ strategy fk_q_origins_separation_instance:
      \tactic("Wp.lemma",
        \goal(separated(shift_float64(q,0),n,shift_float64(shift_A3_float64(shiftfield_F6_origins(w),j),0),3)),
        \param("lemma","fk_configuration_origins_separated"),
        \param("P1",q), \param("P2",w), \param("P3",n), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_q_origins_separation_instance: fk_q_origins_separation; */

/*@ strategy fk_q_links_separation_instance:
      \tactic("Wp.lemma",
        \goal(separated(shift_float64(q,0),n,shift_S1(shiftfield_F6_links(w),j),12)),
        \param("lemma","fk_configuration_links_separated"),
        \param("P1",q), \param("P2",w), \param("P3",n), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_q_links_separation_instance: fk_q_link_separation; */

/*@ proof fk_numeric_finish: fk_configuration_axes_member; */

/*@ strategy fk_axes_overlap_second:
      \tactic("Wp.lemma", \goal(separated(shift_float64(q,0),n,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),0),3)),
        \param("lemma","fk_configuration_axes_member"),
        \param("P1",q), \param("P2",w), \param("P3",j),
        \param("P4",offset(q)-offset(shift_A3_float64(shiftfield_F6_axes(w),j))), \param("P5",0),
        \children(fk_numeric_finish));
*/

/*@ strategy fk_axes_overlap_first:
      \tactic("Wp.lemma", \goal(separated(shift_float64(q,0),n,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),0),3)),
        \param("lemma","fk_configuration_axes_member"),
        \param("P1",q), \param("P2",w), \param("P3",j),
        \param("P4",0), \param("P5",offset(shift_A3_float64(shiftfield_F6_axes(w),j))-offset(q)),
        \children(fk_axes_overlap_second));
*/
/*@ proof fk_axes_overlap_first: fk_configuration_axes_separated; */

/*@ proof fk_numeric_finish: fk_configuration_origins_member; */

/*@ strategy fk_origins_overlap_second:
      \tactic("Wp.lemma", \goal(separated(shift_float64(q,0),n,shift_float64(shift_A3_float64(shiftfield_F6_origins(w),j),0),3)),
        \param("lemma","fk_configuration_origins_member"),
        \param("P1",q), \param("P2",w), \param("P3",j),
        \param("P4",offset(q)-offset(shift_A3_float64(shiftfield_F6_origins(w),j))), \param("P5",0),
        \children(fk_numeric_finish));
*/

/*@ strategy fk_origins_overlap_first:
      \tactic("Wp.lemma", \goal(separated(shift_float64(q,0),n,shift_float64(shift_A3_float64(shiftfield_F6_origins(w),j),0),3)),
        \param("lemma","fk_configuration_origins_member"),
        \param("P1",q), \param("P2",w), \param("P3",j),
        \param("P4",0), \param("P5",offset(shift_A3_float64(shiftfield_F6_origins(w),j))-offset(q)),
        \children(fk_origins_overlap_second));
*/
/*@ proof fk_origins_overlap_first: fk_configuration_origins_separated; */

/*@ proof fk_initialization_transport: fk_configuration_three_array_initialized; */

/*@ proof fk_numeric_finish: fk_vector_member_readable; */
/*@ proof fk_initialization_transport: fk_configuration_three_array_member; */

/*@ strategy fk_model_axis_finite_use:
      \tactic("Wp.lemma",
        \ingoal(floats[shift_float64(shiftfield_F2_axis(shift_S2(shiftfield_F3_joints(m),j)),0)]),
        \incontext(P_model_quality(other_floats,ints,other_model)),
        \param("lemma","model_joint_quality_member"),
        \param("P1",floats), \param("P2",ints), \param("P3",m), \param("P4",j),
        \children(fk_joint_unit_expand));
*/
/*@ proof fk_model_axis_finite_use: fk_model_axis_finite; */

/*@ proof fk_numeric_finish: fk_workspace_origin_member_valid,fk_model_kind_readable; */
/*@ proof fk_initialization_transport: fk_model_kind_initialized,fk_pose_p_initialized_member,fk_configuration_element_initialized; */
/*@ strategy fk_forward_direct_access:
      \tactic("Wp.array", \goal(memory[index[value]][other]),
        \children(fk_forward_direct_access)),
      \tactic("Wp.lemma",
        \goal(valid_rw(h,shift_float64(shift_A3_float64(shiftfield_F6_origins(w),j),k),1)),
        \param("lemma","fk_workspace_origin_member_valid"),
        \param("P1",h), \param("P2",w), \param("P3",j), \param("P4",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(valid_rd(h,shiftfield_F2_kind(shift_S2(shiftfield_F3_joints(m),j)),1)),
        \param("lemma","fk_model_kind_readable"),
        \param("P1",h), \param("P2",m), \param("P3",j),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(memory[shiftfield_F2_kind(shift_S2(shiftfield_F3_joints(m),j))]),
        \incontext(P_fk_model_initialized(other_memory,other_model,n)),
        \param("lemma","fk_model_kind_initialized"),
        \param("P1",memory), \param("P2",m), \param("P3",n), \param("P4",j),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(memory[shift_float64(shiftfield_F1_p(p),k)]),
        \param("lemma","fk_pose_p_initialized_member"),
        \param("P1",memory), \param("P2",p), \param("P3",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(memory[shift_float64(q,k)]),
        \incontext(P_fk_configuration_initialized(other_memory,other_pointer,n)),
        \param("lemma","fk_configuration_element_initialized"),
        \param("P1",memory), \param("P2",q), \param("P3",n), \param("P4",k),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(valid_rd(h,shift_float64(q,k),1)),
        \incontext(P_fk_configuration_initialized(other_memory,other_pointer,n)),
        \param("lemma","fk_vector_member_readable"),
        \param("P1",h), \param("P2",q), \param("P3",n), \param("P4",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_forward_direct_access: rte; */

/*@ proof fk_initialization_transport: pose_frame_current_vectors_initialization,vector3_frame_current_vectors_initialization; */
/*@ strategy fk_cache_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_cache_initialized(after:memcpy(before,d,u,s,12),w,n)),
        \param("lemma","pose_frame_cache_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",n),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_pose_transport: fk_cache_origin,fk_cache_motion,fk_cache_composed,fk_cache_link,fk_cache_end; */
/*@ strategy fk_cache_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_cache_initialized(after:memcpy(before,d,u,s,3),w,n)),
        \param("lemma","vector3_frame_cache_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",n),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_cache_initialized(after:before[a0[_]][a1[_]][a2[_]],w,n)),
        \param("lemma","vector3_frame_cache_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",n),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_vector_transport: fk_cache_normalize,fk_cache_rotate,fk_cache_origins; */
/*@ strategy fk_current_vectors_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_current_vectors_initialized(after:memcpy(before,d,u,s,12),w,n)),
        \param("lemma","pose_frame_current_vectors_initialization"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",n),
        \children(fk_numeric_finish));
*/
/*@ proof fk_current_vectors_pose_transport: fk_current_vectors_motion,fk_current_vectors_composed,fk_current_vectors_link; */
/*@ strategy fk_cache_extend:
      \tactic("Wp.lemma", \goal(P_fk_cache_initialized(memory,w,n)),
        \param("lemma","fk_cache_initialization_extend"),
        \param("P1",memory), \param("P2",w), \param("P3",n-1),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_extend: fk_cache_extended; */
/*@ strategy fk_cache_empty:
      \tactic("Wp.unfold", \goal(P_fk_cache_initialized((..))), \children(fk_numeric_finish));
*/
/*@ proof fk_cache_empty: fk_cache_identity; */
/*@ strategy fk_current_vectors_local:
      \tactic("Wp.unfold", \ingoal(P_fk_current_vectors_initialized((..))), \children(fk_current_vectors_local)),
      \tactic("Wp.unfold", \ingoal(IsInitArray_float64((..))), \children(fk_current_vectors_local)),
      \tactic("Wp.array", \ingoal(memory[index[value]][other]), \children(fk_current_vectors_local)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ proof fk_numeric_finish: fk_cache_init; */

/*@ strategy fk_cache_extend_lemma:
      \tactic("Wp.unfold", \pattern(P_fk_cache_initialized((..))), \children(fk_cache_extend_lemma)),
      \tactic("Wp.unfold", \pattern(P_fk_current_vectors_initialized((..))), \children(fk_cache_extend_lemma)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_cache_extend_lemma: fk_cache_initialization_extend; */
/*@ proof fk_numeric_finish: fk_vector3_initialized_member; */
/*@ proof fk_current_vectors_local: fk_current_vectors_from_members; */
/*@ strategy fk_cache_member_init:
      \tactic("Wp.array", \goal(memory[index[value]][other]), \children(fk_cache_member_init)),
      \tactic("Wp.lemma", \goal(memory[shift_float64(v,k)]),
        \param("lemma","fk_vector3_initialized_member"),
        \param("P1",memory), \param("P2",v), \param("P3",k),
        \children(fk_numeric_finish));
*/
/*@ strategy fk_current_vectors_build:
      \tactic("Wp.lemma", \goal(P_fk_current_vectors_initialized(memory,w,j)),
        \param("lemma","fk_current_vectors_from_members"),
        \param("P1",memory), \param("P2",w), \param("P3",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_current_vectors_build: fk_current_vectors_origins; */

/*@ proof fk_cache_member_init: fk_current_axes_initialized_0,fk_current_axes_initialized_1,fk_current_axes_initialized_2,fk_current_origins_initialized_0,fk_current_origins_initialized_1,fk_current_origins_initialized_2; */

/*@ proof fk_cache_extend_lemma: fk_cache_initialized_member; */
/*@ strategy fk_cache_frame_lemma:
      \tactic("Wp.unfold", \goal(P_fk_cache_initialized((..))), \children(fk_cache_frame_lemma)),
      \tactic("Wp.lemma",
        \ingoal(IsInit_S1(shift_S1(shiftfield_F6_links(w),j),after)),
        \incontext(P_fk_cache_initialized(before,other_workspace,n)),
        \param("lemma","fk_cache_initialized_member"),
        \param("P1",before), \param("P2",w), \param("P3",n), \param("P4",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_frame_lemma: pose_frame_cache_initialization,vector3_frame_cache_initialization; */

/*@ proof fk_cache_member_init: fk_new_axis_initialized_0,fk_new_axis_initialized_1,fk_new_axis_initialized_2; */

/*@ strategy fk_rotated_axis_expand:
      \tactic("Wp.unfold", \incontext(P_fk_vector_bounded(memory,v,3,bound)), \children(fk_rotated_axis_expand)),
      \tactic("Wp.unfold", \incontext(P_rotation_bounded(memory,p,coefficient*L_fk_scale(i))), \children(fk_rotated_axis_expand)),
      \prover("z3","alt-ergo","cvc5",60);
*/
/*@ strategy fk_rotated_axis_cases:
      \tactic("Wp.range", \ingoal(is_finite_f64(memory[shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),k)])),
        \select(k), \param("inf",0), \param("sup",2), \children(motion_fast_finish));
*/
/*@ proof fk_rotated_axis_cases: fk_rotated_axis_domain; */



/*@ strategy fk_rotated_scalar_axis:
      \tactic("Wp.lemma", \ingoal(of_f64(memory[shift_float64(v,k)])),
        \incontext(P_fk_vector_bounded(bound_memory,bound_pointer,3,bound)),
        \param("lemma","fk_vector_bounded_member"),
        \param("P1",bound_memory), \param("P2",bound_pointer), \param("P3",3), \param("P4",bound), \param("P5",k),
        \children(fk_numeric_finish));
*/
/*@ strategy fk_rotated_scalar_pose:
      \tactic("Wp.lemma", \ingoal(of_f64(memory[shift_float64(shiftfield_F1_r(p),k)])),
        \incontext(P_rotation_bounded(bound_memory,bound_pose,bound:coefficient*L_fk_scale(i))),
        \param("lemma","rotation_bounded_member"),
        \param("P1",bound_memory), \param("P2",bound_pose), \param("P3",bound), \param("P4",k),
        \children(fk_numeric_finish));
*/

/*@ proof fk_rotated_scalar_axis: fk_rotated_axis_input_0,fk_rotated_axis_input_1,fk_rotated_axis_input_2; */
/*@ proof fk_rotated_scalar_pose: fk_rotated_pose_input_0,fk_rotated_pose_input_1,fk_rotated_pose_input_2,fk_rotated_pose_input_3,fk_rotated_pose_input_4,fk_rotated_pose_input_5,fk_rotated_pose_input_6,fk_rotated_pose_input_7,fk_rotated_pose_input_8; */

/*@ proof fk_numeric_finish: fk_rotation_row_range,fk_rotation_scale_domain; */
/*@ strategy fk_rotated_row_range:
      \tactic("Wp.lemma",
        \ingoal(value:of_f64(memory[shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),k)])),
        \incontext(P_rotation_bounded(input_memory,input_pose,bound:coefficient*L_fk_scale(i))),
        \param("lemma","fk_rotation_row_range"),
        \param("P1",of_f64(input_memory[shift_float64(shiftfield_F1_r(input_pose),3*k)])),
        \param("P2",of_f64(input_memory[shift_float64(shiftfield_F1_r(input_pose),3*k+1)])),
        \param("P3",of_f64(input_memory[shift_float64(shiftfield_F1_r(input_pose),3*k+2)])),
        \param("P4",value), \param("P5",bound), \children(fk_numeric_finish));
*/
/*@ proof fk_rotated_row_range: fk_rotated_axis_output_0,fk_rotated_axis_output_1,fk_rotated_axis_output_2; */

/*@ strategy fk_rotated_scale_domain:
      \tactic("Wp.lemma", \ingoal(scale:L_fk_scale(i)),
        \param("lemma","fk_rotation_scale_domain"), \param("P1",scale),
        \children(fk_numeric_finish));
*/
/*@ proof fk_rotated_scale_domain: fk_rotated_axis_scale; */

/*@ strategy fk_cache_numeric_lemma:
      \tactic("Wp.unfold", \pattern(P_fk_cache_readable((..))), \children(fk_cache_numeric_lemma)),
      \tactic("Wp.unfold", \pattern(P_fk_cache_numeric((..))), \children(fk_cache_numeric_lemma)),
      \tactic("Wp.unfold", \pattern(P_pose_numeric_frame((..))), \children(fk_cache_numeric_lemma)),
      \tactic("Wp.unfold", \pattern(P_vector3_numeric_frame((..))), \children(fk_cache_numeric_lemma)),
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(fk_cache_numeric_lemma)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(fk_cache_numeric_lemma)),
      \tactic("Wp.unfold", \pattern(P_fk_vector_bounded((..))), \children(fk_cache_numeric_lemma)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_cache_numeric_lemma: fk_cache_numeric_local_pose,fk_cache_numeric_local_vector,fk_cache_numeric_axes_write,fk_cache_numeric_origins_write,fk_cache_numeric_link_write,fk_cache_numeric_end_write,fk_cache_numeric_extend,fk_cache_numeric_rotation_member,fk_cache_numeric_vectors_member; */

/*@ proof fk_cache_numeric_lemma: fk_cache_readable_workspace; */

/*@ strategy fk_numeric_cache_expand:
      \tactic("Wp.unfold", \goal(P_fk_cache_numeric((..))), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_expand: fk_numeric_cache_identity,fk_numeric_cache_begin,fk_numeric_cache_final; */
/*@ strategy fk_numeric_cache_readable_use:
      \tactic("Wp.lemma", \goal(P_fk_cache_readable(alloc,w,n)),
        \param("lemma","fk_cache_readable_workspace"),
        \param("P1",alloc), \param("P2",w), \param("P3",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_readable_use: fk_numeric_cache_readable,fk_numeric_cache_final_readable; */

/*@ strategy fk_numeric_cache_local_vector:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(after:memcpy(before,d,u,s,3),w,n)),
        \param("lemma","fk_cache_numeric_local_vector"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",d), \param("P5",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_local_vector: fk_numeric_cache_normalize; */

/*@ strategy fk_numeric_cache_axes:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(after:memcpy(before,d,u,s,3),w,n)),
        \param("lemma","fk_cache_numeric_axes_write"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_axes: fk_numeric_cache_rotate; */

/*@ strategy fk_numeric_cache_origins:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(after:before[a0[_]][a1[_]][a2[_]],w,n)),
        \param("lemma","fk_cache_numeric_origins_write"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_origins: fk_numeric_cache_origins; */

/*@ strategy fk_numeric_cache_local_pose:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(after:memcpy(before,d,u,s,12),w,n)),
        \incontext(P_fk_cache_readable(alloc,context_w,context_n)),
        \param("lemma","fk_cache_numeric_local_pose"),
        \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",w), \param("P5",d), \param("P6",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_local_pose: fk_numeric_cache_origin,fk_numeric_cache_motion,fk_numeric_cache_composed; */

/*@ strategy fk_numeric_cache_link:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(after:memcpy(before,d,u,s,12),w,n)),
        \incontext(P_fk_cache_readable(alloc,context_w,context_n)),
        \param("lemma","fk_cache_numeric_link_write"),
        \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",w), \param("P5",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_link: fk_numeric_cache_link; */

/*@ strategy fk_numeric_cache_end:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(after:memcpy(before,d,u,s,12),w,n)),
        \incontext(P_fk_cache_readable(alloc,context_w,context_n)),
        \param("lemma","fk_cache_numeric_end_write"),
        \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",w), \param("P5",n), \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_end: fk_numeric_cache_end; */

/*@ strategy fk_cache_rotation_output_use:
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_r(shift_S1(shiftfield_F6_links(w),j)),k)]),
        \incontext(P_fk_cache_numeric(after:memcpy(before,shiftfield_F6_end(context_w),u,s,12),known_w,n)),
        \param("lemma","fk_cache_numeric_rotation_member"),
        \param("P1",after), \param("P2",w), \param("P3",n), \param("P4",j), \param("P5",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_rotation_output_use: fk_cache_rotation_output; */
/*@ strategy fk_cache_vectors_output_use:
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_p(shift_S1(shiftfield_F6_links(w),j)),k)]),
        \incontext(P_fk_cache_numeric(after:memcpy(before,shiftfield_F6_end(context_w),u,s,12),known_w,n)),
        \param("lemma","fk_cache_numeric_vectors_member"),
        \param("P1",after), \param("P2",w), \param("P3",n), \param("P4",j), \param("P5",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_vectors_output_use: fk_cache_vectors_output; */

/*@ proof fk_numeric_cache_readable_use: fk_numeric_current_readable; */
/*@ strategy fk_numeric_vector_goal:
      \tactic("Wp.unfold", \goal(P_fk_vector_bounded((..))), \children(fk_numeric_finish));
*/

/*@ proof fk_vector_bound_vector_transport: fk_numeric_axes_origins; */
/*@ strategy fk_current_numeric_pose:
      \tactic("Wp.lemma",
        \goal(P_fk_vector_bounded(after:memcpy(before,out,u,src,12),v,n,bound)),
        \incontext(P_fk_cache_readable(alloc,context_w,context_n)),
        \param("lemma","pose_frame_vector_bound"),
        \param("P1",after), \param("P2",alloc), \param("P3",before),
        \param("P4",v), \param("P5",out), \param("P6",n), \param("P7",bound),
        \children(numeric_without_trace));
*/
/*@ proof fk_current_numeric_pose: fk_numeric_axes_motion,fk_numeric_axes_composed,fk_numeric_axes_link,fk_numeric_origins_motion,fk_numeric_origins_composed,fk_numeric_origins_link; */
/*@ strategy fk_numeric_origin_input_use:
      \tactic("Wp.lemma", \goal(P_translation_bounded(memory,p,larger)),
        \incontext(P_translation_bounded(known_memory,known_pose,coefficient*L_fk_scale(i))),
        \param("lemma","translation_bound_weaken"), \param("P1",memory), \param("P2",p),
        \param("P3",coefficient*L_fk_scale(i)), \param("P4",larger),
        \children(fk_numeric_finish));
*/
/*@ proof fk_t_trans_bounded_1e30_2_weaken: fk_numeric_origin_input; */
/*@ strategy fk_new_origin_bounds:
      \tactic("Wp.unfold", \ingoal(P_fk_vector_bounded((..))), \children(fk_new_origin_bounds)),
      \tactic("Wp.unfold", \incontext(P_translation_bounded((..))), \children(fk_new_origin_bounds)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy fk_new_link_bounds:
      \tactic("Wp.unfold", \ingoal(P_rotation_bounded((..))), \children(fk_new_link_bounds)),
      \tactic("Wp.unfold", \ingoal(P_translation_bounded((..))), \children(fk_new_link_bounds)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_new_link_bounds: fk_numeric_link_rotation,fk_numeric_link_translation; */
/*@ strategy fk_numeric_cache_extend_use:
      \tactic("Wp.lemma", \goal(P_fk_cache_numeric(memory,w,count)),
        \param("lemma","fk_cache_numeric_extend"),
        \param("P1",memory), \param("P2",w), \param("P3",count-1),
        \children(fk_numeric_finish));
*/
/*@ proof fk_numeric_cache_extend_use: fk_numeric_cache_extended; */


/*@ strategy fk_cache_loop_rotation_use:
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_r(shift_S1(shiftfield_F6_links(w),j)),k)]),
        \incontext(P_fk_cache_numeric(after:memcpy(before,d,u,s,12),known_w,1+index)),
        \param("lemma","fk_cache_numeric_rotation_member"),
        \param("P1",after), \param("P2",w), \param("P3",1+index), \param("P4",j), \param("P5",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_loop_rotation_use: fk_links_rotation; */
/*@ strategy fk_cache_loop_vectors_use:
      \tactic("Wp.lemma",
        \ingoal(memory[shift_float64(shiftfield_F1_p(shift_S1(shiftfield_F6_links(w),j)),k)]),
        \incontext(P_fk_cache_numeric(after:memcpy(before,d,u,s,12),known_w,1+index)),
        \param("lemma","fk_cache_numeric_vectors_member"),
        \param("P1",after), \param("P2",w), \param("P3",1+index), \param("P4",j), \param("P5",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_cache_loop_vectors_use: fk_cached_vectors; */

/*@ proof fk_vector_bound_expand: fk_vector_three_from_members; */
/*@ strategy fk_three_numeric_members:
      \tactic("Wp.lemma", \goal(P_fk_vector_bounded(memory,v,3,bound)),
        \param("lemma","fk_vector_three_from_members"),
        \param("P1",memory), \param("P2",v), \param("P3",bound), \children(fk_numeric_finish));
*/
/*@ proof fk_three_numeric_members: fk_numeric_axes_rotate,fk_numeric_origins_origins; */
/*@ strategy fk_origin_input_scalar:
      \tactic("Wp.lemma",
        \ingoal(of_f64(memory[shift_float64(shiftfield_F1_p(p),k)]) <= bound),
        \incontext(P_translation_bounded(known:memcpy(before,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),0),u,s,3),known_pose,known_bound)),
        \param("lemma","translation_bounded_member"),
        \param("P1",known), \param("P2",known_pose), \param("P3",bound), \param("P4",k),
        \children(fk_numeric_finish));
*/
/*@ proof fk_origin_input_scalar: fk_numeric_origin_input_0,fk_numeric_origin_input_1,fk_numeric_origin_input_2; */

/*@ strategy fk_numeric_origin_copied_scalar:
      \tactic("Wp.array", \ingoal(memory[index[value]][other]), \children(fk_numeric_origin_copied_scalar)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_numeric_origin_copied_scalar: fk_numeric_origin_output_0,fk_numeric_origin_output_1,fk_numeric_origin_output_2; */

/*@ strategy fk_link_output_bounds:
      \tactic("Wp.unfold", \pattern(P_rotation_bounded((..))), \children(fk_link_output_bounds)),
      \tactic("Wp.unfold", \pattern(P_translation_bounded((..))), \children(fk_link_output_bounds)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_link_output_bounds: link_rotation_bounded,link_translation_bounded; */

/*@ strategy fk_write_frame_lemma:
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_write_frame_lemma: fk_row_region_self,fk_row_region_cell,fk_completed_row_member; */
/*@ strategy fk_write_frames:
      \tactic("Wp.lemma",
        \ingoal(included(shift_float64(shift_A3_float64(shiftfield_F6_axes(w),row),col),1,dst,length)),
        \incontext(index <= ints[shiftfield_F3_count(m)]),
        \param("lemma","fk_row_region_cell"),
        \param("P1",ints[shiftfield_F3_count(m)]), \param("P2",row), \param("P3",col),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma", \goal(g),
        \incontext(completed <= ints[shiftfield_F3_count(m)]),
        \param("lemma","fk_completed_row_member"),
        \param("P1",ints[shiftfield_F3_count(m)]), \param("P2",completed),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma", \goal(g),
        \incontext(P_fk_model_initialized(init,m,count)),
        \param("lemma","fk_row_region_self"), \param("P1",count),
        \children(fk_numeric_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy fk_q_domain_constructor:
      \tactic("Wp.unfold", \pattern(P_fk_model_initialized((..))), \children(fk_q_domain_constructor)),
      \tactic("Wp.unfold", \pattern(P_fk_vector_bounded((..))), \children(fk_q_domain_constructor)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_q_domain_constructor: fk_initialized_configuration_domain,fk_initialized_configuration_domain_member; */
/*@ strategy fk_q_domain_use:
      \tactic("Wp.lemma", \goal(g),
        \ingoal(is_finite_f64(goal_floats[shift_float64(goal_q,index)])),
        \incontext(P_fk_model_initialized(init:memcpy(ib,shift_S1(shiftfield_F6_links(w),j),iu,is,12),model,count)),
        \incontext(P_fk_vector_bounded(floats:memcpy(fb,shift_S1(shiftfield_F6_links(w2),j2),fu,fs,12),q,qcount,bound)),
        \param("lemma","fk_initialized_configuration_domain_member"),
        \param("P1",init), \param("P2",floats), \param("P3",model), \param("P4",q), \param("P5",count), \param("P6",index),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \ingoal(init[shift_float64(shiftfield_F2_axis(shift_S2(shiftfield_F3_joints(m),row)),col)]),
        \ingoal(is_finite_f64(floats[shift_float64(q,index)])),
        \incontext(P_fk_model_initialized(known_init,known_model,n)),
        \param("lemma","fk_initialized_configuration_domain"),
        \param("P1",init), \param("P2",floats), \param("P3",m), \param("P4",q), \param("P5",n),
        \children(fk_numeric_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_q_domain_use: fk_q_domain; */


/*@ strategy fk_quality_equal_leaf:
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_equal((..))), \children(fk_quality_equal_leaf)),
      \tactic("Wp.unfold", \pattern(P_fk_pose_numeric_readable((..))), \children(fk_quality_equal_leaf)),
      \tactic("Wp.unfold", \pattern(P_pose_bounded((..))), \children(fk_quality_equal_leaf)),
      \tactic("Wp.unfold", \pattern(P_pose_numeric_frame((..))), \children(fk_quality_equal_leaf)),
      \tactic("Wp.unfold", \pattern(P_vector3_numeric_frame((..))), \children(fk_quality_equal_leaf)),
      \tactic("Wp.unfold", \pattern(L_pose_row_inner((..))), \children(fk_quality_equal_leaf)),
      \tactic("Wp.unfold", \pattern(L_pose_determinant((..))), \children(fk_quality_equal_leaf)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_quality_equal_finish: \prover("alt-ergo","z3","cvc5",60); */
/*@ strategy fk_quality_equal_pose:
      \tactic("Wp.unfold", \pattern(P_pose_quality((..))), \children(fk_quality_equal_pose)),
      \tactic("Wp.split", \goal(g), \children(fk_quality_equal_pose)),
      \tactic("Wp.lemma",
        \ingoal(L_pose_row_inner(goal_floats,p,i,j)),
        \incontext(P_fk_pose_numeric_equal(first,second,object)),
        \param("lemma","fk_pose_equal_rows"),
        \param("P1",first), \param("P2",second), \param("P3",p),
        \param("P4",i), \param("P5",j), \children(fk_quality_equal_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_quality_equal_pose: fk_pose_equal_quality; */

/*@ strategy fk_joint_equal_leaf:
      \tactic("Wp.unfold", \pattern(P_fk_joint_numeric_equal((..))), \children(fk_joint_equal_leaf)),
      \tactic("Wp.unfold", \pattern(P_fk_joint_numeric_readable((..))), \children(fk_joint_equal_leaf)),
      \tactic("Wp.unfold", \pattern(P_joint_quality((..))), \children(fk_joint_equal_leaf)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_joint_equal_leaf: fk_joint_equal_quality,fk_joint_readable_from_object,fk_pose_frame_joint_equal,fk_vector_frame_joint_equal; */

/*@ strategy fk_quality_wrapper: \prover("alt-ergo","z3","cvc5",60); */
/*@ strategy fk_model_equal_leaf:
      \tactic("Wp.unfold", \ingoal(P_model_quality((..))), \children(fk_model_equal_leaf)),
      \tactic("Wp.split", \goal(g), \children(fk_model_equal_leaf)),
      \tactic("Wp.lemma", \goal(P_pose_quality(after,p)),
        \incontext(P_pose_numeric_frame(alloc,before,frame_after,out)),
        \param("lemma","fk_pose_frame_pose_quality"),
        \param("P1",after), \param("P2",alloc), \param("P3",before),
        \param("P4",p), \param("P5",out), \children(fk_quality_wrapper)),
      \tactic("Wp.lemma", \goal(P_pose_quality(after,p)),
        \incontext(P_vector3_numeric_frame(before,frame_after,out)),
        \param("lemma","fk_vector_frame_pose_quality"),
        \param("P1",after), \param("P2",before), \param("P3",p),
        \param("P4",out), \children(fk_quality_wrapper)),
      \tactic("Wp.lemma", \goal(P_joint_quality(after,ints,j)),
        \incontext(P_pose_numeric_frame(alloc,before,frame_after,out)),
        \incontext(P_model_quality(old_floats,old_ints,old_m)),
        \param("lemma","fk_pose_frame_joint_quality"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc),
        \param("P4",before), \param("P5",old_ints), \param("P6",j), \param("P7",out),
        \children(fk_quality_wrapper)),
      \tactic("Wp.lemma", \goal(P_joint_quality(after,ints,j)),
        \incontext(P_vector3_numeric_frame(before,frame_after,out)),
        \incontext(P_model_quality(old_floats,old_ints,old_m)),
        \param("lemma","fk_vector_frame_joint_quality"),
        \param("P1",after), \param("P2",ints), \param("P3",before),
        \param("P4",old_ints), \param("P5",j), \param("P6",out),
        \children(fk_quality_wrapper)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_model_equal_leaf: fk_model_readable_member,fk_model_readable_tip,fk_pose_frame_model_quality,fk_vector_frame_model_quality; */


/*@ proof fk_quality_wrapper: fk_pose_frame_pose_quality,fk_vector_frame_pose_quality; */

/*@ strategy fk_pose_joint_quality_use:
      \tactic("Wp.lemma", \goal(P_joint_quality(after,ints,j)),
        \incontext(P_pose_numeric_frame(alloc,before,frame_after,out)),
        \incontext(P_joint_quality(old_floats,old_ints,old_j)),
        \param("lemma","fk_pose_frame_joint_equal"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc),
        \param("P4",before), \param("P5",old_ints), \param("P6",j), \param("P7",out),
        \children(fk_quality_wrapper));
*/
/*@ proof fk_pose_joint_quality_use: fk_pose_frame_joint_quality; */
/*@ strategy fk_vector_joint_quality_use:
      \tactic("Wp.lemma", \goal(P_joint_quality(after,ints,j)),
        \incontext(P_vector3_numeric_frame(before,frame_after,out)),
        \incontext(P_joint_quality(old_floats,old_ints,old_j)),
        \param("lemma","fk_vector_frame_joint_equal"),
        \param("P1",after), \param("P2",ints), \param("P3",before),
        \param("P4",old_ints), \param("P5",j), \param("P6",out),
        \children(fk_quality_wrapper));
*/
/*@ proof fk_vector_joint_quality_use: fk_vector_frame_joint_quality; */

/*@ strategy fk_quality_pose_transport:
      \tactic("Wp.lemma",
        \goal(P_model_quality(after:memcpy(before,out,u,source,12),ints,m)),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_out)),
        \param("lemma","fk_pose_frame_model_quality"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc),
        \param("P4",before), \param("P5",ints), \param("P6",m), \param("P7",out),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_model_quality(after:memcpy(memcpy(before,shift_float64(shiftfield_F1_p(out),0),u0,s0,3),shift_float64(shiftfield_F1_r(other_out),0),u1,s1,9),ints,m)),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_out)),
        \param("lemma","fk_pose_frame_model_quality"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc),
        \param("P4",before), \param("P5",ints), \param("P6",m), \param("P7",out),
        \children(fk_numeric_finish));
*/
/*@ proof fk_quality_pose_transport: fk_quality_identity,fk_quality_origin,fk_quality_motion,fk_quality_composed,fk_quality_link; */
/*@ strategy fk_quality_vector_transport:
      \tactic("Wp.lemma",
        \goal(P_model_quality(after:memcpy(before,out,u,source,3),ints,m)),
        \incontext(valid_rd(alloc,read_model,301)),
        \param("lemma","fk_vector_frame_model_quality"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc),
        \param("P4",before), \param("P5",ints), \param("P6",m), \param("P7",out),
        \children(fk_numeric_finish)),
      \tactic("Wp.lemma",
        \goal(P_model_quality(after:before[a0[_]][a1[_]][a2[_]],ints,m)),
        \incontext(valid_rd(alloc,read_model,301)),
        \param("lemma","fk_vector_frame_model_quality"),
        \param("P1",after), \param("P2",ints), \param("P3",alloc),
        \param("P4",before), \param("P5",ints), \param("P6",m), \param("P7",a0),
        \children(fk_numeric_finish));
*/
/*@ proof fk_quality_vector_transport: fk_quality_normalize,fk_quality_rotate,fk_quality_origins; */

/*@ proof fk_numeric_finish: fk_model_quality; */

/*@ strategy fk_quality_separate_axes:
      \tactic("Wp.lemma", \goal(separated(m,301,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),0),3)),
        \param("lemma","fk_model_axes_separated"), \param("P1",m), \param("P2",w), \param("P3",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_quality_separate_axes: fk_quality_separate_axes; */
/*@ strategy fk_quality_separate_origins:
      \tactic("Wp.lemma", \goal(separated(m,301,shift_float64(shift_A3_float64(shiftfield_F6_origins(w),j),0),3)),
        \param("lemma","fk_model_origins_separated"), \param("P1",m), \param("P2",w), \param("P3",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_quality_separate_origins: fk_quality_separate_origins; */
/*@ strategy fk_quality_separate_link:
      \tactic("Wp.lemma", \goal(separated(m,301,shift_S1(shiftfield_F6_links(w),j),12)),
        \param("lemma","fk_model_link_separated"), \param("P1",m), \param("P2",w), \param("P3",j),
        \children(fk_numeric_finish));
*/
/*@ proof fk_quality_separate_link: fk_quality_separate_link; */

/*@ strategy trace_value_expand:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_compose((..))), \children(trace_value_expand)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_identity((..))), \children(trace_value_expand)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_axis((..))), \children(trace_value_expand)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_equal((..))), \children(trace_value_expand)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_motion((..))), \children(trace_value_expand)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_value_expand: trace_axis_value,trace_link_copy_value; */

/*@ strategy trace_join_finish: \prover("alt-ergo","z3","cvc5",60); */
/*@ strategy trace_join_leaf:
      \tactic("Wp.unfold", \incontext(P_fk_trace_witness((..))), \children(trace_join_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_join_witness:
      \tactic("Wp.instance", \goal(g),
        \when(P_fk_trace_witness(before,origin,middle,delta,after,kind,a,b,c,q,x,y,z)),
        \param("P1",middle), \param("P2",delta),
        \param("P3",x), \param("P4",y), \param("P5",z),
        \children(trace_join_leaf));
*/
/*@ strategy trace_join:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_step((..))), \children(trace_join_witness)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_join: trace_step_joined; */

/*@ strategy trace_first_witness:
      \tactic("Wp.instance", \goal(g), \when(P_fk_trace_witness(before,origin,middle,delta,after,kind,a,b,c,q,x,y,z)),
        \param("P1",before), \children(trace_join_finish));
*/
/*@ strategy trace_first:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_initial_step((..))), \children(trace_first_witness)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_first: trace_initial_joined; */
/*@ strategy trace_loop_values:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_witness((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_compose((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \incontext(P_fk_trace_compose((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_equal((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \incontext(P_fk_trace_equal((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_identity((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \incontext(P_fk_trace_identity((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \ingoal(P_fk_trace_prefix((..))), \children(trace_loop_values)),
      \tactic("Wp.unfold", \incontext(P_fk_trace_prefix((..))), \children(trace_loop_values)),
      \tactic("Wp.split", \goal(g), \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_loop_values: trace_links_prefix,
      trace_identity_cursor,trace_link_cursor,
      trace_join_inputs; */

/*@ strategy trace_identity_use:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_identity(Load_S1(p,memory))),
        \param("lemma","trace_identity_projection"),
        \param("P1",memory), \param("P2",p), \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_identity_use: trace_identity_value; */

/*@ strategy trace_composition_use:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_compose(Load_S1(a,before),Load_S1(b,other),Load_S1(c,after))),
        \param("lemma","trace_composition_projection"),
        \param("P1",before), \param("P2",after), \param("P3",a), \param("P4",b), \param("P5",c),
        \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_composition_use: trace_composition_value; */
/*@ strategy trace_motion_use:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_motion(kind,x,y,z,q,Load_S1(p,memory))),
        \param("lemma","trace_motion_projection"),
        \param("P1",memory), \param("P2",kind), \param("P3",x), \param("P4",y),
        \param("P5",z), \param("P6",q), \param("P7",p), \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/


/*@ strategy trace_scalar_leaf:
      \tactic("Wp.filter", \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5","gappa",60);
*/
/*@ strategy trace_motion_scalar:
      \tactic("Wp.instance", \goal(g), \when(P_motion_trig_certificate(q,sw,cw)),
        \param("P1",sw), \param("P2",cw), \children(trace_motion_scalar)),
      \tactic("Wp.split", \goal(g), \children(trace_motion_scalar)),
      \tactic("Wp.filter", \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5","gappa",60);
*/

/*@ proof fk_compose_output_values: trace_compose_scalar_0,trace_compose_scalar_1,trace_compose_scalar_2,trace_compose_scalar_3,trace_compose_scalar_4,trace_compose_scalar_5,trace_compose_scalar_6,trace_compose_scalar_7,trace_compose_scalar_8,trace_compose_scalar_9,trace_compose_scalar_10,trace_compose_scalar_11; */

/*@ strategy trace_value_filtered_finish:
      \tactic("Wp.filter", \children(motion_fast_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_motion_use_v9:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_motion(kind,x,y,z,q,Load_S1(p,memory))),
        \param("lemma","trace_motion_projection"),
        \param("P1",memory), \param("P2",kind), \param("P3",x), \param("P4",y),
        \param("P5",z), \param("P6",q), \param("P7",p), \children(trace_value_filtered_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_motion_scalar_v9:
      \tactic("Wp.unfold", \incontext(P_fk_trace_identity((..))), \children(trace_motion_scalar_v9)),
      \tactic("Wp.instance", \goal(g), \when(P_motion_trig_certificate(q,sw,cw)),
        \param("P1",sw), \param("P2",cw), \children(trace_value_filtered_finish)),
      \tactic("Wp.split", \goal(g), \children(trace_value_filtered_finish)),
      \prover("alt-ergo","z3","cvc5","gappa",60);
*/



/*@ proof trace_motion_scalar_v9: trace_motion_scalar; */

/*@ proof trace_loop_values: trace_initial_identity; */

/*@ strategy trace_motion_use_v11:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_motion(0,x,y,z,q,Load_S1(p,memory))),
        \when(P_motion_trig_certificate(q,sw,cw)),
        \param("lemma","trace_revolute_projection"),
        \param("P1",memory), \param("P2",x), \param("P3",y), \param("P4",z),
        \param("P5",q), \param("P6",sw), \param("P7",cw), \param("P8",p),
        \children(trace_value_filtered_finish)),
      \tactic("Wp.lemma", \ingoal(P_fk_trace_motion(kind,x,y,z,q,Load_S1(p,memory))),
        \param("lemma","trace_motion_projection"),
        \param("P1",memory), \param("P2",kind), \param("P3",x), \param("P4",y),
        \param("P5",z), \param("P6",q), \param("P7",p), \children(trace_value_filtered_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_motion_use_v11: trace_motion_value; */

/*@ strategy trace_logical_finish:
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_frame_finish:
      \tactic("Wp.filter", \children(trace_logical_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_frame_values:
      \tactic("Wp.lemma",
        \goal(P_fk_trace_equal(Load_S1(p,before),Load_S1(p,after:memcpy(before,out,stored,source,12)))),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_out)),
        \param("lemma","trace_pose_numeric_frame"),
        \param("P1",alloc), \param("P2",before), \param("P3",after),
        \param("P4",out), \param("P5",p), \children(trace_frame_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_trace_equal(Load_S1(p,before),Load_S1(p,after:memcpy(before,out,stored,source,3)))),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_out)),
        \param("lemma","trace_vector_numeric_frame"),
        \param("P1",alloc), \param("P2",before), \param("P3",after),
        \param("P4",out), \param("P5",p), \children(trace_frame_finish)),
      \tactic("Wp.lemma",
        \goal(P_fk_trace_equal(Load_S1(p,before),Load_S1(p,after:before[out[_]][out1[_]][out2[_]]))),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_out)),
        \param("lemma","trace_vector_numeric_frame"),
        \param("P1",alloc), \param("P2",before), \param("P3",after),
        \param("P4",out), \param("P5",p), \children(trace_frame_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_origin_transport:
      \tactic("Wp.lemma",
        \goal(P_fk_trace_compose(x,y:Load_S1(input_b,current),z:Load_S1(output,memcpy(before,output,stored,source,12)))),
        \param("lemma","trace_compose_congruence"),
        \param("P1",Load_S1(output,before)), \param("P2",Load_S1(input_b,before)), \param("P3",z),
        \param("P4",x), \param("P5",y), \param("P6",z),
        \children(trace_frame_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_frame_values: trace_normalized_cursor,trace_origin_operand; */
/*@ proof trace_frame_finish: trace_origin_call; */
/*@ proof trace_origin_transport: trace_origin_composition; */

/*@ strategy trace_reflexive:
      \tactic("Wp.unfold", \goal(P_fk_trace_equal(a,a)), \children(trace_frame_finish));
*/
/*@ strategy trace_reverse:
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(a,b)),
        \param("lemma","trace_equal_symmetric"), \param("P1",b), \param("P2",a),
        \children(trace_frame_finish));
*/
/*@ proof trace_reverse: trace_normalized_reverse; */
/*@ proof trace_reflexive: trace_origin_output_reflexive; */
/*@ proof trace_frame_finish: trace_normalized_readable,trace_normalized_separated,trace_normalized_frame,
      trace_origin_readable,trace_origin_separated,trace_origin_frame; */

/*@ strategy trace_chain_transport:
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(a,c:Load_S1(p,memcpy(before,out,stored,source,12)))),
        \param("lemma","trace_equal_transitive"),
        \param("P1",a), \param("P2",Load_S1(p,before)), \param("P3",c), \children(trace_frame_finish)),
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(a,c:Load_S1(p,before[out[_]][out1[_]][out2[_]]))),
        \param("lemma","trace_equal_transitive"),
        \param("P1",a), \param("P2",Load_S1(p,before)), \param("P3",c), \children(trace_frame_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_frame_values: trace_middle_rotate,trace_origins_cursor,trace_motion_cursor,trace_motion_operand; */
/*@ proof trace_chain_transport: trace_middle_origins,trace_middle_motion; */
/*@ proof trace_reverse: trace_motion_reverse; */
/*@ proof trace_reflexive: trace_motion_output_reflexive; */
/*@ proof trace_origin_transport: trace_motion_composition; */
/*@ proof trace_frame_finish: trace_rotate_readable,trace_rotate_separated,trace_rotate_frame,
      trace_origins_readable,trace_origins_separated,trace_motion_cursor_readable,trace_motion_cursor_separated,
      trace_motion_cursor_frame,trace_motion_readable,trace_motion_separated,trace_motion_frame,trace_motion_call; */

/*@ strategy trace_transport_finish:
      \tactic("Wp.unfold", \incontext(P_fk_trace_transport((..))), \children(trace_frame_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_transport_input:
      \tactic("Wp.unfold", \goal(P_fk_trace_transport((..))), \children(trace_frame_finish));
*/
/*@ strategy trace_transport_use:
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(x,y,z)),
        \when(P_fk_trace_transport(a,b,c,d,e,f)),
        \param("lemma","trace_compose_congruence"),
        \param("P1",a), \param("P2",b), \param("P3",c),
        \param("P4",x), \param("P5",y), \param("P6",z),
        \children(trace_transport_finish));
*/
/*@ strategy trace_copy_cursor:
      \tactic("Wp.lemma",
        \goal(P_fk_trace_equal(a:Load_S1(p,current),c:Load_S1(q,memcpy(before,out,stored,source,12)))),
        \param("lemma","trace_equal_transitive"),
        \param("P1",a), \param("P2",Load_S1(p,before)), \param("P3",c),
        \children(trace_frame_finish));
*/
/*@ proof trace_frame_finish: trace_store_delta_readable,trace_store_delta_separated,
      trace_store_cursor_readable,trace_store_frame,trace_store_copy; */
/*@ proof trace_reverse: trace_store_copy_reverse,trace_store_cursor_reverse; */
/*@ proof trace_frame_values: trace_store_delta,trace_store_cursor; */
/*@ proof trace_reflexive: trace_store_middle_reflexive; */
/*@ proof trace_transport_input: trace_store_transport_inputs; */
/*@ proof trace_transport_use: trace_second_stored; */
/*@ proof trace_copy_cursor: trace_cursor_extended; */


/*@ strategy trace_preserve_finish: \prover("alt-ergo","z3","cvc5",60); */
/*@ strategy trace_preserve_ints:
      \tactic("Wp.unfold", \ingoal(P_fk_trace_model_ints((..))), \children(trace_preserve_finish));
*/
/*@ strategy trace_preserve_model_vector:
      \tactic("Wp.lemma", \goal(P_fk_trace_model_equal(after:memcpy(update_before,out,stored,source,3),after_ints,before,before_ints,m,q,n)), \incontext(valid_rd(alloc,readp,301)),
        \param("lemma","trace_model_vector_frame"), \param("P1",after), \param("P2",after_ints), \param("P3",alloc), \param("P4",before), \param("P5",before_ints), \param("P6",m), \param("P7",q), \param("P8",out), \param("P9",n), \children(trace_preserve_finish)),
      \tactic("Wp.lemma", \goal(P_fk_trace_model_equal(after:update_before[out[_]][out1[_]][out2[_]],after_ints,before,before_ints,m,q,n)), \incontext(valid_rd(alloc,readp,301)),
        \param("lemma","trace_model_vector_frame"), \param("P1",after), \param("P2",after_ints), \param("P3",alloc), \param("P4",before), \param("P5",before_ints), \param("P6",m), \param("P7",q), \param("P8",out), \param("P9",n), \children(trace_preserve_finish));
*/
/*@ strategy trace_preserve_model_pose:
      \tactic("Wp.lemma", \goal(P_fk_trace_model_equal(after:memcpy(update_before,out,stored,source,12),after_ints,before,before_ints,m,q,n)), \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_output)),
        \param("lemma","trace_model_pose_frame"), \param("P1",after), \param("P2",after_ints), \param("P3",alloc), \param("P4",before), \param("P5",before_ints), \param("P6",m), \param("P7",q), \param("P8",out), \param("P9",n), \children(trace_preserve_finish));
*/
/*@ strategy trace_preserve_cache_vector:
      \tactic("Wp.lemma", \goal(P_fk_trace_cache_equal(after:memcpy(update_before,out,stored,source,3),before,w,n)), \incontext(valid_rw(alloc,object,754)),
        \param("lemma","trace_cache_vector_frame"), \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",w), \param("P5",out), \param("P6",n), \children(trace_preserve_finish)),
      \tactic("Wp.lemma", \goal(P_fk_trace_cache_equal(after:update_before[out[_]][out1[_]][out2[_]],before,w,n)), \incontext(valid_rw(alloc,object,754)),
        \param("lemma","trace_cache_vector_frame"), \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",w), \param("P5",out), \param("P6",n), \children(trace_preserve_finish));
*/
/*@ strategy trace_preserve_cache_pose:
      \tactic("Wp.lemma", \goal(P_fk_trace_cache_equal(after:memcpy(update_before,out,stored,source,12),before,w,n)), \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_output)),
        \param("lemma","trace_cache_pose_frame"), \param("P1",after), \param("P2",alloc), \param("P3",before), \param("P4",w), \param("P5",out), \param("P6",n), \children(trace_preserve_finish));
*/
/*@ strategy trace_preserve_model_chain:
      \tactic("Wp.lemma", \goal(P_fk_trace_model_equal(after:memcpy(middle,out,stored,source,size),after_ints,before,before_ints,m,q,n)), \param("lemma","trace_model_equal_transitive"),
        \param("P1",after), \param("P2",after_ints), \param("P3",middle), \param("P4",after_ints), \param("P5",before), \param("P6",before_ints), \param("P7",m), \param("P8",q), \param("P9",n), \children(trace_preserve_finish)),
      \tactic("Wp.lemma", \goal(P_fk_trace_model_equal(after:middle[out[_]][out1[_]][out2[_]],after_ints,before,before_ints,m,q,n)), \param("lemma","trace_model_equal_transitive"),
        \param("P1",after), \param("P2",after_ints), \param("P3",middle), \param("P4",after_ints), \param("P5",before), \param("P6",before_ints), \param("P7",m), \param("P8",q), \param("P9",n), \children(trace_preserve_finish));
*/
/*@ strategy trace_preserve_cache_chain:
      \tactic("Wp.lemma", \goal(P_fk_trace_cache_equal(after:memcpy(middle,out,stored,source,size),before,w,n)), \param("lemma","trace_cache_equal_transitive"),
        \param("P1",after), \param("P2",middle), \param("P3",before), \param("P4",w), \param("P5",n), \children(trace_preserve_finish)),
      \tactic("Wp.lemma", \goal(P_fk_trace_cache_equal(after:middle[out[_]][out1[_]][out2[_]],before,w,n)), \param("lemma","trace_cache_equal_transitive"),
        \param("P1",after), \param("P2",middle), \param("P3",before), \param("P4",w), \param("P5",n), \children(trace_preserve_finish));
*/
/*@ proof trace_preserve_finish: trace_preserve_model_sep_normalize,trace_preserve_q_sep_normalize,trace_preserve_cache_sep_normalize,trace_preserve_model_sep_origin,trace_preserve_q_sep_origin,trace_preserve_cache_sep_origin,trace_preserve_model_sep_rotate,trace_preserve_q_sep_rotate,trace_preserve_cache_sep_rotate,trace_preserve_model_sep_origins,trace_preserve_cache_sep_origins,trace_preserve_model_sep_motion,trace_preserve_q_sep_motion,trace_preserve_cache_sep_motion,trace_preserve_model_sep_compose,trace_preserve_q_sep_compose,trace_preserve_cache_sep_compose,trace_preserve_model_sep_store,trace_preserve_q_sep_store,trace_preserve_cache_sep_store; */
/*@ proof trace_preserve_ints: trace_preserve_ints_normalize,trace_preserve_ints_origin,trace_preserve_ints_rotate,trace_preserve_ints_origins,trace_preserve_ints_motion,trace_preserve_ints_compose,trace_preserve_ints_store; */
/*@ proof trace_preserve_model_vector: trace_preserve_model_normalize; */
/*@ proof trace_preserve_cache_vector: trace_preserve_cache_normalize; */
/*@ proof trace_preserve_model_pose: trace_preserve_model_origin; */
/*@ proof trace_preserve_cache_pose: trace_preserve_cache_origin; */
/*@ proof trace_preserve_model_chain: trace_preserve_model_all_origin; */
/*@ proof trace_preserve_cache_chain: trace_preserve_cache_all_origin; */
/*@ proof trace_preserve_model_vector: trace_preserve_model_rotate; */
/*@ proof trace_preserve_cache_vector: trace_preserve_cache_rotate; */
/*@ proof trace_preserve_model_chain: trace_preserve_model_all_rotate; */
/*@ proof trace_preserve_cache_chain: trace_preserve_cache_all_rotate; */
/*@ proof trace_preserve_model_vector: trace_preserve_model_origins; */
/*@ proof trace_preserve_cache_vector: trace_preserve_cache_origins; */
/*@ proof trace_preserve_model_chain: trace_preserve_model_all_origins; */
/*@ proof trace_preserve_cache_chain: trace_preserve_cache_all_origins; */
/*@ proof trace_preserve_model_pose: trace_preserve_model_motion; */
/*@ proof trace_preserve_cache_pose: trace_preserve_cache_motion; */
/*@ proof trace_preserve_model_chain: trace_preserve_model_all_motion; */
/*@ proof trace_preserve_cache_chain: trace_preserve_cache_all_motion; */
/*@ proof trace_preserve_model_pose: trace_preserve_model_compose; */
/*@ proof trace_preserve_cache_pose: trace_preserve_cache_compose; */
/*@ proof trace_preserve_model_chain: trace_preserve_model_all_compose; */
/*@ proof trace_preserve_cache_chain: trace_preserve_cache_all_compose; */
/*@ proof trace_preserve_model_pose: trace_preserve_model_store; */
/*@ proof trace_preserve_cache_pose: trace_preserve_cache_store; */
/*@ proof trace_preserve_model_chain: trace_preserve_model_all_store; */
/*@ proof trace_preserve_cache_chain: trace_preserve_cache_all_store; */

/*@ proof trace_preserve_finish: trace_preserve_count_bound,trace_preserve_workspace_readable; */


/*@ strategy trace_history_chain:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_equal(a:Load_S1(cursor,before),c:Load_S1(link,current))),
        \param("lemma","trace_equal_transitive"),
        \param("P1",a), \param("P2",Load_S1(link,before)), \param("P3",c), \children(trace_preserve_finish));
*/
/*@ strategy trace_history_member:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_equal(a:Load_S1(cursor,before),c:Load_S1(shift_S1(shiftfield_F6_links(w),j),after))),
        \param("lemma","trace_cache_equal_member"),
        \param("P1",after), \param("P2",before), \param("P3",w), \param("P4",j+1), \param("P5",j),
        \children(trace_history_chain));
*/
/*@ proof trace_history_member: trace_link_history; */

/*@ strategy trace_small_logic: \prover("alt-ergo","z3","cvc5",60); */

/*@ strategy trace_axis_frame_apply:
      \tactic("Wp.lemma", \goal(P_fk_trace_axis_equal(after:memcpy(update_before,out,stored,source,12),before,p)),
        \incontext(P_pose_numeric_frame(alloc,frame_before,frame_after,frame_output)),
        \param("lemma","trace_axis_pose_frame"), \param("P1",after), \param("P2",alloc), \param("P3",before),
        \param("P4",p), \param("P5",out), \children(trace_small_logic)),
      \tactic("Wp.lemma", \goal(P_fk_trace_axis_equal(after:memcpy(update_before,out,stored,source,3),before,p)),
        \param("lemma","trace_axis_vector_frame"), \param("P1",after), \param("P2",before),
        \param("P3",p), \param("P4",out), \children(trace_small_logic)),
      \tactic("Wp.lemma", \goal(P_fk_trace_axis_equal(after:update_before[out[_]][out1[_]][out2[_]],before,p)),
        \param("lemma","trace_axis_vector_frame"), \param("P1",after), \param("P2",before),
        \param("P3",p), \param("P4",out), \children(trace_small_logic)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_axis_chain_apply:
      \tactic("Wp.lemma", \goal(P_fk_trace_axis_equal(after:memcpy(middle,out,stored,source,size),before,p)),
        \param("lemma","trace_axis_equal_transitive"), \param("P1",after), \param("P2",middle), \param("P3",before),
        \param("P4",p), \children(trace_small_logic)),
      \tactic("Wp.lemma", \goal(P_fk_trace_axis_equal(after:middle[out[_]][out1[_]][out2[_]],before,p)),
        \param("lemma","trace_axis_equal_transitive"), \param("P1",after), \param("P2",middle), \param("P3",before),
        \param("P4",p), \children(trace_small_logic)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_joint_projection_apply:
      \tactic("Wp.lemma", \ingoal(P_fk_trace_equal(Load_S1(shiftfield_F2_origin(shift_S2(shiftfield_F3_joints(m),i)),before),Load_S1(target_origin,after))),
        \incontext(P_fk_trace_model_equal(other_after,ints,other_before,oldints,model,q,n)),
        \param("lemma","trace_model_equal_projection"), \param("P1",after), \param("P2",ints),
        \param("P3",before), \param("P4",oldints), \param("P5",m), \param("P6",q), \param("P7",n), \param("P8",i),
        \children(trace_small_logic)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_axis_frame_apply: trace_axis_same_origin,trace_axis_same_rotate,trace_axis_same_origins,trace_axis_same_motion,trace_axis_same_compose,trace_axis_same_store; */
/*@ proof trace_axis_chain_apply: trace_axis_all_rotate,trace_axis_all_origins,trace_axis_all_motion,trace_axis_all_compose,trace_axis_all_store; */
/*@ proof trace_joint_projection_apply: trace_joint_values_normalize,trace_joint_values_origin,trace_joint_values_rotate,trace_joint_values_origins,trace_joint_values_motion,trace_joint_values_compose,trace_joint_values_store; */

/*@ strategy trace_first_snapshot_use:
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a:Load_S1(cursor,before),b:Load_S1(origin,other),c:Load_S1(result,after))),
        \param("lemma","trace_compose_congruence"), \param("P1",a), \param("P2",Load_S1(origin,after)), \param("P3",c),
        \param("P4",a), \param("P5",b), \param("P6",c), \children(trace_small_logic));
*/
/*@ strategy trace_first_witness_use:
      \tactic("Wp.lemma", \goal(P_fk_trace_compose(a:Load_S1(cursor,before),b:Load_S1(origin,other),c)),
        \param("lemma","trace_compose_congruence"), \param("P1",a), \param("P2",Load_S1(origin,before)), \param("P3",c),
        \param("P4",a), \param("P5",b), \param("P6",c), \children(trace_small_logic));
*/
/*@ strategy trace_motion_snapshot_use:
      \tactic("Wp.lemma", \goal(P_fk_trace_motion(k,x,y,z,q,b:Load_S1(p,memcpy(before,out,stored,source,12)))),
        \param("lemma","trace_motion_congruence"), \param("P1",k), \param("P2",x), \param("P3",y),
        \param("P4",z), \param("P5",q), \param("P6",Load_S1(p,before)), \param("P7",b), \children(trace_small_logic));
*/
/*@ strategy trace_motion_snapshot_begin:
      \tactic("Wp.unfold", \incontext(P_fk_trace_axis_equal((..))), \children(trace_motion_snapshot_begin)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy trace_witness_join:
      \tactic("Wp.unfold", \goal(P_fk_trace_witness((..))), \children(trace_small_logic));
*/
/*@ strategy trace_following_use:
      \tactic("Wp.lemma", \goal(P_fk_trace_step(new_before,origin,kind,a,b,c,q,after)),
        \when(P_fk_trace_witness(before,wo,wm,wd,wa,wk,wx,wy,wz,wq,xx,yy,zz)),
        \param("lemma","trace_step_before_equal"), \param("P1",before), \param("P2",origin), \param("P3",after),
        \param("P4",new_before), \param("P5",kind), \param("P6",a), \param("P7",b), \param("P8",c), \param("P9",q),
        \children(trace_small_logic));
*/
/*@ proof trace_reflexive: trace_before_reflexive,trace_following_origin_reflexive,trace_following_output_reflexive; */
/*@ proof trace_reverse: trace_first_origin_reverse; */
/*@ proof trace_first_snapshot_use: trace_first_snapshot; */
/*@ proof trace_first_witness_use: trace_first_witness; */
/*@ proof trace_motion_snapshot_begin: trace_motion_snapshot_motion; */
/*@ proof trace_motion_snapshot_use: trace_motion_snapshot_compose,trace_motion_snapshot_store; */
/*@ proof trace_small_logic: trace_axis_witness,trace_motion_witness; */
/*@ proof trace_witness_join: trace_step_witness; */
/*@ proof trace_following_use: trace_following_joined; */

/*@ strategy trace_sep_filtered:
      \tactic("Wp.filter", \children(trace_small_logic));
*/
/*@ proof fk_q_origins_separation_instance: trace_preserve_q_sep_origins; */
/*@ strategy trace_pose_separation_reverse:
      \tactic("Wp.lemma", \goal(separated(a,12,b,12)),
        \param("lemma","trace_pose_separation_symmetric"), \param("P1",b), \param("P2",a),
        \children(trace_small_logic));
*/
/*@ proof trace_pose_separation_reverse: trace_store_cursor_separated; */

/*@ strategy trace_prefix_finish: \tactic("Wp.filter", \children(trace_preserve_finish)), \prover("alt-ergo","z3","cvc5",60); */
/*@ strategy trace_prefix_preserve:
      \tactic("Wp.unfold", \incontext(P_fk_trace_prefix(f,i,m,q,w,0)), \children(trace_prefix_preserve)),
      \tactic("Wp.lemma", \goal(P_fk_trace_prefix(after_f,after_i,m,q,w,n)),
        \incontext(P_fk_trace_prefix(before_f,before_i,old_m,old_q,old_w,old_n)),
        \param("lemma","trace_prefix_transport"),
        \param("P1",after_f), \param("P2",after_i), \param("P3",before_f), \param("P4",before_i),
        \param("P5",m), \param("P6",q), \param("P7",w), \param("P8",n),
        \param("P9",after_i[shiftfield_F3_count(m)]), \children(trace_prefix_finish));
*/
/*@ strategy trace_prefix_extend_call:
      \tactic("Wp.lemma", \goal(P_fk_trace_prefix(f,i,m,q,w,next)),
        \param("lemma","trace_prefix_extend"), \param("P1",f), \param("P2",i),
        \param("P3",m), \param("P4",q), \param("P5",w), \param("P6",next-1),
        \children(trace_prefix_finish));
*/
/*@ proof trace_prefix_preserve: trace_prefix_preserved; */
/*@ proof trace_prefix_extend_call: trace_prefix_extended; */
/*@ strategy trace_prefix_next:
      \tactic("Wp.split", \goal(g), \children(trace_prefix_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof trace_prefix_next: trace_prefix_next_step; */
/*@ proof trace_prefix_finish: trace_prefix_index_bound; */

/*@ proof trace_frame_finish: trace_tip_count_bound,trace_final_prefix,trace_final_cursor,
    trace_tip_model_readable,trace_tip_workspace_readable,trace_tip_model_separated,trace_tip_q_separated,
    trace_tip_cache_separated,trace_tip_cursor_readable,trace_tip_cursor_separated,trace_tip_origin_readable,
    trace_tip_origin_separated,trace_tip_frame,trace_tip_composition,trace_links_output,trace_tip_output; */
/*@ proof trace_preserve_ints: trace_tip_ints; */
/*@ proof trace_preserve_model_pose: trace_tip_model_preserved; */
/*@ proof trace_preserve_cache_pose: trace_tip_cache_preserved; */
/*@ proof trace_prefix_preserve: trace_tip_prefix_preserved; */
/*@ proof trace_frame_values: trace_tip_saved_origin; */
/*@ proof trace_chain_transport: trace_tip_cursor_link; */
/*@ proof trace_reflexive: trace_tip_output_reflexive; */
/*@ proof trace_transport_input: trace_tip_transport; */
/*@ proof trace_transport_use: trace_tip_result; */
/*@ strategy trace_tip_cache_member:
      \tactic("Wp.lemma", \goal(P_fk_trace_equal(Load_S1(shift_S1(shiftfield_F6_links(w),j),before),Load_S1(p,after))),
        \param("lemma","trace_cache_equal_member"), \param("P1",after), \param("P2",before),
        \param("P3",w), \param("P4",j+1), \param("P5",j), \children(trace_prefix_finish));
*/
/*@ proof trace_tip_cache_member: trace_tip_saved_link; */

/*@ strategy fk_readable_cached_expand:
      \tactic("Wp.unfold", \incontext(P_fk_cache_readable((..))), \children(fk_readable_cached_expand)),
      \tactic("Wp.filter", \children(trace_logical_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ strategy fk_identity_rotation_expand:
      \tactic("Wp.unfold", \ingoal(L_fk_scale((..))), \children(fk_identity_rotation_expand)),
      \tactic("Wp.unfold", \ingoal(P_rotation_bounded((..))), \children(fk_identity_rotation_expand)),
      \tactic("Wp.filter", \children(trace_logical_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/
/*@ proof fk_readable_cached_expand: fk_numeric_origins_readable; */
/*@ proof fk_identity_rotation_expand: fk_rotation_bound; */

/*@ strategy fk_axes_readable_member:
      \tactic("Wp.lemma", \goal(valid_rd(alloc,shift_float64(shift_A3_float64(shiftfield_F6_axes(w),j),k),1)),
        \param("lemma","trace_workspace_axes_member"), \param("P1",alloc), \param("P2",w),
        \param("P3",j), \param("P4",k), \children(trace_frame_finish));
*/
/*@ proof fk_axes_readable_member: fk_numeric_axes_readable; */

/*@ strategy forward_filtered:
      \tactic("Wp.filter", \children(trace_logical_finish)),
      \prover("alt-ergo","z3","cvc5",60);
*/

/*@ strategy fk_buffer_access:
      \tactic("Wp.valid", \goal(valid_rd((..))), \children(fk_buffer_access)),
      \tactic("Wp.valid", \incontext(valid_rw((..))), \children(fk_buffer_access)),
      numeric_without_trace;
*/

/* Only enter memory simplification when it removes a range predicate.
 * Do not use the always-applicable Filter tactic as the global fallback. */
/*@ strategy forward_frame_guarded:
      \prover("alt-ergo","z3","cvc5",3),
      \tactic("Wp.valid", \ingoal(included((..))), \children(numeric_without_trace)),
      \tactic("Wp.valid", \ingoal(invalid((..))), \children(numeric_without_trace)),
      \tactic("Wp.valid", \goal(valid_rd((..))), \children(fk_buffer_access));
*/

/* Select the current origins row, then supply the loop's pre-increment index
 * as the existential witness. This is a stronger goal, not an added premise. */
/*@ strategy frame_origin_row_witness:
      \tactic("Wp.unfold", \incontext(P_fk_trace_prefix(f,mi,m,q,w,0)), \children(frame_origin_row_witness)),
      \tactic("Wp.instance", \goal(g), \when(P_fk_trace_prefix(f,mi,m,q,w,n)),
        \param("P1",n), \children(step_focus));
*/
/*@ strategy forward_scalar_frames:
      \tactic("Wp.choice", \goal(a || b || c || d || chosen || last),
        \select(chosen), \children(frame_origin_row_witness));
*/

/* Explicit witnesses for the original row-shaped assigns clauses. All choices
 * strengthen the goal; no contract or verifier code is changed. */
/*@ strategy frame_region_lemma:
      \tactic("Wp.lemma", \goal(g),
        \incontext(P_fk_model_initialized(init,m,count)),
        \param("lemma","fk_row_region_self"), \param("P1",count),
        \children(step_focus));
*/
/*@ strategy frame_region_choice:
      \tactic("Wp.choice", \goal(a || b || c || chosen || last),
        \select(chosen), \children(frame_region_lemma));
*/
/*@ strategy frame_link_range:
      \tactic("Wp.valid", \goal(included((..))), \children(numeric_without_trace));
*/
/*@ strategy forward_precise_frames:
      \prover("alt-ergo","z3","cvc5",10),
      \tactic("Wp.lemma", \goal(g:a && b),
        \incontext(P_fk_model_initialized(init,m,count)),
        \param("lemma","fk_row_region_self"), \param("P1",count),
        \children(numeric_without_trace)),
      \tactic("Wp.choice", \goal(a || b || c || d || e || f || g || h || chosen || last),
        \select(chosen), \children(frame_origin_row_witness)),
      \tactic("Wp.choice", \goal((p1 == p2) || (p3 == p4) || chosen || last),
        \select(chosen), \children(frame_link_range)),
      \tactic("Wp.choice", \goal(a || b || c || d || chosen || last),
        \select(chosen), \children(frame_origin_row_witness)),
      step_focus;
*/

/*@ proof fk_quality_pose_transport: fk_model_quality_preserved; */
/*@ proof fk_model_pose_transport: fk_model_init_preserved; */
/*@ proof fk_q_pose_transport: fk_q_init_preserved; */
/*@ proof fk_vector_bound_pose_transport: fk_q_domain_preserved; */

/* Bounds on the pose become bounds on each dot product. */
/*@ strategy rotate_operands_unfold:
      \tactic("Wp.unfold", \incontext(P_rotation_bounded((..))), \children(motion_numeric_finish));
*/
/*@ proof rotate_operands_unfold: rotate_operands; */
