"""Recheck the acceptance trace transport lemmas and their owned dependencies."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCOPE = HERE / "acceptance-trace-transport.json"
LEMMA = re.compile(r"(?m)^([ \t]*/\*@\s*|[ \t]*)(?:check\s+)?lemma\s+(\w+)")
MISSING_MATCH = (
    r"\at(model->joints[k].kind,A) == \at(model->joints[k].kind,B) &&"
    "\n"
    r"         \at((real)source[k],A) == \at((real)result[k],B)) &&"
)
NO_JOINT_MATCH = r"\at(model->joints[k].kind,A) == \at(model->joints[k].kind,B)) &&"


def sources(core):
    return sorted([*core.glob("src/*.[ch]"), *core.glob("include/*.h")])


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def proof_source(core, destination, selected, dependencies, negative):
    recorded = set()
    for path in sources(core):
        text = path.read_text()
        recorded.update(match.group(2) for match in LEMMA.finditer(text))

        def set_mode(match):
            prefix, name = match.groups()
            return f"{prefix}{'' if name in dependencies else 'check '}lemma {name}"

        text = LEMMA.sub(set_mode, text)
        if re.search(r"\b(?:admit\s+lemma|axiom\s+\w+)\b", text):
            raise ValueError(f"Unproved logical assumptions in {path}")
        if negative and path.name == "nc_acceptance.c":
            if text.count(MISSING_MATCH) != 1:
                raise ValueError(
                    "The negative control must remove one joint-equality premise"
                )
            text = text.replace(MISSING_MATCH, NO_JOINT_MATCH)
        output = destination / path.relative_to(core)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(text)
    if {selected, *dependencies} - recorded:
        raise ValueError(f"Missing proof declarations for {selected}")


def run_proof(
    core, build, frama_c, config, name, strategy, dependencies, *, negative=False
):
    build.mkdir()
    snapshot = build / "candidate"
    proof_source(core, snapshot, name, dependencies, negative)
    script, entry = strategy
    strategy_file = (HERE / script).resolve()
    if not strategy_file.is_relative_to(HERE / "strategies"):
        raise ValueError(f"Unexpected WP strategy path: {strategy_file}")
    log, raw = build / "run.log", build / "goals.json"
    files = sorted(snapshot.glob("src/*.c"))
    if not files:
        raise ValueError("No C sources in the candidate")
    command = [
        frama_c,
        "-cpp-extra-args=-Iinclude",
        *map(str, files),
        str(strategy_file),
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
        "-wp-prover",
        "qed,tip",
        "-wp-strategy",
        entry,
        "-wp-auto-depth",
        "24",
        "-wp-timeout",
        "5",
        "-wp-par",
        "2",
        "-wp-unfold-assigns",
        "2",
        "-wp-split",
        "-wp-cache",
        "none",
        "-wp-script",
        "init",
        "-wp-out",
        str(build / "generated"),
        "-wp-session",
        str(build / "session"),
        "-wp-report-json",
        str(raw),
        "-wp-prop",
        name,
    ]
    if config:
        command.extend(["-wp-why3-extra-config", str(config)])
    timed_out = False
    with log.open("w") as stream:
        try:
            exit_code = subprocess.run(
                command,
                cwd=snapshot,
                stdout=stream,
                stderr=subprocess.STDOUT,
                check=False,
                timeout=180,
            ).returncode
        except subprocess.TimeoutExpired:
            timed_out = True
            exit_code = None
    rows = json.loads(raw.read_text()) if raw.is_file() else []
    output = log.read_text()
    valid_run = (
        exit_code == 0
        and len(rows) == 1
        and rows[0]["property"] == f"check_lemma_{name}"
        and not any(
            error in output
            for error in (
                "User Error",
                "Unknown tactic",
                "Unknown strategy",
                "term reduction aborted",
                "out of memory",
            )
        )
    )
    proved = valid_run and rows[0]["passed"] and rows[0]["verdict"] == "valid"
    passed = valid_run and (
        (not rows[0]["passed"] and rows[0]["verdict"] in {"unknown", "timeout"})
        if negative
        else proved
    )
    record = {
        "name": name,
        "passed": passed,
        "proved": proved,
        "negative_control": negative,
        "used_lemmas": sorted(dependencies),
        "command": command,
        "exit_code": exit_code,
        "timed_out": timed_out,
        "raw_goals": rows,
        "log_sha256": sha(log),
        "snapshot_sha256": {
            str(p.relative_to(snapshot)): sha(p) for p in sources(snapshot)
        },
        "strategy_sha256": sha(strategy_file),
    }
    (build / "report.json").write_text(json.dumps(record, indent=2) + "\n")
    print(f"{'PASS' if passed else 'FAIL'} {build.name}", flush=True)
    return record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core", type=Path, default=HERE / "candidate")
    parser.add_argument(
        "--build",
        type=Path,
        default=HERE.parents[4] / "target/ik-c/research-acceptance-transport",
    )
    parser.add_argument("--frama-c", default="frama-c")
    parser.add_argument("--why3-config", type=Path)
    args = parser.parse_args()
    core, build = args.core.resolve(), args.build.resolve()
    frama_c = shutil.which(args.frama_c)
    if not frama_c:
        parser.error(f"Cannot find {args.frama_c}")
    config = args.why3_config.resolve(strict=True) if args.why3_config else None
    build.mkdir(parents=True)
    inventory = {str(p.relative_to(core)): sha(p) for p in sources(core)}
    scope = json.loads(SCOPE.read_text())
    plan = scope["proof_replay"]
    expected = (
        set(scope["checked_lemmas"])
        | set(scope["old_proved_dependencies"])
        | {
            "geometry_row_inner_equivalence",
            "validated_pose_in_acceptance_domain",
            "validated_model_in_acceptance_domain",
        }
    )
    names = [entry["name"] for entry in plan]
    if set(names) != expected or len(names) != len(expected):
        raise ValueError(
            "The proof plan must cover every transport and validator lemma"
        )
    records, completed = [], set()
    for entry in plan:
        name, strategy = entry["name"], entry["strategy"]
        dependencies = set(entry["dependencies"])
        if name in completed or dependencies - completed:
            raise ValueError(f"Repeated or unverified proof dependencies for {name}")
        record = run_proof(
            core, build / name, frama_c, config, name, strategy, dependencies
        )
        records.append(record)
        if not record["passed"]:
            break
        completed.add(name)
    if len(completed) == len(plan):
        entry = next(
            item for item in plan if item["name"] == "budget_trace_chain_retarget"
        )
        records.append(
            run_proof(
                core,
                build / "missing-joint-equality",
                frama_c,
                config,
                entry["name"],
                entry["strategy"],
                set(entry["dependencies"]),
                negative=True,
            )
        )
    unchanged = inventory == {str(p.relative_to(core)): sha(p) for p in sources(core)}
    passed = (
        unchanged
        and len(records) == len(plan) + 1
        and all(r["passed"] for r in records)
    )
    report = {
        "passed": passed,
        "source_unchanged": unchanged,
        "core_sha256": inventory,
        "scope_sha256": sha(SCOPE),
        "proved_lemmas": sorted(completed),
        "full_core_proof_complete": False,
        "records": records,
    }
    (build / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
