"""Exercise Station IK over its queues against every tracked URDF, with independent FK.

The descriptions in NOT_SOLVED are left out by name, each with its reason. A
new URDF is therefore either a model the Station solves or an entry there.
"""

import argparse
import asyncio
import json
import logging
import socket
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from hashlib import sha256
from math import acos, cos, dist, isfinite, pi, sin, sqrt
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[5]
sys.path[:0] = [str(ROOT), str(ROOT / "software/station/shared")]

from station_py import new_kinematics, new_station_client, read_models  # noqa: E402
from target.gen_python.protobuf.station import kinematics  # noqa: E402

SEED = 891639
CASES = 16
DEFAULT_MINIMUM = {
    "elrobot-follower": (16, 15),
    "elrobot-leader": (16, 16),
    "nc-lamp": (16, 13),
    "so101-follower": (15, 14),
    "so101-leader": (15, 14),
    "so101-pgripper-follower": (15, 14),
}


def product(a, b):
    x, y, z, w = a
    u, v, t, s = b
    return (
        w * u + x * s + y * t - z * v,
        w * v - x * t + y * s + z * u,
        w * t + x * v - y * u + z * s,
        w * s - x * u - y * v - z * t,
    )


def rotate(q, point):
    x, y, z, w = q
    return product(product(q, (*point, 0.0)), (-x, -y, -z, w))[:3]


def unit(vector):
    magnitude = sqrt(sum(value * value for value in vector))
    return tuple(value / magnitude for value in vector)


def axis_angle(axis, angle):
    return (*[value * sin(angle / 2) for value in axis], cos(angle / 2))


def forward(chain, joints):
    q = (0.0, 0.0, 0.0, 1.0)
    p = (0.0, 0.0, 0.0)
    values = iter(joints)
    for joint in chain:
        origin = joint.find("origin")
        xyz = (
            tuple(map(float, origin.get("xyz", "0 0 0").split()))
            if origin is not None
            else (0.0, 0.0, 0.0)
        )
        roll, pitch, yaw = (
            map(float, origin.get("rpy", "0 0 0").split())
            if origin is not None
            else (0.0, 0.0, 0.0)
        )
        p = tuple(a + b for a, b in zip(p, rotate(q, xyz)))
        local = product(
            product(axis_angle((0, 0, 1), yaw), axis_angle((0, 1, 0), pitch)),
            axis_angle((1, 0, 0), roll),
        )
        q = unit(product(q, local))
        kind = joint.get("type")
        if kind == "fixed":
            continue
        xml_axis = joint.find("axis")
        axis = (
            unit(tuple(map(float, xml_axis.get("xyz").split())))
            if xml_axis is not None
            else (1.0, 0.0, 0.0)
        )
        value = next(values)
        if kind == "revolute":
            q = unit(product(q, axis_angle(axis, value)))
        else:
            assert kind == "prismatic", kind
            delta = rotate(q, tuple(value * component for component in axis))
            p = tuple(a + b for a, b in zip(p, delta))
    assert next(values, None) is None
    return p, q


def chain_for(xml, model):
    root = ET.fromstring(xml)
    assert root.get("name") == model["name"]
    by_child = {
        joint.find("child").get("link"): joint for joint in root.findall("joint")
    }
    chain = []
    link = model["tip_link"]
    visited = set()
    while link != model["base_link"]:
        assert link not in visited
        visited.add(link)
        joint = by_child[link]
        chain.append(joint)
        link = joint.find("parent").get("link")
    chain.reverse()
    # The point a target places is a fixed step from the tip link.
    point = ET.Element("joint", type="fixed")
    ET.SubElement(point, "origin", xyz=" ".join(map(repr, model["tip_point_m"])))
    chain.append(point)
    active = [joint for joint in chain if joint.get("type") != "fixed"]
    actual = [
        {
            "name": joint.get("name"),
            "kind": joint.get("type"),
            "lower": float(joint.find("limit").get("lower")),
            "upper": float(joint.find("limit").get("upper")),
        }
        for joint in active
    ]
    assert actual == model["joints"]
    return chain


STATUS = {
    kinematics.Status.S_CONVERGED: "converged",
    kinematics.Status.S_COLLISION: "collision",
    kinematics.Status.S_NO_CONVERGENCE: "no_convergence",
    kinematics.Status.S_NUMERIC_FAILURE: "numeric_failure",
    kinematics.Status.S_REJECTED: "rejected",
    kinematics.Status.S_BUSY: "busy",
    kinematics.Status.S_POSE: "pose",
}
AVOID = {
    None: kinematics.Avoid.A_DEFAULT,
    "none": kinematics.Avoid.A_NONE,
    "self": kinematics.Avoid.A_SELF,
    "self_and_table": kinematics.Avoid.A_SELF_AND_TABLE,
}
KIND = {
    kinematics.JointKind.JK_REVOLUTE: "revolute",
    kinematics.JointKind.JK_PRISMATIC: "prismatic",
}


class Ik:
    """Blocking calls to the station_py kinematics helpers, with results as dictionaries."""

    def __init__(self, address):
        self.loop = asyncio.new_event_loop()
        self.client = self.run(new_station_client(address, logging.getLogger("ik")))
        self.helper = self.run(new_kinematics(self.client))

    def run(self, work):
        return self.loop.run_until_complete(work)

    def close(self):
        tasks = asyncio.all_tasks(self.loop)
        for task in tasks:
            task.cancel()
        self.run(asyncio.gather(*tasks, return_exceptions=True))
        self.loop.close()

    def models(self):
        return [
            {
                "id": model.get_id(),
                "name": model.get_name(),
                "base_link": model.get_base_link(),
                "tip_link": model.get_tip_link(),
                "tip_point_m": list(model.get_tip_point_m()),
                "collision_checked": model.get_collision_checked(),
                "urdf": model.get_urdf().encode(),
                "joints": [
                    {
                        "name": joint.get_name(),
                        "kind": KIND[joint.get_kind()],
                        "lower": joint.get_lower(),
                        "upper": joint.get_upper(),
                    }
                    for joint in model.get_joints()
                ],
            }
            for model in self.run(read_models(self.client)).values()
        ]

    def solve(self, model_id, payload):
        result = self.run(
            self.helper.solve(
                model_id,
                payload["position_m"],
                quaternion_xyzw=payload.get("quaternion_xyzw"),
                seed=payload.get("seed"),
                start=payload.get("start"),
                avoid=AVOID[payload.get("avoid")],
                tool_offset_m=payload.get("tool_offset_m"),
                timeout=30.0,
            )
        )
        status = STATUS[result.get_status()]
        return {
            "model_id": result.get_model_id(),
            "status": status,
            "error": result.get_error(),
            "joints": result.get_joints() if status == "converged" else None,
            "position_m": result.get_position_m(),
            "quaternion_xyzw": result.get_quaternion_xyzw(),
            "collision_checked": result.get_collision_checked(),
            "path_checked": result.get_path_checked(),
            "collision": result.get_collision(),
        }

    def forward(self, model_id, joints, tool_offset_m=None):
        result = self.run(
            self.helper.forward(
                model_id, joints, tool_offset_m=tool_offset_m, timeout=30.0
            )
        )
        return {
            "model_id": result.get_model_id(),
            "status": STATUS[result.get_status()],
            "error": result.get_error(),
            "joints": result.get_joints(),
            "position_m": result.get_position_m(),
            "quaternion_xyzw": result.get_quaternion_xyzw(),
            "collision_checked": result.get_collision_checked(),
            "path_checked": result.get_path_checked(),
        }


def assert_pose(result, position, orientation, context):
    """The pose a result carries is the one the independent forward kinematics gives."""
    said_p, said_q = result["position_m"], result["quaternion_xyzw"]
    assert len(said_p) == 3 and len(said_q) == 4 and said_q[3] >= 0, (context, result)
    assert abs(sum(value * value for value in said_q) - 1) <= 1e-12, (context, result)
    assert dist(said_p, position) <= 1e-9, (context, said_p, position)
    cosine = abs(sum(a * b for a, b in zip(said_q, orientation)))
    assert cosine >= 1 - 1e-12, (context, said_q, orientation)


# Tracked descriptions the Station does not solve inverse kinematics for.
NOT_SOLVED = {
    "software/station/clients/station-viewer/public/devices/yahboom-dogzilla-lite/lite3.urdf": "a quadruped: four legs from one body, so no one chain and tip for the solver",
}


def exercise(ik):
    tracked = (
        subprocess.check_output(
            ["git", "ls-files", "-z", "--", "*.urdf", "*.urdf.xml"], cwd=ROOT
        )
        .decode()
        .rstrip("\0")
        .split("\0")
    )
    assert NOT_SOLVED.keys() <= set(tracked)
    files_by_digest = defaultdict(list)
    for path in tracked:
        if path in NOT_SOLVED:
            continue
        files_by_digest[sha256((ROOT / path).read_bytes()).hexdigest()].append(path)
    models = ik.models()
    assert len(models) == len(files_by_digest)
    assert {model["id"] for model in models} == DEFAULT_MINIMUM.keys()
    results, distributed = {}, set()
    for model in models:
        key = model["id"]
        xml = model["urdf"]
        digest = sha256(xml).hexdigest()
        assert digest in files_by_digest and digest not in distributed
        distributed.add(digest)
        chain = chain_for(xml, model)
        limits = [(joint["lower"], joint["upper"]) for joint in model["joints"]]
        rng = Random(SEED)
        modes = defaultdict(Counter)
        residual_max = {"position_m": 0.0, "angle_rad": 0.0}
        for trial in range(CASES):
            witness = [
                rng.uniform(low + 0.1 * (high - low), high - 0.1 * (high - low))
                for low, high in limits
            ]
            near = [
                min(high, max(low, value + rng.uniform(-0.075, 0.075)))
                for value, (low, high) in zip(witness, limits)
            ]
            position, orientation = forward(chain, witness)
            posed = ik.forward(key, witness)
            assert posed["status"] == "pose" and posed["model_id"] == key, posed
            assert posed["joints"] == witness, (key, trial, posed)
            assert not posed["collision_checked"] and not posed["path_checked"]
            assert_pose(posed, position, orientation, (key, trial))
            for mode, seed, full in (
                ("witness_position", witness, False),
                ("witness_pose", witness, True),
                ("nearby_position", near, False),
                ("nearby_pose", near, True),
                ("default_position", None, False),
                ("default_pose", None, True),
            ):
                payload = {"position_m": position, "avoid": "none"}
                if seed is not None:
                    payload["seed"] = seed
                if full:
                    payload["quaternion_xyzw"] = orientation
                result = ik.solve(key, payload)
                assert result["model_id"] == key
                status = result["status"]
                modes[mode][status] += 1
                values = result["joints"]
                if status != "converged":
                    assert status == "no_convergence" and values is None, (
                        key,
                        mode,
                        trial,
                        result,
                    )
                    assert not result["position_m"] and not result["quaternion_xyzw"]
                    continue
                assert len(values) == len(limits) and all(
                    isfinite(value) and low <= value <= high
                    for value, (low, high) in zip(values, limits)
                ), (key, mode, trial, result)
                checked_p, checked_q = forward(chain, values)
                assert_pose(result, checked_p, checked_q, (key, mode, trial))
                position_error = dist(position, checked_p)
                assert position_error <= 0.003 + 1e-12, (
                    key,
                    mode,
                    trial,
                    position_error,
                )
                residual_max["position_m"] = max(
                    residual_max["position_m"], position_error
                )
                if full:
                    cosine = min(
                        1.0, abs(sum(a * b for a, b in zip(orientation, checked_q)))
                    )
                    angle_error = 2 * acos(cosine)
                    assert angle_error <= pi / 90 + 1e-12, (
                        key,
                        mode,
                        trial,
                        angle_error,
                    )
                    residual_max["angle_rad"] = max(
                        residual_max["angle_rad"], angle_error
                    )
        for name in (
            "witness_pose",
            "witness_position",
            "nearby_pose",
            "nearby_position",
        ):
            assert modes[name]["converged"] == CASES, (key, name, modes[name])
        for name, minimum in zip(
            ("default_position", "default_pose"), DEFAULT_MINIMUM[key]
        ):
            assert modes[name]["converged"] >= minimum, (
                key,
                name,
                modes[name],
                minimum,
            )
        results[key] = {
            "tracked_sources": files_by_digest[digest],
            "active_joints": len(limits),
            "cases_per_mode": CASES,
            "statuses": modes,
            "max_independent_fk_errors": residual_max,
        }
    return results


def exercise_collision(ik):
    """A pose below the table is reachable but must not be returned by default."""
    model = next(m for m in ik.models() if m["id"] == "elrobot-follower")
    assert model["collision_checked"]
    chain = chain_for(model["urdf"], model)
    url = "elrobot-follower"
    home = [0.0] * len(model["joints"])
    result = ik.solve(url, {"position_m": forward(chain, home)[0]})
    assert result["status"] == "converged" and result["collision_checked"], result
    assert not result["path_checked"], result
    result = ik.solve(url, {"position_m": forward(chain, home)[0], "start": home})
    assert result["status"] == "converged" and result["path_checked"], result
    rng = Random(SEED)
    for _ in range(1000):
        low = [rng.uniform(j["lower"], j["upper"]) for j in model["joints"]]
        position = forward(chain, low)[0]
        if position[2] < -0.1:
            break
    else:
        raise AssertionError("no pose below the table")
    result = ik.solve(url, {"position_m": position, "seed": low})
    assert result["status"] != "converged" and result["joints"] is None, result
    result = ik.solve(url, {"position_m": position, "seed": low, "avoid": "none"})
    assert result["status"] == "converged", result
    assert not result["collision_checked"], result


def exercise_tool(ik):
    """A target for the jaw tips is reached by the jaw tips, checked with independent FK."""
    model = next(m for m in ik.models() if m["id"] == "elrobot-follower")
    chain = chain_for(model["urdf"], model)
    jaw_tips = (0.0018, 0.104, 0.0003)
    rng = Random(SEED)
    for full in (False, True):
        for _ in range(CASES):
            witness = [
                rng.uniform(
                    j["lower"] + 0.1 * (j["upper"] - j["lower"]),
                    j["upper"] - 0.1 * (j["upper"] - j["lower"]),
                )
                for j in model["joints"]
            ]
            link, orientation = forward(chain, witness)
            target = [a + b for a, b in zip(link, rotate(orientation, jaw_tips))]
            payload = {
                "position_m": target,
                "seed": witness,
                "avoid": "none",
                "tool_offset_m": jaw_tips,
            }
            if full:
                payload["quaternion_xyzw"] = orientation
            result = ik.solve("elrobot-follower", payload)
            assert result["status"] == "converged", result
            link, orientation = forward(chain, result["joints"])
            reached = [a + b for a, b in zip(link, rotate(orientation, jaw_tips))]
            assert dist(target, reached) <= 0.003 + 1e-12, (target, reached)


def exercise_forward(ik):
    """A tool offset moves the point reported; joints past the tolerance are refused."""
    model = next(model for model in ik.models() if model["id"] == "elrobot-follower")
    limits = [(joint["lower"], joint["upper"]) for joint in model["joints"]]
    joints = [low + 0.3 * (high - low) for low, high in limits]
    jaw_tips = [0.0018, 0.104, 0.0003]
    link = ik.forward(model["id"], joints)
    tips = ik.forward(model["id"], joints, tool_offset_m=jaw_tips)
    assert link["status"] == tips["status"] == "pose", (link, tips)
    assert tips["quaternion_xyzw"] == link["quaternion_xyzw"]
    expected = [
        a + b
        for a, b in zip(link["position_m"], rotate(link["quaternion_xyzw"], jaw_tips))
    ]
    assert dist(tips["position_m"], expected) <= 1e-12, (tips, expected)

    past = [limits[0][1] + 0.05, *joints[1:]]
    assert ik.forward(model["id"], past)["status"] == "pose"
    name = model["joints"][0]["name"]
    for far in ([limits[0][1] + 0.2, *joints[1:]], [float("nan"), *joints[1:]]):
        refused = ik.forward(model["id"], far)
        assert refused["status"] == "rejected", refused
        assert refused["error"] == f"joints are outside the limits of {name}", refused
        assert not refused["position_m"] and not refused["joints"], refused
    short = ik.forward(model["id"], joints[:-1])
    assert short["error"] == f"joints must have {len(joints)} values", short
    mixed = ik.run(
        ik.helper._ask(
            model["id"],
            kinematics.Command(
                model_id=model["id"], joints=joints, position_m=[0.0] * 3
            ),
            30.0,
        )
    )
    assert STATUS[mixed.get_status()] == "rejected", mixed.get_error()
    assert mixed.get_error().startswith("joints ask for their pose"), mixed.get_error()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--station", type=Path, default=ROOT / "target/debug/station")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    station = args.station.resolve()
    with TemporaryDirectory(prefix="station-ik-all-urdfs-") as name:
        sandbox = Path(name)
        config = sandbox / "station.yaml"
        config.write_text("drivers:\n  system-info: false\ninference: []\n")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        with (sandbox / "station.log").open("w+") as log:
            proc = subprocess.Popen(
                [
                    str(station),
                    "--config",
                    str(config),
                    "--tcp",
                    f"127.0.0.1:{port}",
                    "--normfs-base-folder",
                    str(sandbox / "data"),
                ],
                cwd=sandbox,
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            try:
                for _ in range(100):
                    if proc.poll() is not None:
                        break
                    try:
                        socket.create_connection(("127.0.0.1", port), 1).close()
                    except OSError:
                        time.sleep(0.1)
                    else:
                        break
                else:
                    log.seek(0)
                    raise RuntimeError(log.read())
                if proc.poll() is not None:
                    log.seek(0)
                    raise RuntimeError(log.read())
                ik = Ik(f"127.0.0.1:{port}")
                results = exercise(ik)
                exercise_collision(ik)
                exercise_tool(ik)
                rejected = ik.solve(
                    "nc-lamp", {"position_m": [0.0] * 3, "seed": [0.0] * 2}
                )
                assert rejected["status"] == "rejected", rejected
                assert rejected["error"] == "seed must have 5 values", rejected
                exercise_forward(ik)
                ik.close()
            finally:
                if proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()
    report = {
        "station_binary": str(station),
        "random_seed": SEED,
        "model_results": results,
    }
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n")
    for model, result in results.items():
        print(
            model,
            {
                mode: statuses["converged"]
                for mode, statuses in result["statuses"].items()
            },
        )


if __name__ == "__main__":
    main()
