"""Replay the proof of nc_ik_solve_clear without a start configuration.

The proof covers nc_ik_solve_clear's goal_only and mismatched behaviors (start
and motion_model both NULL, or exactly one of them NULL), its default behavior,
the solves from every seed (clear_solve_all), choose_clear_goal, and every
helper and lemma of nc_clear.c that they use. FOUND carries nc_ik_solve's
CONVERGED guarantees for the chosen result, its solve_converged_result at
entry included, and a CLEAR scene check of it.

Not covered:
- The start != NULL path: the with_motion behavior claims nothing.
  choose_clear_motion is not proved, and nc_motion_check has no contract.
  Two goals of nc_ik_solve_clear lie on that path and stay open, listed in
  OPEN: the assigns clause and the initialization of the returned status,
  both of which need a contract for choose_clear_motion.
- The ranking of the reported seed among the blocked solutions: BLOCKED says
  only that the seed converged and was checked.
- The callee contracts. check_solver.py replays nc_ik_solve and
  check_scene.py replays nc_scene_check.
- Lemmas of the other source files. The solver lemmas in IMPORTS are used
  here as hypotheses; they count only with a check_solver.py report, given
  by --solver-report, in which their stages passed on the same sources.
- Overflow of the distance to the first seed. squared_change and seed_distance
  may return infinity, so only NaN is an alarm there.
"""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent
STRATEGY = (HERE / "strategies/clear-check.c", "clear_default")
# Solver lemmas that carry nc_ik_solve's converged result to the caller's
# entry state. Their statements are taken from nc_solver.c as they stand;
# the evidence for them is check_solver.py's report.
IMPORTS = ("solve_converged_result_framed", "solve_converged_result_same")
# The files that the imported statements and their proofs read, besides
# headers.
IMPORT_SOURCES = (
    "check_solver.py",
    "check_fk_budget.py",
    "nc_solver.c",
    "nc_acceptance.c",
)
# The value is the floating-point result that raises an alarm.
FUNCTIONS = {
    "unit_fraction": "non-finite",
    "joint_room": "non-finite",
    "limit_margin": "non-finite",
    "squared_change": "nan",
    "seed_distance": "nan",
    "best_solution": "non-finite",
    "record_check": "non-finite",
    "check_solution": "non-finite",
    "choose_clear_goal": "non-finite",
    "clear_count_store": "non-finite",
    "choose_goal_kept": "non-finite",
    "clear_solve_all": "non-finite",
    "nc_ik_solve_clear": "non-finite",
}
# Goals of the start != NULL branch, which calls choose_clear_motion without a
# contract. They are reported, by exact name, and nothing else may stay open.
OPEN = {
    "nc_ik_solve_clear": (
        "typed_nc_ik_solve_clear_assert_rte_initialization_10_part12",
        "typed_nc_ik_solve_clear_assigns_normal_part30",
    ),
}
# Each mutation must leave the named property unproved.
CONTROLS = {
    "other_result": (
        "check_solution",
        "goal_clear",
        "nc_scene_check(m, scene, w->results[s].q,",
        "nc_scene_check(m, scene, w->results[0].q,",
    ),
    "indeterminate_is_clear": (
        "record_check",
        "record_checked",
        "if (collision != NC_COLLISION_CLEAR)",
        "if (collision == NC_COLLISION_HIT || collision == NC_COLLISION_UNSUPPORTED)",
    ),
    "first_seed_kept": (
        "record_check",
        "record_stored",
        "if (collision == NC_COLLISION_CLEAR || out->checked == 0) {",
        "if (out->checked == 0) {",
    ),
    "unconverged_result": (
        "best_solution",
        "scan_eligible",
        "if (results[s].status != NC_IK_CONVERGED ||",
        "if (results[s].status == NC_IK_INVALID ||",
    ),
    "blocked_is_found": (
        "nc_ik_solve_clear",
        "goal_found",
        "NC_IK_NUMERIC; */\n    return status;\n}",
        (
            "NC_IK_NUMERIC; */\n"
            "    if (status == NC_CLEAR_BLOCKED)\n"
            "        out->status = NC_CLEAR_FOUND;\n"
            "    return out->status;\n}"
        ),
    ),
    "unconverged_found": (
        "nc_ik_solve_clear",
        "goal_found_errors",
        "    if (start)\n",
        (
            "    if (w->results[0].status != NC_IK_CONVERGED) {\n"
            "        out->status = NC_CLEAR_FOUND;\n"
            "        out->seed = 0;\n"
            "        out->collision = NC_COLLISION_CLEAR;\n"
            "        out->checked = 1;\n"
            "        return NC_CLEAR_FOUND;\n"
            "    }\n"
            "    if (start)\n"
        ),
    ),
    "first_result_overwritten": (
        "clear_solve_all",
        "seeds_step_prefix",
        "&w->kinematics, &w->results[s]);",
        "&w->kinematics, &w->results[0]);",
    ),
}


# Each mutation must leave the named lemma unproved.
LEMMA_CONTROLS = {
    # Without the flag kept, the angle bound may stop applying at the
    # earlier state.
    "inputs_without_flag": (
        "clear_converged_back",
        (
            "      \\at((real)o->angle_tolerance,A) == \\at((real)o->angle_tolerance,B) &&\n"
            "      \\at(o->position_only,A) == \\at(o->position_only,B);\n"
        ),
        "      \\at((real)o->angle_tolerance,A) == \\at((real)o->angle_tolerance,B);\n",
    ),
}
# Each mutation strengthens an imported statement in nc_solver.c; the
# evidence check must then fail, since the report proved the original.
IMPORT_CONTROLS = {
    "same_without_status": (
        "      1 <= m->count <= 16 && r1.status == r2.status &&\n",
        "      1 <= m->count <= 16 &&\n",
    ),
}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def import_solver(text, names):
    """Make the listed check lemmas of nc_solver.c hypotheses. Nothing else changes."""
    for name in names:
        if len(re.findall(rf"\blemma {name}\b", text)) != 1:
            raise ValueError(f"Expected one lemma {name} in nc_solver.c")
        if len(re.findall(rf"\bcheck lemma {name}\b", text)) != 1:
            raise ValueError(f"Expected lemma {name} as a check lemma in nc_solver.c")
        text = re.sub(rf"\bcheck lemma {name}\b", f"lemma {name}", text)
    return text


def relative(path):
    """A recorded path relative to the kinematics core, whichever worktree ran it."""
    parts = Path(path).parts
    for index in range(len(parts) - 1, -1, -1):
        if parts[index] in ("src", "include", "research"):
            return "/".join(parts[index:])
    return None


def solver_evidence(report_path, names, clear_lemmas, solver_text=None):
    """Check that a check_solver.py report proved the imported lemmas on these sources."""
    sys.path.insert(0, str(HERE))
    import check_fk_budget as fk
    import check_solver

    stages, _ = fk.lemma_plan()
    stages = {**stages, **check_solver.solver_stages()}
    owner = {lemma: name for name, (lemmas, _) in stages.items() for lemma in lemmas}
    # The imported proofs, and the proofs of every lemma they use, run with
    # only their recipe's active lemmas as hypotheses. None of them may be a
    # lemma of nc_clear.c.
    reached, pending = set(), list(names)
    while pending:
        lemma = pending.pop()
        if lemma in reached:
            continue
        if lemma not in owner:
            raise ValueError(f"No check_solver.py stage proves {lemma}")
        reached.add(lemma)
        pending.extend(stages[owner[lemma]][1].active)
    circular = sorted(reached & set(clear_lemmas))
    if circular:
        raise ValueError(f"Imported proofs use nc_clear.c lemmas: {circular}")

    evidence = {
        "report": str(report_path) if report_path else None,
        "imported": {name: f"lemmas-{owner[name]}" for name in names},
        "dependencies": sorted(reached),
        "source_sha256": {},
        "failures": [],
    }
    current = {
        relative(path): sha256(path)
        for path in [
            HERE / "check_solver.py",
            HERE / "check_fk_budget.py",
            *(CORE / "src").glob("*.[ch]"),
            *(CORE / "include").glob("*.h"),
        ]
    }
    if solver_text is not None:
        current["src/nc_solver.c"] = hashlib.sha256(solver_text.encode()).hexdigest()
    if report_path is None or not report_path.is_file():
        evidence["failures"].append("no check_solver.py report")
        return evidence
    report = json.loads(report_path.read_text())
    evidence["report_sha256"] = sha256(report_path)
    recorded = {
        relative(path): digest for path, digest in report["input_sha256"].items()
    }
    checked = [
        name
        for name in current
        if name.endswith(".h") or Path(name).name in IMPORT_SOURCES
    ]
    for name in sorted(checked):
        evidence["source_sha256"][name] = current[name]
        if recorded.get(name) != current[name]:
            evidence["failures"].append(f"{name} differs from the report")
    if not report.get("source_unchanged"):
        evidence["failures"].append("the report's sources changed during its run")
    for name in sorted(reached):
        result = report["results"].get(f"lemmas-{owner[name]}")
        if not result or not result.get("passed"):
            evidence["failures"].append(
                f"stage lemmas-{owner[name]} not passed for {name}"
            )
    return evidence


def run(args, build, sources, function=None, properties=(), alarm="non-finite"):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    path, entry = STRATEGY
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
        alarm,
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
                timeout=7200,
            ).returncode
        except subprocess.TimeoutExpired:
            code = None
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    if function:
        selected = {row["function"] for row in rows} == {function}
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
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/clear-check"))
    parser.add_argument(
        "--solver-report",
        type=Path,
        help="check_solver.py report.json (full or --lemmas) that proves the imported lemmas",
    )
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True)
    clear = CORE / "src/nc_clear.c"
    # nc_motion.c's lemmas are proved by check_motion.py and the lemma gates,
    # and nothing here needs them. As hypotheses they reach every goal, and
    # their real-arithmetic bounds slowed unrelated projection goals past
    # their budget, so here they are only checked.
    motion = CORE / "src/nc_motion.c"
    scoped_motion = build / "nc_motion.c"
    scoped_motion.write_text(
        re.sub(
            r"(?m)^([ \t]*(?:/\*@\s*)?)(?:check\s+)?lemma\s+(\w+)",
            r"\1check lemma \2",
            motion.read_text(),
        )
    )
    solver = CORE / "src/nc_solver.c"
    scoped_solver = build / "nc_solver.c"
    scoped_solver.write_text(import_solver(solver.read_text(), IMPORTS))
    scoped = {motion: scoped_motion, solver: scoped_solver}
    # A lemma sees only earlier lemmas, and nc_clear.c uses those of nc_collision.c.
    sources = [
        scoped.get(path, path)
        for path in [*sorted(set((CORE / "src").glob("*.c")) - {clear}), clear]
    ]
    text = clear.read_text()
    if re.search(r"\b(axiom|admit)\b", text):
        raise ValueError("Unexpected assumption in nc_clear.c")
    lemmas = re.findall(r"\blemma (\w+)", text)
    report_path = args.solver_report.resolve() if args.solver_report else None
    evidence = solver_evidence(report_path, IMPORTS, lemmas)
    inputs = [
        Path(__file__).resolve(),
        *sources,
        motion,
        solver,
        *([report_path] if report_path and report_path.is_file() else []),
        *sorted((CORE / "src").glob("*.h")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
    ]
    before = {str(path): sha256(path) for path in inputs}

    results = {"lemmas": run(args, build / "lemmas", sources, properties=lemmas)}
    print(
        "lemmas",
        results["lemmas"]["proved"],
        "of",
        results["lemmas"]["goals"],
        flush=True,
    )
    for name, alarm in FUNCTIONS.items():
        results[name] = run(args, build / name, sources, name, alarm=alarm)
        print(name, results[name]["proved"], "of", results[name]["goals"], flush=True)
    # A function with open goals passes only its own row's other goals; the
    # open goals stay listed and its row stays failed.
    open_goals = {}
    for name, expected in OPEN.items():
        result = results[name]
        open_goals[name] = sorted(result["unproved"])
        result["only_expected_open"] = (
            result["exit_code"] == 0
            and result["selected"]
            and set(result["unproved"]) == set(expected)
        )

    controls = {}
    for name, (function, prop, original, replacement) in CONTROLS.items():
        if text.count(original) != 1:
            raise ValueError("Expected one mutation site: " + name)
        mutant = build / f"{name}.c"
        mutant.write_text(text.replace(original, replacement))
        result = run(
            args,
            build / name,
            [mutant if path == clear else path for path in sources],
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

    for name, (lemma, original, replacement) in LEMMA_CONTROLS.items():
        if text.count(original) != 1:
            raise ValueError("Expected one mutation site: " + name)
        mutant = build / f"{name}.c"
        mutant.write_text(text.replace(original, replacement))
        result = run(
            args,
            build / name,
            [mutant if path == clear else path for path in sources],
            properties=[lemma],
        )
        result["rejected"] = (
            result["exit_code"] == 0
            and result["selected"]
            and result["proved"] < result["goals"]
        )
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    # A strengthened import still parses as an import, and the evidence tie
    # alone must refuse it.
    solver_text = solver.read_text()
    for name, (original, replacement) in IMPORT_CONTROLS.items():
        if solver_text.count(original) != 1:
            raise ValueError("Expected one mutation site: " + name)
        mutant = solver_text.replace(original, replacement)
        import_solver(mutant, IMPORTS)
        result = solver_evidence(report_path, IMPORTS, lemmas, mutant)
        result["rejected"] = bool(result["failures"])
        controls[name] = result
        print(name, "rejected" if result["rejected"] else "ACCEPTED", flush=True)

    unchanged = before == {str(path): sha256(path) for path in inputs}
    passed = (
        unchanged
        and not evidence["failures"]
        and all(
            result["passed"] or result.get("only_expected_open", False)
            for result in results.values()
        )
        and all(result["rejected"] for result in controls.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "whole_core_proof": False,
        "source_unchanged": unchanged,
        "open_goals": open_goals,
        "imported_lemmas": evidence,
        "results": results,
        "negative_controls": controls,
        "input_sha256": before,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    goals = sum(result["goals"] for result in results.values())
    proved = sum(result["proved"] for result in results.values())
    print(f"Clear goal proof: {proved} of {goals} goals; passed={passed}")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
