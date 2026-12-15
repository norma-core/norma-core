"""Negative controls for the arithmetic prover adapter; requires real Gappa."""

import os
import subprocess
import sys
import unittest
from pathlib import Path

import gappa


class GappaAdapterTests(unittest.TestCase):
    def run_adapter(self, statement, *arguments):
        return subprocess.run(
            [sys.executable, str(Path(gappa.__file__)), *arguments],
            input=statement,
            text=True,
            capture_output=True,
            check=False,
            timeout=10,
        )

    def test_goal_remains_unchanged(self):
        goal = "{ a in [-1,1] -> | (r + (-1.0 * (b * a))) | <= 1e-15 }\n"
        prepared = gappa.prepare(goal)
        self.assertTrue(prepared.startswith(goal))
        self.assertIn("->", prepared[len(goal) :])
        self.assertEqual(prepared, gappa.prepare(goal))

    def test_matching_rounding_error(self):
        goal = (
            "{ a in [-1,1] /\\ b in [-1,1] /\\ "
            "r = float<ieee_64,ne>(b*a) -> "
            "| (r + (-1.0 * (a * b))) | <= 1.2e-16 }\n"
        )
        result = self.run_adapter(goal)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_difference_of_squares(self):
        goal = (
            "s = sqrt(x);\nr = float<ieee_64,ne>(s);\n"
            "{ x in [0,3.1e60] /\\ s*s = x -> "
            "| ((r * r) + (-1.0 * (s * s))) | - (3e-16*x + 1e-323) <= 0 }\n"
        )
        result = self.run_adapter(goal)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_negative_product_on_left(self):
        goal = (
            "{ a in [-1,1] /\\ b in [-1,1] /\\ "
            "r = float<ieee_64,ne>(b*a) -> "
            "| ((-1.0 * (a * b)) + r) | <= 1.2e-16 }\n"
        )
        result = self.run_adapter(goal)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_constant_first_rounding_error(self):
        # WP can place the constant before the rounded result. Keep the error
        # expression matched to the actual rounding boundary in either order.
        goal = (
            "r = float<ieee_64,ne>(d-1);\n"
            "{ d in [-13,13] -> | ((1.0 + r) + (-1.0 * d)) | <= 2e-15 }\n"
        )
        result = self.run_adapter(goal)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_false_goal_is_rejected(self):
        result = self.run_adapter("{ a in [0,1] -> a in [2,3] }\n")
        self.assertNotEqual(result.returncode, 0)

    def test_difference_of_real_quotients(self):
        goal = (
            "{ a in [-2,2] /\\ b in [0.999998,1.000002] /\\ "
            "c in [0.999998,1.000002] /\\ (c-b) in [-6e-16,6e-16] -> "
            "| ((a / b) + (-1.0 * (a / c))) | <= 1.4e-15 }\n"
        )
        prepared = gappa.prepare(goal)
        self.assertTrue(prepared.startswith(goal))
        self.assertIn("b <> 0", prepared)
        self.assertIn("c <> 0", prepared)
        self.assertIn("(b * c) <> 0", prepared)
        result = self.run_adapter(goal)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_quotient_hint_cannot_prove_false_bound(self):
        result = self.run_adapter(
            "{ a in [2,2] /\\ b in [1,1] /\\ c in [2,2] -> "
            "| ((a / b) + (-1.0 * (a / c))) | <= 0.1 }\n"
        )
        self.assertNotEqual(result.returncode, 0)

    def test_quotient_error_with_opposite_difference(self):
        result = self.run_adapter(
            "{ a in [-2,2] /\\ b in [0.999998,1.000002] /\\ "
            "c in [0.999998,1.000002] /\\ "
            "(b + (-1.0 * c)) in [-6e-16,6e-16] -> "
            "| ((-1.0 * (a / c)) + (a / b)) | <= 1.4e-15 }\n"
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_quotient_with_zero_denominator_is_not_certified(self):
        result = self.run_adapter(
            "{ a in [1,1] /\\ b in [0,0] /\\ c in [1,1] -> "
            "| ((a / b) + (-1.0 * (a / c))) | <= 1 }\n"
        )
        self.assertNotEqual(result.returncode, 0)

    def test_rounded_quotients_remain_opaque(self):
        expression = "(float<ieee_64,ne>(a / b) + (-1.0 * float<ieee_64,ne>(a / c)))"
        node = gappa.normalize(gappa.parse(expression))
        self.assertEqual(
            gappa.render(node),
            "(float<ieee_64,ne>(a / b) - float<ieee_64,ne>(a / c))",
        )

    def test_invalid_hint_cannot_make_false_goal_pass(self):
        # Gappa 1.8.3 itself returns 0 with a warning for this false identity.
        # The adapter must reject it even when the underlying exit code is 0.
        statement = "{ a in [0,1] -> a in [2,3] }\na -> a+2;\n"
        raw = subprocess.run(
            [os.environ.get("GAPPA", "gappa")],
            input=statement,
            text=True,
            capture_output=True,
            check=False,
            timeout=10,
        )
        self.assertEqual(raw.returncode, 0, raw.stderr)
        self.assertIn("Warning:", raw.stderr)
        checked = self.run_adapter(statement)
        self.assertNotEqual(checked.returncode, 0)
        self.assertIn("refusing", checked.stderr)

    def test_suppression_and_unconstrained_mode_rejected(self):
        for flag in ("-Wno-hint-difference", "-Munconstrained"):
            with self.subTest(flag=flag):
                result = self.run_adapter("{ a in [0,1] -> a in [0,1] }\n", flag)
                self.assertNotEqual(result.returncode, 0)

    def test_rounding_is_not_distributed(self):
        expression = "(float<ieee_64,ne>(a + b) + (-1.0 * c))"
        node = gappa.normalize(gappa.parse(expression))
        self.assertEqual(gappa.render(node), "(float<ieee_64,ne>(a + b) - c)")
        # A floating-point reassociation is not a real-algebra identity.
        result = self.run_adapter(
            "{ a in [-1,1] -> a in [-1,1] }\n"
            "float<ieee_64,ne>(a + 1) -> float<ieee_64,ne>(a) + 1;\n"
        )
        self.assertNotEqual(result.returncode, 0)


if __name__ == "__main__":
    unittest.main()
