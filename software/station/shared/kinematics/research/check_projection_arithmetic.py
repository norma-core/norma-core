"""Replay the candidate's projection arithmetic, including its owned callees."""

import argparse
import hashlib
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
CANDIDATE = HERE / "candidate"
LEMMAS = (
    "projection_magnitude_scale",
    "projection_signed_sum_size",
    "projection_dot_size",
)
FUNCTIONS = (
    "nc_upper_add",
    "nc_upper_mul",
    "nc_dot",
    "projection_add_upper",
    "projection_dot_error",
    "projection_dot_upper",
)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(args, build, sources, function=None):
    build.mkdir()
    raw = build / "goals.json"
    log = build / "run.log"
    command = [
        args.frama_c,
        f"-cpp-extra-args=-I{CANDIDATE / 'include'}",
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
        "2",
        "-wp-unfold-assigns",
        "2",
        "-wp-split",
        "-wp-cache",
        "none",
        "-wp-report-json",
        str(raw),
    ]
    provers = "qed,alt-ergo,z3"
    if args.why3_config and function in {"nc_dot", "nc_upper_add", "nc_upper_mul"}:
        provers += ",gappa"
        command.extend(["-wp-why3-extra-config", str(args.why3_config.resolve())])
    command.extend(["-wp-prover", provers])
    if function:
        command.extend(["-wp-fct", function, "-rte-initialized", function])
    else:
        command.extend(["-wp-prop", ",".join(LEMMAS)])
    with log.open("w") as stream:
        try:
            code = subprocess.run(
                command,
                stdout=stream,
                stderr=subprocess.STDOUT,
                timeout=180,
                check=False,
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
        "goals": len(rows),
        "proved": proved,
        "command": command,
        "exit_code": code,
        "goals_sha256": sha256(raw) if raw.is_file() else None,
        "unproved": [row["goal"] for row in rows if row["verdict"] != "valid"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path)
    parser.add_argument(
        "--build", type=Path, default=Path("target/ik-c/projection-arithmetic")
    )
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True, exist_ok=True)
    sources = sorted((CANDIDATE / "src").glob("*.c"))
    collision = CANDIDATE / "src/nc_collision.c"
    checked_source = build / "projection-lemmas.c"
    text = collision.read_text()
    lemmas = []
    for name in LEMMAS:
        declaration = f"/*@ lemma {name}:"
        if text.count(declaration) != 1:
            raise ValueError(f"Expected one definition of {name}")
        start = text.index(declaration)
        end = text.index("*/", start) + len("*/")
        lemmas.append(text[start:end].replace("/*@ lemma ", "/*@ check lemma ", 1))
    checked_source.write_text("\n\n".join(lemmas) + "\n")

    # Keep unrelated matrix and geometry lemmas out of Gappa's float goals.
    # This kernel uses no types, macros, globals, or functions from the headers.
    math_source = CANDIDATE / "src/nc_math.c"
    header = CANDIDATE / "src/nc_internal.h"
    dot_declaration = "double nc_dot(const double a[3], const double b[3])"
    declaration = r"/*@ terminates \true; exits \false; */" + "\n" + dot_declaration
    if header.read_text().count(declaration + ";") != 1:
        raise ValueError("Check the nc_dot declaration and contract before replaying")
    dot_body = re.findall(
        rf"(?ms)^/\*@(?:(?!\*/).)*\*/\n{re.escape(dot_declaration)} \{{\n.*?^\}}",
        math_source.read_text(),
    )
    if len(dot_body) != 1:
        raise ValueError("Expected one self-contained nc_dot body and contract")
    dot_source = build / "dot-kernel.c"
    dot_source.write_text(declaration + ";\n\n" + dot_body[0] + "\n")
    inputs = [
        *sources,
        *sorted(CANDIDATE.glob("*/*.h")),
        Path(__file__),
        checked_source,
        dot_source,
    ]
    if args.why3_config:
        inputs.append(args.why3_config.resolve())
    hashes = {str(path): sha256(path) for path in inputs}
    arithmetic = run(args, build / "lemmas", [checked_source])
    results = {}
    if arithmetic["passed"]:
        for name in FUNCTIONS:
            proof_sources = [dot_source] if name == "nc_dot" else sources
            results[name] = run(args, build / name, proof_sources, function=name)
    unchanged = all(sha256(Path(path)) == digest for path, digest in hashes.items())
    passed = (
        unchanged
        and arithmetic["passed"]
        and set(results) == set(FUNCTIONS)
        and all(result["passed"] for result in results.values())
    )
    report = {
        "passed": passed,
        "scope": __doc__,
        "whole_core_proof": False,
        "lemmas": arithmetic,
        "functions": results,
        "input_sha256": hashes,
        "assumptions": [
            "Stock Frama-C binary64 and fabs models",
            "Round-to-nearest ties-to-even and contraction disabled",
            "Callers establish the initialization, memory and operand bounds",
        ],
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({"passed": passed, "proof_report": str(build / "report.json")}))
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
