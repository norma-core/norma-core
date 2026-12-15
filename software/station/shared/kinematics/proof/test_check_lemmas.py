"""Negative controls for the lemma gate's reading of replay evidence.

These tests verify the gate with explicitly fake reports; none of them is
evidence about the C implementation.
"""

import json
import tempfile
import unittest
from pathlib import Path

import check_lemmas

VALID = {"passed": True, "verdict": "valid"}


class LemmaEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(dir=Path(__file__).parent))
        self.addCleanup(lambda: __import__("shutil").rmtree(self.root))
        self.core = self.root / "kinematics"
        (self.core / "src").mkdir(parents=True)
        self.source = self.core / "src/a.c"
        self.source.write_text("/*@ lemma one: \\true; */\n")
        self.lemmas = {
            "one": {"kind": "lemma", "file": str(self.source)},
            "two": {"kind": "check lemma", "file": str(self.source)},
        }
        self.properties = check_lemmas.wanted(self.lemmas)
        self.names = check_lemmas.evidence_names(self.lemmas)
        self.build = self.root / "build"

    def evidence(
        self, goals, passed=True, digest=None, key="input_sha256", sub="lemmas"
    ):
        (self.build / sub).mkdir(parents=True, exist_ok=True)
        (self.build / sub / "goals.json").write_text(json.dumps(goals))
        name = str(self.source) if key == "input_sha256" else "src/a.c"
        record = {name: digest or check_lemmas.sha256(self.source)}
        (self.build / "report.json").write_text(
            json.dumps({"passed": passed, key: record})
        )

    def collect(self):
        return check_lemmas.collect(self.build, self.core, self.names, self.lemmas)

    def test_valid_lemma_goals_count(self):
        self.evidence(
            [
                {"property": "lemma_one", **VALID},
                {"property": "check_lemma_two", **VALID},
            ]
        )
        self.assertEqual(set(self.collect()), {"one", "two"})

    def test_relative_hash_record_is_read(self):
        self.evidence([{"property": "lemma_one", **VALID}], key="core_sha256")
        self.assertEqual(set(self.collect()), {"one"})

    def test_a_lemma_proved_as_the_other_kind_counts(self):
        self.evidence([{"property": "lemma_two", **VALID}])
        self.assertEqual(set(self.collect()), {"two"})

    def test_unknown_lemma_name_does_not_count(self):
        self.evidence([{"property": "lemma_three", **VALID}])
        self.assertEqual(self.collect(), {})

    def test_failed_report_is_rejected(self):
        self.evidence([{"property": "lemma_one", **VALID}], passed=False)
        with self.assertRaises(SystemExit):
            self.collect()

    def test_missing_report_is_rejected(self):
        self.build.mkdir()
        with self.assertRaises(SystemExit):
            self.collect()

    def test_other_sources_are_rejected(self):
        self.evidence([{"property": "lemma_one", **VALID}], digest="0" * 64)
        with self.assertRaises(SystemExit):
            self.collect()

    def test_unhashed_stating_file_is_rejected(self):
        other = self.core / "src/b.c"
        other.write_text("\n")
        self.lemmas["one"]["file"] = str(other)
        self.evidence([{"property": "lemma_one", **VALID}])
        with self.assertRaises(SystemExit):
            self.collect()

    def test_run_with_an_unproved_goal_does_not_count(self):
        self.evidence(
            [
                {"property": "lemma_one", **VALID},
                {"property": "check_lemma_two", "passed": False, "verdict": "timeout"},
            ]
        )
        self.assertEqual(self.collect(), {})

    def test_run_with_function_goals_does_not_count(self):
        self.evidence(
            [{"property": "lemma_one", **VALID}, {"property": "f_ensures", **VALID}]
        )
        self.assertEqual(self.collect(), {})

    def test_direct_run_reports_what_it_left(self):
        left = check_lemmas.validate_direct(
            [
                {"property": "lemma_one", **VALID},
                {"property": "check_lemma_two", "passed": False, "verdict": "unknown"},
            ],
            self.properties,
        )
        self.assertEqual(left, ["check_lemma_two"])
        self.assertEqual(
            check_lemmas.validate_direct([], self.properties),
            ["check_lemma_two", "lemma_one"],
        )

    def test_direct_run_rejects_goals_nobody_asked_for(self):
        with self.assertRaises(SystemExit):
            check_lemmas.validate_direct(
                [{"property": "lemma_other", **VALID}], self.properties
            )


if __name__ == "__main__":
    unittest.main()
