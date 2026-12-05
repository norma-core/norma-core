"""Check the experimental FK mathematics with the pinned Lean kernel.

This verifies the mathematical layer only. It does not establish that all C
callers discharge its premises or certify the complete kinematics core.
"""

import argparse
import hashlib
import importlib.util
import json
import re
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parent


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def budget_negative_controls(gate, mathlib, source, budget, build):
    """The endpoint proof must reject missing or weakened executed-budget steps."""
    mutations = {
        "halved_rounding_budget": (
            "(1/70368744177664)*(1+before.rotation)*(1+r)",
            "(1/140737488355328)*(1+before.rotation)*(1+r)",
        ),
        "omitted_origin_update": (
            "(origin : BudgetOriginStep (origins n.toNat) before middle)",
            "(origin : True)",
        ),
        "skipped_origin_budget_in_motion": (
            "(motion : BudgetMotionStep (kinds n.toNat) (q n.toNat) middle after)",
            "(motion : BudgetMotionStep (kinds n.toNat) (q n.toNat) before after)",
        ),
        "skipped_trace_index": (
            "BudgetTrace count origins kinds q (n+1) after",
            "BudgetTrace count origins kinds q (n+2) after",
        ),
        "omitted_final_local_update": (
            "BudgetOriginStep offsetPose prefixBudget finished ∧",
            "True ∧",
        ),
    }
    if source.count(budget.strip()) != 1:
        raise ValueError("The compiled source must contain the actual budget proof")
    controls = {}
    for name, (original, replacement) in mutations.items():
        if budget.count(original) != 1:
            raise ValueError("Budget control does not target one premise: " + name)
        changed = budget.replace(original, replacement)
        mutated = source.replace(budget.strip(), changed.strip())
        path = build / ("negative-" + name + ".lean")
        path.write_text(mutated)
        result = gate.run_lean(mathlib, mutated)
        log = path.with_suffix(".log")
        log.write_text(result.stdout)
        if result.returncode == 0 or "error:" not in result.stdout:
            raise ValueError("Budget theorem accepted a weakened premise: " + name)
        controls[name] = {
            "rejected": True,
            "exit_code": result.returncode,
            "original": original,
            "replacement": replacement,
            "source": {"path": str(path), "sha256": sha(path)},
            "log": {"path": str(log), "sha256": sha(log)},
        }
        print("Budget math control rejected: " + name, flush=True)
    return controls


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mathlib", type=Path, required=True)
    parser.add_argument(
        "--build", type=Path, default=CORE.parents[3] / "target/ik-c/research-math"
    )
    args = parser.parse_args()
    gate_path = CORE / "proof/math/check.py"
    spec = importlib.util.spec_from_file_location("kinematics_math_gate", gate_path)
    gate = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gate)
    manifest_path = CORE / "proof/math/toolchain.json"
    manifest = json.loads(manifest_path.read_text())
    dependencies = gate.dependency_identity(args.mathlib.resolve(), manifest)
    sources = [
        (CORE / "proof/math/PolarBound.lean", "NormaKinematics"),
        (HERE / "math/BoundedTrig.lean", "NormaTrig"),
        (HERE / "math/BoundedMotion.lean", "NormaMotion"),
        (HERE / "math/Predicates.lean", "NormaFKTrace"),
        (HERE / "math/FKTrace.lean", "NormaFKTrace"),
        (HERE / "math/BudgetTrace.lean", "NormaFKTrace"),
    ]
    inputs = {
        str(p): sha(p)
        for p in [gate_path, manifest_path, Path(__file__), *(p for p, _ in sources)]
    }
    imports, bodies, names = [], [], []
    for path, namespace in sources:
        source = path.read_text()
        names.extend(
            namespace + "." + name
            for name in re.findall(r"^(?:theorem|lemma) (\w+)", source, re.MULTILINE)
        )
        for line in source.splitlines():
            if line.startswith("import ") and line not in imports:
                imports.append(line)
        bodies.append(
            "\n".join(
                line for line in source.splitlines() if not line.startswith("import ")
            )
        )
    source = "\n".join(imports + bodies)
    source += "\n" + "\n".join("#print axioms " + name for name in names) + "\n"
    args.build.mkdir(parents=True, exist_ok=True)
    source_path = args.build / "FKTraceAudit.lean"
    source_path.write_text(source)
    started = time.monotonic()
    result = gate.run_lean(args.mathlib.resolve(), source)
    log_path = args.build / "proof.log"
    log_path.write_text(result.stdout)
    axioms = (
        gate.audit_axioms(result.stdout, names, gate.FOUNDATIONAL_AXIOMS)
        if result.returncode == 0
        else {}
    )
    controls = (
        budget_negative_controls(
            gate,
            args.mathlib.resolve(),
            source,
            (HERE / "math/BudgetTrace.lean").read_text(),
            args.build,
        )
        if result.returncode == 0
        else {}
    )
    unchanged = all(sha(Path(p)) == digest for p, digest in inputs.items())
    report = {
        "passed": result.returncode == 0 and unchanged,
        "exit_code": result.returncode,
        "seconds": time.monotonic() - started,
        "source_unchanged": unchanged,
        "checked_theorems": len(axioms),
        "kernel_axioms": axioms,
        "budget_negative_controls": controls,
        "trust_level": 0,
        "warnings_as_errors": True,
        "dependencies": dependencies,
        "input_sha256": inputs,
        "source": {"path": str(source_path), "sha256": sha(source_path)},
        "log": {"path": str(log_path), "sha256": sha(log_path)},
        "full_core_proof_complete": False,
    }
    (args.build / "proof.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        f"Lean mathematics: {len(axioms)} checked theorems; passed={report['passed']}"
    )
    if not report["passed"]:
        print(result.stdout)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
