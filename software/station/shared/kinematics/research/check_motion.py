"""Replay the motion-check proofs that exist so far.

Covered: the by-value sample evidence (strategies/motion-sample-experiment.c states
the FK trace of one sample by value and shows that it survives a second nc_fk call
that overwrites the link poses; placement_value_experiment restates a shape placement,
budget chain included, over those values; motion_interval states Lean IntervalCertified
and motion_interval_parts derives it from the parts) and the contracts of the nc_motion.c helpers and
nc_collision.c wrappers listed in FUNCTIONS. It relies on the contract of nc_fk,
whose proof is recorded in fk-proof-scope.json and is not replayed here.
nc_motion_check itself is not proved, nor are check_pair and walk_place: --check-pair-sampling
replays the property groups of those two; none of the stated properties is open.
"""

import argparse
import hashlib
import json
import re
import subprocess
import time
from pathlib import Path

import gen_shape_apart

HERE = Path(__file__).resolve().parent
CORE = HERE.parent
EXPERIMENT = HERE / "strategies/motion-sample-experiment.c"
SAMPLE = (HERE / "strategies/motion-sample.c", "sample_default")
MOTION = (HERE / "strategies/motion-check.c", "motion_default")
# check_pair and the MotionKept lemmas also use the sampling strategies.
PAIR = (
    (
        HERE / "strategies/motion-check.c",
        HERE / "strategies/motion-sample.c",
        EXPERIMENT,
    ),
    "motion_default",
)
# The walk helpers of check_pair give the provers a longer first try.
WALK = (PAIR[0], "helper_default")
MOTION_SOURCE = CORE / "src/nc_motion.c"
COLLISION_SOURCE = CORE / "src/nc_collision.c"
FUNCTIONS = {
    "motion_links": SAMPLE,
    "sample_value_experiment": SAMPLE,
    "placement_value_experiment": SAMPLE,
    "upper_gap": MOTION,
    "path_add": MOTION,
    "path_value": MOTION,
    "sample_path": MOTION,
    "bound_travel": MOTION,
    "moves": MOTION,
    "certified_end": MOTION,
    "local_direction": MOTION,
    "round_end": MOTION,
    "round_point": MOTION,
    "cylinder_radial": MOTION,
    "cylinder_coordinate": MOTION,
    "cylinder_point": MOTION,
    "convex_point": MOTION,
    "world_point": MOTION,
    "shape_point": MOTION,
    "lowest_point": MOTION,
    "difference_point": MOTION,
    "projected_gap": MOTION,
    "unit_component": MOTION,
    "search_difference": MOTION,
    "search_product": MOTION,
    "search_sum": MOTION,
    "search_moved": MOTION,
    "search_gap": MOTION,
    "scale_direction": MOTION,
    "copy_best": MOTION,
    "copy_start": MOTION,
    "set_vector": MOTION,
    "difference_vector": MOTION,
    "move_vector": MOTION,
    "step_fraction": MOTION,
    "search_done": MOTION,
    "find_direction": MOTION,
    "pair_gap": MOTION,
    "overlap_axis": MOTION,
    "overlap_length": MOTION,
    "turn_quotient": MOTION,
    "turn_component": MOTION,
    "overlap_turn": MOTION,
    "overlap_try": MOTION,
    "overlap_aim": MOTION,
    "least_overlap": MOTION,
    "interval_certified": MOTION,
    "walk_side": WALK,
    "walk_direction": WALK,
    "walk_contact": WALK,
    "walk_advance": WALK,
    "pick_rows": MOTION,
    "placed_side": MOTION,
    "direction_flat": MOTION,
    "link_apart": MOTION,
    "link_valid": MOTION,
    "base_valid": MOTION,
    "pose_base": MOTION,
    "joints_from": MOTION,
    "joints_pose_apart_of": MOTION,
    "joints_pair_apart_of": MOTION,
    "joints_value_apart_of": MOTION,
    "path_cells_apart_of": MOTION,
    "shape_init_of": MOTION,
    "walk_travel": MOTION,
    "overlap_store": MOTION,
    "direction_near_of": MOTION,
    "base_open": MOTION,
    "base_fold": MOTION,
    "base_apart_of": MOTION,
    "path_walk_apart_of": MOTION,
    "row_cells_apart_of": MOTION,
    "shape_cells_apart_of": MOTION,
    "inputs_cells_apart_of": MOTION,
    "flip_cells_of": MOTION,
    "walk_release": MOTION,
    "direction_near_fold": MOTION,
    "direction_widen": MOTION,
    "vec_open_64": MOTION,
    "vec_open_12": MOTION,
    "vec_open_4": MOTION,
    "vec_open_2": MOTION,
    "vec_fold_64": MOTION,
    "vec_fold_12": MOTION,
    "vec_fold_4": MOTION,
    "joints_links_apart_of": MOTION,
    "joints_path_apart_of": MOTION,
    "joints_cells_apart_of": MOTION,
    "nc_signed_upper_add": MOTION,
    "nc_place_shape": MOTION,
    "nc_pair_projection": MOTION,
}
# Call preconditions proved in a caller that is not otherwise proved: nc_motion_check
# passes check_pair the vertex arrays of the pair as ghost arguments.
CALLS = {"nc_motion_check": ("pair_vertices",)}
LEMMA_BLOCK = "/*@ axiomatic SampleValue {"
# check_pair is not proved as a whole, and neither is walk_place, the phase helper that
# takes one sample and places the pair: these runs, each on its own property list, are the
# evidence for the properties they name, and OPEN lists the ones that are stated but not
# proved, none at present. check_pair_head and check_pair_frame hold the facts of check_pair before and
# around the walk_place call, check_pair_shape_a and check_pair_shape_b the frame of each
# shape's cells across that call (about 20 minutes each; one run of both held twice the proof
# tree and reached the 6 GB cap when the machine was shared). The walk_place groups hold the asserts of the
# sample and the placements, split so that each run stays under about 4.5 GB, the walk group
# carries the walk state across the same calls, and walk_place_ensures its postconditions,
# which rest on its preconditions, proved at the call in check_pair by check_pair_calls.
CHECK_PAIR_SAMPLING = {
    "check_pair_head": (
        "check_pair",
        (
            "pair_order",
            "pair_still",
            "pair_ready",
            "pair_cells",
            "pair_fk_apart",
            "pair_shape_fk_apart",
            "pair_model_walk_apart",
            "pair_links_walk_apart",
            "pair_shape_walk_apart",
            "pair_shape_out_apart",
            "sample_path_iter",
            "iter_inputs",
            "iter_apart",
            "iter_out_apart",
            "iter_count",
            "iter_layout",
            "sample_init_iter",
            "pair_walk_fk_apart",
            "iter_cells",
        ),
    ),
    "check_pair_frame": (
        "check_pair",
        (
            "pair_shape_start",
            "pair_shape_cells_start",
            "pair_shape_apart",
            "pick_start",
            "pick_shapes",
            "iter_distinct",
            "iter_pick",
            "iter_rows_valid",
            "iter_rows_apart",
            "place_apart",
            "place_state",
            "walk_contact_state",
        ),
    ),
    "check_pair_shape_a": (
        "check_pair",
        ("place_shape_a",),
    ),
    "check_pair_shape_b": (
        "check_pair",
        ("place_shape_b",),
    ),
    "check_pair_placed": (
        "check_pair",
        (
            "pair_link",
            "place_low_cells_0",
            "place_low_cells_1",
            "place_low_cells",
            "place_low_vertices",
            "place_low_parts",
            "place_rows_apart",
            "side_low",
            "side_high",
            "side_parts",
            "walk_shape_init",
            "walk_low_placed",
            "walk_high_placed",
            "walk_output",
            "walk_d_apart",
        ),
    ),
    "check_pair_calls": (
        "check_pair",
        (
            "call_tip_kept",
            "call_limits_kept",
            "call_model_pre",
            "call_model_ready",
            "call_model_cells",
            "call_path",
            "call_operands",
            "call_walk_apart",
            "call_result",
            "place_model",
            "place_path",
            "place_operands",
            "place_walk_apart",
            "place_shapes",
            "place_result",
        ),
    ),
    "check_pair_result": (
        "check_pair",
        (
            "step_out_start",
            "step_out_iter",
            "place_out_init",
            "place_out_state",
            "step_out_place",
            "step_s_place",
            "step_out_gap",
            "step_s_gap",
            "step_out_first",
            "step_s_first",
            "flip_s",
            "flip_done",
            "step_out_flip",
            "advance_out",
            "step_out_advance",
            "walk_out_init",
            "walk_counts",
            "walk_out",
            "walk_release",
        ),
    ),
    "check_pair_helpers": (
        "check_pair",
        (
            "call_gap_slots",
            "call_gap_ready",
            "direction_ready",
            "gap_ready",
            "gap_slots",
            "contact_ready",
            "iter_d_apart",
            "call_direction_d",
            "direction_in_5",
            "flat_in",
            "gap_d",
            "call_link_in",
            "link_valid_in",
            "call_base_in",
            "base_in",
            "call_direction_base",
            "direction_in_4",
        ),
    ),
    "walk_place_sampling": (
        "walk_place",
        (
            "seg_out_model",
            "out_layout",
            "sample_count",
            "sample_fk_cells",
            "sample_fk_ready",
            "sample_path_at",
            "fk_apart_walk",
            "fk_apart_start",
            "fk_apart_goal",
            "fk_apart_q",
            "fk_apart_s",
            "sample_layout",
            "seg_q_model",
            "seg_q_shape_fields",
            "seg_q_shape_vertices",
            "seg_q_shapes",
            "seg_fk_scalars",
            "seg_fk_origins",
            "seg_fk_axes",
            "seg_fk_model",
            "seg_fk_shape_vertices",
            "seg_fk_shapes",
            "sample_q_kept",
            "sample_ends_kept",
            "sample_path_fk",
            "step_model",
            "step_pair_shapes",
            "step_shapes",
            "sample_kept",
            "sample_shapes_kept",
            "sample_traced",
            "sample_path_frame",
            "sample_path_here",
            "sample_anchor",
            "sample_anchor_cells",
            "seg_fk_shape_fields",
            "sample_path_fk_kept",
            "sample_path_pre",
        ),
    ),
    "walk_place_placement": (
        "walk_place",
        (
            "place_q_apart",
            "low_layout",
            "placed_apart",
            "placed_high_range",
            "placed_copy_next",
            "placed_inputs",
            "placed_local",
            "placed_copy",
            "placed_traced",
            "placed_world",
            "placed_compose",
            "placed_budget",
            "placed_value",
            "sample_low_inputs",
            "sample_low",
            "step_high_model",
            "step_high_fields",
            "step_high_vertices",
            "step_high_pair",
            "step_high",
            "placed_links",
            "placed_link_hl",
            "placed_copy_link",
            "placed_index",
            "sample_high_inputs",
            "sample_high",
            "sample_low_world",
            "sample_low_kept",
            "seg_out_shapes",
        ),
    ),
    "walk_place_ensures": (
        "walk_place",
        (
            "place_status",
            "place_count",
            "place_fraction",
            "place_walk",
            "place_world",
            "place_link",
            "place_sample",
            "place_world_cells",
            "place_samples_init",
            "place_samples_bound",
            "place_contacts_kept",
            "place_release_kept",
            "place_out_state",
            "place_s",
        ),
    ),
    "walk_place_link": (
        "walk_place",
        (
            "place_links_init",
            "place_link_pre",
            "link_apart_in",
            "place_low_apart",
            "place_link_low",
            "place_high_apart",
            "place_link_init",
            "base_pose",
            "place_base",
        ),
    ),
    "check_pair_travel": (
        "check_pair",
        (
            "call_travel_1",
            "call_travel_2",
            "call_travel_6",
            "call_travel_10",
            "call_travel_12",
            "trip_in_1",
            "trip_in_2",
            "trip_in_6",
            "trip_in_10",
            "trip_in_12",
        ),
    ),
    "walk_place_walk": (
        "walk_place",
        (
            "place_walk_cells_apart",
            "place_fraction_apart",
            "place_samples_apart",
            "place_out_apart",
            "seg_out_walk",
            "seg_q_walk",
            "seg_fk_walk",
            "step_walk",
            "low_walk",
            "high_walk",
            "walk_iter_kept",
            "walk_iter_cells",
            "walk_iter_state",
        ),
    ),
}
# The joint facts that bound_travel reads, carried from the iteration head to its call:
# each callee states them again, and the store of the pair's radius is crossed with the
# joint cells set apart from it. The strategies of these two groups clear every fact of the
# context that does not bear on the joint cells, one occurrence a step, which takes more
# steps than the usual depth allows.
CHECK_PAIR_SAMPLING.update(
    {
        "walk_place_joints": (
            "walk_place",
            (
                "place_joints",
                "pose_apart_in",
                "pair_apart_in",
                "links_apart_in",
                "cells_apart_in",
                "path_apart_in",
            ),
        ),
        "check_pair_shape": (
            "check_pair",
            (
                "call_travel_3",
                "call_travel_4",
                "call_travel_8",
                "trip_in_3",
                "trip_in_4",
                "trip_in_8",
            ),
        ),
        "check_pair_walk_shapes": (
            "check_pair",
            ("walk_shapes",),
        ),
        "check_pair_step_place": (
            "check_pair",
            (
                "step_walk_place",
                "step_vec_place",
                "step_walk_direction",
                "step_vec_direction",
                "near_in",
                "near_first",
                "step_near_direction",
                "step_walk_gap",
                "step_vec_gap",
                "step_near_gap",
            ),
        ),
        "check_pair_step_cells": (
            "check_pair",
            (
                "open_in",
                "fold_cells",
                "fold_in",
                "step_cells_gap",
                "step_vec_travel",
                "step_d_overlap",
                "step_vec_overlap",
            ),
        ),
        "check_pair_step_contact": (
            "check_pair",
            (
                "widen_in",
                "step_walk_contact",
                "step_vec_contact",
                "step_walk_first",
                "step_vec_first",
            ),
        ),
        "check_pair_step_flip": (
            "check_pair",
            (
                "step_walk_flip",
                "step_vec_flip",
                "step_vec_advance",
            ),
        ),
        "check_pair_step_calls": (
            "check_pair",
            (
                "advance_in_1",
                "advance_in_2",
                "overlap_in_5",
                "walk_vectors",
            ),
        ),
        "check_pair_travel_slots": (
            "check_pair",
            (
                "travel_slots_low",
                "travel_slots_high",
            ),
        ),
        "check_pair_trip": (
            "check_pair",
            (
                "trip_in_7",
                "trip_in_13",
                "trip_in_low",
                "trip_in_high",
                "travel_shapes",
                "travel_output",
                "step_walk_travel",
                "overlap_in_1",
                "overlap_in_2",
                "overlap_in_3",
                "overlap_in_4",
                "overlap_in_6",
                "overlap_in_9",
            ),
        ),
        "check_pair_again": (
            "check_pair",
            (
                "again_shapes",
                "again_d",
                "step_walk_overlap",
                "gap_in_1",
                "gap_in_2",
                "gap_in_3",
                "gap_in_4",
                "gap_in_6",
            ),
        ),
        "check_pair_base": (
            "check_pair",
            (
                "rows_apart_in",
                "call_base_apart",
                "rows_open_in",
                "step_base_open",
                "gap_in_base",
                "step_base_gap",
                "trip_in_base",
                "step_base_travel",
                "overlap_in_base",
                "step_base_overlap",
                "contact_in_2",
            ),
        ),
        "walk_place_kept": (
            "walk_place",
            (
                "path_walk_in",
                "step_high_path",
                "high_path",
                "high_layout",
                "high_shapes",
                "step_end_model",
                "step_end_fields",
                "step_end_vertices",
                "step_end_pair",
                "step_end_path",
                "place_end_model",
                "place_end_shapes",
                "place_end_path",
                "place_end_kept",
                "place_kept",
            ),
        ),
        "check_pair_kept": (
            "check_pair",
            (
                "pair_kept",
                "iter_d_path",
                "iter_slots_path",
                "kept_iter",
                "kept_place",
                "call_direction_walk",
                "call_direction_path",
                "direction_in_path",
                "kept_direction",
                "gap_in_track",
                "kept_gap",
                "kept_travel",
                "overlap_in_track",
                "kept_overlap",
            ),
        ),
        "check_pair_track": (
            "check_pair",
            (
                "pair_track",
                "pair_snap",
                "contact_placed",
                "contact_in_track",
                "kept_contact",
                "kept_first",
                "first_shapes",
                "first_track",
                "first_snap",
                "release_in_1",
                "release_in_2",
                "release_in_3",
                "release_out",
                "release_track",
                "flip_shapes",
                "flip_hop",
                "kept_flip",
                "flip_snap",
                "flip_track",
                "advance_snap",
                "advance_in_track",
                "kept_advance",
                "walk_kept",
            ),
        ),
        "check_pair_contacts": (
            "check_pair",
            (
                "step_c_iter",
                "step_c_place",
                "step_c_gap",
                "step_c_travel",
                "step_c_overlap",
                "contact_in_3",
                "contact_in_6",
            ),
        ),
        "check_pair_calls": (
            "check_pair",
            (
                "gap_in_5",
                "gap_in_7",
                "gap_in_8",
                "gap_in_9",
                "gap_in_10",
                "direction_in_1",
                "direction_high",
                "direction_low",
                "direction_in_2",
                "direction_in_3",
                "direction_in_6",
                "direction_in_7",
                "contact_in_1",
                "contact_in_4",
                "contact_in_5",
                "overlap_in_7",
                "overlap_in_8",
                "advance_in_3",
                "advance_in_4",
                "advance_in_5",
            ),
        ),
        "check_pair_ensures": (
            "check_pair",
            (
                "step_s_iter",
                "walk_first",
                "walk_start",
                "walk_state",
                "pair_end",
                "pair_status",
                "pair_counts",
                "pair_fraction",
                "pair_release",
                "pair_clear",
            ),
        ),
        "check_pair_quality": (
            "check_pair",
            ("call_model_quality",),
        ),
        "check_pair_cells": (
            "check_pair",
            ("iter_shape_init", "shape_cells_in", "call_shapes"),
        ),
        "check_pair_operand_a": (
            "check_pair",
            ("call_shape_a",),
        ),
        "check_pair_operand_b": (
            "check_pair",
            ("call_shape_b",),
        ),
        "check_pair_path": (
            "check_pair",
            (
                "iter_path",
                "path_cells_in",
                "call_travel_path",
                "call_travel_11",
                "trip_in_11",
            ),
        ),
        "check_pair_joints": (
            "check_pair",
            (
                "joints_in",
                "iter_joints",
                "place_joints_in",
                "joints_place",
                "direction_in_8",
                "joints_direction",
                "gap_in_11",
                "joints_gap",
                "value_apart_in",
                "call_travel_joints",
                "call_travel_count",
                "call_travel_5",
                "trip_in_5",
                "call_travel_9",
                "trip_in_9",
            ),
        ),
    }
)
DEPTH = {
    "walk_place_joints": 400,
    "check_pair_joints": 400,
    "check_pair_path": 400,
    "check_pair_shape": 400,
    "check_pair_walk_shapes": 400,
    "check_pair_step_place": 400,
    "check_pair_step_cells": 400,
    "check_pair_step_contact": 400,
    "check_pair_step_flip": 400,
    "check_pair_step_calls": 400,
    "check_pair_travel_slots": 400,
    "check_pair_trip": 400,
    "check_pair_again": 400,
    "check_pair_base": 400,
    "check_pair_calls": 400,
    "check_pair_contacts": 400,
    "check_pair_kept": 400,
    "check_pair_track": 400,
    "walk_place_kept": 400,
    "check_pair_ensures": 400,
    "check_pair_quality": 400,
    "check_pair_cells": 400,
    "check_pair_operand_a": 400,
    "check_pair_operand_b": 400,
}
# The run time limit of a group whose replay takes longer than the hour the others are allowed.
GROUP_LIMITS = {
    "check_pair_path": 7200,
    "check_pair_operand_a": 7200,
    "check_pair_operand_b": 7200,
}
# Stated in check_pair and not proved: nothing. The walk_place call preconditions are
# restated as asserts at the iteration head (call_*), and the check_pair_calls group proves
# the call preconditions from them. The head asserts on the model and the shapes are proved
# by check_pair_quality (the model's quality, by motion_model_quality_kept),
# check_pair_cells (the shapes' cells initialized, read down to the function's entry, and
# the pair's shapes from a and b) and check_pair_operand_a and check_pair_operand_b (each
# shape's operand facts; about an hour each). The result fields are carried as
# walk_out_state from step to step of an iteration (check_pair_result). bound_travel's call
# preconditions are proved by check_pair_travel, check_pair_joints, check_pair_path and
# check_pair_shape.
OPEN = {}
# The proved properties of the groups that rest on an open one, by the open property.
ASSUMING_OPEN = {}
# Each mutation must leave the named property unproved. Properties are proved from the
# others, so each control names the first one its mutation breaks.
CONTROLS = {
    "shape_whole_from_kind": (
        MOTION_SOURCE,
        MOTION,
        "shape_init_of",
        "shape_whole_out",
        "  /@ requires shape_cells_in: shape_fields_init(s);\n",
        "  /@ requires shape_cells_in: \\initialized(&s->kind);\n",
    ),
    "shape_whole_uncalled": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_shape_a",
        "        /*@ ghost shape_init_of((nc_shape *)a); */\n",
        "",
    ),
    "shape_cells_next_shape": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "iter_shape_init",
        "              shape_fields_init((nc_shape*)b); */\n",
        "              shape_fields_init((nc_shape*)b+1); */\n",
    ),
    "trip_radius_unbounded": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "step_walk_travel",
        "    ensures trip_radius: \\initialized(&walk->pair.radius) && walk->pair.radius == radius &&\n      \\is_finite(walk->pair.radius) && 0 <= walk->pair.radius <= 5e6;\n",
        "    ensures trip_radius: \\initialized(&walk->pair.radius) && walk->pair.radius == radius;\n",
    ),
    "trip_slot_unrequired": (
        MOTION_SOURCE,
        MOTION,
        "walk_travel",
        "trip_stored_low",
        "      motion_slot(&walk->low,&walk->pair.radius) && motion_slot(&walk->low,&walk->pair.rate) &&\n",
        "      motion_slot(&walk->low,&walk->pair.rate) &&\n",
    ),
    "keep_slot_unrequired": (
        MOTION_SOURCE,
        MOTION,
        "overlap_store",
        "keep_placed_low",
        "    requires keep_in_low: motion_placed(low) && motion_ready(low) && motion_slot(low,sum);\n",
        "    requires keep_in_low: motion_placed(low) && motion_ready(low);\n",
    ),
    "contact_least_unwritten": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "step_walk_contact",
        "    ensures contact_written: \\result == 1 ==> \\initialized(&walk->contact) &&\n      \\initialized(&walk->least) && \\is_finite(walk->least);\n",
        "",
    ),
    "trip_base_unseparated": (
        MOTION_SOURCE,
        MOTION,
        "walk_travel",
        "trip_rows",
        "    requires trip_in_base: base_rows(base) && \\separated(base+(0..8),walk);\n",
        "    requires trip_in_base: base_rows(base);\n",
    ),
    "gap_base_unseparated": (
        MOTION_SOURCE,
        MOTION,
        "pair_gap",
        "pair_gap_base",
        "      \\separated(base+(0..8),sum) && \\separated(base+(0..8),radius));\n",
        "      \\separated(base+(0..8),radius));\n",
    ),
    "overlap_base_unseparated": (
        MOTION_SOURCE,
        MOTION,
        "least_overlap",
        "overlap_rows",
        "      \\separated(base+(0..8),sum) && \\separated(base+(0..8),d+(0..2)));\n",
        "      \\separated(base+(0..8),sum));\n",
    ),
    "direction_base_unseparated": (
        MOTION_SOURCE,
        WALK,
        "walk_direction",
        "direction_base",
        "    requires direction_in_4: walk_base((double*)base) && \\separated(base+(0..8),walk);\n",
        "    requires direction_in_4: walk_base((double*)base);\n",
    ),
    "base_apart_uncalled": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_base_apart",
        "        /*@ ghost base_apart_of(w, walk.low.shape->link, out); */\n",
        "",
    ),
    "contacts_bound_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "contact_in_6",
        "                /*@ assert step_c_overlap: out->contacts < 4294967295u; */\n",
        "",
    ),
    "place_kept_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_place",
        (
            "    ensures place_kept: \\result == 1 ==> motion_inputs_kept{Post,Pre}((nc_model*)m,(double*)start,\n"
            "      (double*)goal,(nc_shape*)\\old(walk->low.shape),(nc_shape*)\\old(walk->high.shape));\n"
        ),
        "",
    ),
    "direction_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_direction",
        (
            "    ensures direction_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,\n"
            "      (nc_shape*)\\old(walk->low.shape),(nc_shape*)\\old(walk->high.shape));\n"
        ),
        "",
    ),
    "gap_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_gap",
        (
            "/*@ ensures pair_gap_inputs: track != 0 ==> motion_inputs_kept{Post,Pre}(m,start,goal,\n"
            "      (nc_shape*)low->shape,(nc_shape*)high->shape);\n"
        ),
        "/*@ ensures pair_gap_inputs: \\true;\n",
    ),
    "trip_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_travel",
        (
            "    ensures trip_inputs: motion_inputs_kept{Post,Pre}((nc_model*)m,(double*)start,(double*)goal,\n"
            "      (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape);\n"
        ),
        "",
    ),
    "overlap_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_overlap",
        (
            "/*@ ensures overlap_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,\n"
            "      (nc_shape*)low->shape,(nc_shape*)high->shape);\n"
        ),
        "/*@ ensures overlap_inputs: \\true;\n",
    ),
    "path_walk_uncalled": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "step_end_path",
        "    /*@ ghost path_walk_apart_of((double *)start, (double *)goal, walk); */\n",
        "",
    ),
    "gap_track_unseparated": (
        MOTION_SOURCE,
        MOTION,
        "pair_gap",
        "cells_range_in",
        "    requires gap_in_track: track != 0 ==> m->count <= 16 && \\separated(sum,m) && \\separated(radius,m) &&\n",
        "    requires gap_in_track: track != 0 ==> m->count <= 16 && \\separated(radius,m) &&\n",
    ),
    "contact_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_contact",
        (
            "    ensures contact_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,\n"
            "      (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape);\n"
        ),
        "",
    ),
    "advance_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "kept_advance",
        (
            "    ensures advance_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,\n"
            "      (nc_shape*)walk->low.shape,(nc_shape*)walk->high.shape);\n"
        ),
        "",
    ),
    "release_inputs_unstated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "flip_hop",
        (
            "    ensures release_inputs: motion_inputs_kept{Post,Pre}(m,start,goal,low,high);\n"
        ),
        "",
    ),
    "track_unstated_at_entry": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "first_track",
        (
            "    /*@ assert pair_track: walk_track{Pre}((nc_model*)m,(double*)start,(double*)goal,gl,gh,&walk,out); */\n"
        ),
        "",
    ),
    "snap_unstated_at_entry": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "first_snap",
        ("    /*@ assert pair_snap: shape_snaps{Pre}(gl,kl,nl,vl,gh,kh,nh,vh); */\n"),
        "",
    ),
    "release_track_unrequired": (
        MOTION_SOURCE,
        MOTION,
        "walk_release",
        "flip_cells_in",
        (
            "    requires release_track: walk_track(m,start,goal,low,high,walk,out) &&\n"
            "      shape_snaps(low,kl,nl,vl,high,kh,nh,vh);\n"
        ),
        "",
    ),
    "near_without_first": (
        MOTION_SOURCE,
        MOTION,
        "direction_near_of",
        "near_out",
        "     requires near_first: first == 1 ==> contact == 0;\n",
        "",
    ),
    "overlap_direction_unfolded": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "overlap_in_5",
        "                /*@ ghost vec_fold_4(d); */\n",
        "",
    ),
    "place_count_without_floor": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "pair_counts",
        "      (\\result == 0 && \\old(out->samples) <= out->samples <= \\old(out->samples) + 1);\n",
        "      (\\result == 0 && out->samples <= \\old(out->samples) + 1);\n",
    ),
    "place_fraction_maybe_infinite": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "pair_fraction",
        "    ensures place_fraction: \\initialized(&out->fraction) && \\is_finite(out->fraction) &&\n",
        "    ensures place_fraction: \\initialized(&out->fraction) &&\n",
    ),
    "shapes_invariant_gap": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "walk_shapes",
        "          walk.low.shape->link < walk.high.shape->link;\n",
        "          walk.low.shape->link + 1 < walk.high.shape->link;\n",
    ),
    "shapes_link_gap": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_shapes",
        "        /*@ assert call_shapes: walk.low.shape->link < walk.high.shape->link &&\n",
        "        /*@ assert call_shapes: walk.low.shape->link + 1 < walk.high.shape->link &&\n",
    ),
    "quality_count_tighter": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_model_quality",
        "        /*@ assert call_model_quality: 1 <= m->count <= 16 && model_quality((nc_model*)m); */\n",
        "        /*@ assert call_model_quality: 1 <= m->count <= 15 && model_quality((nc_model*)m); */\n",
    ),
    "model_quality_without_tip": (
        MOTION_SOURCE,
        PAIR,
        None,
        "motion_model_quality_kept",
        "      motion_model_kept{B,A}(m) && fk_pose_numeric_equal{B,A}(\\at(&m->tip,A)) &&\n",
        "      motion_model_kept{B,A}(m) &&\n",
    ),
    "joint_quality_without_kind": (
        MOTION_SOURCE,
        PAIR,
        None,
        "motion_joint_quality_kept",
        "      \\at(j->kind,A) == \\at(j->kind,B) &&\n",
        "",
    ),
    "contact_init_unrequired": (
        MOTION_SOURCE,
        WALK,
        "walk_contact",
        "contact_init",
        "    requires contact_in_6: \\initialized(&out->contacts) && out->contacts < 4294967295u;\n",
        "    requires contact_in_6: out->contacts < 4294967295u;\n",
    ),
    # Not the requires: walk_place reads out->samples, and the RTE assertion of that read
    # gives the initialization on every path. The low world is written only when a sample
    # is placed, and walk_cells does not require it.
    "samples_init_on_world": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_samples_init",
        "    ensures place_samples_init: \\initialized(&out->samples);\n",
        "    ensures place_samples_init: \\initialized(&walk->low.world);\n",
    ),
    "out_state_dropped": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "step_out_place",
        "    ensures place_out_state: \\result == 1 ==> walk_out_state(out,s0,c0,rel0,r);\n",
        "",
    ),
    # Not the ensures: without it step_out_advance still closes, by peeling walk_advance's
    # havoc of walk->s and walk->least in about 25 minutes instead of by Qed. Dropping the whole
    # state from the requires gave no verdict in 1800 s; only r is dropped, so that one field
    # fails.
    "advance_release_unrequired": (
        MOTION_SOURCE,
        WALK,
        "walk_advance",
        "advance_out_state",
        "    requires advance_out: \\separated(walk,out) && walk_out_state(out,s0,c0,rel0,r);\n",
        "    requires advance_out: \\separated(walk,out) && walk_out_state(out,s0,c0,rel0,0.0);\n",
    ),
    "flip_release_past_one": (
        MOTION_SOURCE,
        MOTION,
        "walk_release",
        "flip_value",
        "    release = fmax(out->release, walk->s);\n",
        "    release = fmax(out->release, 2.0);\n",
    ),
    "direction_ready_unrequired": (
        MOTION_SOURCE,
        WALK,
        "walk_direction",
        "direction_ready_low",
        "    requires direction_ready: motion_ready(&walk->low) && motion_ready(&walk->high);\n",
        "    requires direction_ready: motion_ready(&walk->high);\n",
    ),
    "contact_ready_unrequired": (
        MOTION_SOURCE,
        WALK,
        "walk_contact",
        "contact_ready_low",
        "    requires contact_ready: motion_ready(&walk->low) && motion_ready(&walk->high);\n",
        "    requires contact_ready: motion_ready(&walk->high);\n",
    ),
    "place_s_dropped": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "step_s_place",
        "    ensures place_s: walk_s_state(walk);\n",
        "",
    ),
    "walk_place_release_written": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_release_kept",
        "    out->fraction = walk->s;\n",
        "    out->fraction = walk->s;\n    out->release = 2.0;\n",
    ),
    "entry_contacts_shifted": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "step_out_start",
        "        uint32_t c0 = out->contacts;\n",
        "        uint32_t c0 = out->contacts + 1;\n",
    ),
    "out_init_without_samples": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_result",
        "        loop invariant walk_out_init: \\initialized(&out->fraction) && \\initialized(&out->samples) &&\n",
        "        loop invariant walk_out_init: \\initialized(&out->fraction) &&\n",
    ),
    "pick_rows_crossed": (
        MOTION_SOURCE,
        MOTION,
        "pick_rows",
        "pick_result",
        "    if (t)\n      return y;\n    return x;\n",
        "    if (t)\n      return x;\n    return y;\n",
    ),
    "place_links_kept_unguarded": (
        COLLISION_SOURCE,
        MOTION,
        "nc_place_shape",
        "place_links_kept",
        "        \\separated(allowance+(0..1),&w->links[k]) && \\at(\\initialized(&w->links[k]),Pre) ==>\n",
        "        \\at(\\initialized(&w->links[k]),Pre) ==>\n",
    ),
    "pose_base_unchecked": (
        MOTION_SOURCE,
        MOTION,
        "pose_base",
        "base_ready",
        "  /@ requires base_pose: \\initialized(p) && pose_quality(p);\n",
        "  /@ requires base_pose: \\initialized(p);\n",
    ),
    "link_apart_unseparated": (
        MOTION_SOURCE,
        MOTION,
        "link_apart",
        "link_apart_out",
        "  /@ requires link_apart_in: \\separated(w->links+(0..15),k) && 0 <= j < 16;\n",
        "  /@ requires link_apart_in: 0 <= j < 16;\n",
    ),
    "place_base_uncalled": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_base",
        "    /*@ ghost\n      if (walk->low.shape->link >= 0)\n        pose_base(&w->links[walk->low.shape->link]);\n    */\n",
        "",
    ),
    "base_valid_uncelled": (
        MOTION_SOURCE,
        MOTION,
        "base_valid",
        "base_out",
        "  /@ requires base_in: b == \\null || (walk_base_cells(b) && \\valid_read(b+(0..8)) &&\n",
        "  /@ requires base_in: b == \\null || (\\valid_read(b+(0..8)) &&\n",
    ),
    "link_valid_unbounded": (
        MOTION_SOURCE,
        MOTION,
        "link_valid",
        "link_valid_out",
        "  /@ requires link_valid_in: \\valid(w) && j < 16;\n",
        "  /@ requires link_valid_in: \\valid(w);\n",
    ),
    "walk_pair_init_dropped": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_2",
        (
            "        loop invariant walk_shape_init: \\initialized(&walk.low.shape) && "
            "\\initialized(&walk.high.shape) &&\n"
            "          \\initialized(&walk.pair.low) && \\initialized(&walk.pair.high);\n"
        ),
        (
            "        loop invariant walk_shape_init: \\initialized(&walk.low.shape) && "
            "\\initialized(&walk.high.shape);\n"
        ),
    ),
    "call_travel_reversed": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_6",
        "                  -1 <= walk.pair.low->link < walk.pair.high->link < m->count; */\n",
        "                  -1 <= walk.pair.high->link < walk.pair.low->link < m->count; */\n",
    ),
    "direction_near_halved": (
        MOTION_SOURCE,
        WALK,
        "walk_direction",
        "direction_near",
        "    ensures direction_near: walk->contact == 0 ==> motion_direction(d,2);\n",
        "    ensures direction_near: walk->contact == 0 ==> motion_direction(d,1);\n",
    ),
    "joints_ready_past_count": (
        MOTION_SOURCE,
        PAIR,
        None,
        "joints_ready_from",
        "      \\initialized(m->joints+(0..m->count-1)) && n == m->count ==>\n",
        "      \\initialized(m->joints+(0..m->count-1)) && n == m->count + 1 ==>\n",
    ),
    "travel_joints_past_ready": (
        MOTION_SOURCE,
        PAIR,
        None,
        "travel_joints_within",
        "      joints_ready(m,n) && -1 <= low && high < n ==> travel_joints(m,low,high);\n",
        "      joints_ready(m,n) && -1 <= low && high <= n ==> travel_joints(m,low,high);\n",
    ),
    "place_joints_tighter": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_joints",
        "    ensures place_joints: joints_ready((nc_model*)m,n);\n",
        "    ensures place_joints: joints_ready((nc_model*)m,n) && n <= 15;\n",
    ),
    "gap_joints_tighter": (
        MOTION_SOURCE,
        MOTION,
        "pair_gap",
        "pair_gap_joints",
        "    ensures pair_gap_joints: keep != 0 ==> joints_ready(m,n);\n",
        "    ensures pair_gap_joints: keep != 0 ==> joints_ready(m,n) && n <= 15;\n",
    ),
    "direction_joints_tighter": (
        MOTION_SOURCE,
        WALK,
        "walk_direction",
        "direction_joints",
        "    ensures direction_joints: joints_ready(m,n);\n",
        "    ensures direction_joints: joints_ready(m,n) && n <= 15;\n",
    ),
    "store_joints_unseparated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_joints",
        "            /*@ assert call_travel_joints: joints_ready((nc_model*)m,jn); */\n",
        "            /*@ assert call_travel_joints: joints_ready((nc_model*)m,jn+1); */\n",
    ),
    "joints_from_wider": (
        MOTION_SOURCE,
        MOTION,
        "joints_from",
        "joints_out",
        "     ensures joints_out: joints_ready(m,m->count); @/\n",
        "     ensures joints_out: joints_ready(m,m->count+1); @/\n",
    ),
    "path_cells_unrequired": (
        MOTION_SOURCE,
        MOTION,
        "path_cells_apart_of",
        "path_cells_out",
        "  /@ requires path_cells_in: \\separated(s+(0..15),a) && \\separated(g+(0..15),a);\n",
        "  /@ requires path_cells_in: \\separated(s+(0..15),a);\n",
    ),
    "iter_path_wider": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "iter_path",
        "        /*@ assert iter_path: path_ready((double*)start,(double*)goal,jn); */\n",
        "        /*@ assert iter_path: path_ready((double*)start,(double*)goal,jn+1); */\n",
    ),
    "path_release_unseparated": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_path",
        "            /*@ ghost path_cells_apart_of((double *)start, (double *)goal, &out->release); */\n",
        "",
    ),
    "travel_path_past_link": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_11",
        "                  walk.pair.low->link < j <= walk.pair.high->link ==>\n",
        "                  walk.pair.low->link < j <= walk.pair.high->link + 1 ==>\n",
    ),
    "shape_local_unrequired": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_8",
        "    requires pair_local: translation_bounded(&a->local,1e6) && translation_bounded(&b->local,1e6);\n",
        "",
    ),
    "travel_local_next_shape": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "call_travel_4",
        "            /*@ assert call_travel_4: \\initialized(walk.pair.high->local.p+(0..2)); */\n",
        "            /*@ assert call_travel_4: \\initialized((walk.pair.high+1)->local.p+(0..2)); */\n",
    ),
    "value_apart_unrequired": (
        MOTION_SOURCE,
        MOTION,
        "joints_value_apart_of",
        "value_apart_out",
        "  /@ requires value_apart_in: \\separated(m,a) && n <= 16;\n",
        "  /@ requires value_apart_in: n <= 16;\n",
    ),
    "direction_flat_unbounded": (
        MOTION_SOURCE,
        MOTION,
        "direction_flat",
        "flat_out",
        "       motion_direction(d,64);\n     assigns \\nothing;\n",
        "       \\initialized(d+(0..2));\n     assigns \\nothing;\n",
    ),
    "placed_side_without_pose": (
        MOTION_SOURCE,
        MOTION,
        "placed_side",
        "side_placed",
        "       placed_shape_parts((nc_shape*)s->shape) && pose_quality(&s->world);\n",
        "       placed_shape_parts((nc_shape*)s->shape);\n",
    ),
    "low_rows_crossed": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "pair_link",
        "        double (*vl)[3] = pick_rows(swapped, va, vb);\n",
        "        double (*vl)[3] = pick_rows(swapped, vb, va);\n",
    ),
    "world_cells_dropped": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "side_low",
        "    ensures place_world_cells: \\result == 1 ==> world_cells(&walk->low) && world_cells(&walk->high);\n",
        "",
    ),
    "walk_place_status_two": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_status",
        "        pose_base(&w->links[walk->low.shape->link]);\n    */\n    return 1;\n}\n",
        "        pose_base(&w->links[walk->low.shape->link]);\n    */\n    return 2;\n}\n",
    ),
    "walk_place_count_doubled": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_count",
        "    out->samples++;\n",
        "    out->samples += 2;\n",
    ),
    "walk_place_fraction_least": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_fraction",
        "    out->fraction = walk->s;\n",
        "    out->fraction = walk->least;\n",
    ),
    "walk_place_least_written": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_walk",
        "        pose_base(&w->links[walk->low.shape->link]);\n    */\n    return 1;\n}\n",
        "        pose_base(&w->links[walk->low.shape->link]);\n    */\n    walk->least = walk->s;\n    return 1;\n}\n",
    ),
    "walk_place_high_pose_unchecked": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_world",
        "    if (!nc_pose_valid(&walk->low.world) || !nc_pose_valid(&walk->high.world))\n",
        "    if (!nc_pose_valid(&walk->low.world))\n",
    ),
    "walk_place_link_pose_unchecked": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_link",
        "    if (walk->low.shape->link >= 0 && !nc_pose_valid(&w->links[walk->low.shape->link]))\n        return 0;\n    /*@ ghost\n      if (walk->low.shape->link >= 0)\n        pose_base(&w->links[walk->low.shape->link]);\n    */\n",
        "",
    ),
    "walk_place_allowance_cleared": (
        MOTION_SOURCE,
        PAIR,
        "walk_place",
        "place_sample",
        "        pose_base(&w->links[walk->low.shape->link]);\n    */\n    return 1;\n}\n",
        "        pose_base(&w->links[walk->low.shape->link]);\n    */\n    walk->low.allowance[0] = 0.0;\n    return 1;\n}\n",
    ),
    "pick_high_from_low": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "pick_shapes",
        "    walk.high.shape = walk.pair.high;\n",
        "    walk.high.shape = walk.pair.low;\n",
    ),
    "pick_invariant_dropped": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "iter_pick",
        "          walk.pair.low == walk.low.shape && walk.pair.high == walk.high.shape &&\n",
        "",
    ),
    "rows_cells_dropped": (
        MOTION_SOURCE,
        PAIR,
        "check_pair",
        "iter_rows_valid",
        "shape_cells{Pre}((nc_shape*)a,va) &&\n          shape_cells{Pre}((nc_shape*)b,vb); */",
        "shape_cells{Pre}((nc_shape*)a,va); */",
    ),
    "ghost_vertices_crossed": (
        MOTION_SOURCE,
        MOTION,
        "nc_motion_check",
        "pair_vertices",
        "/*@ ghost ((double (*)[3])scene->shapes[pair.a].mesh.vertices,\n",
        "/*@ ghost ((double (*)[3])scene->shapes[pair.b].mesh.vertices,\n",
    ),
    "keep_separation_dropped": (
        MOTION_SOURCE,
        MOTION,
        "set_vector",
        "point_kept",
        "    requires point_keep_apart: search_outside(s,keep);\n",
        "",
    ),
    "kept_range_weakened": (
        MOTION_SOURCE,
        MOTION,
        "find_direction",
        "find_scaled_kept",
        "    ensures scaled_kept: motion_direction(keep,kb);\n",
        "    ensures scaled_kept: motion_direction(keep,kb+1);\n",
    ),
    "gap_bound_too_tight": (
        MOTION_SOURCE,
        MOTION,
        "projected_gap",
        "gap_value",
        "    ensures gap_value: \\is_finite(\\result) && -5e8 <= \\result <= 5e8;\n",
        "    ensures gap_value: \\is_finite(\\result) && -1e8 <= \\result <= 1e8;\n",
    ),
    "first_copy_unguaranteed": (
        MOTION_SOURCE,
        MOTION,
        "find_direction",
        "find_first_copy",
        "    ensures search_value: \\is_finite(\\result) && -5e8 <= \\result <= 5e8;\n",
        "    ensures search_value: \\is_finite(\\result);\n",
    ),
    "aim_separation_dropped": (
        MOTION_SOURCE,
        MOTION,
        "overlap_aim",
        "aim_first",
        "    requires motion_output(low,d) && motion_output(high,d);\n",
        "",
    ),
    "pose_cells_dropped": (
        MOTION_SOURCE,
        MOTION,
        "pair_gap",
        "pair_gap_ready_low",
        "    /*@ assert pair_gap_world: fk_pose_numeric_equal{Pre,Here}((nc_pose*)&low->world) &&\n",
        "    /*@ assert pair_gap_world: \\true &&\n",
    ),
    "link_from_wrong_joint": (
        EXPERIMENT,
        SAMPLE,
        "sample_value_experiment",
        "copied",
        "        v.links[j] = w->links[j];\n",
        "        v.links[j] = w->links[0];\n",
    ),
    "origin_not_captured": (
        EXPERIMENT,
        SAMPLE,
        "sample_value_experiment",
        "copied_origin",
        "        v.origins[j] = m->joints[j].origin;\n",
        "        v.origins[j] = m->tip;\n",
    ),
    "second_configuration_claimed": (
        EXPERIMENT,
        SAMPLE,
        "sample_value_experiment",
        "kept_sample",
        "sample_model{Pre}(m,v) &&\n      (\\forall integer j; 0 <= j < \\at(m->count,Pre) ==> v.q[j] == \\at(q1[j],Pre));",
        "sample_model{Pre}(m,v) &&\n      (\\forall integer j; 0 <= j < \\at(m->count,Pre) ==> v.q[j] == \\at(q2[j],Pre));",
    ),
    "budget_from_first_joint": (
        EXPERIMENT,
        SAMPLE,
        None,
        "budget_value_capture",
        "        budget_trace_motion(model->joints[n].kind,(real)v.q[n],middle,after) ==>\n",
        "        budget_trace_motion(model->joints[n].kind,(real)v.q[0],middle,after) ==>\n",
    ),
    "radius_not_bounded": (
        EXPERIMENT,
        SAMPLE,
        None,
        "motion_interval_parts",
        "      rah <= radius &&\n",
        "",
    ),
    "cover_without_interval_bounds": (
        MOTION_SOURCE,
        MOTION,
        None,
        "motion_point_use",
        "        left <= a <= t <= b <= right && motion_interval(m,start,goal,low,high,depth,a,b);\n",
        "        motion_interval(m,start,goal,low,high,depth,a,b);\n",
    ),
    "cover_single_point": (
        MOTION_SOURCE,
        MOTION,
        None,
        "motion_cover_use",
        "      left <= right && \\forall real t; left <= t <= right ==>\n",
        "      left <= right && \\forall real t; t == left ==>\n",
    ),
    # walk_contact compares sum with the double values of these constants, one ulp from the
    # real ones: stated with the real constant, contact_phase is false.
    "contact_real_clearance": (
        MOTION_SOURCE,
        WALK,
        "walk_contact",
        "contact_phase",
        "walk->contact == (sum < (double)-NC_MOTION_CLEARANCE ? 0 : 1)",
        "walk->contact == (sum < -NC_MOTION_CLEARANCE ? 0 : 1)",
    ),
    "contact_real_start_overlap": (
        MOTION_SOURCE,
        WALK,
        "walk_contact",
        "contact_phase",
        "sum <= (double)NC_MOTION_START_OVERLAP &&",
        "sum <= NC_MOTION_START_OVERLAP &&",
    ),
    "convex_vertices_not_kept": (
        MOTION_SOURCE,
        MOTION,
        None,
        "motion_radius_kept",
        (
            "      (\\at(s->kind,A) == NC_CONVEX ==>\n"
            "        \\forall integer j, i; 0 <= j < \\at(s->mesh.vertex_count,A) && 0 <= i < 3 ==>\n"
            "          motion_value_kept{A,B}(\\at((double*)s->mesh.vertices[j]+i,A)));\n"
        ),
        "      \\true;\n",
    ),
    "moving_joint_ignored": (
        MOTION_SOURCE,
        MOTION,
        "moves",
        "unmoved",
        "        if (start[j] != goal[j])\n",
        "        if (start[j] < goal[j])\n",
    ),
    "end_not_tested": (
        MOTION_SOURCE,
        MOTION,
        "certified_end",
        "end_certified",
        "interval_certified(pair, sum, norm, s, end, limit)",
        "interval_certified(pair, sum, norm, s, s, limit)",
    ),
    "placement_on_first_link": (
        EXPERIMENT,
        SAMPLE,
        "placement_value_experiment",
        "placed_value",
        "      (s->link != -1 ==> fk_trace_compose(v.links[s->link],s->local,t) &&\n",
        "      (s->link != -1 ==> fk_trace_compose(v.links[0],s->local,t) &&\n",
    ),
    "gap_without_margin": (
        MOTION_SOURCE,
        MOTION,
        "upper_gap",
        "gap_covers",
        "    return size + (size * 3.552713678800500929355621337890625e-15 + 1e-300);\n",
        "    return size;\n",
    ),
    "rounding_offset": (
        MOTION_SOURCE,
        MOTION,
        "path_add",
        "sum_rounding",
        "    return a + b;\n",
        "    return a + b + 1e-300;\n",
    ),
    "clamp_to_wrong_end": (
        MOTION_SOURCE,
        MOTION,
        "path_value",
        "path_error",
        "    return x < low ? low : (x > high ? high : x);\n",
        "    return x < low ? high : (x > high ? high : x);\n",
    ),
    "reversed_path": (
        MOTION_SOURCE,
        MOTION,
        "sample_path",
        "sampled",
        "            value = path_value(start[i], goal[i], s);\n",
        "            value = path_value(goal[i], start[i], s);\n",
    ),
    "revolute_without_lever": (
        MOTION_SOURCE,
        MOTION,
        "bound_travel",
        "travel_lever",
        "        lever = slides ? 1.0 : previous;\n",
        "        lever = slides ? 1.0 : 1e-300;\n",
    ),
    "slide_not_reached": (
        MOTION_SOURCE,
        MOTION,
        "bound_travel",
        "reach_next",
        "        if (slides)\n            reach = nc_upper_add(reach, size);\n",
        "",
    ),
    "interval_without_drift": (
        MOTION_SOURCE,
        MOTION,
        "interval_certified",
        "interval_bound",
        "    travel = nc_upper_add(nc_upper_mul(width, pair->rate), pair->drift);\n",
        "    travel = nc_upper_mul(width, pair->rate);\n",
    ),
    "direction_term_doubled": (
        MOTION_SOURCE,
        MOTION,
        "local_direction",
        "local_z",
        "z = r[6 + i] * d[2];\n",
        "z = r[6 + i] * d[2] * 2.0;\n",
    ),
    "end_off_the_axis": (
        MOTION_SOURCE,
        MOTION,
        "round_end",
        "round_end_choice",
        "                                                                                  : shape->a;\n",
        "                                                                                  : shape->a + 1;\n",
    ),
    "round_radius_doubled": (
        MOTION_SOURCE,
        MOTION,
        "round_point",
        "round_built",
        "        p[i] = end[i] - scaled;\n",
        "        p[i] = end[i] - 2.0 * scaled;\n",
    ),
    "radial_without_y": (
        MOTION_SOURCE,
        MOTION,
        "cylinder_radial",
        "cylinder_square_error",
        "    const double squared = x * x + y * y;\n",
        "    const double squared = x * x;\n",
    ),
    "coordinate_over_half_radial": (
        MOTION_SOURCE,
        MOTION,
        "cylinder_coordinate",
        "coordinate_quotient",
        "    const double q = x / radial;\n",
        "    const double q = x / (0.5 * radial);\n",
    ),
    "cylinder_x_doubled": (
        MOTION_SOURCE,
        MOTION,
        "cylinder_point",
        "cylinder_range",
        "        p[0] = -qx;\n",
        "        p[0] = -qx * 2.0;\n",
    ),
    "vertex_doubled": (
        MOTION_SOURCE,
        MOTION,
        "convex_point",
        "convex_copied",
        "        p[i] = v[index][i];\n",
        "        p[i] = 2.0 * v[index][i];\n",
    ),
    "offset_quadrupled": (
        MOTION_SOURCE,
        MOTION,
        "world_point",
        "world_built",
        "        out[i] = xyz + t->p[i];\n",
        "        out[i] = xyz + 4.0 * t->p[i];\n",
    ),
    "cylinder_as_convex": (
        MOTION_SOURCE,
        MOTION,
        "shape_point",
        "convex_shape",
        "    case NC_CYLINDER:\n",
        "    case 99:\n",
    ),
    "direction_into_point": (
        MOTION_SOURCE,
        MOTION,
        "lowest_point",
        "placed_direction",
        "    local_direction(s->world.r, d, l);\n",
        "    local_direction(s->world.r, d, p);\n",
    ),
    "gap_point_doubled": (
        MOTION_SOURCE,
        MOTION,
        "difference_point",
        "gap_built",
        "        point[i] = difference;\n",
        "        point[i] = difference * 2.0;\n",
    ),
    "rounded_signed_sum": (
        COLLISION_SOURCE,
        MOTION,
        "nc_signed_upper_add",
        "signed_upper",
        "    return projection_add_upper(a, b);\n",
        "    return a + b;\n",
    ),
    "radius_of_wrong_shape": (
        COLLISION_SOURCE,
        MOTION,
        "nc_pair_projection",
        "pair_certified",
        "    *radius = second.radius;\n",
        "    *radius = first.radius;\n",
    ),
    "indeterminate_placement": (
        COLLISION_SOURCE,
        MOTION,
        "nc_place_shape",
        "place_traced",
        "    return place_scene_shape(m, s, q, w, out, allowance) == NC_COLLISION_CLEAR;\n",
        "    return place_scene_shape(m, s, q, w, out, allowance) != NC_COLLISION_INVALID;\n",
    ),
}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


# motion-check.c unfolds the initialization predicates that WP numbers by struct: IsInit_S8
# (nc_shape), IsInit_S1 (its local nc_pose) and IsInit_S7 (its mesh). A new struct declared
# before them renumbers them, and those strategies then stop applying without an error.
# placed_init asserts \initialized(shape), so its goal must be IsInit_S8 and the definition
# of IsInit_S8 must call IsInit_S1 and IsInit_S7.
STRUCT_INIT = {"shape": "IsInit_S8", "pose": "IsInit_S1", "mesh": "IsInit_S7"}


def check_struct_names(args, build, sources):
    build.mkdir()
    command = [
        args.frama_c,
        f"-cpp-extra-args=-I{CORE / 'include'} -I{CORE / 'src'}",
        *map(str, sources),
        "-generated-spec-mode",
        "safe",
        "-wp",
        "-wp-model",
        "Typed+float",
        "-wp-check-memory-model",
        "-wp-no-filter-init",
        "-wp-rte",
        "-warn-special-float",
        "non-finite",
        "-warn-unsigned-overflow",
        "-wp-split",
        "-wp-prover",
        "alt-ergo",
        "-wp-timeout",
        "1",
        "-wp-out",
        str(build / "out"),
        "-wp-fct",
        "lowest_point",
        "-rte-initialized",
        "lowest_point",
        "-wp-prop",
        "placed_init",
    ]
    with (build / "run.log").open("w") as stream:
        subprocess.run(command, check=False, stdout=stream, stderr=subprocess.STDOUT)
    goals = sorted((build / "out").glob("typed/lowest_point_assert_placed_init_*.why"))
    text = goals[0].read_text() if goals else ""
    shape, pose, mesh = STRUCT_INIT["shape"], STRUCT_INIT["pose"], STRUCT_INIT["mesh"]
    definition = re.search(r"\(define-fun " + shape + r" .*?\n\n", text, re.DOTALL)
    goal = text[text.rfind("(not") :]
    named = set(
        re.findall(r"IsInit_S\d+", (HERE / "strategies/motion-check.c").read_text())
    )
    if not (
        definition
        and re.search(r"\(" + pose + r" \(shift p \d+\) Init\)", definition.group(0))
        and re.search(r"\(" + mesh + r" \(shift p \d+\) Init\)", definition.group(0))
        and re.search(r"\(" + shape + r"\s", goal)
        and named <= set(STRUCT_INIT.values())
    ):
        raise SystemExit(
            "WP no longer numbers the initialization of nc_shape, nc_pose and nc_mesh as "
            + ", ".join(f"{k} {v}" for k, v in STRUCT_INIT.items())
            + "; update the IsInit_S<n> names in strategies/motion-check.c (see "
            + str(build / "run.log")
            + ")"
        )


def outcome(code, rows, timeout):
    """Say why a run has no verdicts: the run's time limit, a kill, or a Frama-C error.

    Frama-C runs in a systemd scope with a memory cap; the kernel ends a scope that reaches
    it with SIGKILL, so a run killed by signal 9 that was not timed out here reached the cap
    or was killed from outside. A prover that runs out of time only leaves its goal unknown.
    """
    if code is None:
        return f"stopped at the run time limit of {timeout} s"
    if code < 0:
        if code == -9:
            return "killed by SIGKILL: the scope's memory cap or an external kill"
        return f"killed by signal {-code}"
    if code != 0:
        return f"Frama-C exited with {code}"
    if not rows:
        return "no goals reported"
    return "completed"


def run(
    args, build, sources, strategy, function=None, properties=(), timeout=1800, depth=40
):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    path, entry = strategy
    paths = [str(item) for item in path] if isinstance(path, tuple) else [str(path)]
    command = [
        args.frama_c,
        f"-cpp-extra-args=-I{CORE / 'include'} -I{CORE / 'src'}",
        *map(str, sources),
        "-generated-spec-mode",
        "safe",
        "-wp",
        "-wp-model",
        "Typed+float",
        "-wp-check-memory-model",
        "-wp-no-filter-init",
        "-wp-rte",
        "-warn-special-float",
        "non-finite",
        "-warn-unsigned-overflow",
        "-wp-timeout",
        "15",
        "-wp-par",
        str(args.jobs),
        "-wp-unfold-assigns",
        "2",
        "-wp-split",
        "-wp-cache",
        "none",
        "-wp-session",
        str(build / "session"),
        "-wp-report-json",
        str(raw),
        *paths,
        "-wp-script",
        "init",
        "-wp-strategy",
        entry,
        "-wp-auto-depth",
        str(depth),
        "-wp-auto-width",
        "200",
        "-wp-prover",
        "qed,tip",
    ]
    if function:
        command.extend(["-wp-fct", function, "-rte-initialized", function])
    if properties:
        command.extend(["-wp-prop", ",".join(properties)])
    start = time.monotonic()
    with log.open("w") as stream:
        try:
            code = subprocess.run(
                command,
                check=False,
                stdout=stream,
                stderr=subprocess.STDOUT,
                timeout=timeout,
            ).returncode
        except subprocess.TimeoutExpired:
            code = None
    seconds = round(time.monotonic() - start)
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    if function and not properties:
        selected = {row["function"] for row in rows} == {function}
    elif function:
        selected = bool(rows) and {row["function"] for row in rows} == {function}
    else:
        selected = sorted(row["property"] for row in rows) == sorted(
            f"lemma_{name}" for name in properties
        )
    proved = sum(row["passed"] and row["verdict"] == "valid" for row in rows)
    # WP prints a goal's line once its search is over, so a goal reported unproved in the
    # log stays unproved however the run ends.
    reported = 0
    if function and len(properties) == 1:
        line = re.compile(
            r"^\[wp\] \[(?:Unknown|Timeout|Failed)\] typed_"
            + re.escape(function)
            + r"_\w+?_"
            + re.escape(properties[0])
            + r"(?:_part\d+)?(?: |$)",
            re.MULTILINE,
        )
        reported = len(line.findall(log.read_text(errors="replace")))
    return {
        "passed": code == 0 and bool(rows) and selected and proved == len(rows),
        "exit_code": code,
        "outcome": outcome(code, rows, timeout),
        "seconds": seconds,
        "selected": bool(rows) and selected,
        "goals": len(rows),
        "proved": proved,
        "reported_unproved": reported,
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
        "command": command,
        "log_sha256": sha256(log),
    }


# Controls of the properties whose strategies need the deeper search: time limit and depth.
CONTROL_LIMITS = {
    "place_joints_tighter": (1800, 400),
    "gap_joints_tighter": (5400, 40),
    "direction_joints_tighter": (5400, 40),
    "store_joints_unseparated": (7200, 400),
    "path_release_unseparated": (7200, 400),
    "shape_local_unrequired": (7200, 400),
    "travel_local_next_shape": (5400, 400),
    "shape_whole_uncalled": (7200, 400),
    "place_count_without_floor": (3600, 400),
    "trip_radius_unbounded": (3600, 400),
    "trip_slot_unrequired": (3600, 400),
    "keep_slot_unrequired": (3600, 400),
    "contact_least_unwritten": (3600, 400),
    "near_without_first": (3600, 400),
    "trip_base_unseparated": (3600, 400),
    "gap_base_unseparated": (3600, 400),
    "overlap_base_unseparated": (3600, 400),
    "direction_base_unseparated": (3600, 400),
    "base_apart_uncalled": (3600, 400),
    "contacts_bound_unstated": (3600, 400),
    "contact_inputs_unstated": (3600, 400),
    "advance_inputs_unstated": (3600, 400),
    "release_inputs_unstated": (3600, 400),
    "track_unstated_at_entry": (3600, 400),
    "snap_unstated_at_entry": (3600, 400),
    "release_track_unrequired": (3600, 400),
    "place_kept_unstated": (3600, 400),
    "direction_inputs_unstated": (3600, 400),
    "gap_inputs_unstated": (3600, 400),
    "trip_inputs_unstated": (3600, 400),
    "overlap_inputs_unstated": (3600, 400),
    "path_walk_uncalled": (3600, 400),
    "gap_track_unseparated": (3600, 400),
    "overlap_direction_unfolded": (3600, 400),
    "place_fraction_maybe_infinite": (3600, 400),
    "shapes_invariant_gap": (3600, 400),
    "shape_cells_next_shape": (5400, 400),
    "quality_count_tighter": (3600, 400),
}


def control_sites():
    """Names of the controls whose mutation site does not occur exactly once in its source.

    Checked before any prover runs, so that a stale site fails in seconds rather than at
    the end of the replay.
    """
    return [
        name
        for name, (source, _, _, _, original, _) in CONTROLS.items()
        if source.read_text().count(original) != 1
    ]


def run_controls(args, build, sources, names):
    controls = {}
    for name, (
        source,
        strategy,
        function,
        prop,
        original,
        replacement,
    ) in ((name, CONTROLS[name]) for name in names):
        if source.read_text().count(original) != 1:
            raise ValueError("Expected one mutation site: " + name)
        # nc_motion.c carries copies of the experiment's definitions, which Frama-C merges
        # only if they are identical: a mutation applies to every source that has the text.
        mutants = {}
        for path in sources:
            text = path.read_text()
            if text.count(original) == 1:
                mutants[path] = build / name / path.name
                mutants[path].parent.mkdir(parents=True, exist_ok=True)
                mutants[path].write_text(text.replace(original, replacement))
        result = run(
            args,
            build / name / "run",
            [mutants.get(path, path) for path in sources],
            strategy,
            function,
            [prop],
            timeout=CONTROL_LIMITS.get(name, (1800, 40))[0],
            depth=CONTROL_LIMITS.get(name, (1800, 40))[1],
        )
        result["rejected"] = (
            result["exit_code"] == 0
            and result["selected"]
            and result["proved"] < result["goals"]
        )
        # A run that was stopped rejects the mutant only if WP had already reported one of
        # the property's goals unproved; otherwise it neither rejects nor accepts it, and
        # fails the gate under its own name, with the reason.
        if not result["rejected"] and result["outcome"] != "completed":
            if result["selected"] or not result["goals"]:
                result["rejected"] = result["reported_unproved"] > 0
            if result["rejected"]:
                result["stopped"] = result["outcome"]
        if result.get("stopped"):
            result["verdict"] = (
                f"rejected: {result['reported_unproved']} goals reported unproved before "
                f"the run ended ({result['stopped']})"
            )
        elif result["rejected"]:
            result["verdict"] = "rejected"
        elif result["outcome"] == "completed":
            result["verdict"] = "ACCEPTED"
        else:
            result["verdict"] = "NO VERDICT: " + result["outcome"]
        controls[name] = result
        print(name, result["verdict"], flush=True)
    return controls


def check_pair_sampling(args, build, sources, inputs, before):
    names = (
        list(CHECK_PAIR_SAMPLING)
        if args.check_pair_sampling == "all"
        else [args.check_pair_sampling]
    )
    results = {}
    for name in names:
        # The first split took 40 minutes; a whole-function run is allowed an hour.
        results[name] = run(
            args,
            build / name,
            sources,
            PAIR,
            *CHECK_PAIR_SAMPLING[name],
            timeout=GROUP_LIMITS.get(name, 3600),
            depth=DEPTH.get(name, 40),
        )
        print(
            name,
            results[name]["proved"],
            "of",
            results[name]["goals"],
            results[name]["outcome"],
            f"{results[name]['seconds']} s",
            flush=True,
        )
    unchanged = before == {str(path): sha256(path) for path in inputs}
    passed = unchanged and all(result["passed"] for result in results.values())
    report = {
        "passed": passed,
        "scope": "check_pair and walk_place groups only; neither check_pair nor walk_place "
        "is proved as a whole; the properties under open, if any, are stated but not proved",
        "whole_motion_proof": False,
        "check_pair_proved": False,
        "walk_place_proved": False,
        "open": OPEN,
        "proved_assuming_open": ASSUMING_OPEN,
        "source_unchanged": unchanged,
        "results": results,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    for function, properties in OPEN.items():
        print("open in", function + ":", ", ".join(properties))
    for name, properties in ASSUMING_OPEN.items():
        print("proved assuming", name + ":", ", ".join(properties))
    print("check_pair and walk_place are not proved as a whole")
    print(f"check_pair sampling: passed={passed}")
    return 0 if passed else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/motion-check"))
    parser.add_argument(
        "--check-pair-sampling",
        choices=["all", *CHECK_PAIR_SAMPLING],
        help="run only the check_pair sampling splits and the walk group, one at a time",
    )
    parser.add_argument(
        "--controls",
        help="run only these negative controls (comma-separated names), as the replay runs them",
    )
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True)
    sources = [*sorted((CORE / "src").glob("*.c")), EXPERIMENT]
    text = EXPERIMENT.read_text()
    if text.count(LEMMA_BLOCK) != 1:
        raise ValueError("Expected one SampleValue block")
    if re.search(r"\baxiom\b|\badmit\b", text):
        raise ValueError("Unexpected assumption in the motion proof")
    lemmas = re.findall(r"\blemma (\w+)", text)
    motion_text = MOTION_SOURCE.read_text()
    if re.search(r"\baxiom\b|\badmit\b", motion_text):
        raise ValueError("Unexpected assumption in nc_motion.c")
    motion_lemmas = re.findall(r"\blemma (\w+)", motion_text)
    begin = motion_text.find(gen_shape_apart.BEGIN)
    end = motion_text.find(gen_shape_apart.END)
    if (
        begin < 0
        or end < 0
        or motion_text[begin : end + len(gen_shape_apart.END)] != gen_shape_apart.text()
    ):
        raise ValueError(
            "shape_apart in nc_motion.c differs from research/gen_shape_apart.py"
        )
    stale = control_sites()
    if stale:
        raise ValueError("Mutation site not found exactly once: " + ", ".join(stale))
    inputs = [
        Path(__file__).resolve(),
        HERE / "gen_shape_apart.py",
        *sources,
        *sorted((CORE / "src").glob("*.h")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
    ]
    before = {str(path): sha256(path) for path in inputs}
    check_struct_names(args, build / "struct_names", sources)
    if args.check_pair_sampling:
        return check_pair_sampling(args, build, sources, inputs, before)
    if args.controls:
        names = args.controls.split(",")
        unknown = [name for name in names if name not in CONTROLS]
        if unknown:
            raise ValueError("Unknown control: " + ", ".join(unknown))
        controls = run_controls(args, build, sources, names)
        unchanged = before == {str(path): sha256(path) for path in inputs}
        passed = unchanged and all(result["rejected"] for result in controls.values())
        report = {
            "passed": passed,
            "scope": "the named negative controls only",
            "source_unchanged": unchanged,
            "negative_controls": controls,
            "input_sha256": before,
        }
        (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
        print(f"controls: passed={passed}")
        return 0 if passed else 1

    results = {
        "lemmas": run(args, build / "lemmas", sources, SAMPLE, properties=lemmas),
        "motion_lemmas": run(
            args, build / "motion_lemmas", sources, PAIR, properties=motion_lemmas
        ),
    }
    for name in ("lemmas", "motion_lemmas"):
        print(name, results[name]["proved"], "of", results[name]["goals"], flush=True)
    for name, strategy in FUNCTIONS.items():
        results[name] = run(args, build / name, sources, strategy, name)
        print(name, results[name]["proved"], "of", results[name]["goals"], flush=True)
    for name, properties in CALLS.items():
        results[name] = run(args, build / name, sources, MOTION, name, properties)
        print(name, results[name]["proved"], "of", results[name]["goals"], flush=True)

    controls = run_controls(args, build, sources, CONTROLS)

    unchanged = before == {str(path): sha256(path) for path in inputs}
    passed = (
        unchanged
        and all(result["passed"] for result in results.values())
        and all(result["rejected"] for result in controls.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "whole_motion_proof": False,
        "check_pair_proved": False,
        "walk_place_proved": False,
        "open": OPEN,
        "proved_assuming_open": ASSUMING_OPEN,
        "source_unchanged": unchanged,
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"Motion proof: {proved} of {goals} goals; passed={passed}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
