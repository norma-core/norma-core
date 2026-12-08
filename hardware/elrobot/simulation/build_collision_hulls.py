# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "python-fcl==0.7.0.10"]
# ///
"""Build the collision shapes that Station uses for the ElRobot follower.

    uv run hardware/elrobot/simulation/build_collision_hulls.py [--check]

Each printed part becomes one convex hull of its URDF collision mesh. The gripper
gear and jaws are swept over their full travel and fixed to the gripper base, so the
shapes hold for every gripper opening. Servo housings sit mostly inside their brackets
and are checked only against the table.

Hulls of neighbouring parts always overlap, so those pairs are not checked. A contact
between two neighbours depends only on the joint between them. For those joints the
script samples the original meshes and records the range without contact.
"""

import argparse
import json
import math
import xml.etree.ElementTree as ET
from pathlib import Path

import fcl
import numpy as np
from scipy.spatial import ConvexHull

HERE = Path(__file__).resolve().parent
URDF = HERE / "elrobot_follower.urdf"
OUTPUT = HERE / "elrobot_follower.collision.json"
TIP = "Gripper_Base_v1_1"
SERVO = "ST3215"
GRIPPER_JOINT = "rev_motor_08"
# Parts on either side of one arm joint, and brackets that touch by design.
NEIGHBOURS = {
    "rev_motor_01": ("base_link", "Joint_01_1"),
    "rev_motor_02": ("Joint_01_1", "Joint_02_1"),
    "rev_motor_03": ("Joint_02_1", "Joint_03_v1_1"),
    "rev_motor_04": ("Joint_03_v1_1", "Joint_04_v1_1"),
    "rev_motor_05": ("Joint_04_v1_1", "Joint_05_v1_1"),
    "rev_motor_06": ("Joint_05_v1_1", "Joint_06_v1_1"),
    "rev_motor_07": ("Joint_06_v1_1", TIP),
}
TOUCHING = ("rev_motor_05", "rev_motor_07")
SCAN_STEP = math.radians(0.25)
SCAN_MARGIN = math.radians(1.0)
SWEEP_STEPS = 64


def numbers(element, name, default):
    text = element.get(name) if element is not None else None
    return np.array([float(v) for v in (text or default).split()])


def pose(origin):
    roll, pitch, yaw = numbers(origin, "rpy", "0 0 0")
    result = np.eye(4)
    result[:3, :3] = (
        rotation([0, 0, 1], yaw)
        @ rotation([0, 1, 0], pitch)
        @ rotation([1, 0, 0], roll)
    )
    result[:3, 3] = numbers(origin, "xyz", "0 0 0")
    return result


def rotation(axis, angle):
    x, y, z = np.asarray(axis, float) / np.linalg.norm(axis)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + math.sin(angle) * k + (1 - math.cos(angle)) * k @ k


def apply(transform, points):
    return points @ transform[:3, :3].T + transform[:3, 3]


def read_stl(path):
    data = path.read_bytes()
    count = int.from_bytes(data[80:84], "little")
    if len(data) != 84 + 50 * count:
        raise ValueError(f"{path} is not a binary STL file")
    record = np.dtype(
        [("normal", "<f4", 3), ("corners", "<f4", (3, 3)), ("pad", "<u2")]
    )
    return (
        np.frombuffer(data, record, offset=84)["corners"].astype(float).reshape(-1, 3)
    )


class Robot:
    def __init__(self):
        root = ET.parse(URDF).getroot()
        self.joints = {j.get("name"): j for j in root.findall("joint")}
        self.parent_joint = {
            j.find("child").get("link"): j for j in self.joints.values()
        }
        self.meshes = {}
        for link in root.findall("link"):
            name = link.get("name")
            collisions = link.findall("collision")
            if not collisions:
                continue
            points = []
            for collision in collisions:
                mesh = collision.find("geometry/mesh")
                corners = read_stl(HERE / mesh.get("filename")) * numbers(
                    mesh, "scale", "1 1 1"
                )
                points.append(apply(pose(collision.find("origin")), corners))
            self.meshes[name] = np.vstack(points)

    def limits(self, name):
        limit = self.joints[name].find("limit")
        return float(limit.get("lower")), float(limit.get("upper"))

    def relative(self, link, base, angles):
        """Transform from link to base; joints missing from angles are at zero."""
        result = np.eye(4)
        while link != base:
            joint = self.parent_joint[link]
            mimic = joint.find("mimic")
            value = angles.get(joint.get("name"), 0.0)
            if mimic is not None:
                value = float(mimic.get("multiplier", 1)) * angles.get(
                    mimic.get("joint"), 0.0
                )
                value += float(mimic.get("offset", 0))
            motion = np.eye(4)
            axis = numbers(joint.find("axis"), "xyz", "1 0 0")
            if joint.get("type") == "prismatic":
                motion[:3, 3] = axis / np.linalg.norm(axis) * value
            elif joint.get("type") != "fixed":
                motion[:3, :3] = rotation(axis, value)
            result = pose(joint.find("origin")) @ motion @ result
            link = joint.find("parent").get("link")
        return result


def hull(points):
    """Hull corners rounded to micrometres, with the order fixed for stable output."""
    points = np.unique(points, axis=0)
    corners = points[ConvexHull(points).vertices]
    return np.unique(corners.round(6), axis=0).tolist()


def bounding_box(points):
    low, high = points.min(axis=0), points.max(axis=0)
    return [
        [x, y, z]
        for x in (low[0], high[0])
        for y in (low[1], high[1])
        for z in (low[2], high[2])
    ]


def build_shapes(robot):
    lower, upper = robot.limits(GRIPPER_JOINT)
    shapes = []
    chain = [TIP, *ancestors(robot, TIP)]
    for name, points in robot.meshes.items():
        if name.startswith(SERVO):
            link = name
            while link not in chain:
                joint = robot.parent_joint[link]
                if joint.get("type") != "fixed":
                    raise ValueError(f"{name} moves relative to the arm")
                link = joint.find("parent").get("link")
            # A box is enough for the table and much cheaper than the detailed hull.
            corners = np.round(
                bounding_box(apply(robot.relative(name, link, {}), points)), 6
            ).tolist()
            shapes.append(
                {"part": name, "link": link, "table_only": True, "vertices": corners}
            )
            continue
        moving = name != TIP and TIP in ancestors(robot, name)
        if moving:
            swept = np.vstack(
                [
                    apply(robot.relative(name, TIP, {GRIPPER_JOINT: value}), points)
                    for value in np.linspace(lower, upper, SWEEP_STEPS + 1)
                ]
            )
            corners = (
                bounding_box(swept) if name == "Gripper_Gear_v1_1" else hull(swept)
            )
            corners = np.round(corners, 6).tolist()
        else:
            corners = hull(points)
        shapes.append(
            {"part": name, "link": TIP if moving else name, "vertices": corners}
        )
    return shapes


def ancestors(robot, link):
    result = []
    while link in robot.parent_joint:
        link = robot.parent_joint[link].find("parent").get("link")
        result.append(link)
    return result


def collision_object(points):
    model = fcl.BVHModel()
    model.beginModel(len(points) // 3, len(points))
    model.addSubModel(points, np.arange(len(points)).reshape(-1, 3))
    model.endModel()
    return fcl.CollisionObject(model)


def clear_range(robot, joint):
    """Largest sampled interval around zero without contact, less a margin at each contact."""
    first, second = NEIGHBOURS[joint]
    a, b = collision_object(robot.meshes[first]), collision_object(robot.meshes[second])

    def touching(value):
        transform = robot.relative(second, first, {joint: value})
        b.setTransform(fcl.Transform(transform[:3, :3], transform[:3, 3]))
        return fcl.collide(a, b, fcl.CollisionRequest(), fcl.CollisionResult()) > 0

    if touching(0.0):
        raise ValueError(f"{first} touches {second} at zero")
    result = []
    for limit in robot.limits(joint):
        steps = math.ceil(abs(limit) / SCAN_STEP)
        bound = limit
        for step in range(1, steps + 1):
            if touching(limit * step / steps):
                clear = abs(limit) * (step - 1) / steps - SCAN_MARGIN
                bound = round(math.copysign(max(clear, 0.0), limit), 4)
                break
        result.append(bound)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check", action="store_true", help="compare with the stored file"
    )
    args = parser.parse_args()
    robot = Robot()
    shapes = build_shapes(robot)
    ignored = [list(pair) for pair in NEIGHBOURS.values()]
    ranges = {}
    for joint in NEIGHBOURS:
        if joint not in TOUCHING:
            allowed = clear_range(robot, joint)
            if allowed != list(robot.limits(joint)):
                ranges[joint] = allowed
    data = {"ignored_pairs": ignored, "joint_ranges": ranges, "shapes": shapes}
    lines = ["{"]
    lines.append(f'  "ignored_pairs": {json.dumps(ignored)},')
    lines.append(f'  "joint_ranges": {json.dumps(ranges)},')
    lines.append('  "shapes": [')
    lines.append(",\n".join(f"    {json.dumps(shape)}" for shape in shapes))
    lines += ["  ]", "}"]
    text = "\n".join(lines) + "\n"
    assert json.loads(text) == data
    if args.check:
        if OUTPUT.read_text() != text:
            raise SystemExit(f"{OUTPUT.name} is stale; run this script without --check")
        print(f"{OUTPUT.name} is current")
        return
    OUTPUT.write_text(text)
    for shape in shapes:
        print(
            f"{shape['part']:22} on {shape['link']:18} {len(shape['vertices']):4} vertices"
        )
    print("joint ranges", ranges)


if __name__ == "__main__":
    main()
