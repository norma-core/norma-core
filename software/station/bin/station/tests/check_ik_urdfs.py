"""Exercise Station IK over its queues against every tracked URDF, with independent FK."""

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

from station_py import new_station_client, send_commands  # noqa: E402
from target.gen_python.protobuf.station import commands, drivers, kinematics  # noqa: E402

SEED = 891639
CASES = 16
DEFAULT_MINIMUM = {
    "elrobot-follower": (16, 15),
    "elrobot-leader": (16, 16),
    "nc-lamp": (16, 13),
    "so101-follower": (15, 14),
    "so101-leader": (15, 14),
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
    """Sends kinematics commands and matches the results by command ID."""

    def __init__(self, address):
        self.loop = asyncio.new_event_loop()
        self.client = self.run(new_station_client(address, logging.getLogger("ik")))
        self.entries = asyncio.Queue()

        async def follow():
            return self.client.follow("kinematics/results", self.entries)

        self.errors = self.run(follow())
        self.sent = 0
        # A result written before the follow is established would be missed.
        for _ in range(40):
            if self.solve("probe", {"position_m": [0.0] * 3}, timeout=0.25):
                return
        raise RuntimeError("no kinematics result arrived")

    def run(self, work):
        return self.loop.run_until_complete(work)

    def close(self):
        tasks = asyncio.all_tasks(self.loop)
        for task in tasks:
            task.cancel()
        self.run(asyncio.gather(*tasks, return_exceptions=True))
        self.loop.close()

    def models(self):
        async def read():
            stream = self.client.read_from_offset(
                "kinematics/models", b"\x00", limit=64, step=1, buf_size=64
            )
            found = []
            while True:
                try:
                    entry = await asyncio.wait_for(stream.data.get(), 1.0)
                except asyncio.TimeoutError:
                    break
                if entry is None:
                    break
                found.append(kinematics.ModelEventReader(entry.Data))
            assert found, stream.err
            return found

        current = {}
        for event in self.run(read()):
            model = event.get_model()
            if event.get_type() == kinematics.ModelEventType.MET_ADD:
                current[model.get_id()] = model
            else:
                current.pop(model.get_id(), None)
        return [
            {
                "id": model.get_id(),
                "name": model.get_name(),
                "base_link": model.get_base_link(),
                "tip_link": model.get_tip_link(),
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
            for model in current.values()
        ]

    def solve(self, model_id, payload, timeout=30.0):
        """The result as a dictionary, or None if none arrived in time."""
        self.sent += 1
        command_id = self.sent.to_bytes(8, "big")
        command = kinematics.Command(
            model_id=model_id,
            position_m=list(payload["position_m"]),
            quaternion_xyzw=list(payload.get("quaternion_xyzw", ())),
            seed=list(payload.get("seed", ())),
            start=list(payload.get("start", ())),
            avoid=AVOID[payload.get("avoid")],
            tool_offset_m=list(payload.get("tool_offset_m", ())),
        )

        async def exchange():
            await send_commands(
                self.client,
                [
                    commands.DriverCommand(
                        command_id=command_id,
                        type=drivers.StationCommandType.STC_KINEMATICS_COMMAND,
                        body=command.encode(),
                    )
                ],
            )
            while True:
                entry = await self.entries.get()
                result = kinematics.ResultReader(entry.Data)
                if bytes(result.get_command_id()) == command_id:
                    return result

        try:
            result = self.run(asyncio.wait_for(exchange(), timeout))
        except asyncio.TimeoutError:
            return None
        status = STATUS[result.get_status()]
        return {
            "model_id": result.get_model_id(),
            "status": status,
            "error": result.get_error(),
            "joints": result.get_joints() if status == "converged" else None,
            "collision_checked": result.get_collision_checked(),
            "path_checked": result.get_path_checked(),
            "collision": result.get_collision(),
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
    files_by_digest = defaultdict(list)
    for path in tracked:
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
                    continue
                assert len(values) == len(limits) and all(
                    isfinite(value) and low <= value <= high
                    for value, (low, high) in zip(values, limits)
                ), (key, mode, trial, result)
                checked_p, checked_q = forward(chain, values)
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
                rng.uniform(j["lower"] + 0.1 * (j["upper"] - j["lower"]),
                            j["upper"] - 0.1 * (j["upper"] - j["lower"]))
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
                rejected = ik.solve("nc-lamp", {"position_m": [0.0] * 3, "seed": [0.0] * 2})
                assert rejected["status"] == "rejected", rejected
                assert rejected["error"] == "seed must have 5 values", rejected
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
