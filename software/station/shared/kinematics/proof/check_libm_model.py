"""Verify the explicit dependency on libm accuracy; this does not qualify libm.

The modeled postconditions must prove, removing their external error premise
must fail, and a stronger-than-assumed error claim must also fail. All cases
keep IEEE arithmetic. Only these probe postconditions are checked here; the
full C memory/arithmetic/frame/termination gate remains separate.
"""

import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

# Only sin and cos have an accuracy assumption. The solver search relies on range,
# value, and frame assumptions for the others. Keep trusted-base.json in step.
# The trusted external functions: each has a contract in src/nc_libm.h and an
# entry in proof/trusted-base.json. tan is declared as nc_libm_tan there.
LIBRARY = {
    "cos",
    "sin",
    "atan2",
    "fmax",
    "fmin",
    "fmod",
    "ceil",
    "round",
    "nc_libm_tan",
}
PARAMETERS = """/*@ axiomatic NcIdealTrigParameters {
    logic real nc_ideal_cos(real x);
    logic real nc_ideal_sin(real x);
} */
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, default=Path("target/ik-c"))
    parser.add_argument("--provers", default="alt-ergo,z3")
    args = parser.parse_args()
    build = args.build.resolve()
    build.mkdir(parents=True, exist_ok=True)
    core = Path(__file__).resolve().parents[1]
    model = core / "src/nc_libm.h"
    sources = [model, Path(__file__).resolve()]

    def fingerprint():
        return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources}

    model_text = model.read_text()
    if re.search(r"\baxiom\b", model_text):
        raise SystemExit("The external model must not introduce logic axioms")
    parameters = re.findall(r"logic real (\w+)\(real x\);", model_text)
    if set(parameters) != {
        "nc_ideal_cos",
        "nc_ideal_sin",
        "nc_libm_cos",
        "nc_libm_sin",
    }:
        raise SystemExit("Unexpected external-model logic parameters")
    c_text = re.sub(r"/\*.*?\*/", "", model_text, flags=re.DOTALL)
    if (
        "{" in c_text
        or "}" in c_text
        or set(re.findall(r"extern double (\w+)\(", c_text)) != LIBRARY
    ):
        raise SystemExit(
            "The external model must only declare the listed library functions"
        )
    before = fingerprint()
    frama = os.environ.get("FRAMA_C", "frama-c")
    report = {
        "scope": "External accuracy dependency controls only; no platform qualification.",
        "platform_qualified": False,
        "logic_axioms": [],
        "logic_parameters": parameters,
        "implementation_replacements": [],
        "cases": {},
        "frama_c_version": subprocess.check_output(
            [frama, "-version"], text=True
        ).strip(),
    }
    with tempfile.TemporaryDirectory(prefix="norma-ik-libm-model-") as temporary:
        for name, modeled, bound in (
            ("with_model", True, "1e-14"),
            ("without_model", False, "1e-14"),
            ("too_strict", True, "1e-16"),
        ):
            header = (
                f"#include {json.dumps(str(model))}\n"
                if modeled
                else "#include <math.h>\n" + PARAMETERS
            )
            body = ""
            for function in ("cos", "sin"):
                body += f"""/*@ requires \\is_finite(q) && -1e6 <= q <= 1e6;
                    assigns \\nothing;
                    ensures \\abs((real)\\result-nc_ideal_{function}((real)q)) <= {bound};
                */
                double probe_{function}(double q) {{
                    double result = 0.0;
                    result = {function}(q);
                    return result;
                }}
                """
            source = Path(temporary) / f"{name}.c"
            source.write_text(header + body)
            result_file = build / f"libm-{name}-proof.json"
            log_file = build / f"libm-{name}-proof.log"
            command = [
                frama,
                str(source),
                "-wp",
                "-wp-model",
                "Typed+float",
                "-wp-fct",
                "probe_cos,probe_sin",
                "-wp-prop",
                "@ensures",
                "-wp-prover",
                args.provers,
                "-wp-timeout",
                "5",
                "-wp-par",
                "2",
                "-wp-report-json",
                str(result_file),
            ]
            with log_file.open("w") as log:
                result = subprocess.run(
                    command, stdout=log, stderr=subprocess.STDOUT, check=False
                )
            if result.returncode or not result_file.exists():
                raise SystemExit(f"Failed to execute libm control {name}: {log_file}")
            goals = json.loads(result_file.read_text())
            if len(goals) != 2 or {g["function"] for g in goals} != {
                "probe_cos",
                "probe_sin",
            }:
                raise SystemExit(f"Wrong libm control goal inventory: {name}")
            valid = [g["passed"] and g["verdict"] == "valid" for g in goals]
            expected = name == "with_model"
            if valid != [expected, expected]:
                raise SystemExit(f"Unexpected libm control result {name}: {valid}")
            report["cases"][name] = {
                "proved": valid,
                "expected_proved": expected,
                "source": source.read_text(),
                "goals": goals,
                "log": str(log_file),
            }
    if before != fingerprint():
        raise SystemExit("Libm model/control changed during verification")
    report.update(status="dependency_controls_passed", inputs_sha256=before)
    (build / "libm-model-proof.json").write_text(json.dumps(report, indent=2) + "\n")
    print(
        "Libm model dependency controls passed; platform qualification remains incomplete."
    )


if __name__ == "__main__":
    main()
