"""Replay the motion-check proofs that exist so far.

Only the by-value sample evidence is covered: strategies/motion-sample-experiment.c
states the FK trace of one sample by value and shows that it survives a second
nc_fk call that overwrites the link poses. It relies on the contract of nc_fk,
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
FUNCTIONS = {
    "motion_links": SAMPLE,
    "sample_value_experiment": SAMPLE,
}
LEMMA_BLOCK = "/*@ axiomatic SampleValue {"
# Each mutation must leave the named property unproved. Properties are proved from the
# others, so each control names the first one its mutation breaks.
CONTROLS = {
    "link_from_wrong_joint": (
        "sample_value_experiment",
        "copied",
        "        v.links[j] = w->links[j];\n",
        "        v.links[j] = w->links[0];\n",
    ),
    "origin_not_captured": (
        "sample_value_experiment",
        "copied_origin",
        "        v.origins[j] = m->joints[j].origin;\n",
        "        v.origins[j] = m->tip;\n",
    ),
    "second_configuration_claimed": (
        "sample_value_experiment",
        "kept_sample",
        "v.q[j] == \\at(q1[j],Pre)",
        "v.q[j] == \\at(q2[j],Pre)",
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
    inputs = [
        Path(__file__).resolve(),
        *sources,
        *sorted((CORE / "src").glob("*.h")),
        *sorted((CORE / "include").glob("*.h")),
        *sorted((HERE / "strategies").glob("*.c")),
    ]
    before = {str(path): sha256(path) for path in inputs}

    results = {
        "lemmas": run(args, build / "lemmas", sources, SAMPLE, properties=lemmas)
    }
    print(
        "lemmas",
        results["lemmas"]["proved"],
        "of",
        results["lemmas"]["goals"],
        flush=True,
    )
    for name, strategy in FUNCTIONS.items():
        results[name] = run(args, build / name, sources, strategy, name)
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
            [mutant if path == EXPERIMENT else path for path in sources],
            SAMPLE,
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
