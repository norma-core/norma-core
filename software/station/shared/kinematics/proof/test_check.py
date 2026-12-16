"""Negative controls for the completeness gate, using explicitly fake reports.

These tests verify the gate, not the C implementation. Actual WP evidence is
generated separately; no synthetic report is used as implementation evidence.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import check

CONTRACT = "/*@ requires x >= 0; assigns \\nothing; ensures \\result == x; */\n"
SOURCE = CONTRACT + "int specimen(int x) { return x; }\n"
FAKE_PROVER = r"""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
if "-print-share-path" in sys.argv:
    print(os.environ["TEST_FRAMA_SHARE"])
    sys.exit(0)
if "-load-module" in sys.argv:
    Path(os.environ["NC_LOGIC_INVENTORY"]).write_text(os.environ["TEST_LOGIC"])
    sys.exit(0)
report = Path(sys.argv[sys.argv.index("-wp-report-json") + 1])
key = "TEST_WP_LEMMAS" if "-wp-prop" in sys.argv else "TEST_WP_GOALS"
goals = json.loads(os.environ[key])
report.write_text(json.dumps(goals))
mutation = os.environ.get("TEST_WP_MUTATION")
if mutation == "source":
    Path("src/added.c").write_text("int unexpected(void) { return 0; }\n")
elif mutation == "script":
    with Path("proof/check.py").open("a") as output:
        output.write("\n# Changed during proof\n")
elif mutation == "config":
    with Path(os.environ["TEST_WP_CONFIG"]).open("a") as output:
        output.write("\n# Changed during proof\n")
sys.exit(int(os.environ.get("TEST_WP_EXIT", "0")))
"""
FAKE_COMPILER = r"""#!/usr/bin/env python3
import sys
from pathlib import Path
Path(sys.argv[sys.argv.index("-o") + 1]).write_bytes(b"synthetic inventory module")
"""


def goal(name="specimen", verdict="valid", passed=True):
    return {"goal": name, "function": name, "verdict": verdict, "passed": passed}


class ProofGateTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        for directory in ("src", "include", "proof", "build"):
            (self.root / directory).mkdir()
        shutil.copyfile(check.__file__, self.root / "proof/check.py")
        shutil.copyfile(
            Path(check.__file__).with_name("logic_inventory.ml"),
            self.root / "proof/logic_inventory.ml",
        )
        (self.root / "src/specimen.c").write_text(SOURCE)
        self.config = self.root / "why3.conf"
        self.config.write_text("# Synthetic gate-test configuration\n")
        self.fake = self.root / "fake-frama-c"
        self.fake.write_text(FAKE_PROVER)
        self.fake.chmod(0o700)
        self.compiler = self.root / "fake-ocamlfind"
        self.compiler.write_text(FAKE_COMPILER)
        self.compiler.chmod(0o700)

    def run_gate(self, goals, *arguments, **settings):
        environment = dict(os.environ)
        environment.update(
            {
                "FRAMA_C": str(self.fake),
                "OCAMLFIND": str(self.compiler),
                "TEST_WP_GOALS": json.dumps(goals),
                "TEST_WP_LEMMAS": "[]",
                "TEST_LOGIC": json.dumps({"declarations": [], "admitted": []}),
                "TEST_FRAMA_SHARE": str(self.root / "trusted-share"),
                "TEST_WP_CONFIG": str(self.config),
                **settings,
            }
        )
        return subprocess.run(
            [
                sys.executable,
                str(self.root / "proof/check.py"),
                "--build",
                str(self.root / "build"),
                "--why3-config",
                str(self.config),
                *arguments,
            ],
            env=environment,
            text=True,
            capture_output=True,
            check=False,
            timeout=30,
        )

    def test_complete_synthetic_report_passes_gate(self):
        result = self.run_gate([goal()])
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_empty_or_unproved_report_fails(self):
        for goals in ([], [goal(verdict="unknown")], [goal(passed=False)]):
            with self.subTest(goals=goals):
                self.assertNotEqual(self.run_gate(goals).returncode, 0)

    def test_missing_contract_stops_before_prover(self):
        (self.root / "src/specimen.c").write_text("int specimen(int x) { return x; }\n")
        result = self.run_gate([goal()])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("lack complete contracts", result.stderr)
        self.assertFalse((self.root / "build/full-proof.json").exists())

    def test_inline_header_implementation_cannot_be_omitted(self):
        (self.root / "include/helper.h").write_text(
            CONTRACT + "static inline int inline_helper(int x) { return x; }\n"
        )
        result = self.run_gate([goal()])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("inline_helper", result.stderr)
        result = self.run_gate([goal(), goal("inline_helper")])
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_duplicate_implementation_names_fail_inventory(self):
        (self.root / "src/duplicate.c").write_text(SOURCE)
        result = self.run_gate([goal()])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Ambiguous implementation name", result.stderr)

    def test_new_source_file_during_proof_is_detected(self):
        result = self.run_gate([goal()], TEST_WP_MUTATION="source")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("changed during proof", result.stderr)

    def test_proof_script_change_during_proof_is_detected(self):
        result = self.run_gate([goal()], TEST_WP_MUTATION="script")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("changed during proof", result.stderr)

    def test_prover_config_change_during_proof_is_detected(self):
        result = self.run_gate([goal()], TEST_WP_MUTATION="config")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("changed during proof", result.stderr)

    def test_successful_report_with_failed_tool_is_rejected(self):
        result = self.run_gate([goal()], TEST_WP_EXIT="1")
        self.assertNotEqual(result.returncode, 0)
        metadata = json.loads((self.root / "build/full-proof.meta.json").read_text())
        self.assertEqual(metadata["status"], "incomplete")

    def logic_settings(self, kind="lemma", category="declarations", path=None):
        entry = {
            "name": "specimen_fact",
            "kind": kind,
            "file": str(path or self.root / "src/specimen.c"),
            "line": 1,
        }
        data = {"declarations": [], "admitted": []}
        data[category] = [entry]
        return {"TEST_LOGIC": json.dumps(data)}

    def test_global_lemma_requires_a_separate_valid_proof(self):
        settings = self.logic_settings()
        valid = {**goal(), "property": "lemma_specimen_fact"}
        for goals in ([], [{**valid, "verdict": "unknown"}], [valid, valid]):
            with self.subTest(goals=goals):
                result = self.run_gate(
                    [goal()], **settings, TEST_WP_LEMMAS=json.dumps(goals)
                )
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Global lemma proof incomplete", result.stderr)
                self.assertFalse((self.root / "build/full-proof.json").exists())
        result = self.run_gate([goal()], **settings, TEST_WP_LEMMAS=json.dumps([valid]))
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_lemmas_left_to_the_lemma_gate_are_said_to_be(self):
        result = self.run_gate(
            [goal()], "--lemmas", "separate", **self.logic_settings()
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("under lemmas left to proof/check_lemmas.py", result.stdout)
        metadata = json.loads((self.root / "build/full-proof.meta.json").read_text())
        self.assertIn("NOT proved by this run", metadata["lemmas"])

    def test_check_lemma_uses_its_distinct_property_id(self):
        result = self.run_gate(
            [goal()],
            **self.logic_settings(kind="check lemma"),
            TEST_WP_LEMMAS=json.dumps(
                [{**goal(), "property": "check_lemma_specimen_fact"}]
            ),
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_own_axiom_or_admitted_annotation_is_rejected(self):
        for kind, category in (("axiom", "declarations"), ("admit", "admitted")):
            with self.subTest(kind=kind):
                result = self.run_gate([goal()], **self.logic_settings(kind, category))
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Unapproved axioms", result.stderr)

    def test_logic_from_an_untracked_header_is_rejected(self):
        result = self.run_gate(
            [goal()], **self.logic_settings(path=self.root / "elsewhere.h")
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("untracked logic sources", result.stderr)


EVIDENCE_SOURCES = {"src/a.c": "1" * 64, "include/a.h": "2" * 64}


class FunctionEvidenceTests(unittest.TestCase):
    """The foundation scope's reading of replay evidence, on explicitly fake reports."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp(dir=Path(__file__).parent))
        self.addCleanup(lambda: shutil.rmtree(self.root))
        self.report = {
            "passed": True,
            "input_sha256": self.hashed(),
            "results": {"f": {"passed": True}},
        }
        self.goals = [
            {"function": "f", "passed": True, "verdict": "valid"},
            {"function": "f", "passed": True, "verdict": "valid"},
        ]

    @staticmethod
    def hashed():
        return {
            f"/elsewhere/kinematics/{name}": digest
            for name, digest in EVIDENCE_SOURCES.items()
        }

    def read(self, required=("f", "g")):
        (self.root / "f").mkdir(exist_ok=True)
        (self.root / "report.json").write_text(json.dumps(self.report))
        (self.root / "f/goals.json").write_text(json.dumps(self.goals))
        return check.function_evidence(self.root, EVIDENCE_SOURCES, set(required))

    def test_a_passed_function_is_taken_and_an_absent_one_is_not(self):
        self.assertEqual(
            self.read(),
            {"f": {"goals_file": str(self.root / "f/goals.json"), "goals": 2}},
        )

    def test_rows_under_either_report_key_are_read(self):
        self.report["functions"] = self.report.pop("results")
        self.assertEqual(set(self.read()), {"f"})

    def test_a_report_that_did_not_pass_is_refused(self):
        self.report["passed"] = False
        with self.assertRaisesRegex(SystemExit, "did not pass"):
            self.read()

    def test_other_sources_are_refused(self):
        for change in (
            lambda record: record.update({"/elsewhere/kinematics/src/a.c": "3" * 64}),
            lambda record: record.pop("/elsewhere/kinematics/include/a.h"),
            lambda record: record.update({"/elsewhere/kinematics/src/b.c": "4" * 64}),
        ):
            with self.subTest(change=change):
                self.report["input_sha256"] = self.hashed()
                change(self.report["input_sha256"])
                with self.assertRaisesRegex(SystemExit, "other sources"):
                    self.read()

    def test_a_function_the_script_failed_is_refused(self):
        self.report["results"]["f"]["passed"] = False
        with self.assertRaisesRegex(SystemExit, "failed f"):
            self.read()

    def test_goals_that_are_not_a_proof_of_the_function_are_refused(self):
        for goals in (
            [],
            [{"function": "g", "passed": True, "verdict": "valid"}],
            [{"function": "f", "passed": True, "verdict": "unknown"}],
            [{"function": "f", "passed": False, "verdict": "valid"}],
        ):
            with self.subTest(goals=goals):
                self.goals = goals
                with self.assertRaisesRegex(SystemExit, "not a proof of f"):
                    self.read()

    def test_a_function_without_a_result_row_is_not_taken(self):
        self.report["results"] = {}
        self.assertEqual(self.read(), {})

    def test_evidence_is_refused_outside_the_foundation_scope(self):
        result = subprocess.run(
            [
                sys.executable,
                str(Path(check.__file__)),
                "--build",
                str(self.root / "build"),
                "--evidence",
                str(self.root),
            ],
            text=True,
            capture_output=True,
            check=False,
            timeout=30,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("foundation only", result.stderr)


if __name__ == "__main__":
    unittest.main()
