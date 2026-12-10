"""Every lemma of the core must be proved; fail on any that is not.

WP hands every lemma to every implementation goal as a hypothesis, so a lemma
nobody proved is an axiom nobody approved. One unguided run over all of them
does not finish: some need the tactics, strategies or reduced contexts that the
replay scripts under research/ give them. This gate therefore takes a lemma as
proved from either of two places and fails on any lemma left over:

  1. --evidence DIR, the build directory of a replay script. Its report.json
     must say passed, every src/ and include/ file it hashed must be unchanged,
     and the file that states the lemma must be among them. A goals.json one
     level below counts only when it holds nothing but lemma goals and every
     one of them is valid, which leaves out function runs and the negative
     controls, whose goals are meant to fail.
  2. A direct run here, over exactly the lemmas no evidence covers.

LIMIT: evidence binds a lemma by name and source hash, whether the script proved
it as a lemma or as a check lemma. A replay script
may prove it in a snapshot of the sources that it builds itself; that the
snapshot states the same lemma is the script's responsibility and is NOT
checked here.

Run after the replay scripts: python3 proof/check_lemmas.py --build target/ik-c
--evidence target/ik-c/fk-budget --evidence target/ik-c/clear-check ...
"""

import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path

import check

SECONDS = 1800
MARKER = "/kinematics/"


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def wanted(lemmas):
    """Map WP's property name of each lemma to the lemma's own name."""
    return {
        f"{entry['kind'].replace(' ', '_')}_{name}": name
        for name, entry in lemmas.items()
    }


def evidence_names(lemmas):
    """Either kind's property name to the lemma's name.

    A replay script may prove a lemma as a check lemma, so that nothing after it
    in its snapshot can use it. The statement and its validity are the same.
    """
    return {
        f"{kind}_{name}": name for name in lemmas for kind in ("lemma", "check_lemma")
    }


def hashed_inputs(report):
    """Core-relative path to hash, from whichever record the script wrote."""
    found = {}
    for key in ("input_sha256", "core_sha256"):
        record = report.get(key)
        if not isinstance(record, dict):
            continue
        for name, digest in record.items():
            relative = name.rsplit(MARKER, 1)[-1] if MARKER in name else name
            if relative.startswith(("src/", "include/")):
                found[relative] = digest
    return found


def collect(directory, core, properties, lemmas):
    """Lemma names one replay build proves; raises SystemExit on bad evidence."""
    report_file = directory / "report.json"
    if not report_file.is_file():
        raise SystemExit(f"Lemma evidence has no report: {report_file}")
    report = json.loads(report_file.read_text())
    if report.get("passed") is not True:
        raise SystemExit(f"Lemma evidence did not pass: {report_file}")
    inputs = hashed_inputs(report)
    if not inputs:
        raise SystemExit(f"Lemma evidence names no hashed core source: {report_file}")
    for relative, digest in sorted(inputs.items()):
        current = core / relative
        if not current.is_file() or sha256(current) != digest:
            raise SystemExit(
                f"Lemma evidence is for other sources: {relative} in {report_file}"
            )
    proved = {}
    for goals_file in sorted(directory.glob("*/goals.json")):
        goals = json.loads(goals_file.read_text())
        names = [properties.get(goal.get("property")) for goal in goals]
        if (
            not goals
            or None in names
            or any(
                not goal.get("passed") or goal.get("verdict") != "valid"
                for goal in goals
            )
        ):
            continue
        for name in names:
            stated = Path(lemmas[name]["file"]).resolve()
            if stated.relative_to(core).as_posix() not in inputs:
                raise SystemExit(
                    f"Lemma evidence does not hash the file stating {name}: {goals_file}"
                )
            proved[name] = str(goals_file)
    return proved


def direct_command(frama, sources, provers, report, names, why3_config=None):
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
        "non-finite",
        "-warn-unsigned-overflow",
        "-wp-prover",
        provers,
        "-wp-timeout",
        "30",
        "-wp-par",
        "2",
        "-wp-report-json",
        str(report),
        "-wp-prop",
        ",".join(sorted(names)),
    ]
    if why3_config:
        command.extend(["-wp-why3-extra-config", str(why3_config.resolve())])
    return command


def validate_direct(goals, expected):
    """expected: property names. Returns the ones a direct run left unproved."""
    valid = {
        goal.get("property")
        for goal in goals
        if goal.get("passed") and goal.get("verdict") == "valid"
    }
    stray = {goal.get("property") for goal in goals} - set(expected)
    if stray:
        raise SystemExit(f"Direct lemma run proved unrequested goals: {sorted(stray)}")
    return sorted(set(expected) - valid)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    parser.add_argument("--evidence", type=Path, action="append", default=[])
    # Gappa is left out on purpose: on the sums of absolute values it exhausts
    # memory, and no lemma that the replay scripts leave over needs it.
    parser.add_argument("--provers", default="alt-ergo,z3")
    parser.add_argument("--why3-config", type=Path)
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True, exist_ok=True)
    core = Path(__file__).resolve().parents[1]
    report_file = build / "lemma-proof.json"
    direct_report = build / "lemma-proof.direct.json"
    log = build / "lemma-proof.direct.log"
    for stale in (report_file, direct_report):
        stale.unlink(missing_ok=True)

    def fingerprint():
        return {
            str(p.relative_to(core)): sha256(p)
            for directory in (core / "src", core / "include")
            for p in sorted(directory.rglob("*"))
            if p.is_file()
        }

    source_hashes = fingerprint()
    sources = sorted((core / "src").glob("*.c"))
    frama = os.environ.get("FRAMA_C", "frama-c")
    logic = check.logic_inventory(
        frama, sources, core, build, "lemma-proof", source_hashes
    )
    lemmas = logic["lemmas"]
    properties = wanted(lemmas)
    by_evidence = {}
    for directory in args.evidence:
        for name, where in collect(
            directory.resolve(), core, evidence_names(lemmas), lemmas
        ).items():
            by_evidence.setdefault(name, where)
    remaining = {
        prop: name for prop, name in properties.items() if name not in by_evidence
    }
    result = {
        "status": "incomplete",
        "sources_sha256": source_hashes,
        "lemmas": len(lemmas),
        "by_evidence": dict(sorted(by_evidence.items())),
        "direct": sorted(remaining.values()),
        "unproved": sorted(remaining.values()),
        "limit": "Evidence binds a lemma by name and source hash; that a replay script's snapshot states the same lemma is not checked here.",
    }
    report_file.write_text(json.dumps(result, indent=2) + "\n")
    if remaining:
        command = direct_command(
            frama,
            sources,
            args.provers,
            direct_report,
            remaining.values(),
            args.why3_config,
        )
        result["direct_command"] = command
        with log.open("w") as output:
            try:
                run = subprocess.run(
                    command,
                    cwd=core,
                    stdout=output,
                    stderr=subprocess.STDOUT,
                    check=False,
                    timeout=SECONDS,
                    preexec_fn=check.limit_memory,
                )
            except subprocess.TimeoutExpired:
                raise SystemExit(
                    f"Direct lemma proof exceeded {SECONDS} seconds; see {log}"
                ) from None
        if run.returncode or not direct_report.exists():
            raise SystemExit(f"Direct lemma proof failed; see {log}")
        unproved = validate_direct(json.loads(direct_report.read_text()), remaining)
        result["unproved"] = [remaining[prop] for prop in unproved]
    else:
        result["unproved"] = []
    if source_hashes != fingerprint():
        raise SystemExit("Sources changed during the lemma proof")
    if not result["unproved"]:
        result["status"] = "all_lemmas_proved"
    report_file.write_text(json.dumps(result, indent=2) + "\n")
    if result["unproved"]:
        raise SystemExit(
            f"Lemmas: {len(result['unproved'])} of {len(lemmas)} unproved: {result['unproved']}; see {report_file}"
        )
    print(
        f"Lemmas: {len(lemmas)} of {len(lemmas)} proved, {len(by_evidence)} by replay evidence and {len(remaining)} directly."
    )


if __name__ == "__main__":
    main()
