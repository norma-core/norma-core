"""Check exact geometric lemmas, pinned dependencies and every theorem's axioms.

Run with --mathlib /path/to/pinned/mathlib4 after `lake exe cache get
Mathlib/Analysis/Matrix/PosDef.lean Mathlib/Analysis/Matrix/Normed.lean
Mathlib/Tactic.lean
Mathlib/Analysis/SpecialFunctions/Trigonometric/Bounds.lean
Mathlib/Analysis/SpecialFunctions/Trigonometric/Inverse.lean
Mathlib/Analysis/Real/Pi/Bounds.lean` in that checkout.
This is a separate mathematical component, not a full C proof acceptance gate.
"""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CORE = HERE.parents[1]
FOUNDATIONAL_AXIOMS = {"propext", "Classical.choice", "Quot.sound"}
REQUIRED = {
    "NormaKinematics.exists_closest_rotation",
    "NormaKinematics.rotation_budget_sound",
    "NormaKinematics.rowMajor_det",
    "NormaKinematics.rowMajor_gram",
    "NormaKinematics.c_rotation_budget_sound",
    "NormaKinematics.c_angle_budget_sound",
    "NormaKinematics.rodrigues_proper",
    "NormaKinematics.normalized_axis_unit",
    "NormaKinematics.c_rodrigues_budget_sound",
    "NormaKinematics.c_rodrigues_entry_contract",
    "NormaKinematics.row_major_rodrigues_entry_error",
    "NormaKinematics.unit_axis_travel",
    "NormaKinematics.c_prismatic_budget_sound",
    "NormaKinematics.c_revolute_motion_budget_sound",
    "NormaKinematics.c_rotation_composition_budget",
    "NormaKinematics.c_rotation_composition_entry_contract",
    "NormaKinematics.c_translation_composition_budget",
    "NormaKinematics.c_translation_composition_entry_contract",
    "NormaKinematics.ideal_translation_travel",
    "NormaKinematics.proper_rotation_composition",
    "NormaKinematics.c_chain_composition_certificate",
    "NormaKinematics.c_fk_chain_certificate",
    "NormaKinematics.serial_chain_prefix_equivalence",
    "NormaKinematics.serial_chain_endpoint_equivalence",
    "NormaKinematics.c_serial_fk_chain_certificate",
    "NormaKinematics.c_chain_position_acceptance",
    "NormaKinematics.c_chain_rotation_acceptance",
}


def command(args, cwd):
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def audit_axioms(output, expected, allowed):
    found = {}
    pattern = (
        r"'([^']+)' (?:depends on axioms: \[(.*?)\]|does not depend on any axioms)"
    )
    for match in re.finditer(pattern, output, re.DOTALL):
        name, axioms = match.groups()
        if name in found:
            raise ValueError(f"Duplicate axiom audit: {name}")
        found[name] = sorted(a.strip() for a in (axioms or "").split(",") if a.strip())
    if set(found) != set(expected):
        raise ValueError(
            f"Axiom inventory mismatch: expected {expected}, found {list(found)}"
        )
    for name, axioms in found.items():
        if not set(axioms) <= set(allowed):
            raise ValueError(f"Unapproved axioms in {name}: {axioms}")
    return found


def run_lean(mathlib, source):
    with tempfile.TemporaryDirectory(prefix="norma-ik-geometry-proof-") as temporary:
        path = Path(temporary) / "GeometryAudit.lean"
        path.write_text(source)
        return subprocess.run(
            ["lake", "env", "lean", "--trust=0", "-DwarningAsError=true", str(path)],
            cwd=mathlib,
            text=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=300,
            check=False,
        )


def dependency_identity(mathlib, manifest):
    def checked_checkout(path, revision):
        head = command(["git", "rev-parse", "HEAD"], path)
        if head != revision:
            raise ValueError(f"Wrong dependency revision: {path}: {head}")
        if command(["git", "status", "--porcelain", "--untracked-files=no"], path):
            raise ValueError(f"Modified tracked dependency files: {path}")
        return head

    identity = {"mathlib": checked_checkout(mathlib, manifest["mathlib_commit"])}
    lake_manifest = json.loads((mathlib / "lake-manifest.json").read_text())
    for package in lake_manifest["packages"]:
        if package["type"] != "git":
            raise ValueError(f"Unpinned package: {package['name']}")
        path = mathlib / lake_manifest["packagesDir"] / package["name"]
        identity[package["name"]] = checked_checkout(path, package["rev"])
    version = command(["lake", "env", "lean", "--short-version"], mathlib)
    commit = command(["lake", "env", "lean", "--githash"], mathlib)
    if version != manifest["lean_version"] or commit != manifest["lean_commit"]:
        raise ValueError(f"Wrong Lean toolchain: {version} {commit}")
    identity.update(lean_version=version, lean_commit=commit)
    return identity


def fingerprints():
    # Bind the mathematical bridge to its C predicates and validation routines.
    paths = [*HERE.glob("*.lean"), *HERE.glob("*.py"), HERE / "toolchain.json"]
    paths += [
        *CORE.joinpath("src").glob("*.[ch]"),
        *CORE.joinpath("include").glob("*.h"),
    ]
    return {
        str(path.relative_to(CORE)): hashlib.sha256(path.read_bytes()).hexdigest()
        for path in sorted(paths)
    }


def negative_controls(mathlib, allowed):
    probes = {
        "false_arithmetic": "theorem Control.bad : (1 : ℝ) = 0 := by norm_num\n",
        "unfinished_proof": "theorem Control.bad : False := by sorry\n",
        "untrusted_axiom": "axiom Control.assumed : False\ntheorem Control.bad : False := Control.assumed\n",
    }
    results = {}
    for name, body in probes.items():
        result = run_lean(
            mathlib, "import Mathlib.Tactic\n" + body + "#print axioms Control.bad\n"
        )
        rejected = result.returncode != 0
        if not rejected:
            try:
                audit_axioms(result.stdout, ["Control.bad"], allowed)
            except ValueError:
                rejected = True
        if not rejected:
            raise ValueError(f"Proof gate accepted negative control: {name}")
        if name == "untrusted_axiom" and result.returncode != 0:
            raise ValueError("Axiom control did not reach the axiom audit")
        results[name] = "rejected"
    return results


def chain_negative_controls(mathlib, source, build):
    """Reject incorrect chain statements using the otherwise verified source."""
    mutations = {
        "missing_rotation_transport": (
            "before.position + before.rotation * operand.travel +",
            "before.position + 0 * operand.travel +",
        ),
        "reversed_origin_motion": (
            (
                "| k + 1 => chainCompose (chainCompose (serialChainPrefix origins motions k)\n"
                "      (origins k)) (motions k)"
            ),
            (
                "| k + 1 => chainCompose (chainCompose (serialChainPrefix origins motions k)\n"
                "      (motions k)) (origins k)"
            ),
        ),
        "omitted_tool_transform": (
            "      chainCompose (serialChainPrefix origins motions count) tip := by",
            "      serialChainPrefix origins motions count := by",
        ),
        "missing_endpoint_position_error": (
            "(hbound : residual + budget.position ≤ bound)",
            "(hbound : residual ≤ bound)",
        ),
        "missing_target_rotation_error": (
            "(hchord : residual + budget.rotation + targetError ≤ chord)",
            "(hchord : residual + budget.rotation ≤ chord)",
        ),
    }
    results = {}
    for name, (old, new) in mutations.items():
        if source.count(old) != 1:
            raise ValueError(f"Chain control must alter exactly one statement: {name}")
        mutant = source.replace(old, new)
        result = run_lean(mathlib, mutant)
        log = build / f"geometry-math-proof-{name}.log"
        log.write_text(result.stdout)
        if result.returncode == 0 or "error:" not in result.stdout:
            raise ValueError(f"Chain control was not rejected by Lean: {name}")
        # A syntax/tool failure is not evidence that the incorrect claim failed.
        if any(
            text in result.stdout
            for text in ("unexpected token", "unknown identifier", "Unknown identifier")
        ):
            raise ValueError(f"Chain control failed before proof checking: {name}")
        results[name] = {
            "rejected": True,
            "source_sha256": hashlib.sha256(mutant.encode()).hexdigest(),
            "replacement": {"old": old, "new": new},
            "exit_code": result.returncode,
            "log": str(log),
            "log_sha256": hashlib.sha256(log.read_bytes()).hexdigest(),
        }
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mathlib", required=True, type=Path)
    parser.add_argument("--build", type=Path, default=CORE.parents[3] / "target/ik-c")
    args = parser.parse_args()
    mathlib, build = args.mathlib.resolve(), args.build.resolve()
    build.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((HERE / "toolchain.json").read_text())
    report = {
        "status": "failed",
        "scope": manifest["scope"],
        "full_c_proof_complete": False,
    }
    try:
        if set(manifest["allowed_axioms"]) != FOUNDATIONAL_AXIOMS:
            raise ValueError(
                "The manifest cannot authorize additional mathematical axioms"
            )
        before = fingerprints()
        dependencies = dependency_identity(mathlib, manifest)
        source = (HERE / "PolarBound.lean").read_text()
        declarations = re.findall(r"^(?:theorem|lemma) (\w+)", source, re.MULTILINE)
        expected = [f"NormaKinematics.{name}" for name in declarations]
        if expected != manifest["theorems"]:
            raise ValueError("Theorem inventory changed without updating its manifest")
        if not REQUIRED <= set(expected):
            raise ValueError("Missing required geometric or C-bridge theorem")
        audit_source = (
            source + "\n" + "\n".join(f"#print axioms {name}" for name in expected)
        )
        result = run_lean(mathlib, audit_source)
        (build / "geometry-math-proof.log").write_text(result.stdout)
        if result.returncode:
            raise ValueError(
                f"Lean failed with exit {result.returncode}; see geometry-math-proof.log"
            )
        axioms = audit_axioms(result.stdout, expected, manifest["allowed_axioms"])
        controls = negative_controls(mathlib, manifest["allowed_axioms"])
        chain_controls = chain_negative_controls(mathlib, source, build)
        if before != fingerprints() or dependencies != dependency_identity(
            mathlib, manifest
        ):
            raise ValueError("Proof or dependency inputs changed during verification")
        report.update(
            status="proved_within_scope",
            theorem_count=len(expected),
            theorems=axioms,
            inputs_sha256=before,
            dependencies=dependencies,
            imported_modules_checked_with_trust_zero=True,
            warnings_as_errors=True,
            negative_controls=controls,
            chain_negative_controls=chain_controls,
            remaining=manifest["remaining"],
        )
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        report["error"] = str(error)
    (build / "geometry-math-proof.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps({key: report[key] for key in ("status", "scope")}))
    if report["status"] != "proved_within_scope":
        raise SystemExit(report.get("error", "Geometric proof failed"))


if __name__ == "__main__":
    main()
