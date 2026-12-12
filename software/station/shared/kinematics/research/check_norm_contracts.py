"""Check the experimental candidate's dot/norm bounds against exact Decimal arithmetic.

These deterministic runtime checks exercise edge values and cancellation. They
are separate from Frama-C proofs and do not qualify every platform's math library.
Only Python's standard library and an already-built candidate library are used.
"""

import argparse
import ctypes
import hashlib
import json
import math
import random
import struct
import time
from decimal import Decimal, localcontext
from pathlib import Path

SEED = 20261205
PRECISION = 2400


def require(claim, message):
    if not claim:
        raise ValueError(message)


def cases():
    rng = random.Random(SEED)
    edge = math.nextafter(1e50, 0.0)
    tiny = math.ulp(0.0)
    transition = math.ldexp(math.sqrt(0.5), -537)
    values = [
        0.0,
        -0.0,
        tiny,
        -tiny,
        math.ldexp(1.0, -1022),
        1e-200,
        1e-100,
        1e-16,
        1.0,
        -1.0,
        math.nextafter(1e30, 0.0),
        -math.nextafter(1e30, 0.0),
        edge,
        -edge,
        math.nextafter(transition, 0.0),
        math.nextafter(transition, math.inf),
        math.ldexp(1.0, -537),
        -math.ldexp(1.0, -537),
    ]
    for a in values:
        for b in values:
            yield (a, a, a), (b, b, b)
    for index in range(6000):
        high = 99 if index < 1000 else 166

        def value(high=high):
            return math.ldexp(rng.uniform(-1.0, 1.0), rng.randint(-1074, high))

        a = tuple(value() for _ in range(3))
        b = tuple(value() for _ in range(3))
        if index % 5 == 0:
            b = (a[1], -a[0], 0.0)
        yield a, b


def check(library):
    lib = ctypes.CDLL(str(library))
    array = ctypes.c_double * 3
    lib.nc_dot.argtypes = [ctypes.POINTER(ctypes.c_double)] * 2
    lib.nc_dot.restype = ctypes.c_double
    lib.nc_norm.argtypes = [ctypes.POINTER(ctypes.c_double)]
    lib.nc_norm.restype = ctypes.c_double
    dataset = hashlib.sha256()
    count, old_dot, old_norm = 0, 0, 0
    start = time.monotonic()
    with localcontext() as context:
        context.prec = PRECISION
        for index, (a, b) in enumerate(cases()):
            for value in (*a, *b):
                require(
                    math.isfinite(value)
                    and abs(Decimal.from_float(value)) <= Decimal("1e50"),
                    f"Case {index}: input outside contract",
                )
                dataset.update(struct.pack("<d", value))
            da = [Decimal.from_float(value) for value in a]
            db = [Decimal.from_float(value) for value in b]
            exact = sum((x * y for x, y in zip(da, db)), Decimal(0))
            magnitude = sum((abs(x * y) for x, y in zip(da, db)), Decimal(0))
            dot = lib.nc_dot(array(*a), array(*b))
            require(math.isfinite(dot), f"Case {index}: nonfinite dot")
            ddot = Decimal.from_float(dot)
            require(abs(ddot) <= Decimal("3.1e100"), f"Case {index}: dot range")
            require(
                abs(ddot - exact) <= Decimal("4e-16") * magnitude + Decimal("1e-322"),
                f"Case {index}: dot rounding bound",
            )
            norm = lib.nc_norm(array(*a))
            require(math.isfinite(norm) and norm >= 0, f"Case {index}: norm range")
            dnorm = Decimal.from_float(norm)
            require(
                norm == 0.0 or dnorm >= Decimal("1e-200"),
                f"Case {index}: norm positive-result gap",
            )
            squared = sum((x * x for x in da), Decimal(0))
            require(dnorm <= Decimal("2e50"), f"Case {index}: norm upper bound")
            require(
                abs(dnorm * dnorm - squared)
                <= Decimal("1e-15") * squared + Decimal("1e-321"),
                f"Case {index}: norm squared-error bound",
            )
            if all(abs(value) <= Decimal("1e30") for value in (*da, *db)):
                old_dot += 1
                require(abs(ddot) <= Decimal("3.1e60"), f"Case {index}: old dot range")
            if all(abs(value) <= Decimal("1e30") for value in da):
                old_norm += 1
                require(dnorm <= Decimal("2e30"), f"Case {index}: old norm range")
            count += 1
    require(count == 6324, "Incomplete fixed dataset")
    return {
        "passed": True,
        "cases": count,
        "dot_checks": count,
        "norm_checks": count,
        "old_domain_dot_checks": old_dot,
        "old_domain_norm_checks": old_norm,
        "dataset_sha256": dataset.hexdigest(),
        "seed": SEED,
        "decimal_precision": PRECISION,
        "seconds": time.monotonic() - start,
        "library_sha256": hashlib.sha256(library.read_bytes()).hexdigest(),
        "proves_all_inputs": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--library", type=Path, required=True)
    parser.add_argument(
        "--output", type=Path, default=Path("target/ik-c/norm-contracts.json")
    )
    args = parser.parse_args()
    report = check(args.library.resolve(strict=True))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
