"""Exercise the global-logic gate with the real Frama-C parser and WP.

These are deliberately tiny test programs, not implementation proof evidence.
Negative cases must fail for the intended reason before implementation proof.
"""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from check import HELPERS

CONTRACT = r"/*@ requires x >= 0; assigns \nothing; ensures \result == x; */"
CASES = (
    ("true_lemma", r"/*@ lemma identity: \forall integer x; x == x; */", "", None),
    (
        "check_lemma",
        r"/*@ check lemma identity: \forall integer x; x == x; */",
        "",
        None,
    ),
    (
        "false_lemma",
        "/*@ lemma broken: 0 == 1; */",
        "",
        "Global lemma proof incomplete",
    ),
    (
        "macro_false_lemma",
        "#define NC_FACT (0 == 1)\n/*@ lemma hidden: NC_FACT; */",
        "",
        "Global lemma proof incomplete",
    ),
    (
        "own_axiom",
        "/*@ axiomatic Bad { axiom contradiction: 0 == 1; } */",
        "",
        "Unapproved axioms",
    ),
    ("admitted_assertion", "", "/*@ admit 0 == 1; */", "Unapproved axioms"),
    (
        "filtered_false_lemma",
        "/*@ lemma filtered_out: 0 == 1; */",
        "",
        "Global lemma proof incomplete",
    ),
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    args = parser.parse_args()
    here = Path(__file__).resolve().parent
    base = args.build.resolve() / "logic-gate-controls"
    base.mkdir(parents=True, exist_ok=True)
    inputs = [
        here / name
        for name in ("check.py", "logic_inventory.ml", "check_logic_gate.py")
    ]

    def fingerprint():
        return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}

    hashes = fingerprint()
    rows = []
    for name, prefix, body, failure in CASES:
        core = base / name
        for directory in ("src", "include", "proof", "build"):
            (core / directory).mkdir(parents=True, exist_ok=True)
        for filename in ("check.py", "logic_inventory.ml"):
            shutil.copyfile(here / filename, core / "proof" / filename)
        filtered = name == "filtered_false_lemma"
        functions = HELPERS if filtered else ("specimen",)
        source = (
            prefix
            + "\n"
            + "\n".join(
                CONTRACT + f"\nint {function}(int x) {{ {body} return x; }}"
                for function in functions
            )
        )
        filename = "nc_math.c" if filtered else "specimen.c"
        (core / "src" / filename).write_text(source + "\n")
        command = [
            sys.executable,
            str(core / "proof/check.py"),
            "--build",
            str(core / "build"),
            "--provers",
            "qed",
            "--scope",
            "helpers" if filtered else "full",
        ]
        result = subprocess.run(
            command,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            check=False,
        )
        (core / "run.log").write_text(result.stdout)
        passed = (
            result.returncode == 0
            if failure is None
            else (result.returncode != 0 and failure in result.stdout)
        )
        if failure is not None:
            stem = "control" if filtered else "full"
            passed = passed and not (core / "build" / f"{stem}-proof.json").exists()
        rows.append(
            {
                "case": name,
                "exit_code": result.returncode,
                "expected_failure": failure,
                "passed": passed,
                "source_sha256": hashlib.sha256((source + "\n").encode()).hexdigest(),
                "command": command,
                "log": str(core / "run.log"),
            }
        )
    assert hashes == fingerprint(), "Logic gate control inputs changed"
    report = {
        "scope": __doc__,
        "input_sha256": hashes,
        "frama_c_version": subprocess.check_output(
            [os.environ.get("FRAMA_C", "frama-c"), "-version"], text=True
        ).strip(),
        "cases": rows,
        "all_passed": all(row["passed"] for row in rows),
    }
    (base / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    if not report["all_passed"]:
        raise SystemExit(f"Real logic gate controls failed; inspect {base}")
    print(f"Real logic gate controls: {len(rows)}/{len(rows)} passed")


if __name__ == "__main__":
    main()
