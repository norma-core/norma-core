"""Inspect the core's parsed inductive definitions without modifying them.

This checks the two constructor shapes and positive recursion of the budget trace and of
its two by-value copies, the shape of the motion check's travel trace, and that the core
has no other inductive definition, plus rejection controls. It is not a WP proof of the C loop or a theorem about ideal FK.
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


def check_travel(definition):
    """The motion check's trace: one base case, and one step whose only recursion is a premise."""
    assert len(definition["cases"]) == 2
    base, joint = definition["cases"]
    for case in (base, joint):
        assert case["labels"] == 1 and case["type_parameters"] == 0
    assert base["name"] == "travel_base" and base["premise_conjuncts"] == []
    assert base["self_premises"] == 0 and base["conclusion_is_self_application"]
    assert base["conclusion"] == (
        "travel_trace{L}(m, start, goal, far, seed, far, seed, 0, 0)"
    )
    assert joint["name"] == "travel_joint"
    assert joint["premise_conjuncts"] == ["0 ≤ j", "j < far"]
    # The parser reports this case as one implication chain. Its first link is the trace one
    # joint further out, its last is the conclusion, and no link between mentions the trace.
    chain = [" ".join(link.split()) for link in joint["conclusion"].split("⇒")]
    assert len(chain) == 6
    assert chain[0] == (
        "travel_trace{L}(m, start, goal, far, seed, j + 1, old_reach, old_rate, old_drift)"
    )
    assert (
        chain[-1] == "travel_trace{L}(m, start, goal, far, seed, j, reach, rate, drift)"
    )
    assert not any("travel_trace" in link for link in chain[1:-1])


# The budget chain is stated three times: over a joint array, and by value over a solver
# result and over a motion sample. Each entry is the definition's file, the prefix of its
# case names, the term the chain runs over and the joint value read at index n.
CHAINS = {
    "budget_trace_chain": ("src/nc_internal.h", "budget_trace", "q", "*(q + n)"),
    "budget_result_chain": ("src/nc_internal.h", "budget_result", "r", "r.q[n]"),
    "budget_value_chain": ("src/nc_motion.c", "budget_value", "v", "v.q[n]"),
}


def check_chain(definition, name, core):
    file, prefix, subject, joint = CHAINS[name]
    assert Path(definition["file"]) == core / file
    assert len(definition["cases"]) == 2
    empty, append = definition["cases"]
    for case in (empty, append):
        assert case["labels"] == 1 and case["type_parameters"] == 0
        assert case["conclusion_is_self_application"]
        assert case["self_premises"] == case["direct_self_premises"]
    assert empty["name"] == prefix + "_empty" and empty["bound_variables"] == 3
    assert empty["self_premises"] == 0
    assert empty["premise_conjuncts"] == [
        "last.rotation ≡ 0",
        "last.position ≡ 0",
        "last.travel ≡ 0",
    ]
    assert empty["conclusion"] == f"{name}{{L}}(model, {subject}, 0, last)"
    assert append["name"] == prefix + "_append" and append["bound_variables"] == 6
    assert append["self_premises"] == 1
    assert append["premise_conjuncts"] == [
        "0 ≤ n",
        "n < model->count",
        "n < 16",
        f"{name}{{L}}(model, {subject}, n, before)",
        "budget_trace_origin{L}(&model->joints[n].origin, before, middle)",
        f"budget_trace_motion(model->joints[n].kind, {joint}, middle, after)",
    ]
    assert append["conclusion"] == f"{name}{{L}}(model, {subject}, n + 1, after)"


def check_inductive(data, core):
    # Every inductive definition in the core is listed here, so a new one cannot arrive unseen.
    found = {definition["name"]: definition for definition in data["declarations"]}
    assert len(found) == len(data["declarations"])
    assert sorted(found) == sorted([*CHAINS, "travel_trace"])
    assert Path(found["travel_trace"]["file"]) == core / "src/nc_internal.h"
    check_travel(found["travel_trace"])
    for name in CHAINS:
        check_chain(found[name], name, core)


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

    def by_name(changed, name):
        return next(d for d in changed["declarations"] if d["name"] == name)

    for name in (
        "missing_origin",
        "skipped_index",
        "negative_recursion",
        "unlisted_inductive",
        "travel_skips_a_joint",
        "travel_recursion_in_a_bound",
        "result_reads_another_joint",
        "value_missing_motion",
    ):
        changed = copy.deepcopy(data)
        case = by_name(changed, "budget_trace_chain")["cases"][1]
        travel = by_name(changed, "travel_trace")["cases"][1]
        if name == "missing_origin":
            case["premise_conjuncts"].pop(4)
        elif name == "skipped_index":
            case["conclusion"] = "budget_trace_chain{L}(model, q, n + 2, after)"
        elif name == "negative_recursion":
            case["direct_self_premises"] = 0
        elif name == "unlisted_inductive":
            changed["declarations"].append(
                {**by_name(changed, "travel_trace"), "name": "other"}
            )
        elif name == "travel_skips_a_joint":
            travel["conclusion"] = travel["conclusion"].replace("j + 1", "j + 2")
        elif name == "result_reads_another_joint":
            result = by_name(changed, "budget_result_chain")["cases"][1]
            result["premise_conjuncts"][5] = result["premise_conjuncts"][5].replace(
                "r.q[n]", "r.q[0]"
            )
        elif name == "value_missing_motion":
            by_name(changed, "budget_value_chain")["cases"][1]["premise_conjuncts"].pop(
                5
            )
        else:
            travel["conclusion"] = travel["conclusion"].replace(
                "≤ reach",
                "≤ reach ∧ travel_trace{L}(m, start, goal, far, seed, j, 0, 0, 0)",
            )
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
        "Inductive definitions: three budget chains, travel trace, and eight rejection controls passed"
    )


if __name__ == "__main__":
    main()
