"""Inspect the budget trace's parsed inductive definition without modifying it.

This checks the two constructor shapes and positive recursion, plus rejection
controls. It is not a WP proof of the C loop or a theorem about ideal FK.
"""

import argparse
import copy
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_inductive(data, core):
    assert len(data["declarations"]) == 1
    definition = data["declarations"][0]
    assert definition["name"] == "budget_trace_chain"
    assert Path(definition["file"]) == core / "src/nc_internal.h"
    assert len(definition["cases"]) == 2
    empty, append = definition["cases"]
    for case in (empty, append):
        assert case["labels"] == 1 and case["type_parameters"] == 0
        assert case["conclusion_is_self_application"]
        assert case["self_premises"] == case["direct_self_premises"]
    assert empty["name"] == "budget_trace_empty" and empty["bound_variables"] == 3
    assert empty["self_premises"] == 0
    assert empty["premise_conjuncts"] == [
        "last.rotation ≡ 0",
        "last.position ≡ 0",
        "last.travel ≡ 0",
    ]
    assert empty["conclusion"] == "budget_trace_chain{L}(model, q, 0, last)"
    assert append["name"] == "budget_trace_append" and append["bound_variables"] == 6
    assert append["self_premises"] == 1
    assert append["premise_conjuncts"] == [
        "0 ≤ n",
        "n < model->count",
        "n < 16",
        "budget_trace_chain{L}(model, q, n, before)",
        "budget_trace_origin{L}(&model->joints[n].origin, before, middle)",
        "budget_trace_motion(model->joints[n].kind, *(q + n), middle, after)",
    ]
    assert append["conclusion"] == "budget_trace_chain{L}(model, q, n + 1, after)"


def main():
    if sys.flags.optimize:
        raise SystemExit("Run this audit without Python assertion removal")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", type=Path, default=HERE.parent)
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument(
        "--build",
        type=Path,
        default=HERE.parents[4] / "target/ik-c/research-budget-trace",
    )
    args = parser.parse_args()
    core, build = args.core.resolve(), args.build.resolve()
    build.mkdir(parents=True, exist_ok=False)
    frama = Path(shutil.which(args.frama_c) or args.frama_c).resolve()
    finder = os.environ.get("OCAMLFIND", str(frama.with_name("ocamlfind")))
    version = subprocess.check_output([str(frama), "-version"], text=True).strip()
    if not version.startswith("32.1"):
        raise SystemExit("This parsed inventory is qualified for Frama-C 32.1")
    original = HERE / "budget_trace_inventory.ml"
    source = build / original.name
    source.write_bytes(original.read_bytes())
    module = source.with_suffix(".cmxs")
    raw, log = build / "inductive.json", build / "commands.log"
    sources = sorted(core.glob("src/*.c"))
    tracked = sources + sorted(core.glob("src/*.h")) + sorted(core.glob("include/*.h"))
    assert core / "src/nc_acceptance.c" in sources
    inputs = {str(p): sha(p) for p in [Path(__file__), original, *tracked]}
    commands = [
        [
            finder,
            "ocamlopt",
            "-thread",
            "-package",
            "frama-c.kernel,yojson",
            "-shared",
            str(source),
            "-o",
            str(module),
        ],
        [
            str(frama),
            "-load-module",
            str(module),
            "-cpp-extra-args=-Iinclude",
            *map(str, sources),
        ],
    ]
    with log.open("w") as stream:
        for command in commands:
            subprocess.run(
                command,
                cwd=core,
                env={**os.environ, "NC_INDUCTIVE_INVENTORY": str(raw)},
                stdout=stream,
                stderr=subprocess.STDOUT,
                check=True,
            )
    data = json.loads(raw.read_text())
    check_inductive(data, core)
    controls = {}
    for name in ("missing_origin", "skipped_index", "negative_recursion"):
        changed = copy.deepcopy(data)
        case = changed["declarations"][0]["cases"][1]
        if name == "missing_origin":
            case["premise_conjuncts"].pop(4)
        elif name == "skipped_index":
            case["conclusion"] = "budget_trace_chain{L}(model, q, n + 2, after)"
        else:
            case["direct_self_premises"] = 0
        try:
            check_inductive(changed, core)
        except AssertionError:
            controls[name] = True
        else:
            controls[name] = False
    assert all(controls.values())
    assert all(sha(Path(p)) == digest for p, digest in inputs.items())
    report = {
        "scope": __doc__,
        "passed": True,
        "frama_c_version": version,
        "commands": commands,
        "negative_controls": controls,
        "source_unchanged": True,
        "input_sha256": inputs,
        "parsed_definition": {"path": str(raw), "sha256": sha(raw)},
        "log": {"path": str(log), "sha256": sha(log)},
        "c_execution_proved_by_this_check": False,
        "ideal_fk_accuracy_proved_by_this_check": False,
        "full_core_proof_complete": False,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        "Budget trace definition: two constructors and three rejection controls passed"
    )


if __name__ == "__main__":
    main()
