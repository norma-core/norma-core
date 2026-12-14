"""Replay the motion-check proofs that exist so far.

Covered: the by-value sample evidence (strategies/motion-sample-experiment.c states
the FK trace of one sample by value and shows that it survives a second nc_fk call
that overwrites the link poses; placement_value_experiment restates a shape placement,
budget chain included, over those values; motion_interval states Lean IntervalCertified
and motion_interval_parts derives it from the parts) and the contracts of the nc_motion.c helpers and
nc_collision.c wrappers listed in FUNCTIONS. It relies on the contract of nc_fk,
whose proof is recorded in fk-proof-scope.json and is not replayed here.
nc_motion_check itself is not proved.
"""

import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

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
    "nc_signed_upper_add": MOTION,
    "nc_place_shape": MOTION,
    "nc_pair_projection": MOTION,
}
LEMMA_BLOCK = "/*@ axiomatic SampleValue {"
# The sampling group of check_pair: the asserts and invariants that build one sample and
# its placed shapes. check_pair is not proved as a whole; these three runs, each on its own
# property list, are the evidence for this group. One run of all three ran out of memory,
# and so did the first split once the walk helpers had grown the context; the three slowest
# goals of split 1 (sample_path_pre, sample_init_iter, seg_out_shapes) now run in 2 and 3.
# With the walk-state facts in the context split 2 ran out of memory too; its three slowest
# goals (seg_fk_shape_fields, sample_path_fk_kept, sample_path_pre) now run in split 4.
# check_pair_walk carries the walk state from the iteration head across the same calls.
CHECK_PAIR_SAMPLING = {
    "check_pair_sampling_1": (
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
    ),
    "check_pair_sampling_2": (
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
    ),
    "check_pair_sampling_3": (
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
        "sample_init_iter",
        "seg_out_shapes",
    ),
    "check_pair_sampling_4": (
        "seg_fk_shape_fields",
        "sample_path_fk_kept",
        "sample_path_pre",
    ),
    "check_pair_walk": (
        "pair_walk_fk_apart",
        "iter_cells",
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
}
# Each mutation must leave the named property unproved. Properties are proved from the
# others, so each control names the first one its mutation breaks.
CONTROLS = {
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


def run(args, build, sources, strategy, function=None, properties=(), timeout=1800):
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
        "40",
        "-wp-auto-width",
        "200",
        "-wp-prover",
        "qed,tip",
    ]
    if function:
        command.extend(["-wp-fct", function, "-rte-initialized", function])
    if properties:
        command.extend(["-wp-prop", ",".join(properties)])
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
    return {
        "passed": code == 0 and bool(rows) and selected and proved == len(rows),
        "exit_code": code,
        "selected": bool(rows) and selected,
        "goals": len(rows),
        "proved": proved,
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
        "command": command,
        "log_sha256": sha256(log),
    }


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
            "check_pair",
            CHECK_PAIR_SAMPLING[name],
            timeout=3600,
        )
        print(name, results[name]["proved"], "of", results[name]["goals"], flush=True)
    unchanged = before == {str(path): sha256(path) for path in inputs}
    passed = unchanged and all(result["passed"] for result in results.values())
    report = {
        "passed": passed,
        "scope": "check_pair sampling and walk groups only; check_pair is not proved as a whole",
        "whole_motion_proof": False,
        "source_unchanged": unchanged,
        "results": results,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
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
        help="run only the check_pair sampling splits (about 70 minutes for all three)",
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
    inputs = [
        Path(__file__).resolve(),
        *sources,
        *sorted((CORE / "src").glob("*.h")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
    ]
    before = {str(path): sha256(path) for path in inputs}
    check_struct_names(args, build / "struct_names", sources)
    if args.check_pair_sampling:
        return check_pair_sampling(args, build, sources, inputs, before)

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

    controls = {}
    for name, (
        source,
        strategy,
        function,
        prop,
        original,
        replacement,
    ) in CONTROLS.items():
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
        )
        result["rejected"] = (
            result["exit_code"] == 0
            and result["selected"]
            and result["proved"] < result["goals"]
        )
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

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
