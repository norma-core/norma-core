"""Full WP gate by default; fail on missing contracts, functions or proof goals.

The full gate is currently INCOMPLETE. --audit generates a diagnostic report
even with missing contracts, but still fails the gate. --provers qed provides
a quick inventory without external prover attempts.

--scope helpers retains the earlier LIMITED result: pointer accesses, frames,
loop bounds, finite clamp bounds, subdivision budget bounds and endpoint copies.
ONLY that scope disables non-finite arithmetic alarms. It does NOT prove the
solver, collision algorithm, arithmetic range/rounding or numerical accuracy.

--scope foundation verifies a growing, explicitly selected subset with the same
runtime alarms as full scope. It is not a full-library acceptance result.
One run over the whole subset schedules thousands of goals and exhausts a CI
runner's memory. With --evidence DIR, the build directory of a replay script
under research/, a function is taken as proved when DIR/report.json says passed
for the current sources and for that function, and DIR/<function>/goals.json
holds only valid goals of that function. Only the remaining functions are run
here. LIMIT: the replay script proves the function in a snapshot of the sources
it builds itself, with its own strategies and the same alarm options; that the
snapshot keeps the contracts and code, and that its run generated every goal of
the function, is the script's responsibility and is NOT checked here.

Both scopes use Typed+float (IEEE), never Typed+real. Full scope includes all
implementation functions and initialization/non-finite/unsigned-overflow guards.
The existence of a contract is necessary, not sufficient, for a meaningful
functional proof: the acceptance plan also requires requirement-to-contract
review, an audited trusted base and quantitative numerical error bounds.
Public caller pointer extents, lifetimes and separation remain caller obligations.

Run with make proof FRAMA_C=/path/to/frama-c. Tool output and individual goals
stay under target/ik-c for inspection; a successful tool exit alone is insufficient.

By default the gate proves every own lemma itself, unguided, before any function.
--lemmas separate skips that and says so in the report and on its last line: the
result then holds only if proof/check_lemmas.py passes on the same sources.
"""

import argparse
import hashlib
import json
import os
import resource
import shutil
import subprocess
from pathlib import Path

HELPERS = (
    "nc_clamp",
    "nc_dot",
    "nc_cross",
    "nc_pose_identity",
    "nc_rotate",
    "nc_compose",
    "nc_vector_finite",
    "nc_path_steps",
    "nc_path_interpolate",
)
FOUNDATION = (
    "nc_upper_add",
    "nc_upper_mul",
    "upper_norm_margin",
    "nc_upper_norm",
    "row_error_bound",
    "rotation_uncertainty",
    "extend_budget",
    "nc_chord_angle_bound",
    "acceptance_budget",
    "acceptance_position",
    "acceptance_rotation",
    "nc_pose_error_bound",
    "translation_bound",
    "normalize_component",
    "nc_normalize_axis",
    "nc_rodrigues",
    "motion",
    "fk_dot_range",
    "fk_translation_range",
    "pose_initialized",
    "compose_entry",
    "nc_compose",
    "nc_pose_valid",
    "nc_model_valid",
    "row_pair_valid",
    "rotation_determinant",
    "joint_valid",
    "nc_rotate",
    "options_valid",
    "nc_norm",
    "difference_of_products",
    "nc_cross",
    "nc_clamp",
    "nc_dot",
    "nc_pose_identity",
    "nc_vector_finite",
    "nc_configuration_valid",
    "nc_ik_options_default",
)


# Unguided lemma searches can exhaust a CI runner. Stop them as a failed gate.
MEMORY_BYTES = 12 << 30
LEMMA_SECONDS = 900


def limit_memory():
    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))


def inventory(sources):
    functions = {}
    for path in sources:
        source = path.read_text()
        tree = json.loads(
            subprocess.check_output(
                [
                    os.environ.get("CLANG", "clang"),
                    "-std=c99",
                    "-x",
                    "c",
                    f"-I{path.parent.parent / 'include'}",
                    "-Xclang",
                    "-ast-dump=json",
                    "-fsyntax-only",
                    str(path),
                ],
                text=True,
            )
        )
        for node in tree.get("inner", []):
            if (
                node.get("kind") != "FunctionDecl"
                or node.get("loc", {}).get("includedFrom")
                or not any(
                    child.get("kind") == "CompoundStmt"
                    for child in node.get("inner", [])
                )
            ):
                continue
            name = node["name"]
            if name in functions:
                raise SystemExit(
                    f"Ambiguous implementation name {name}: {functions[name]['file']} and {path}"
                )
            before = source[: node["range"]["begin"]["offset"]].rstrip()
            begin = before.rfind("/*@")
            contract = before[begin:] if begin >= 0 and before.endswith("*/") else ""
            if contract.count("*/") != 1:
                contract = ""
            functions[name] = {
                "file": str(path),
                "contract_present": all(
                    word in contract for word in ("requires", "assigns", "ensures")
                ),
            }
    return functions


def logic_inventory(frama, sources, core, build, stem, tracked_sources):
    """Use Frama-C's parsed AST, not a regex over unexpanded comments."""
    executable = Path(shutil.which(frama) or frama).resolve()
    sibling = executable.parent / "ocamlfind"
    finder = os.environ.get("OCAMLFIND") or (
        str(sibling) if sibling.is_file() else shutil.which("ocamlfind")
    )
    if not finder:
        raise SystemExit(
            "The parsed logic inventory requires the Frama-C OCaml toolchain"
        )
    module_source = build / "logic_inventory.ml"
    module = build / "logic_inventory.cmxs"
    shutil.copyfile(Path(__file__).with_name("logic_inventory.ml"), module_source)
    report = build / f"{stem}.logic.json"
    log = build / f"{stem}.logic.log"
    report.unlink(missing_ok=True)
    module.unlink(missing_ok=True)
    commands = [
        [
            finder,
            "ocamlopt",
            "-thread",
            "-package",
            "frama-c.kernel,yojson",
            "-shared",
            str(module_source),
            "-o",
            str(module),
        ],
        [
            frama,
            "-load-module",
            str(module),
            "-cpp-extra-args=-Iinclude",
            *map(str, sources),
        ],
    ]
    with log.open("w") as output:
        for command in commands:
            result = subprocess.run(
                command,
                cwd=core,
                env={**os.environ, "NC_LOGIC_INVENTORY": str(report)},
                stdout=output,
                stderr=subprocess.STDOUT,
                check=False,
            )
            if result.returncode:
                raise SystemExit(f"Parsed logic inventory failed; inspect {log}")
    if not report.exists() or not module.exists():
        raise SystemExit(f"Parsed logic inventory did not produce its artifacts: {log}")
    data = json.loads(report.read_text())
    share = Path(
        subprocess.check_output([frama, "-print-share-path"], text=True).strip()
    ).resolve()
    libc = share / "libc"
    own_files = {(core / name).resolve() for name in tracked_sources}
    lemmas, external, rejected = {}, [], []
    for category in ("declarations", "admitted"):
        for entry in data[category]:
            path = Path(entry["file"]).resolve()
            if path in own_files:
                if category == "admitted" or entry["kind"] not in (
                    "lemma",
                    "check lemma",
                ):
                    rejected.append(entry)
                elif entry["name"] in lemmas and lemmas[entry["name"]] != entry:
                    raise SystemExit(f"Ambiguous global lemma: {entry['name']}")
                else:
                    lemmas[entry["name"]] = entry
            elif path.is_relative_to(libc) and path.is_file():
                external.append(entry)
            else:
                rejected.append(entry)
    if rejected:
        raise SystemExit(
            f"Unapproved axioms, admitted annotations or untracked logic sources: {rejected}"
        )
    return {
        "lemmas": lemmas,
        "external_declarations": external,
        "external_sources_sha256": {
            str(path): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted({Path(entry["file"]).resolve() for entry in external})
        },
        "external_scope": "Frama-C's shipped libc model is trusted separately from our implementation; these declarations are inventoried, not proved by this gate.",
        "report": str(report),
        "commands": commands,
        "module_sha256": hashlib.sha256(module.read_bytes()).hexdigest(),
    }


EVIDENCE_MARKER = "/kinematics/"


def hashed_inputs(report):
    """Core-relative path to hash, from whichever record a replay script wrote."""
    found = {}
    for key in ("input_sha256", "core_sha256"):
        record = report.get(key)
        if not isinstance(record, dict):
            continue
        for name, digest in record.items():
            relative = (
                name.rsplit(EVIDENCE_MARKER, 1)[-1] if EVIDENCE_MARKER in name else name
            )
            if relative.startswith(("src/", "include/")):
                found[relative] = digest
    return found


def function_evidence(directory, sources_sha256, required):
    """Functions of `required` that one replay build proves, with the goals file.

    Raises SystemExit on evidence that did not pass or is for other sources.
    """
    report_file = directory / "report.json"
    if not report_file.is_file():
        raise SystemExit(f"Function evidence has no report: {report_file}")
    report = json.loads(report_file.read_text())
    if report.get("passed") is not True:
        raise SystemExit(f"Function evidence did not pass: {report_file}")
    if hashed_inputs(report) != sources_sha256:
        raise SystemExit(f"Function evidence is for other sources: {report_file}")
    # check_fk_budget.py keeps its per-function rows under "results",
    # check_projection_arithmetic.py under "functions".
    results = report.get("results", report.get("functions"))
    proved = {}
    for name in sorted(required):
        goals_file = directory / name / "goals.json"
        row = results.get(name) if isinstance(results, dict) else None
        if not goals_file.is_file() or not isinstance(row, dict):
            continue
        if row.get("passed") is not True:
            raise SystemExit(f"Function evidence failed {name}: {report_file}")
        goals = json.loads(goals_file.read_text())
        if not goals or any(
            goal.get("function") != name
            or not goal.get("passed")
            or goal.get("verdict") != "valid"
            for goal in goals
        ):
            raise SystemExit(
                f"Function evidence is not a proof of {name}: {goals_file}"
            )
        proved[name] = {"goals_file": str(goals_file), "goals": len(goals)}
    return proved


def validate_lemma_report(goals, expected):
    properties = [goal.get("property") for goal in goals]
    wanted = {
        f"{entry['kind'].replace(' ', '_')}_{name}" for name, entry in expected.items()
    }
    if (
        len(properties) != len(wanted)
        or set(properties) != wanted
        or any(
            not goal.get("passed") or goal.get("verdict") != "valid" for goal in goals
        )
    ):
        raise SystemExit(
            f"Global lemma proof incomplete: expected {sorted(wanted)}, got {properties}"
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    parser.add_argument(
        "--scope", choices=("full", "helpers", "foundation"), default="full"
    )
    parser.add_argument("--provers", default="alt-ergo,z3")
    parser.add_argument("--why3-config", type=Path)
    parser.add_argument("--audit", action="store_true")
    parser.add_argument(
        "--lemmas",
        choices=("here", "separate"),
        default="here",
        help="separate: leave every lemma to proof/check_lemmas.py; this run then proves functions under lemmas it has not itself proved",
    )
    parser.add_argument(
        "--evidence",
        type=Path,
        action="append",
        default=[],
        help="foundation scope: build directory of a replay script whose function proofs are taken instead of rerun",
    )
    args = parser.parse_args()
    if args.evidence and args.scope != "foundation":
        raise SystemExit("--evidence is for --scope foundation only")
    build = args.build.resolve()
    build.mkdir(parents=True, exist_ok=True)
    core = Path(__file__).resolve().parents[1]

    def fingerprint():
        return {
            str(p.relative_to(core)): hashlib.sha256(p.read_bytes()).hexdigest()
            for directory in (core / "src", core / "include")
            for p in sorted(directory.rglob("*"))
            if p.is_file()
        }

    def proof_fingerprint():
        files = [
            p
            for suffix in ("*.py", "*.drv", "*.ml")
            for p in sorted(Path(__file__).parent.glob(suffix))
        ]
        if args.why3_config:
            files.append(args.why3_config.resolve())
        return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}

    source_hashes = fingerprint()
    proof_hashes = proof_fingerprint()
    full = args.scope == "full"
    strict = args.scope != "helpers"
    sources = sorted((core / "src").glob("*.c")) if strict else [core / "src/nc_math.c"]
    headers = sorted((core / "src").rglob("*.h")) + sorted(
        (core / "include").rglob("*.h")
    )
    functions = inventory(sources + headers)
    required = set(functions) if full else set(FOUNDATION if strict else HELPERS)
    missing_contracts = (
        [name for name in sorted(required) if not functions[name]["contract_present"]]
        if strict
        else []
    )
    stem = {
        "full": "full-proof",
        "helpers": "control-proof",
        "foundation": "foundation-proof",
    }[args.scope]
    report = build / f"{stem}.json"
    lemma_report = build / f"{stem}.lemmas.json"
    log = build / f"{stem}.log"
    metadata_file = report.with_suffix(".meta.json")
    metadata = {
        "scope": args.scope,
        "sources_sha256": source_hashes,
        "proof_scripts_sha256": proof_hashes,
        "functions": functions,
        "missing_contracts": missing_contracts,
        "status": "incomplete",
        "tool_ran": False,
        "external_accuracy_model": {
            "path": "src/nc_libm.h",
            "platform_qualified": False,
            "logic_axioms": [],
            "scope": "Fixed qualified runtime/RNE library results, finite range, pure call frame, termination and absolute sin/cos error <=1e-14 for |q|<=1e6. Solver search also assumes range, value and frame contracts for atan2, fmax, fmod, ceil and round. Conditional external assumptions, not proved library implementations.",
        },
    }
    metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")
    # Prevent a previous successful report from being reused after a failed run.
    report.unlink(missing_ok=True)
    lemma_report.unlink(missing_ok=True)
    if missing_contracts and not args.audit:
        raise SystemExit(
            f"{args.scope} proof incomplete: {len(missing_contracts)} functions lack complete contracts: {missing_contracts}. Use --audit for a diagnostic report."
        )
    evidenced = {}
    for directory in args.evidence:
        for name, entry in function_evidence(
            directory.resolve(), source_hashes, required
        ).items():
            evidenced.setdefault(name, entry)
    direct = required - set(evidenced)
    metadata["functions_by_evidence"] = evidenced
    if evidenced:
        metadata["evidence_limit"] = (
            "Taken from replay scripts, NOT rerun here: each proves the function in its own snapshot of the sources; that the snapshot keeps contracts and code and that every goal was generated is not checked here."
        )
    frama = os.environ.get("FRAMA_C", "frama-c")
    logic = logic_inventory(frama, sources, core, build, stem, source_hashes)
    metadata["logic_inventory"] = logic
    metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")
    command = [
        frama,
        "-cpp-extra-args=-Iinclude",
        *map(str, sources),
        "-wp",
        "-wp-model",
        "Typed+float",
        "-wp-check-memory-model",
        "-wp-rte",
        "-warn-special-float",
        "non-finite" if strict else "none",
        "-warn-unsigned-overflow",
        "-wp-prover",
        args.provers,
        "-wp-timeout",
        # The strict Gram-bound invariant needs about 16 seconds locally.
        "30",
        "-wp-par",
        "2",
        "-wp-report-json",
        str(report),
    ]
    if args.why3_config:
        command.extend(["-wp-why3-extra-config", str(args.why3_config.resolve())])
    # WP imports lemmas into implementation goals even when -wp-fct excludes
    # their proofs. Discharge every own lemma first, without a function filter.
    if args.lemmas == "separate":
        metadata["lemmas"] = (
            "NOT proved by this run: proof/check_lemmas.py must pass on the same sources"
        )
    elif logic["lemmas"]:
        lemma_command = command.copy()
        lemma_command[lemma_command.index("-wp-report-json") + 1] = str(lemma_report)
        lemma_command.extend(["-wp-prop", "@lemma"])
        metadata["lemma_command"] = lemma_command
        metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")
        with (build / f"{stem}.lemmas.log").open("w") as output:
            try:
                result = subprocess.run(
                    lemma_command,
                    cwd=core,
                    stdout=output,
                    stderr=subprocess.STDOUT,
                    check=False,
                    timeout=LEMMA_SECONDS,
                    preexec_fn=limit_memory,
                )
            except subprocess.TimeoutExpired:
                raise SystemExit(
                    f"Global lemma proof exceeded {LEMMA_SECONDS} seconds"
                ) from None
        if result.returncode or not lemma_report.exists():
            raise SystemExit("Frama-C global lemma proof failed")
        validate_lemma_report(json.loads(lemma_report.read_text()), logic["lemmas"])
    else:
        lemma_report.write_text("[]\n")
    # One process per function outside full scope: a run over the whole subset
    # schedules every goal at once and exhausts memory before it proves any.
    groups = [sorted(direct)] if full else [[name] for name in sorted(direct)]
    commands = []
    for group in groups:
        one = command.copy()
        part = report if full else build / f"{stem}.{group[0]}.json"
        one[one.index("-wp-report-json") + 1] = str(part)
        if strict:
            one.extend(["-rte-initialized", ",".join(group)])
        if not full:
            one.extend(["-wp-fct", ",".join(group)])
        commands.append((group, part, one))
    metadata["commands"] = [one for _, _, one in commands]
    metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")
    merged = []
    with log.open("w") as output:
        for group, part, one in commands:
            metadata["tool_ran"] = True
            metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")
            part.unlink(missing_ok=True)
            output.write(f"== {' '.join(group)}\n")
            output.flush()
            result = subprocess.run(
                one,
                cwd=core,
                stdout=output,
                stderr=subprocess.STDOUT,
                check=False,
                preexec_fn=limit_memory,
            )
            if result.returncode or not part.exists():
                raise SystemExit(f"Frama-C failed on {group}; inspect {log}")
            merged.extend(json.loads(part.read_text()))
    if not full:
        report.write_text(json.dumps(merged) + "\n")
    if source_hashes != fingerprint() or proof_hashes != proof_fingerprint():
        raise SystemExit(
            "Source or proof inputs changed during proof generation; this report cannot pass the current-source gate"
        )
    for name, digest in logic["external_sources_sha256"].items():
        if hashlib.sha256(Path(name).read_bytes()).hexdigest() != digest:
            raise SystemExit("External logic model changed during proof generation")
    goals = json.loads(report.read_text())
    unproved = [
        g["goal"] for g in goals if not g.get("passed") or g.get("verdict") != "valid"
    ]
    covered = {g.get("function") for g in goals}
    if (direct and not goals) or direct - covered or unproved or missing_contracts:
        raise SystemExit(
            f"WP {args.scope} incomplete: {len(unproved)}/{len(goals)} unproved goals; missing functions: {direct - covered}; missing contracts: {len(missing_contracts)}; see {log}"
        )
    metadata["status"] = "proved_within_scope"
    metadata["goals"] = len(goals)
    metadata_file.write_text(json.dumps(metadata, indent=2) + "\n")
    print(
        f"WP {args.scope}: {len(goals)}/{len(goals)} goals proved"
        + (
            f" for {len(direct)} functions; {len(evidenced)} more functions taken from replay evidence, not rerun"
            if evidenced
            else ""
        )
        + (
            ", under lemmas left to proof/check_lemmas.py"
            if args.lemmas == "separate"
            else ""
        )
        + f". Scope: {__file__}"
    )


if __name__ == "__main__":
    main()
