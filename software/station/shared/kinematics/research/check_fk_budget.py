"""Replay the proofs of nc_fk and nc_geometry_pose_budget.

The run covers every owned function that the two functions reach and every lemma
that their proofs may use. The call graph comes from Frama-C. Each run uses a copy
of the source in which only the listed lemmas are hypotheses; every other lemma is
a `check lemma`, which WP does not pass to the provers. The tactic Wp.lemma can still
cite a `check lemma` that is proved in the same run, even in a circle. The run
therefore reads the saved proof scripts and fails if a proof cites any other lemma.
A lemma becomes a hypothesis only after its own proof passed. Contracts and executed
code are copied unchanged.

Trusted: Frama-C and WP, the provers, the binary64 model, and the contracts of the
external functions in EXTERNAL. The run does not show that the poses are accurate
relative to ideal forward kinematics.
"""

import argparse
import hashlib
import json
import re
import subprocess
import time
from dataclasses import dataclass, replace
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent
ROOTS = ("nc_fk", "nc_geometry_pose_budget")
EXTERNAL = {"__fc_signbit", "__finite", "cos", "fabs", "sin", "sqrt"}
LEMMA = re.compile(r"(?m)^([ \t]*(?:/\*@\s*)?)(?:check\s+)?lemma\s+(\w+)")
ERRORS = (
    "User Error",
    "Unknown tactic",
    "Unknown strategy",
    "term reduction aborted",
)


@dataclass(frozen=True)
class Recipe:
    strategy: tuple = ()
    provers: str = "qed,tip"
    timeout: int = 5
    depth: int = 40
    active: tuple = ()


SMT = "alt-ergo,z3,cvc5,gappa"
FK = "fk-trace.c"
# Solver lemmas in the recorded list that forward kinematics does not use.
UNRELATED = (
    "exact_product_",
    "finite_round_",
    "geometric_",
    "jacobian_",
    "normalization_",
)
# Lemmas that use earlier ones, in proof order.
SECOND = (
    "fk_configuration_axes_separated",
    "fk_configuration_origins_separated",
    "fk_joint_axis_near_unit",
    "fk_pose_equal_quality",
    "fk_pose_frame_joint_equal",
    "model_origin_rotation_bound",
    "model_origin_translation_bound",
    "pose_frame_rotation_whole",
    "pose_frame_translation_whole",
    "trace_model_vector_frame",
)
THIRD = (
    "fk_joint_equal_quality",
    "fk_pose_frame_pose_quality",
    "fk_vector_frame_pose_quality",
)
FOURTH = ("fk_pose_frame_joint_quality", "fk_vector_frame_joint_quality")
FIFTH = (
    "fk_pose_frame_model_quality",
    "fk_vector_frame_model_quality",
    "pose_frame_cache_initialization",
    "vector3_frame_cache_initialization",
)
VALUES = (
    "fk_cache_initialized_member",
    "trace_axis_pose_frame",
    "trace_composition_projection",
    "trace_motion_congruence",
    "trace_motion_projection",
    "trace_pose_numeric_frame",
    "trace_revolute_projection",
)
EXTEND = ("fk_cache_initialization_extend",)
CACHE = ("trace_cache_pose_frame", "trace_cache_vector_frame")
STEPS = ("trace_step_before_equal", "trace_step_congruence")
LATE = ("trace_initial_congruence", "trace_prefix_transport", "trace_model_pose_frame")
COMPOSE = (
    "compose_motion_rotation_bound",
    "compose_motion_translation_bound",
    "compose_origin_rotation_bound",
    "compose_origin_translation_bound",
    "fk_pose_p_initialized_member",
    "trace_composition_projection",
)
MOTION = (
    "fk_identity_rotation_member",
    "trace_motion_projection",
    "trace_revolute_projection",
)
GEOMETRY = ("geometry_row_inner_equivalence",)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def snapshot(destination, active, mutation=None):
    """Copy the core. Only the active lemmas may be used as hypotheses."""
    found = {}
    for path in sorted([*CORE.glob("src/*.[ch]"), *CORE.glob("include/*.h")]):
        text = path.read_text()
        if re.search(r"\baxiom\s+\w+\s*(\{|:)|\badmit\b", text):
            raise ValueError(f"Unproved assumption in {path}")

        def set_mode(match):
            prefix, name = match.groups()
            found[name] = found.get(name, 0) + 1
            return f"{prefix}{'' if name in active else 'check '}lemma {name}"

        text = LEMMA.sub(set_mode, text)
        if mutation and path.name == mutation[0]:
            if text.count(mutation[1]) != 1:
                raise ValueError("Expected one mutation site")
            text = text.replace(mutation[1], mutation[2])
        output = destination / path.relative_to(CORE)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(text)
    if any(found.get(name) != 1 for name in active):
        raise ValueError("Missing or repeated lemma")
    return sorted((destination / "src").glob("*.c"))


def cited_lemmas(node):
    """Return the lemmas that a saved proof script applies with Wp.lemma."""
    if isinstance(node, list):
        return set().union(*map(cited_lemmas, node))
    if not isinstance(node, dict):
        return set()
    found = set().union(*map(cited_lemmas, node.values()))
    if node.get("tactic") == "Wp.lemma":
        found.add(node["params"]["lemma"]["id"])
    return found


def run(args, build, recipe, function=None, properties=(), mutation=None):
    build.mkdir()
    sources = snapshot(build / "core", set(recipe.active), mutation)
    raw, log = build / "goals.json", build / "run.log"
    command = [
        args.frama_c,
        "-cpp-extra-args=-Iinclude -Isrc",
        *(str(path.relative_to(build / "core")) for path in sources),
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
        str(recipe.timeout),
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
        "-wp-prover",
        recipe.provers,
        "-wp-why3-extra-config",
        str(args.why3_config),
    ]
    if recipe.strategy:
        path, entry = recipe.strategy
        command.extend(
            [
                str(HERE / "strategies" / path),
                "-wp-script",
                "init",
                "-wp-strategy",
                entry,
                "-wp-auto-depth",
                str(recipe.depth),
                "-wp-auto-width",
                "200",
            ]
        )
    if function:
        command.extend(["-wp-fct", function, "-rte-initialized", function])
    if properties:
        command.extend(["-wp-prop", ",".join(properties)])
    start = time.monotonic()
    with log.open("w") as stream:
        try:
            code = subprocess.run(
                command,
                cwd=build / "core",
                check=False,
                stdout=stream,
                stderr=subprocess.STDOUT,
                timeout=args.limit,
            ).returncode
        except subprocess.TimeoutExpired:
            code = None
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    output = log.read_text()
    if function:
        selected = {row["function"] for row in rows} == {function}
    else:
        selected = sorted(row["property"] for row in rows) == sorted(
            f"check_lemma_{name}" for name in properties
        )
    clean = code == 0 and not any(error in output for error in ERRORS)
    proved = sum(row["passed"] and row["verdict"] == "valid" for row in rows)
    scripts = {path.stem: path for path in (build / "session/script").glob("*.json")}
    cited = set().union(
        *(cited_lemmas(json.loads(path.read_text())) for path in scripts.values())
    )
    audited = cited <= set(recipe.active) and all(
        row["goal"].removeprefix("typed_") in scripts
        for row in rows
        if row.get("tactics")
    )
    return {
        "passed": clean and audited and bool(rows) and selected and proved == len(rows),
        "exit_code": code,
        "clean": clean,
        "selected": bool(rows) and selected,
        "goals": len(rows),
        "proved": proved,
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
        "seconds": round(time.monotonic() - start, 1),
        "active_lemmas": sorted(recipe.active),
        "cited_lemmas": sorted(cited),
        "audited": audited,
        "command": command,
        "log_sha256": sha256(log),
    }


def lemma_plan():
    """Return the proof stages and the lemmas available to forward."""
    recorded = json.loads((HERE / "fk-proof-scope.json").read_text())
    names = [
        name
        for name in recorded["active_lemmas_for_root_runs"]
        if not name.startswith(UNRELATED)
    ]
    special = {
        *SECOND,
        *THIRD,
        *FOURTH,
        *FIFTH,
        *VALUES,
        *EXTEND,
        *CACHE,
        *STEPS,
        *LATE,
    }
    if special - set(names):
        raise ValueError("Unknown lemma in the proof plan")
    direct = tuple(name for name in names if name not in special)
    fk = (FK, "motion_fast_finish")
    trace = ("fk-lemmas.c", "lemma_smt")
    stages = {
        "direct": (direct, Recipe(fk)),
        "second": (SECOND, Recipe(fk, active=direct)),
        "third": (THIRD, Recipe(fk, active=(*direct, *SECOND))),
        "fourth": (FOURTH, Recipe(fk, active=(*direct, *SECOND, *THIRD))),
        "values": (VALUES, Recipe(trace, depth=60)),
        "fifth": (
            FIFTH,
            Recipe(
                fk,
                active=(
                    *direct,
                    *SECOND,
                    *THIRD,
                    *FOURTH,
                    "fk_cache_initialized_member",
                ),
            ),
        ),
        # More active lemmas make these three groups time out.
        "extend": (
            EXTEND,
            Recipe(trace, depth=60, active=("fk_cache_initialized_member",)),
        ),
        "cache": (
            CACHE,
            Recipe(
                trace,
                depth=60,
                active=(
                    "fk_joint_readable_from_object",
                    "fk_model_readable_member",
                    "fk_model_readable_tip",
                    "fk_pose_frame_joint_equal",
                    "fk_pose_frame_pose_equal",
                    "fk_pose_readable_from_object",
                    "trace_compose_congruence",
                    "trace_pose_numeric_frame",
                    "trace_vector_numeric_frame",
                ),
            ),
        ),
        "steps": (
            STEPS,
            Recipe(trace, depth=60, active=("trace_compose_congruence",)),
        ),
        "initial": (
            LATE[:1],
            Recipe(trace, depth=60, active=("trace_step_congruence",)),
        ),
        "prefix": (
            LATE[1:2],
            Recipe(
                trace,
                depth=60,
                active=(
                    "trace_cache_equal_member",
                    "trace_initial_congruence",
                    "trace_model_equal_projection",
                    "trace_step_congruence",
                ),
            ),
        ),
        "model": (
            LATE[2:],
            Recipe(
                trace,
                depth=60,
                active=(
                    "fk_model_readable_member",
                    "fk_model_readable_tip",
                    "fk_pose_frame_joint_equal",
                    "fk_pose_frame_pose_equal",
                    "fk_vector_member_readable",
                ),
            ),
        ),
        "geometry": (GEOMETRY, Recipe(("budget-trace.c", "geometry_provers"))),
    }
    return stages, tuple(names)


def function_plan(forward_lemmas):
    smt = Recipe(provers=SMT, timeout=20)
    trace = Recipe((FK, "motion_fast_finish"))
    geometry = Recipe(
        ("budget-trace.c", "budget_geometry_numeric"), depth=128, active=GEOMETRY
    )
    plan = dict.fromkeys(
        (
            "bounded_cosine_polynomial",
            "bounded_cosine_tail",
            "bounded_sine_polynomial",
            "bounded_trig_store",
            "compose_entry",
            "difference_of_products",
            "extend_budget",
            "fk_dot_range",
            "fk_store_link",
            "fk_translation_range",
            "joint_valid",
            "nc_configuration_valid",
            "nc_dot",
            "nc_model_valid",
            "nc_norm",
            "nc_pose_identity",
            "nc_pose_valid",
            "nc_upper_add",
            "nc_upper_mul",
            "nc_vector_finite",
            "normalize_component",
            "pose_initialized",
            "pose_store",
            "rotation_determinant",
            "rotation_uncertainty",
            "row_error_bound",
            "row_pair_valid",
            "translation_bound",
            "trig_negation_relation",
            "trig_sign_relation",
            "vector3_store",
        ),
        smt,
    )
    plan.update(
        bounded_sincos=trace,
        nc_normalize_axis=trace,
        nc_rodrigues=trace,
        nc_rotate=Recipe(
            (FK, "motion_numeric_finish"),
            active=("fk_rotation_array_initialized_member",),
        ),
        nc_compose=replace(trace, depth=128, active=COMPOSE),
        motion=replace(trace, active=MOTION),
        forward=Recipe(
            (FK, "forward_precise_frames"), depth=128, active=forward_lemmas
        ),
        nc_fk=Recipe((FK, "fk_buffer_access"), depth=256),
        geometry_pose_domain=geometry,
        nc_geometry_pose_budget=geometry,
    )
    return plan


# Each mutation must leave the named property unproved.
CONTROLS = {
    "swapped_tool_transform": (
        "forward",
        "trace_tip_composition",
        "nc_solver.c",
        "    nc_compose(&t, &m->tip, &w->end);\n",
        "    nc_compose(&m->tip, &t, &w->end);\n",
    ),
    "swapped_sine_and_cosine": (
        "motion",
        "motion_trig_values",
        "nc_solver.c",
        "bounded_sincos(q, &s, &c);",
        "bounded_sincos(q, &c, &s);",
    ),
    "dropped_local_rotation_error": (
        "nc_geometry_pose_budget",
        "geometry_local_trace",
        "nc_acceptance.c",
        "extend_budget(&budget, rotation_uncertainty(local), 0.0, translation_bound(local));",
        "extend_budget(&budget, 0.0, 0.0, translation_bound(local));",
    ),
}


def call_closure(args, build):
    """List the owned and external functions that the roots reach, ghost calls included."""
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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--limit", type=int, default=3600, help="seconds per WP run")
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/fk-budget"))
    args = parser.parse_args()
    args.why3_config = args.why3_config.resolve(strict=True)
    build = args.build.resolve()
    build.mkdir(parents=True)
    inputs = [
        Path(__file__).resolve(),
        args.why3_config,
        HERE / "fk-proof-scope.json",
        *sorted((CORE / "src").glob("*.[ch]")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
        CORE / "proof/gappa.py",
        CORE / "proof/gappa_ieee.drv",
    ]
    before = {str(path): sha256(path) for path in inputs}

    stages, forward_lemmas = lemma_plan()
    functions = function_plan(forward_lemmas)
    reached = call_closure(args, build)
    if reached != {*functions, *EXTERNAL}:
        raise ValueError(
            f"The call graph changed: {sorted(reached ^ {*functions, *EXTERNAL})}"
        )

    results, proved_lemmas = {}, set()
    for name, (lemmas, recipe) in stages.items():
        key = f"lemmas-{name}"
        result = run(args, build / key, recipe, properties=lemmas)
        if set(recipe.active) - proved_lemmas:
            result["passed"] = False
            result["unproved_hypotheses"] = sorted(set(recipe.active) - proved_lemmas)
        if result["passed"]:
            proved_lemmas.update(lemmas)
        results[key] = result
        print(key, result["proved"], "of", result["goals"], flush=True)
    for name, recipe in functions.items():
        result = run(args, build / name, recipe, name)
        if set(recipe.active) - proved_lemmas:
            result["passed"] = False
            result["unproved_hypotheses"] = sorted(set(recipe.active) - proved_lemmas)
        results[name] = result
        print(name, result["proved"], "of", result["goals"], flush=True)

    controls = {}
    for name, (function, prop, *mutation) in CONTROLS.items():
        result = run(
            args, build / name, functions[function], function, (prop,), mutation
        )
        result["rejected"] = (
            result["clean"]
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
        "whole_core_proof": False,
        "source_unchanged": unchanged,
        "external_functions": sorted(EXTERNAL),
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"FK and budget proofs: {proved} of {goals} goals; passed={passed}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
