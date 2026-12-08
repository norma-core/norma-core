"""Replay the proof that a chosen goal is a converged solution with a clear scene check.

The proof covers choose_clear_goal, the part of nc_ik_solve_clear that runs
after the last solver call when there is no start configuration, and every
helper and lemma of nc_clear.c that it uses.

Not covered:
- nc_ik_solve_clear itself. choose_clear_goal requires facts about the solver
  results, and nc_ik_solve has no contract that provides them.
- choose_clear_motion, and nc_motion_check, which has no contract.
- The callee contracts. check_scene.py replays nc_scene_check.
- Lemmas of the other source files.
- Overflow of the distance to the first seed. squared_change and seed_distance
  may return infinity, so only NaN is an alarm there.
"""

import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent
STRATEGY = (HERE / "strategies/clear-check.c", "clear_default")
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
}


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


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
                timeout=1200,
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
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True)
    clear = CORE / "src/nc_clear.c"
    # A lemma sees only earlier lemmas, and nc_clear.c uses those of nc_collision.c.
    sources = [*sorted(set((CORE / "src").glob("*.c")) - {clear}), clear]
    text = clear.read_text()
    if re.search(r"\b(axiom|admit)\b", text):
        raise ValueError("Unexpected assumption in nc_clear.c")
    lemmas = re.findall(r"\blemma (\w+)", text)
    inputs = [
        Path(__file__).resolve(),
        *sources,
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
