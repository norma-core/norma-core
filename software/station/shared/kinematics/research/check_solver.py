"""Replay the proofs of nc_ik_solve and of every function it reaches.

The function list comes from the Frama-C call graph rooted at nc_ik_solve,
ghost calls included, and must equal the plan below exactly. The forward
kinematics part reuses the stages and recipes of check_fk_budget.py, with the
same lemma discipline: a lemma is a hypothesis only after its own proof passed,
and a saved proof script that cites any other lemma fails the run.

Trusted: Frama-C and WP, the provers, the binary64 model, and the contracts of
the external functions in EXTERNAL. tan, called nc_libm_tan in the proof, is
trusted only to terminate and change no memory for a finite argument within 1e6;
linearize checks its value.
"""

import argparse
import json
import re
import subprocess
import sys
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_fk_budget as fk  # noqa: E402

HERE, CORE = fk.HERE, fk.CORE
ROOTS = ("nc_ik_solve",)
EXTERNAL = {*fk.EXTERNAL, "atan2", "fmax", "fmin", "nc_libm_tan"}
SOLVER = ("solver.c", "solver_frame")
SMT = fk.Recipe(provers="alt-ergo,z3,cvc5", timeout=20)
CONVERGED = (
    "fk_model_kind_initialized",
    "fk_model_origin_initialized",
    "fk_model_tip_initialized",
    "fk_origin_p_initialized_member",
    "fk_origin_r_initialized_member",
    "fk_pose_rotation_initialized",
    "fk_pose_translation_initialized",
)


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
            "form_term",
            "free_gather",
            "linearize_row",
            "objective_diagonal",
            "objective_entry",
            "objective_store",
            "objective_term",
            "options_valid",
            "redamp",
            "scale_entry",
            "search_cross",
            "solve_guess",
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
                "linearize",
                "linearize_coefficient",
                "linearize_column",
                "linearize_rotation_entry",
                "linearize_store",
                "search_cross_component",
                "solve_pose_domain",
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
    plan["solve_converged"] = replace(frame, active=CONVERGED)
    return plan


# Each mutation must leave the named property unproved.
CONTROLS = {
    "tangent_unchecked": (
        "linearize_coefficient",
        "search_coefficient",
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
        "entry_quotient",
        "nc_box.c",
        "if (!(fabs(value) <= BOX_L * pivot))",
        "if (!(fabs(value) <= 4.0 * BOX_L * pivot))",
    ),
    "unchecked_back_solution": (
        "back_start",
        "start_value",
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
}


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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--limit", type=int, default=3600, help="seconds per WP run")
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/solver"))
    parser.add_argument("--only", nargs="*", help="development: run only these functions")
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
    functions = {**fk.function_plan(forward_lemmas), **solver_plan()}
    reached = call_closure(args, build)
    functions = {name: recipe for name, recipe in functions.items() if name in reached}
    missing = reached - {*functions, *EXTERNAL}
    if missing:
        raise ValueError(f"No recipe for {sorted(missing)}")
    if args.only:
        functions = {name: functions[name] for name in args.only}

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
        if args.only:
            break
        recipe = replace(functions[function])
        result = fk.run(args, build / name, recipe, function, (prop,), mutation)
        result["rejected"] = (
            result["clean"] and result["selected"] and result["proved"] < result["goals"]
        )
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    unchanged = before == {str(path): fk.sha256(path) for path in inputs}
    passed = (
        not args.only
        and unchanged
        and all(result["passed"] for result in results.values())
        and all(result["rejected"] for result in controls.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "source_unchanged": unchanged,
        "external_functions": sorted(EXTERNAL),
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"nc_ik_solve proofs: {proved} of {goals} goals; passed={passed}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
