"""Recheck both path-sampling kernels and the planner's two arithmetic lemmas."""

import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
FUNCTIONS = {
    "nc_path_steps": "path_grid_body",
    "nc_path_interpolate": "path_sample_body",
}
LEMMAS = ("path_grid_double", "path_grid_end")
START = "/* Power-of-two subdivision"
END = "/* Rodrigues polynomial"


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def extract(core):
    text = (core / "src/nc_math.c").read_text()
    if text.count(START) != 1 or text.count(END) != 1:
        raise ValueError(f"Expected one path-sampling section in {core}")
    block = text[text.index(START) : text.index(END)]
    if re.search(r"\b(?:axiomatic|axiom|admit)\b", block):
        raise ValueError("Unexpected assumption in path-sampling source")
    return block


def run_proof(args, build, source, selector, *, function=None):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    command = [
        args.frama_c,
        f"-cpp-extra-args=-I{args.include}",
        str(source),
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
        "5",
        "-wp-par",
        "2",
        "-wp-unfold-assigns",
        "2",
        "-wp-split",
        "-wp-cache",
        "none",
        "-wp-out",
        str(build / "generated"),
        "-wp-report-json",
        str(raw),
    ]
    if args.why3_config:
        command.extend(["-wp-why3-extra-config", str(args.why3_config)])
    command.extend(
        [
            str(args.strategy),
            "-wp-prover",
            "qed,tip",
            "-wp-strategy",
            selector,
            "-wp-auto-depth",
            "12",
            "-wp-session",
            str(build / "session"),
            "-wp-script",
            "init",
        ]
    )
    if function:
        command.extend(["-rte-initialized", function, "-wp-fct", function])
    else:
        command.extend(["-wp-prop", ",".join(LEMMAS)])
    with log.open("w") as stream:
        try:
            code = subprocess.run(
                command,
                check=False,
                stdout=stream,
                stderr=subprocess.STDOUT,
                timeout=360,
            ).returncode
        except subprocess.TimeoutExpired:
            code = None
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    selected = (
        {row["function"] for row in rows} == {function}
        if function
        else sorted(row["property"] for row in rows)
        == sorted(f"check_lemma_{name}" for name in LEMMAS)
    )
    proved = sum(row["passed"] and row["verdict"] == "valid" for row in rows)
    return {
        "passed": code == 0 and bool(rows) and selected and proved == len(rows),
        "command": command,
        "exit_code": code,
        "goal_count": len(rows),
        "proved": proved,
        "goals_sha256": sha256(raw) if raw.is_file() else None,
        "log_sha256": sha256(log),
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path)
    parser.add_argument("--build", type=Path, default=Path("target/ik-c/path-sampling"))
    args = parser.parse_args()
    args.strategy = HERE / "strategies/path-sampling.c"
    args.include = PROJECT / "include"
    candidate = HERE / "candidate"
    block = extract(PROJECT)
    if extract(candidate) != block:
        raise ValueError("The maintained and experimental path-sampling sources differ")
    header = args.include / "nc_ik.h"
    candidate_header = candidate / "include/nc_ik.h"
    for macro in ("NC_IK_MAX_DOF", "NC_PATH_MAX_STEPS"):
        pattern = rf"(?m)^#define\s+{macro}\s+[^\n]+"
        definition = re.findall(pattern, header.read_text())
        if (
            len(definition) != 1
            or re.findall(pattern, candidate_header.read_text()) != definition
        ):
            raise ValueError(
                f"The two libraries must share the same {macro} definition"
            )
    args.build = args.build.resolve()
    args.build.mkdir(parents=True)
    prefix = '#include "nc_ik.h"\n#include <math.h>\n\n'
    body = args.build / "path-sampling.c"
    body.write_text(prefix + block)
    checked = block
    for name in LEMMAS:
        token = f"/*@ lemma {name}:"
        if checked.count(token) != 1:
            raise ValueError(f"Expected one definition of {name}")
        checked = checked.replace(token, f"/*@ check lemma {name}:", 1)
    lemma_source = args.build / "checked-lemmas.c"
    lemma_source.write_text(prefix + checked)
    lemmas = run_proof(
        args, args.build / "lemmas", lemma_source, "path_grid_definition"
    )
    results = {}
    if lemmas["passed"]:
        for name, strategy in FUNCTIONS.items():
            results[name] = run_proof(
                args, args.build / name, body, strategy, function=name
            )
    passed = (
        lemmas["passed"]
        and set(results) == set(FUNCTIONS)
        and all(result["passed"] for result in results.values())
    )
    inputs = [
        Path(__file__).resolve(),
        PROJECT / "src/nc_math.c",
        candidate / "src/nc_math.c",
        header,
        candidate_header,
        args.strategy,
    ]
    if args.why3_config:
        inputs.append(args.why3_config.resolve())
    report = {
        "passed": passed,
        "scope": __doc__,
        "whole_path_proof": False,
        "whole_core_proof": False,
        "assumptions": [
            "Stock Frama-C models of isfinite and fabs",
            "Binary64 with round-to-nearest ties-to-even and contraction disabled",
            "The callers satisfy the array, initialized-input, and numeric preconditions",
        ],
        "lemmas": lemmas,
        "functions": results,
        "input_sha256": {str(path): sha256(path) for path in inputs},
    }
    (args.build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        json.dumps({"passed": passed, "proof_report": str(args.build / "report.json")})
    )
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
