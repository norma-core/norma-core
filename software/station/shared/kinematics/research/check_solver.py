"""Replay the proofs of nc_ik_solve, nc_ik_solve_fast and every function they reach.

The function list comes from the Frama-C call graph rooted at nc_ik_solve, at
nc_ik_solve_fast and at the helpers in HELPERS, ghost calls included, and must
equal the plan below exactly. HELPERS are the Jacobian, normal-equation and
normalization parts of the fast path and small public wrappers.

The batch functions (the nc_ik_*batch* entries, batch_solve_impl and every
batch_* helper) carry contracts that this replay does NOT prove (check_batch.py
replays them): they are not roots, no proved function calls them, and no proved
function's recipe uses a batch lemma stage (BATCH_STAGES). The run fails if the
call closure reaches any of them or a recipe activates one of those stages.

The forward kinematics part reuses the stages and recipes of
check_fk_budget.py, with the same lemma discipline: a lemma is a hypothesis
only after its own proof passed, and a saved proof script that cites any
other lemma fails the run.

Trusted: Frama-C and WP, the provers, the binary64 model, and the contracts of
the external functions in EXTERNAL. tan, called nc_libm_tan in the proof, is
trusted only to terminate and change no memory for a finite argument within 1e6;
linearize checks its value.

With --lemmas only the lemma stages run, and the build directory is evidence
for proof/check_lemmas.py: report.json says passed and hashes the sources, and
each lemmas-<stage>/goals.json holds only that stage's lemma goals. The report
also lists, as unstaged_lemmas, every lemma in src/ and include/ that no stage
proves; check_lemmas.py must find those elsewhere.

With --functions NAME... every lemma stage runs but only the named functions,
and no negative control: report.json passes when all of those pass, and each
<NAME>/goals.json is evidence for proof/check.py. The full gate is the run
without either option.

--open NAME... leaves out functions that are NOT proved yet, and the controls
aimed at them. The report names them under "not_proved" and passes on the
rest; the callers of an open function are then proved under a contract nobody
has proved, so a run with --open is not a proof of nc_ik_solve.
"""

import argparse
import json
import re
import subprocess
import sys
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_fk_budget as fk

HERE, CORE = fk.HERE, fk.CORE
# Functions outside nc_ik_solve's reach that are proved here as well. The
# parts of the fast batch path are listed one by one because its upper
# functions (nc_ik_solve_fast and the batch entries) are not proved.
HELPERS = (
    "chan_jacobian",
    "chan_jacobian_column",
    "chan_normalize",
    "chan_step",
    "chan_system",
    "jacobian_axis_product",
    "jacobian_difference_of_products",
    "jacobian_error_join",
    "jacobian_store_column",
    "jacobian_velocity",
    "jacobian_write_column",
    "ldl_divide",
    "ldl_multiply",
    "ldl_subtract",
    "nc_box_step",
    "nc_ik_options_default",
    "nc_pose_rotation_bound",
)
ROOTS = ("nc_ik_solve", "nc_ik_solve_fast", *HELPERS)
EXTERNAL = {
    *fk.EXTERNAL,
    "atan2",
    "ceil",
    "fmax",
    "fmin",
    "fmod",
    "nc_libm_tan",
    "round",
}
SOLVER = ("solver.c", "solver_frame")
# The slowest goal took 13.6 s on a loaded machine; 45 s keeps 3x headroom.
SMT = fk.Recipe(provers="alt-ergo,z3,cvc5", timeout=45)
CONVERGED = (
    "fk_model_kind_initialized",
    "fk_model_origin_initialized",
    "fk_model_tip_initialized",
    "fk_origin_p_initialized_member",
    "fk_origin_r_initialized_member",
    "fk_pose_rotation_initialized",
    "fk_pose_translation_initialized",
)

# The converged pose fact: built at the bound call, carried to the result.
CONVERGED_TRACE = (
    "acceptance_pose_numeric_symmetric",
    "fk_endpoint_trace_retarget",
    "solve_converged_trace_intro",
    "solve_converged_trace_retarget",
    "solve_frame_pose_equal",
    "pose_real_value",
    "solve_model_trace_inputs",
)

LEMMA = fk.Recipe(provers="alt-ergo,z3,cvc5", timeout=30)
# nc_ik_solve's input frames, in proof order: each stage uses only earlier ones.
FRAME_BASE = (
    "solve_frame_axis_init",
    "solve_frame_count_init",
    "solve_frame_joint_fields_equal",
    "solve_frame_joint_init",
    "solve_kept_trans",
    "solve_limits_domain",
    "solve_frame_option_fields_equal",
    "solve_frame_option_fields_init",
    "solve_frame_origin_equal",
    "solve_frame_pose_equal",
    "solve_frame_pose_init",
    "solve_frame_step_equal",
    "solve_frame_step_init",
    "solve_frame_tip_equal",
    "solve_frame_tip_init",
)


# The frame lemmas nc_pose_error_bound and its phase helpers may use; the
# domain and rotation L1 frames are added in its recipe, after their stages.
ACCEPT_BASE = (
    "acceptance_actual_domain_frame",
    "acceptance_pose_frame_transitive",
    "acceptance_position_l1_frame",
    "acceptance_position_l1_successor",
    "acceptance_position_prefix_frame",
    "acceptance_rotation_l1_successor",
    "acceptance_rotation_prefix_frame",
    "acceptance_rotation_rounded_frame",
    "acceptance_rotation_row_square_frame",
)
ACCEPT_DEFINED = (
    "acceptance_position_square_frame",
    "acceptance_rotation_square_frame",
    "acceptance_row_inner_frame",
)
ACCEPT = (
    *ACCEPT_BASE,
    *ACCEPT_DEFINED,
    "acceptance_target_bound_frame",
    "geometry_row_inner_equivalence",
)
CLOSURE = (
    "acceptance_error_square",
    "acceptance_norm_component",
    "acceptance_residual_join",
    "acceptance_residual_product",
    "acceptance_rotation_accumulator_advance",
    "acceptance_rotation_accumulator_range",
    "acceptance_rotation_allowance_range",
    "acceptance_rotation_certificate",
    "acceptance_rotation_difference",
    "acceptance_rotation_join",
    "acceptance_rotation_norm_range",
    "acceptance_rotation_subtraction",
    "acceptance_squared_margin",
    "acceptance_subtraction_error",
    "acceptance_subtraction_step",
    "acceptance_two_margins",
    "nc_chord_angle_bound",
    "nc_pose_error_bound",
    "nc_upper_norm",
    "upper_norm_margin",
)


def solver_stages():
    """Return the frame lemma stages; they run after check_fk_budget's."""
    return {
        "accept-base": (ACCEPT_BASE, LEMMA),
        "accept-defined": (
            ACCEPT_DEFINED,
            fk.Recipe(("acceptance-base-frames.c", "acceptance_frame_definitions")),
        ),
        "accept-target": (
            ("acceptance_target_bound_frame",),
            fk.Recipe(
                ("acceptance-target-frame.c", "acceptance_frame_definitions"),
                active=("acceptance_row_inner_frame",),
            ),
        ),
        "accept-row": (
            ("geometry_row_inner_equivalence",),
            fk.Recipe(("acceptance-domain.c", "accept_domain_row_definition")),
        ),
        # The nine-term rotation L1 frame, through its three blocks.
        "rotation-l1-sum": (("acceptance_rotation_l1_block_sum",), LEMMA),
        "rotation-l1-block": (
            ("acceptance_rotation_l1_block_frame",),
            replace(LEMMA, active=("acceptance_rotation_rounded_frame",)),
        ),
        "rotation-l1-blocked": (
            ("acceptance_rotation_l1_blocks",),
            replace(LEMMA, active=("acceptance_rotation_l1_block_sum",)),
        ),
        "rotation-l1-blocked-frame": (
            ("acceptance_rotation_l1_blocked_frame",),
            replace(LEMMA, active=("acceptance_rotation_l1_block_frame",)),
        ),
        "rotation-l1-frame": (
            ("acceptance_rotation_l1_frame",),
            replace(
                LEMMA,
                active=(
                    "acceptance_rotation_l1_blocked_frame",
                    "acceptance_rotation_l1_blocks",
                ),
            ),
        ),
        # The rest of the lemmas nc_ik_solve's sources state and no other stage
        # proves, so that every lemma has a proof in one place.
        "accept-symmetric": (("acceptance_pose_numeric_symmetric",), LEMMA),
        "accept-domain-transport": (
            ("acceptance_pose_domain_transport",),
            fk.Recipe(
                ("acceptance-target-frame.c", "acceptance_domain_frame"),
                active=("acceptance_row_inner_frame",),
            ),
        ),
        "accept-domain": (
            ("acceptance_pose_domain_frame",),
            replace(
                LEMMA,
                active=(
                    "acceptance_pose_domain_transport",
                    "acceptance_pose_numeric_symmetric",
                ),
            ),
        ),
        "jacobian-frames": (("jacobian_budget_frame", "jacobian_cross_frame"), LEMMA),
        "geometric-column": (
            (
                "geometric_column_transport",
                "geometric_values_frame",
                "geometric_values_to_column",
            ),
            replace(LEMMA, active=("jacobian_budget_frame", "jacobian_cross_frame")),
        ),
        "geometric-prefix": (("geometric_prefix_transport",), LEMMA),
        "geometric-columns": (
            ("geometric_columns_transport",),
            replace(LEMMA, active=("geometric_column_transport",)),
        ),
        "trace-model-quality": (
            ("trace_model_quality_transport",),
            replace(LEMMA, active=("fk_joint_equal_quality", "fk_pose_equal_quality")),
        ),
        "exact-product": (("exact_product_monotonic",), LEMMA),
        "frame-base": (FRAME_BASE, LEMMA),
        "frame-kept-limits": (
            ("solve_kept_limits",),
            replace(LEMMA, active=("solve_frame_joint_fields_equal",)),
        ),
        "frame-pose-quality": (
            ("solve_frame_pose_quality", "solve_frame_tip_quality"),
            replace(
                LEMMA,
                active=(
                    "fk_pose_equal_quality",
                    "solve_frame_pose_equal",
                    "solve_frame_tip_equal",
                ),
            ),
        ),
        "frame-origin-quality": (
            ("solve_frame_origin_quality",),
            fk.Recipe(
                ("solver.c", "solve_pose_quality_use"),
                depth=20,
                active=("fk_pose_equal_quality", "solve_frame_origin_equal"),
            ),
        ),
        "frame-model-init": (
            ("solve_frame_model_init",),
            replace(
                LEMMA,
                active=(
                    "solve_frame_axis_init",
                    "solve_frame_count_init",
                    "solve_frame_joint_init",
                    "solve_frame_tip_init",
                ),
            ),
        ),
        "frame-options-init": (
            ("solve_frame_options_init",),
            replace(
                LEMMA,
                active=("solve_frame_option_fields_init", "solve_frame_step_init"),
            ),
        ),
        "frame-options-quality": (
            ("solve_frame_options_quality",),
            replace(
                LEMMA,
                active=("solve_frame_option_fields_equal", "solve_frame_step_equal"),
            ),
        ),
        "frame-joint-quality": (
            ("solve_frame_joint_quality",),
            replace(
                LEMMA,
                active=("solve_frame_joint_fields_equal", "solve_frame_origin_quality"),
            ),
        ),
        "frame-model-quality": (
            ("solve_frame_model_quality",),
            replace(
                LEMMA, active=("solve_frame_joint_quality", "solve_frame_tip_quality")
            ),
        ),
        "frame-inputs": (
            ("solve_frame_inputs",),
            replace(
                LEMMA,
                active=(
                    "solve_frame_model_init",
                    "solve_frame_model_quality",
                    "solve_frame_options_init",
                    "solve_frame_options_quality",
                    "solve_frame_pose_init",
                    "solve_frame_pose_quality",
                ),
            ),
        ),
        # The converged pose fact: the FK trace and the acceptance certificate
        # carried by value across the solver's frames.
        "budget-chain-retarget": (
            ("budget_trace_chain_retarget",),
            fk.Recipe(("budget-trace-transport.c", "budget_transport"), depth=24),
        ),
        "budget-origin-frame": (
            ("budget_trace_origin_frame",),
            fk.Recipe(
                ("budget-trace-transport.c", "budget_origin_witness"),
                depth=24,
                active=("acceptance_row_inner_frame",),
            ),
        ),
        "budget-complete-retarget": (
            ("budget_trace_complete_retarget",),
            fk.Recipe(
                ("budget-trace-complete.c", "complete_budget"),
                depth=24,
                active=(
                    "acceptance_row_inner_frame",
                    "budget_trace_chain_retarget",
                    "budget_trace_origin_frame",
                ),
            ),
        ),
        "trace-values": (
            ("fk_trace_inputs_parts", "trace_compose_right_equal"),
            fk.Recipe(("fk-lemmas.c", "lemma_values")),
        ),
        "trace-step-origin": (
            ("trace_step_origin_equal",),
            fk.Recipe(("fk-lemmas.c", "lemma_step")),
        ),
        "trace-prefix-retarget": (
            ("fk_links_prefix_retarget",),
            fk.Recipe(
                ("converged-trace.c", "trace_retarget"),
                active=("trace_initial_congruence", "trace_step_origin_equal"),
            ),
        ),
        "trace-full-retarget": (
            ("fk_links_full_retarget",),
            replace(
                LEMMA, active=("fk_links_prefix_retarget", "fk_trace_inputs_parts")
            ),
        ),
        "trace-endpoint-retarget": (
            ("fk_endpoint_trace_retarget",),
            fk.Recipe(
                ("converged-trace.c", "trace_retarget"),
                active=(
                    "fk_links_full_retarget",
                    "fk_trace_inputs_parts",
                    "trace_compose_right_equal",
                ),
            ),
        ),
        "accept-value-frames": (
            (
                "acceptance_position_value_frame",
                "acceptance_rotation_value_frame",
                "acceptance_target_value_bound",
            ),
            fk.Recipe(("converged-trace.c", "value_frame_definitions")),
        ),
        "accept-result-bridge": (("acceptance_result_bridge",), LEMMA),
        "pose-values": (
            ("solve_pose_value",),
            fk.Recipe(("converged-trace.c", "inputs_equal")),
        ),
        "pose-reals": (("pose_real_value",), LEMMA),
        "frame-values": (
            (
                "solve_frame_origin_budget",
                "solve_frame_origin_value",
                "solve_frame_tip_value",
            ),
            fk.Recipe(
                ("converged-trace.c", "frame_values"),
                active=(
                    "budget_trace_origin_frame",
                    "solve_frame_origin_equal",
                    "solve_frame_tip_equal",
                    "solve_pose_value",
                ),
            ),
        ),
        "model-trace-inputs": (
            ("solve_model_trace_inputs",),
            fk.Recipe(
                ("converged-trace.c", "inputs_direct"),
                active=(
                    "solve_frame_joint_fields_equal",
                    "solve_frame_origin_budget",
                    "solve_frame_origin_value",
                    "solve_frame_tip_equal",
                    "solve_frame_tip_value",
                ),
            ),
        ),
        "search-traced-kept": (
            ("search_traced_kept", "search_trial_traced_kept"),
            fk.Recipe(
                ("converged-trace.c", "traced_open"),
                active=("fk_endpoint_trace_retarget", "pose_real_value"),
            ),
        ),
        "converged-retarget": (
            ("solve_converged_trace_retarget",),
            fk.Recipe(
                ("converged-trace.c", "converged_retarget"),
                active=(
                    "acceptance_position_value_frame",
                    "acceptance_rotation_value_frame",
                    "acceptance_target_bound_frame",
                    "acceptance_target_value_bound",
                    "budget_trace_complete_retarget",
                    "fk_links_full_retarget",
                    "fk_trace_inputs_parts",
                    "trace_compose_right_equal",
                ),
            ),
        ),
        # The same fact held by value in a result: the chain read from the
        # result's joints, carried from the workspace and across labels.
        "model-frame-reverse": (("solve_model_frame_reverse",), LEMMA),
        "model-inputs": (
            ("solve_frame_model_inputs",),
            fk.Recipe(
                ("converged-value.c", "model_inputs_direct"),
                timeout=15,
                active=(
                    "solve_frame_joint_fields_equal",
                    "solve_frame_origin_budget",
                    "solve_frame_origin_value",
                    "solve_frame_tip_equal",
                    "solve_frame_tip_value",
                ),
            ),
        ),
        "result-chain-bridge": (
            ("budget_result_bridge",),
            fk.Recipe(("converged-value.c", "value_bridge"), timeout=15),
        ),
        "result-chain-retarget": (
            ("budget_result_retarget",),
            fk.Recipe(("converged-value.c", "value_kept"), timeout=15),
        ),
        "result-complete-bridge": (
            ("budget_result_complete_bridge",),
            fk.Recipe(
                ("converged-value.c", "value_complete_bridge"),
                timeout=15,
                active=("budget_result_bridge",),
            ),
        ),
        "result-complete-retarget": (
            ("budget_result_complete_retarget",),
            fk.Recipe(
                ("converged-value.c", "value_complete"),
                timeout=15,
                active=("budget_result_retarget", "budget_trace_origin_frame"),
            ),
        ),
        "result-links-retarget": (
            ("fk_links_result_retarget",),
            fk.Recipe(
                ("converged-value.c", "value_links"),
                timeout=15,
                active=("trace_initial_congruence", "trace_step_origin_equal"),
            ),
        ),
        "held-retarget": (
            ("solve_converged_held_retarget",),
            fk.Recipe(
                ("converged-value.c", "held_retarget"),
                timeout=15,
                active=(
                    "acceptance_position_value_frame",
                    "acceptance_rotation_value_frame",
                    "acceptance_target_bound_frame",
                    "acceptance_target_value_bound",
                    "budget_result_complete_retarget",
                    "fk_links_result_retarget",
                    "trace_compose_right_equal",
                ),
            ),
        ),
        "held-bridge": (
            ("solve_converged_held_bridge",),
            fk.Recipe(
                ("converged-value.c", "held_bridge"),
                timeout=15,
                active=("budget_result_complete_bridge",),
            ),
        ),
        "converged-intro": (
            ("solve_converged_trace_intro",),
            fk.Recipe(
                ("converged-trace.c", "converged_intro"),
                active=("acceptance_result_bridge",),
            ),
        ),
        # A converged result moved by its fields and across states, as
        # check_clear.py imports it.
        "result-chain-same": (
            ("budget_result_same",),
            fk.Recipe(("converged-value.c", "value_move"), timeout=15),
        ),
        "result-complete-same": (
            ("budget_result_complete_same",),
            fk.Recipe(
                ("converged-value.c", "value_complete_same"),
                timeout=15,
                active=("budget_result_same",),
            ),
        ),
        "result-links-same": (
            ("fk_links_result_same",),
            fk.Recipe(("converged-value.c", "value_links"), timeout=15),
        ),
        "held-same": (
            ("solve_converged_held_same",),
            fk.Recipe(
                ("converged-value.c", "held_same"),
                timeout=15,
                active=("budget_result_complete_same", "fk_links_result_same"),
            ),
        ),
        "result-same": (
            ("solve_converged_result_same",),
            fk.Recipe(
                ("converged-value.c", "result_same"),
                timeout=15,
                active=("solve_converged_held_same",),
            ),
        ),
        "result-moved": (
            ("solve_converged_result_moved",),
            fk.Recipe(
                ("converged-value.c", "result_moved"),
                timeout=15,
                active=("solve_converged_held_retarget",),
            ),
        ),
        "result-framed": (
            ("solve_converged_result_framed",),
            fk.Recipe(
                ("converged-value.c", "result_framed"),
                timeout=15,
                active=("solve_converged_result_moved", "solve_frame_model_inputs"),
            ),
        ),
        "kept-result-back": (
            ("solve_kept_result_back",),
            fk.Recipe(
                ("converged-value.c", "kept_back"),
                timeout=15,
                active=(
                    "acceptance_pose_numeric_symmetric",
                    "solve_converged_result_framed",
                    "solve_frame_option_fields_equal",
                    "solve_frame_pose_equal",
                    "solve_model_frame_reverse",
                ),
            ),
        ),
        "batch-model-init": (
            ("batch_model_init_kept",),
            replace(
                LEMMA,
                active=(
                    "solve_frame_axis_init",
                    "solve_frame_count_init",
                    "solve_frame_joint_init",
                    "solve_frame_tip_init",
                ),
            ),
        ),
        "kept-result-forward": (
            ("solve_kept_result_forward",),
            fk.Recipe(
                ("converged-value.c", "kept_back"),
                timeout=15,
                active=(
                    "acceptance_pose_numeric_symmetric",
                    "solve_converged_result_framed",
                    "solve_frame_option_fields_equal",
                    "solve_frame_pose_equal",
                    "solve_model_frame_reverse",
                ),
            ),
        ),
        "result-options": (("solve_converged_result_options",), LEMMA),
        "prefix-values": (("batch_prefix_values",), LEMMA),
        "prefix-bounded": (("batch_prefix_bounded",), LEMMA),
        "prefix-init": (("batch_prefix_init",), LEMMA),
        "prefix-converged": (
            ("batch_prefix_converged",),
            fk.Recipe(
                ("solver.c", "prefix_converged"),
                timeout=20,
                active=("solve_converged_result_same", "batch_prefix_values"),
            ),
        ),
        "rest-values": (("batch_rest_values",), LEMMA),
        "rest-bounded": (("batch_rest_bounded",), LEMMA),
        "rest-init": (("batch_rest_init",), LEMMA),
        "rest-counts": (("batch_rest_counts",), LEMMA),
        "rest-trans": (("batch_rest_trans",), LEMMA),
        "rest-sub": (("batch_rest_sub",), LEMMA),
        "mask-clear": (("batch_mask_clear",), LEMMA),
        "mask-cleared": (("batch_mask_cleared",), LEMMA),
        "rest-converged": (
            ("batch_rest_converged",),
            fk.Recipe(
                ("solver.c", "prefix_converged"),
                timeout=20,
                active=("solve_converged_result_same", "batch_rest_values"),
            ),
        ),
        "cache-init-kept": (("fk_cache_init_kept",), LEMMA),
        "fast-step-fits": (
            ("fast_step_fits",),
            fk.Recipe(provers="alt-ergo,z3,cvc5,gappa", timeout=30),
        ),
    }


# Each mutation must leave the named lemma of the named stage unproved.
LEMMA_CONTROLS = {
    # Without the flag kept, the angle bound may stop applying.
    "framed_without_flag": (
        "result-framed",
        "solve_converged_result_framed",
        "nc_solver.c",
        (
            "      \\at((real)o->angle_tolerance,A) == \\at((real)o->angle_tolerance,B) &&\n"
            "      \\at(o->position_only,A) == \\at(o->position_only,B) &&\n"
            "      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);\n"
            "*/\n/* The same back at an earlier state"
        ),
        (
            "      \\at((real)o->angle_tolerance,A) == \\at((real)o->angle_tolerance,B) &&\n"
            "      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);\n"
            "*/\n/* The same back at an earlier state"
        ),
    ),
    # Two results with different statuses do not share the fact.
    "same_without_status": (
        "result-same",
        "solve_converged_result_same",
        "nc_solver.c",
        "      1 <= m->count <= 16 && r1.status == r2.status &&\n",
        "      1 <= m->count <= 16 &&\n",
    ),
    # The checked certificate without the chain's position budget no longer
    # gives the by-value position check.
    # The by-value result must keep the errors in their places.
    "held_errors_swapped": (
        "held-bridge",
        "solve_converged_held_bridge",
        "nc_internal.h",
        "chord,\n          r.position_error,r.angle_error);",
        "chord,\n          r.angle_error,r.position_error);",
    ),
    "position_without_chain": (
        "accept-result-bridge",
        "acceptance_result_bridge",
        "nc_acceptance.c",
        (
            "      acceptance_position_square(actual,target) <=\n"
            "        (position-chain_position)*(position-chain_position) &&"
        ),
        "      acceptance_position_square(actual,target) <= position*position &&",
    ),
    # Without the kept frame the later state may differ.
    "forward_without_kept": (
        "kept-result-forward",
        "solve_kept_result_forward",
        "nc_solver.c",
        "      1 <= \\at(m->count,A) <= 16 && solve_kept{A,B}(m,t,o) &&\n      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);\n*/\n/* The same for options",
        "      1 <= \\at(m->count,A) <= 16 &&\n      solve_converged_result{A}(m,t,o,r) ==> solve_converged_result{B}(m,t,o,r);\n*/\n/* The same for options",
    ),
    # A changed count changes which joints must be initialized.
    "model_init_count_changed": (
        "batch-model-init",
        "batch_model_init_kept",
        "nc_solver.c",
        "      \\at(m->count,A) == \\at(m->count,B) && solve_model_init_frame{A,B}(m) &&",
        "      solve_model_init_frame{A,B}(m) &&",
    ),
    # Below lo the rest says nothing about a slot.
    "values_below_rest": (
        "rest-values",
        "batch_rest_values",
        "nc_solver.c",
        "      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) ==>\n      \\at(r[k],A).status",
        "      k < n && batch_rest_kept{A,B}(r,lo,n) ==>\n      \\at(r[k],A).status",
    ),
    # Without the rest kept the slot's errors may have changed.
    "bounded_without_rest": (
        "rest-bounded",
        "batch_rest_bounded",
        "nc_solver.c",
        "      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) && solve_out_bounded{A}(r+k) ==>",
        "      lo <= k < n && solve_out_bounded{A}(r+k) ==>",
    ),
    # Without the rest kept the slot's cells may have been reset.
    "init_without_rest": (
        "rest-init",
        "batch_rest_init",
        "nc_solver.c",
        "      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) && control_out_init{A}(r+k) ==>",
        "      lo <= k < n && control_out_init{A}(r+k) ==>",
    ),
    # Outside the range the rest says nothing.
    "sub_outside": (
        "rest-sub",
        "batch_rest_sub",
        "nc_solver.c",
        "      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) ==> batch_rest_kept{A,B}(r,k,k+1);",
        "      lo <= k <= n && batch_rest_kept{A,B}(r,lo,n) ==> batch_rest_kept{A,B}(r,k,k+1);",
    ),
    # The cleared slot's own bit does change.
    "mask_cleared_kept": (
        "mask-cleared",
        "batch_mask_cleared",
        "nc_solver.c",
        "0 <= s <= 10 ==> ((x & (unsigned int)~(1 << s)) & (1 << s)) == 0;",
        "0 <= s <= 10 ==> (x & (1 << s)) == 0;",
    ),
    "mask_same_slot": (
        "mask-clear",
        "batch_mask_clear",
        "nc_solver.c",
        "      0 <= x <= 4294967295 && 0 <= s <= 10 && 0 <= k <= 10 && s != k ==>",
        "      0 <= x <= 4294967295 && 0 <= s <= 10 && 0 <= k <= 10 ==>",
    ),
    # Without the second step the end state is unrelated to the middle one.
    "trans_second_dropped": (
        "rest-trans",
        "batch_rest_trans",
        "nc_solver.c",
        "      batch_rest_kept{A,B}(r,lo,n) && batch_rest_kept{B,C}(r,lo,n) ==> batch_rest_kept{A,C}(r,lo,n);",
        "      batch_rest_kept{A,B}(r,lo,n) ==> batch_rest_kept{A,C}(r,lo,n);",
    ),
    # Below lo the rest says nothing about a slot's counts.
    "counts_below_rest": (
        "rest-counts",
        "batch_rest_counts",
        "nc_solver.c",
        "      lo <= k < n && batch_rest_kept{A,B}(r,lo,n) ==>\n      \\at(r[k].iterations,A)",
        "      k < n && batch_rest_kept{A,B}(r,lo,n) ==>\n      \\at(r[k].iterations,A)",
    ),
    # Without the rest kept the slot may have changed.
    "converged_without_rest": (
        "rest-converged",
        "batch_rest_converged",
        "nc_solver.c",
        "      lo <= k < n && \\at(1 <= m->count <= 16,P) && batch_rest_kept{A,B}(r,lo,n) &&",
        "      lo <= k < n && \\at(1 <= m->count <= 16,P) &&",
    ),
    # Near DBL_MAX a finite step can overflow the sum.
    "step_fits_unbounded": (
        "fast-step-fits",
        "fast_step_fits",
        "nc_solver.c",
        "      \\is_finite(q) && -1e6 <= q <= 1e6 && \\is_finite(s) ==>",
        "      \\is_finite(q) && \\is_finite(s) ==>",
    ),
    # Options that differ in position_only differ in the angle bound.
    "options_without_flag": (
        "result-options",
        "solve_converged_result_options",
        "nc_solver.c",
        "      a->position_only == b->position_only &&\n      solve_converged_result(m,t,a,r)",
        "      solve_converged_result(m,t,a,r)",
    ),
    # Outside the prefix the two states say nothing about a slot.
    "values_outside_prefix": (
        "prefix-values",
        "batch_prefix_values",
        "nc_solver.c",
        "      0 <= k < n && batch_prefix_kept{A,B}(r,n) ==>\n      \\at(r[k],A).status",
        "      0 <= k && batch_prefix_kept{A,B}(r,n) ==>\n      \\at(r[k],A).status",
    ),
    # Without the prefix kept the slot's errors may have changed.
    "bounded_without_prefix": (
        "prefix-bounded",
        "batch_prefix_bounded",
        "nc_solver.c",
        "      0 <= k < n && batch_prefix_kept{A,B}(r,n) && solve_out_bounded{A}(r+k) ==>",
        "      0 <= k < n && solve_out_bounded{A}(r+k) ==>",
    ),
    # Without the prefix kept the slot's cells may have been reset.
    "init_without_prefix": (
        "prefix-init",
        "batch_prefix_init",
        "nc_solver.c",
        "      0 <= k < n && batch_prefix_kept{A,B}(r,n) && control_out_init{A}(r+k) ==>",
        "      0 <= k < n && control_out_init{A}(r+k) ==>",
    ),
    # Without the prefix kept the slot may have changed.
    "converged_without_prefix": (
        "prefix-converged",
        "batch_prefix_converged",
        "nc_solver.c",
        "      0 <= k < n && \\at(1 <= m->count <= 16,P) && batch_prefix_kept{A,B}(r,n) &&",
        "      0 <= k < n && \\at(1 <= m->count <= 16,P) &&",
    ),
    # Without the stores' monotonicity the cache may be lost.
    "cache_kept_without_monotone": (
        "cache-init-kept",
        "fk_cache_init_kept",
        "nc_solver.c",
        "      (\\forall char *p; \\initialized{A}(p) ==> \\initialized{B}(p)) &&\n",
        "",
    ),
}


def solver_plan():
    frame = fk.Recipe(SOLVER, depth=40)
    plan = dict.fromkeys(
        (
            "back_start",
            "back_term",
            "box_accumulate",
            "box_entry_valid",
            "box_initial",
            "box_initial_step",
            "box_release",
            "box_row_checked",
            "box_side",
            "damped_square_add",
            "evaluate_forward",
            "evaluate_members",
            "evaluate_members_cache",
            "evaluate_members_end",
            "evaluate_whole_end",
            "fast_cache_members",
            "fast_cache_whole",
            "evaluate_vectors",
            "form_term",
            "free_gather",
            "linearize_row",
            "nc_clamp",
            "objective_diagonal",
            "objective_entry",
            "objective_store",
            "objective_term",
            "options_valid",
            "redamp",
            "scale_entry",
            "search_cross",
            "solve_guess",
            "solve_reset",
            "solve_start",
            "solve_take",
            "update_cell",
            "update_diagonal",
            "update_weight",
        ),
        SMT,
    )
    plan.update(
        dict.fromkeys(
            (
                "box_blocking",
                "box_move",
                "box_move_entry",
                "box_residual",
                "box_start",
                "box_start_entry",
                "free_back",
                "free_column",
                "free_scale",
                "free_update_row",
                "nc_box_step_seeded",
                "objective_hessian",
                "objective_redamp",
                "evaluate",
                "evaluate_errors",
                "linearize",
                "linearize_coefficient",
                "linearize_column",
                "linearize_rotation_entry",
                "linearize_store",
                "search_cross_component",
                "solve_trial_entry",
                "solve_copy",
                "solve_converged",
                "solve_free",
                "solve_trial",
                "nc_ik_solve",
            ),
            frame,
        )
    )
    plan["solve_model_domain"] = replace(frame, active=fk.GEOMETRY)
    # The bridge's row condition needs the equivalence lemma to name both inner
    # products as one term; the frame strategy's unfolding does not get there.
    plan["solve_pose_domain"] = replace(SMT, active=fk.GEOMETRY)
    plan["solve_converged"] = replace(frame, active=(*CONVERGED, *CONVERGED_TRACE))
    # The kept model and end poses are bound to end_frame in solver.c.
    plan["solve_take"] = replace(
        SMT,
        strategy=("solver.c", "solver_leaf"),
        provers="alt-ergo,z3,cvc5,tip",
        active=("fk_endpoint_trace_retarget", "pose_real_value"),
    )
    # The forward pass's trace, carried past the error and cost stores.
    plan["evaluate"] = replace(
        frame,
        active=(
            "fk_endpoint_trace_retarget",
            "pose_real_value",
            "solve_model_trace_inputs",
        ),
    )
    # The workspace value witnesses the by-value trace; the strategy names it.
    plan["fk_endpoint_capture"] = fk.Recipe(
        ("converged-trace.c", "trace_capture"),
        provers="qed,alt-ergo,z3,cvc5,tip",
        timeout=15,
    )
    # nc_ik_solve's phases and the wrappers that give them block footprints.
    inputs = ("solve_frame_inputs",)
    phase_lemmas = (*inputs, "solve_kept_trans", "solve_limits_domain")
    wrap = fk.Recipe(("solver.c", "solve_wrap"), depth=40)
    phase = fk.Recipe(("solver.c", "solve_phase"), depth=30)
    cut = fk.Recipe(("solver.c", "solve_cut"), depth=30, active=phase_lemmas)
    plan.update(
        dict.fromkeys(
            (
                "solve_accepts",
                "solve_begin",
                "solve_evaluate",
                "solve_linearize",
                "solve_switches",
                "solve_conclude",
                "solve_copy_kept",
                "solve_fail",
                "solve_mark",
                "solve_keep",
                "solve_reset_q",
                "advance_chan",
                "fast_keep",
                "fast_open",
            ),
            wrap,
        )
    )
    plan.update(
        dict.fromkeys(
            ("solve_objective_hessian", "solve_objective_redamp", "solve_redamp"), phase
        )
    )
    # The trace frames add hypotheses to unfold before the filtered leaf.
    plan["solve_decide"] = replace(
        phase,
        depth=60,
        active=(*inputs, "search_traced_kept", "solve_model_trace_inputs"),
    )
    plan.update(
        dict.fromkeys(
            (
                "solve_attempt",
                "solve_check",
                "solve_finish",
                "solve_measure",
                "solve_model",
                "solve_record",
            ),
            replace(phase, depth=60, active=phase_lemmas),
        )
    )
    # The phases that write around w->q and w->end carry their trace by frame.
    traced = (*phase_lemmas, "search_traced_kept", "solve_model_trace_inputs")
    plan.update(
        dict.fromkeys(
            ("solve_finish", "solve_model", "solve_record"),
            replace(phase, depth=60, active=traced),
        )
    )
    plan["solve_step"] = replace(
        cut, active=(*phase_lemmas, "search_traced_kept", "solve_model_trace_inputs")
    )
    plan["nc_ik_solve"] = replace(
        cut,
        strategy=("solver.c", "solve_cut_long"),
        depth=60,
        active=(
            *phase_lemmas,
            "acceptance_pose_numeric_symmetric",
            "solve_converged_held_bridge",
            "solve_converged_held_retarget",
            "solve_converged_trace_retarget",
            "solve_frame_model_inputs",
            "solve_frame_option_fields_equal",
            "solve_frame_pose_equal",
            "solve_kept_limits",
            "solve_model_frame_reverse",
            "solve_model_trace_inputs",
        ),
    )
    plan.update(dict.fromkeys(("solve_iterate", "solve_try"), replace(cut, depth=60)))
    # nc_pose_error_bound and its helpers; acceptance-trace.c routes named
    # properties to their own strategies with proof bindings. Gappa exceeds
    # the memory cap once any acceptance lemma is a hypothesis, so only the
    # helpers, which need none, get it. Slowest helper goal: 5.7 s.
    helper = fk.Recipe(
        ("acceptance-trace.c", "acceptance_caller"), provers=fk.SMT, timeout=20
    )
    plan.update(dict.fromkeys(CLOSURE, helper))
    plan["nc_upper_norm"] = replace(helper, timeout=30)
    # The strategy's own prover calls need "tip"; they never use Gappa.
    caller = replace(
        helper,
        provers="qed,tip",
        active=(
            *ACCEPT,
            "acceptance_pose_domain_frame",
            "acceptance_rotation_l1_frame",
        ),
    )
    plan.update(
        dict.fromkeys(
            ("acceptance_position", "acceptance_rotation", "nc_pose_error_bound"),
            caller,
        )
    )
    plan["acceptance_budget"] = fk.Recipe(
        ("budget-trace.c", "budget_geometry_numeric"), depth=128, active=fk.GEOMETRY
    )
    # Slowest goal: 12.5 s on a loaded machine.
    plan["rotation_error"] = fk.Recipe(
        ("rotation-search.c", "search_complete"), provers=fk.SMT, timeout=45
    )
    # Every one of these closes without a strategy or a lemma; the slowest
    # goal took 11 s, so 60 s leaves room for a loaded machine.
    plan.update(dict.fromkeys(HELPERS, fk.Recipe(provers=fk.SMT, timeout=60)))
    # Its cross-product frames follow from the staged jacobian-frames lemmas;
    # the slowest goal took 16.2 s on a loaded machine under the strategy's
    # 60 s prover.
    plan["jacobian_store_column"] = fk.Recipe(
        ("jacobian-column.c", "jacobian_column_default"),
        provers="qed,tip",
        timeout=20,
        active=("jacobian_budget_frame", "jacobian_cross_frame"),
    )
    # Slowest goal: frame_column_1_values, 11.6 s under writer_finish's 60 s.
    plan["jacobian_write_column"] = replace(
        plan["jacobian_store_column"],
        active=(
            "geometric_column_transport",
            "geometric_columns_transport",
            "geometric_prefix_transport",
            "geometric_values_frame",
            "geometric_values_to_column",
            "jacobian_budget_frame",
            "jacobian_cross_frame",
        ),
    )
    plan.update(
        dict.fromkeys(
            ("chan_jacobian", "chan_jacobian_column"), plan["jacobian_write_column"]
        )
    )
    # Slowest goal: rhs_equation preserved, 9.2 s under the 30 s prover.
    plan["chan_system"] = fk.Recipe(
        ("jacobian-column.c", "chan_default"), provers="qed,tip", timeout=30
    )
    # The provers try every goal first (slowest: 19.7 s, the row loop's result
    # frame); the strategy then unfolds the result frames that follow a store
    # to an already initialized cell, which no prover closes folded.
    factor = fk.Recipe(
        ("jacobian-column.c", "chan_default"),
        provers="qed,alt-ergo,z3,cvc5,tip",
        timeout=60,
    )
    plan.update(
        dict.fromkeys(
            ("chan_factorization", "chan_step", "jacobian_numeric_rows"), factor
        )
    )
    # nc_ik_solve_fast and its phases.
    # The prefix invariants only close once the frame strategy unfolds the
    # limits predicate past the two stores.
    plan["evaluate_cost"] = replace(frame, active=("fk_cache_init_kept",))
    plan["fast_domain"] = SMT
    plan["fast_seed"] = frame
    plan.update(dict.fromkeys(("fast_evaluate", "fast_record"), wrap))
    plan["fast_advance"] = replace(frame, active=("fast_step_fits",))
    plan["fast_converge"] = replace(
        plan["solve_converged"],
        active=(*plan["solve_converged"].active, "solve_converged_held_bridge"),
    )
    # Its calls are wrapped as in nc_ik_solve's phases; the kept result moves
    # back to entry.
    plan["fast_accept"] = replace(
        wrap,
        active=(
            *phase_lemmas,
            *plan["solve_converged"].active,
            "solve_kept_result_back",
        ),
    )
    # The step's frames are its callees' ensures, and the kept asserts are
    # bound to the wrappers' strategy; unfolding the rest does not finish.
    plan["fast_step"] = fk.Recipe(
        ("solver.c", "fast_plain"),
        depth=10,
        timeout=20,
        active=(*phase_lemmas, "solve_kept_result_back", "solve_kept_limits"),
    )
    plan["nc_ik_solve_fast"] = replace(
        plan["fast_step"],
        depth=40,
        active=(
            *phase_lemmas,
            "solve_kept_result_back",
            "solve_kept_limits",
            "solve_frame_option_fields_equal",
        ),
    )
    return plan


# Each mutation must leave the named property unproved. The property is the
# first assertion the mutation falsifies: WP assumes earlier assertions when it
# proves later ones, so a later one would still prove.
CONTROLS = {
    # Without the whole-struct reset, position_only and the padding stay unset.
    # default_initialized is not the target: Qed derives it from the loop
    # invariant default_loop_initialized at loop exit without a prover, so
    # only the invariant's establishment can fail.
    "default_unreset": (
        "nc_ik_options_default",
        "default_loop_initialized",
        "nc_solver.c",
        "    *o = (nc_ik_options){0};\n    o->max_iterations = 256;",
        "    o->max_iterations = 256;",
    ),
    "reset_counts_one": (
        "solve_reset",
        "reset_iterations",
        "nc_solver.c",
        "    *out = (nc_ik_result){0};\n    out->status = NC_IK_INVALID;",
        "    *out = (nc_ik_result){.iterations = 1};\n    out->status = NC_IK_INVALID;",
    ),
    # The last pass marks the full budget, so the count can reach it.
    "solve_iterations_strict": (
        "nc_ik_solve",
        "solve_iterations",
        "nc_solver.c",
        (
            "        out->iterations == 0 || (o != \\null && out->iterations <= \\old(o->max_iterations));\n"
            "*/\nnc_ik_status nc_ik_solve("
        ),
        (
            "        out->iterations == 0 || (o != \\null && out->iterations < \\old(o->max_iterations));\n"
            "*/\nnc_ik_status nc_ik_solve("
        ),
    ),
    "fast_iterations_strict": (
        "nc_ik_solve_fast",
        "fast_iterations",
        "nc_solver.c",
        (
            "    ensures fast_iterations: out != \\null ==>\n"
            "        out->iterations == 0 || (o != \\null && out->iterations <= \\old(o->max_iterations));"
        ),
        (
            "    ensures fast_iterations: out != \\null ==>\n"
            "        out->iterations == 0 || (o != \\null && out->iterations < \\old(o->max_iterations));"
        ),
    ),
    # A write to an input on the null-result return breaks the frame there.
    "solve_kept_result": (
        "nc_ik_solve",
        "solve_inputs_kept",
        "nc_solver.c",
        "    if (!out)\n        return NC_IK_INVALID;\n    /* Validation reads",
        (
            "    if (!out) {\n        if (o)\n            ((nc_ik_options *)o)->damping = -1;\n"
            "        return NC_IK_INVALID;\n    }\n    /* Validation reads"
        ),
    ),
    "fast_kept_result": (
        "nc_ik_solve_fast",
        "fast_inputs_kept",
        "nc_solver.c",
        "    if (!out)\n        return NC_IK_INVALID;\n    /* The inputs are checked",
        (
            "    if (!out) {\n        if (o)\n            ((nc_ik_options *)o)->damping = -1;\n"
            "        return NC_IK_INVALID;\n    }\n    /* The inputs are checked"
        ),
    ),
    # The bound must be exported at each link: evaluate's, then the state's.
    "evaluate_bound_dropped": (
        "solve_evaluate",
        "evaluate_bounded",
        "nc_solver.c",
        "    ensures evaluate_bounded: \\result == 1 ==> *position <= 2e50 && *angle <= 2e30;\n",
        "",
    ),
    "state_bound_dropped": (
        "solve_record",
        "record_bounded",
        "nc_solver.c",
        "        \\is_finite(position) && 0 <= position && position <= 2e50 &&",
        "        \\is_finite(position) && 0 <= position &&",
    ),
    "tangent_unchecked": (
        "linearize_coefficient",
        "coefficient_real",
        "nc_solver.c",
        "if (isfinite(tangent) && fabs(tangent) >= 0.25 * theta)",
        "if (isfinite(tangent))",
    ),
    "trial_unclamped": (
        "solve_trial_entry",
        "trial_entry",
        "nc_solver.c",
        "    clamped = nc_clamp(q + step, lower, upper);\n",
        "    clamped = q + step;\n",
    ),
    "loose_entry_guard": (
        "scale_entry",
        "entry_guard",
        "nc_box.c",
        "if (!(fabs(value) <= BOX_L * pivot))",
        "if (!(fabs(value) <= 4.0 * BOX_L * pivot))",
    ),
    "unchecked_back_solution": (
        "back_start",
        "start_guard",
        "nc_box.c",
        "if (!(fabs(numerator) <= BOX_V * diagonal))",
        "if (!(fabs(numerator) <= 4.0 * BOX_V * diagonal))",
    ),
    "converged_without_bound": (
        "solve_converged",
        "converged_result",
        "nc_solver.c",
        "&position_bound, &angle_bound) &&\n          position_bound <= o->position_tolerance &&\n",
        "&position_bound, &angle_bound) &&\n",
    ),
    "divide_unguarded": (
        "ldl_divide",
        "strict_guard",
        "nc_solver.c",
        "        if (magnitude >= bound)\n            return 0;\n",
        "",
    ),
    "velocity_operands_swapped": (
        "jacobian_velocity",
        "u_error",
        "nc_solver.c",
        "    u = p - q;",
        "    u = q - p;",
    ),
    "column_store_shifted": (
        "jacobian_store_column",
        "value_5",
        "nc_solver.c",
        "    w->jacobian[5][i] = angular2;",
        "    w->jacobian[5][i] = angular1;",
    ),
    "column_rows_swapped": (
        "jacobian_write_column",
        "stored_column_1",
        "nc_solver.c",
        "    jacobian_store_column(w, i, linear0, angular0, linear1, angular1, linear2, angular2);",
        "    jacobian_store_column(w, i, linear0, angular0, linear2, angular1, linear1, angular2);",
    ),
    "velocity_axes_swapped": (
        "chan_jacobian_column",
        "computed_component_1",
        "nc_solver.c",
        "        linear1 = jacobian_velocity(axis2, axis0,",
        "        linear1 = jacobian_velocity(axis0, axis2,",
    ),
    # The converged pose needs the forward pass's trace of w->end.
    "converged_untraced": (
        "solve_converged",
        "converged_bound_traced",
        "nc_solver.c",
        "    requires converged_traced: fk_endpoint_trace(m,w->q+0,&w->end);\n",
        "",
    ),
    # The certificate is about the target, not the measured pose in its place.
    "converged_target_swapped": (
        "solve_converged",
        "converged_current",
        "nc_solver.c",
        "    if (!(nc_pose_error_bound(m, w->q, target, &w->end,",
        "    if (!(nc_pose_error_bound(m, w->q, &w->end, target,",
    ),
    "rhs_scale_swapped": (
        "chan_system",
        "rhs_equation",
        "nc_solver.c",
        "w->rhs[i] += w->jacobian[k][i] * w->error[k] * (k < 3 ? 1.0 : scale);",
        "w->rhs[i] += w->jacobian[k][i] * w->error[k] * (k < 3 ? scale : 1.0);",
    ),
    "step_box_unchecked": (
        "solve_step",
        "step_boxed_entries",
        "nc_solver.c",
        "if (nc_box_step_seeded(m->count, w, s->active_guess)) {",
        "if (nc_box_step_seeded(m->count, w, s->active_guess) || damping < 1e-6) {",
    ),
    "pivot_unchecked": (
        "chan_factorization",
        "column_pivot",
        "nc_solver.c",
        "if (!(pivot > 0.0) || !isfinite(pivot) || !isfinite(w->rhs[k]))",
        "if (!isfinite(pivot) || !isfinite(w->rhs[k]))",
    ),
    "factorization_skipped": (
        "chan_step",
        "chan_step_initialized",
        "nc_solver.c",
        "    return chan_factorization(w, n);",
        "    (void)chan_factorization(w, n);\n    return 1;",
    ),
    "rows_beyond_linear": (
        "jacobian_numeric_rows",
        "linear_column",
        "nc_solver.c",
        "      if (k < 3) {",
        "      if (k < 4) {",
    ),
    "motion_witness_halved": (
        "acceptance_budget",
        "acceptance_motion_witness",
        "nc_acceptance.c",
        "moved = nc_upper_mul(1.42108547152020037174224853515625e-14, fabs(q[i]));",
        "moved = nc_upper_mul(7.105427357601001858711242675781250e-15, fabs(q[i]));",
    ),
    # Accepting on the angle bound alone loses the position tolerance.
    "fast_accept_without_position": (
        "fast_accept",
        "converge_bounds",
        "nc_solver.c",
        "        position_bound <= o->position_tolerance &&\n        (o->position_only || angle_bound <= o->angle_tolerance)) {",
        "        (o->position_only || angle_bound <= o->angle_tolerance)) {",
    ),
    # A finished step may carry NUMERIC or NO_CONVERGENCE.
    "fast_finished_as_converged": (
        "nc_ik_solve_fast",
        "fast_converged_result",
        "nc_solver.c",
        "out->angle_error <= \\at(o->angle_tolerance,Pre)); */\n            return out->status;\n        }\n    }\n",
        "out->angle_error <= \\at(o->angle_tolerance,Pre)); */\n            return NC_IK_CONVERGED;\n        }\n    }\n",
    ),
    # A finished recheck reported as a step would run on past CONVERGED.
    "fast_step_continues_finished": (
        "fast_step",
        "step_continue",
        "nc_solver.c",
        "            return 1;\n        }\n        next = recheck.cost;",
        "            return 0;\n        }\n        next = recheck.cost;",
    ),
    # A numeric failure reported as a step would run the loop on past NUMERIC.
    "fast_step_failure_continues": (
        "fast_step",
        "step_continue",
        "nc_solver.c",
        "    if (!fast_domain(m, w)) {\n        solve_fail(out) /*@ ghost (m, target, o) */;\n        return 1;",
        "    if (!fast_domain(m, w)) {\n        solve_fail(out) /*@ ghost (m, target, o) */;\n        return 0;",
    ),
    # A step must hand on a cost the next pass can compare against.
    "fast_keep_unranged": (
        "fast_keep",
        "fast_keep_value",
        "nc_solver.c",
        "    requires keep_range: \\is_finite(value) && 0 <= value;\n",
        "",
    ),
    # A driver that misses the flag steps a finished solve again.
    "fast_driver_misses_finish": (
        "nc_ik_solve_fast",
        "fast_loop_out",
        "nc_solver.c",
        "        if (fast_step(m, target, o, w, out, &best, iteration)) {",
        "        if (fast_step(m, target, o, w, out, &best, iteration) == 2) {",
    ),
    # Frames of the helpers carved out of nc_ik_solve_fast: each fails once
    # the separation or the call it rests on is gone.
    "record_unseparated": (
        "fast_record",
        "record_links",
        "nc_solver.c",
        "    requires \\valid_read(w) && \\valid(out) && \\separated(out,w) && \\separated(out,m);",
        "    requires \\valid_read(w) && \\valid(out) && \\separated(out,m);",
    ),
    "keep_unseparated": (
        "fast_keep",
        "fast_keep_out",
        "nc_solver.c",
        "        \\separated(best,w) && \\separated(best,out);\n    requires keep_range:",
        "        \\separated(best,w);\n    requires keep_range:",
    ),
    "open_writes_q": (
        "fast_open",
        "open_out",
        "nc_solver.c",
        "static void fast_open(nc_ik_result *out)\n/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {\n    out->status = NC_IK_NO_CONVERGENCE;\n}\n",
        "static void fast_open(nc_ik_result *out)\n/*@ ghost (const nc_model *m, const nc_pose *target, const nc_ik_options *o) */ {\n    out->status = NC_IK_NO_CONVERGENCE;\n    out->q[0] = 1e300;\n}\n",
    ),
    "fail_writes_q": (
        "solve_fail",
        "fail_out",
        "nc_solver.c",
        "    out->status = NC_IK_NUMERIC;\n}\n",
        "    out->status = NC_IK_NUMERIC;\n    out->q[0] = 1e300;\n}\n",
    ),
    "chan_skipped": (
        "advance_chan",
        "advance_chan_step",
        "nc_solver.c",
        "    return chan_step(m, o, w, cost);",
        "    (void)chan_step(m, o, w, cost);\n    return 1;",
    ),
    "advance_unseparated": (
        "fast_advance",
        "advance_result_frame",
        "nc_solver.c",
        "    requires \\valid_read(out) && \\separated(out,w) && \\separated(out,m);",
        "    requires \\valid_read(out) && \\separated(out,m);",
    ),
    "evaluate_frame_unpremised": (
        "fast_evaluate",
        "fast_evaluate_result_frame",
        "nc_solver.c",
        "    ensures fast_evaluate_result_frame: \\forall nc_ik_result *r; \\valid_read{Pre}(r) &&\n        \\separated(r,w) && \\separated(r,e) && \\separated(r,m) && control_out_init{Pre}(r) &&",
        "    ensures fast_evaluate_result_frame: \\forall nc_ik_result *r; \\valid_read{Pre}(r) &&\n        \\separated(r,w) && \\separated(r,e) && \\separated(r,m) &&",
    ),
    "solve_evaluate_frame_unpremised": (
        "solve_evaluate",
        "evaluate_result_frame",
        "nc_solver.c",
        "    ensures evaluate_result_frame: \\forall nc_ik_result *r; \\valid_read{Pre}(r) &&\n        \\separated(r,w) && \\separated(r,e) && \\separated(r,m) && control_out_init{Pre}(r) &&",
        "    ensures evaluate_result_frame: \\forall nc_ik_result *r; \\valid_read{Pre}(r) &&\n        \\separated(r,w) && \\separated(r,e) && \\separated(r,m) &&",
    ),
    "errors_cache_unrequired": (
        "evaluate_errors",
        "errors_cache_kept",
        "nc_solver.c",
        "    requires errors_cache_init: fk_cache_initialized(w,n);\n",
        "",
    ),
    "cost_cache_unrequired": (
        "evaluate_cost",
        "cost_cache_kept",
        "nc_solver.c",
        "    requires cost_cache_init: fk_cache_initialized(w,n);\n",
        "",
    ),
    "whole_end_unrequired": (
        "evaluate_whole_end",
        "members_whole",
        "nc_solver.c",
        "/@ requires \\valid(w) && \\initialized(w->end.r+(0..8)) && \\initialized(w->end.p+(0..2));",
        "/@ requires \\valid(w) && \\initialized(w->end.r+(0..8));",
    ),
    # evaluate_cache itself rests on the ghost calls' postconditions; their
    # preconditions are where a missing forward pass shows.
    "evaluate_cache_unforwarded": (
        "evaluate",
        "members_from_whole",
        "nc_solver.c",
        "    evaluate_forward(m, q, w);\n    /*@ ghost Forwarded: ; */",
        "    /*@ ghost Forwarded: ; */",
    ),
    "cache_whole_unrequired": (
        "fast_cache_whole",
        "cache_whole",
        "nc_solver.c",
        "   requires \\forall integer j; 0 <= j < n ==>\n       \\initialized(w->links[j].r+(0..8)) && \\initialized(w->links[j].p+(0..2));\n   requires",
        "   requires",
    ),
    "record_links_unrebuilt": (
        "fast_step",
        "fast_recorded_ready",
        "nc_solver.c",
        "        /*@ ghost fast_cache_whole(w, m->count); */\n",
        "",
    ),
}


# Lemma stages stated only for the batch, whose functions are not proved.
BATCH_STAGES = {
    "result-options",
    "prefix-values",
    "prefix-converged",
    "prefix-bounded",
    "prefix-init",
    "rest-values",
    "rest-bounded",
    "rest-init",
    "rest-counts",
    "rest-trans",
    "mask-clear",
    "mask-cleared",
    "rest-sub",
    "rest-converged",
    "kept-result-forward",
    "batch-model-init",
}


def batch_reach(reached, functions):
    """Batch functions in the closure, and batch stages a proved recipe uses."""
    names = sorted(name for name in reached if "batch" in name)
    stages = sorted(
        {stage for recipe in functions.values() for stage in recipe.active}
        & BATCH_STAGES
    )
    return names, stages


def call_closure(args, build):
    graph = build / "calls.dot"
    sources = sorted((CORE / "src").glob("*.c"))
    with (build / "calls.log").open("w") as stream:
        subprocess.run(
            [
                args.frama_c,
                f"-cpp-extra-args=-I{CORE / 'include'} -I{CORE / 'src'}",
                *map(str, sources),
                "-generated-spec-mode",
                "safe",
                "-cg",
                str(graph),
                "-cg-roots",
                ",".join(ROOTS),
            ],
            check=True,
            stdout=stream,
            stderr=subprocess.STDOUT,
            timeout=300,
        )
    calls = {}
    for caller, callee in re.findall(
        r'"UV (\w+) \(\d+\)" -> "UV (\w+) \(\d+\)"', graph.read_text()
    ):
        calls.setdefault(caller, set()).add(callee)
    reached, pending = set(), list(ROOTS)
    while pending:
        name = pending.pop()
        if name not in reached:
            reached.add(name)
            pending.extend(calls.get(name, ()))
    return reached


# Property names bound to a strategy that occur in more than one function, by
# intent: a binding is by bare name, so it applies in every function where the
# name occurs. A collision missing from here, or an entry that no longer
# matches the sources, fails before any prover runs.
SHARED_BINDINGS = {
    "acceptance_complete_trace": ("acceptance_budget", "nc_pose_error_bound"),
    "advance_step_finite": ("fast_advance", "walk_advance"),
    "aggregate_initialized": ("fk_store_link", "motion", "nc_rodrigues", "pose_store"),
    "call_result": ("batch_solve_call", "check_pair"),
    "evaluate_traced": ("evaluate", "solve_evaluate"),
    "fk_frame_initialization": (
        "fk_store_link",
        "nc_compose",
        "nc_normalize_axis",
        "nc_rotate",
        "pose_store",
        "vector3_store",
    ),
    "fk_frame_numeric": (
        "fk_store_link",
        "nc_compose",
        "nc_normalize_axis",
        "nc_rotate",
        "pose_store",
        "vector3_store",
    ),
    "motion_frame_initialization": ("motion", "nc_pose_identity", "nc_rodrigues"),
    "motion_frame_numeric": ("motion", "nc_pose_identity", "nc_rodrigues"),
    "pair_ready": ("check_pair", "nc_pair_projection"),
    "pair_second_ready": ("check_scene_pair", "shapes_collide_with_budget"),
    "placed_world": ("lowest_point", "walk_place"),
    "rotation_residual_budget_margin": (
        "acceptance_subtraction_step",
        "nc_pose_error_bound",
    ),
    "side_high": ("check_pair", "walk_side"),
    "side_low": ("check_pair", "walk_side"),
    "step_model": ("check_solution", "walk_place"),
}

CLAUSE = re.compile(
    r"\b(?:requires|ensures|assert|check|invariant)\s+([A-Za-z_]\w*)\s*:(?!:)"
)
DEFINITION = re.compile(r"^[A-Za-z_][\w \*]*?\b([A-Za-z_]\w*)\s*\(")
PROOF = re.compile(r"/\*@\s*proof\s+(\w+)\s*:(.*?)\*/", re.DOTALL)
PIECE = re.compile(r'/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\])*"', re.DOTALL)


def clause_functions(text):
    """Map each named ACSL clause of a C file to the functions it occurs in.

    A clause inside a function body belongs to that function; a clause in a
    contract before a definition belongs to the next function defined. Brace
    depth is counted on the code outside comments and strings.
    """
    sites, depth, current, pending, start = {}, 0, None, [], 0
    pieces = []
    for m in PIECE.finditer(text):
        pieces += [(False, text[start : m.start()]), (m[0].startswith("/"), m[0])]
        start = m.end()
    pieces.append((False, text[start:]))
    for comment, piece in pieces:
        if comment:
            names = CLAUSE.findall(piece) if piece[:3] in ("/*@", "//@") else []
            if depth > 0:
                for name in names:
                    sites.setdefault(name, set()).add(current)
            else:
                pending += names
            continue
        for line in piece.split("\n"):
            if depth == 0:
                definition = DEFINITION.match(line)
                if definition and not line.rstrip().endswith(";"):
                    current = definition[1]
            opened = line.count("{")
            if depth == 0 and opened and current:
                for name in pending:
                    sites.setdefault(name, set()).add(current)
                pending = []
            depth += opened - line.count("}")
    return sites


def binding_collisions():
    """Bound names whose functions differ from SHARED_BINDINGS."""
    sites = {}
    for path in [*CORE.glob("src/*.[ch]"), *CORE.glob("include/*.h")]:
        for name, found in clause_functions(path.read_text()).items():
            sites.setdefault(name, set()).update(found)
    bound = set()
    for path in sorted((HERE / "strategies").glob("*.c")):
        for proof in PROOF.finditer(path.read_text()):
            bound.update(n for n in re.split(r"[\s,;]+", proof[2]) if n)
    bad = {}
    for name in sorted(bound):
        found = tuple(sorted(sites.get(name, ())))
        if len(found) > 1 and SHARED_BINDINGS.get(name) != found:
            bad[name] = found
    for name, recorded in SHARED_BINDINGS.items():
        if tuple(sorted(sites.get(name, ()))) != recorded or name not in bound:
            bad[name] = tuple(sorted(sites.get(name, ())))
    return bad


def control_sites(functions, stages):
    """Names of the controls whose mutation site does not occur exactly once.

    Checked as fk.snapshot will see each file, before any prover runs, so that
    a stale site fails in seconds rather than at the end of the replay.
    """
    paths = [*CORE.glob("src/*.[ch]"), *CORE.glob("include/*.h")]
    bad = []
    controls = [
        (name, functions[function].active, mutation)
        for name, (function, _, *mutation) in CONTROLS.items()
        if function in functions
    ] + [
        (name, stages[stage][1].active, mutation)
        for name, (stage, _, *mutation) in LEMMA_CONTROLS.items()
    ]
    for name, active, (file, site, _) in controls:
        texts = [
            fk.LEMMA.sub(
                lambda m, active=active: (
                    f"{m[1]}{'' if m[2] in active else 'check '}lemma {m[2]}"
                ),
                path.read_text(),
            )
            for path in paths
            if path.name == file
        ]
        if len(texts) != 1 or texts[0].count(site) != 1:
            bad.append(name)
    return bad


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--limit", type=int, default=3600, help="seconds per WP run")
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/solver"))
    parser.add_argument(
        "--only", nargs="*", help="development: run only these functions"
    )
    parser.add_argument(
        "--functions",
        nargs="+",
        help="run all lemma stages and only these functions, as evidence for proof/check.py",
    )
    parser.add_argument(
        "--lemmas",
        action="store_true",
        help="run only the lemma stages, as evidence for proof/check_lemmas.py",
    )
    parser.add_argument(
        "--open",
        nargs="+",
        default=[],
        help="functions NOT proved yet: left out of the run and named in the report, which then passes on the rest",
    )
    args = parser.parse_args()
    args.why3_config = args.why3_config.resolve(strict=True)
    build = args.build.resolve()
    build.mkdir(parents=True)
    inputs = [
        Path(__file__).resolve(),
        HERE / "check_fk_budget.py",
        args.why3_config,
        HERE / "fk-proof-scope.json",
        *sorted((CORE / "src").glob("*.[ch]")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
        CORE / "proof/gappa.py",
        CORE / "proof/gappa_ieee.drv",
    ]
    before = {str(path): fk.sha256(path) for path in inputs}

    stages, forward_lemmas = fk.lemma_plan()
    stages = {**stages, **solver_stages()}
    functions = {**fk.function_plan(forward_lemmas), **solver_plan()}
    reached = call_closure(args, build)
    batch_names, batch_stages = batch_reach(reached, functions)
    if batch_names or batch_stages:
        raise ValueError(
            f"Proved functions reach unproved batch contracts: {batch_names} {batch_stages}"
        )
    functions = {name: recipe for name, recipe in functions.items() if name in reached}
    missing = reached - {*functions, *EXTERNAL}
    if missing:
        raise ValueError(f"No recipe for {sorted(missing)}")
    collisions = binding_collisions()
    if collisions:
        raise ValueError(
            f"Strategy binding by a name shared across functions: {collisions}"
        )
    bad = control_sites(functions, stages)
    if bad:
        raise ValueError(f"Control site missing or repeated: {bad}")
    if args.only:
        functions = {name: functions[name] for name in args.only}
    if args.functions:
        functions = {name: functions[name] for name in args.functions}
    if args.lemmas:
        functions = {}
    unknown = set(args.open) - set(functions)
    if unknown and not (args.only or args.functions or args.lemmas):
        raise ValueError(f"--open names no function of the run: {sorted(unknown)}")
    plan = functions
    functions = {name: recipe for name, recipe in plan.items() if name not in args.open}

    results, proved_lemmas = {}, set()
    needed = set().union(*(recipe.active for recipe in functions.values()))
    for name, (lemmas, recipe) in stages.items():
        if not needed and args.only:
            break
        key = f"lemmas-{name}"
        result = fk.run(args, build / key, recipe, properties=lemmas)
        if set(recipe.active) - proved_lemmas:
            result["passed"] = False
            result["unproved_hypotheses"] = sorted(set(recipe.active) - proved_lemmas)
        if result["passed"]:
            proved_lemmas.update(lemmas)
        results[key] = result
        print(key, result["proved"], "of", result["goals"], flush=True)
    for name, recipe in functions.items():
        result = fk.run(args, build / name, recipe, name)
        if set(recipe.active) - proved_lemmas:
            result["passed"] = False
            result["unproved_hypotheses"] = sorted(set(recipe.active) - proved_lemmas)
        results[name] = result
        print(name, result["proved"], "of", result["goals"], flush=True)

    controls = {}
    for name, (function, prop, *mutation) in CONTROLS.items():
        if args.only or args.lemmas or args.functions:
            break
        if function in args.open:
            continue
        recipe = replace(functions[function])
        result = fk.run(args, build / name, recipe, function, (prop,), mutation)
        result["rejected"] = (
            result["clean"]
            and result["selected"]
            and result["proved"] < result["goals"]
        )
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    for name, (stage, lemma, *mutation) in LEMMA_CONTROLS.items():
        if args.only or args.lemmas or args.functions:
            break
        result = fk.run(
            args, build / name, stages[stage][1], properties=(lemma,), mutation=mutation
        )
        result["rejected"] = (
            result["clean"]
            and result["selected"]
            and result["proved"] < result["goals"]
        )
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    stated = {
        name
        for path in [*(CORE / "src").glob("*.[ch]"), *(CORE / "include").glob("*.h")]
        for _, name in fk.LEMMA.findall(path.read_text())
    }
    staged = set().union(*(lemmas for lemmas, _ in stages.values()))
    unchanged = before == {str(path): fk.sha256(path) for path in inputs}
    passed = (
        not args.only
        and unchanged
        and bool(results)
        and all(result["passed"] for result in results.values())
        and all(result["rejected"] for result in controls.values())
    )
    report = {
        "passed": passed,
        "lemmas_only": args.lemmas,
        "functions_only": sorted(args.functions or ()),
        "not_proved": sorted(args.open),
        "scope": __doc__,
        "source_unchanged": unchanged,
        "external_functions": sorted(EXTERNAL),
        "unstaged_lemmas": sorted(stated - staged),
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"nc_ik_solve proofs: {proved} of {goals} goals; passed={passed}")
    if args.open:
        print(
            f"NOT proved and left out, so nc_ik_solve is NOT proved end to end: {sorted(args.open)}"
        )
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
