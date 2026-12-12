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
    "nc_signed_upper_add": MOTION,
    "nc_place_shape": MOTION,
    "nc_pair_projection": MOTION,
}
LEMMA_BLOCK = "/*@ axiomatic SampleValue {"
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


def run(args, build, sources, strategy, function=None, properties=()):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    path, entry = strategy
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
        str(path),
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
                timeout=1800,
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/motion-check"))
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

    results = {
        "lemmas": run(args, build / "lemmas", sources, SAMPLE, properties=lemmas),
        "motion_lemmas": run(
            args, build / "motion_lemmas", sources, MOTION, properties=motion_lemmas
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
