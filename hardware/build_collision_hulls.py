# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "python-fcl==0.7.0.10"]
# ///
"""Build the collision shapes that Station uses for its kinematics models.

    uv run hardware/build_collision_hulls.py [--check] [model ...]

Each link becomes one convex hull of its URDF collision meshes. Links that hang off
the tip and move with a gripper joint are swept over that joint's travel and fixed to
the tip, so the shapes hold for every gripper opening. Where servo housings are links
of their own they sit mostly inside their brackets and are checked only against the
table.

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
from scipy.spatial import ConvexHull, HalfspaceIntersection

ROOT = Path(__file__).resolve().parent.parent
SO101 = ROOT / "software/station/clients/station-viewer/public/devices/so101"
# Every SO101 link carries the servo of the next joint, seated in the next link's horn.
SO101_SEATED = ("1", "2", "3", "4", "5")


class Model:
    """One URDF: the last link that carries shapes, and what is particular to it.

    `servo` prefixes links that are servo housings, `gripper` is the joint that parts
    beyond the tip are swept over, `boxed` parts get a box in place of a hull, and
    `touching` joints join brackets that touch by design.
    """

    def __init__(self, urdf, tip, servo=None, gripper=None, boxed=(), touching=()):
        self.urdf, self.tip, self.servo = urdf, tip, servo
        self.gripper, self.boxed, self.touching = gripper, boxed, touching
        self.output = urdf.with_suffix(".collision.json")


MODELS = {
    "elrobot-follower": Model(
        ROOT / "hardware/elrobot/simulation/elrobot_follower.urdf",
        "Gripper_Base_v1_1",
        servo="ST3215",
        gripper="rev_motor_08",
        boxed=("Gripper_Gear_v1_1",),
        touching=("rev_motor_05", "rev_motor_07"),
    ),
    "elrobot-leader": Model(
        ROOT / "hardware/elrobot/simulation/elrobot_leader.urdf",
        "Wrist_Roll_SO101_1",
        servo="ST3215",
        touching=("rev_motor_05",),
    ),
    "nc-lamp": Model(ROOT / "hardware/lamp/simulation/nc_lamp.urdf", "head"),
    "so101-follower": Model(
        SO101 / "so101_robot_follower.urdf", "gripper", gripper="6", touching=SO101_SEATED
    ),
    "so101-pgripper-follower": Model(
        SO101 / "so101_pgripper_follower.urdf", "gripper", gripper="6", touching=SO101_SEATED
    ),
    "so101-leader": Model(
        SO101 / "so101_robot_leader.urdf", "gripper", gripper="6", touching=SO101_SEATED
    ),
}
SCAN_STEP = math.radians(0.25)
SCAN_MARGIN = math.radians(1.0)
SWEEP_STEPS = 64
# A hull with more corners is replaced by a polytope around it with at most this many:
# a polytope with n faces has at most 2n - 4 corners.
MAX_CORNERS = 256
WRAP_PLANES = 130
WRAP_FACES = 24
WRAP_SPREAD = 50
# How far a corner of the wrap may stand off the hull, in metres.
WRAP_SLACK = 0.002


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
    def __init__(self, model):
        self.model = model
        root = ET.parse(model.urdf).getroot()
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
                corners = read_stl(model.urdf.parent / mesh.get("filename")) * numbers(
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
    exact = ConvexHull(points)
    corners = points[exact.vertices]
    if len(corners) > MAX_CORNERS:
        corners = wrapped(exact)
    return np.unique(corners.round(6), axis=0).tolist()


def wrapped(exact):
    """Corners of a polytope around a hull that has too many. It contains the hull.

    Its faces are the hull's largest, planes touching the hull in evenly spread
    directions, and then the hull face that the loosest corner stands furthest from,
    one at a time."""
    normals, offsets = exact.equations[:, :3], exact.equations[:, 3]
    triangles = exact.points[exact.simplices]
    areas = np.linalg.norm(
        np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]),
        axis=1,
    )
    faces = {}
    for normal, area in zip(normals.round(4), areas):
        faces[tuple(normal)] = faces.get(tuple(normal), 0.0) + area
    largest = sorted(faces, key=lambda normal: (-faces[normal], normal))[:WRAP_FACES]
    index = np.arange(WRAP_SPREAD) + 0.5
    polar = np.arccos(1 - 2 * index / len(index))
    turn = math.pi * (1 + math.sqrt(5)) * index
    spread = np.stack(
        [np.cos(turn) * np.sin(polar), np.sin(turn) * np.sin(polar), np.cos(polar)],
        axis=1,
    )
    directions = np.vstack([np.array(largest), spread])
    directions /= np.linalg.norm(directions, axis=1, keepdims=True)
    corners = exact.points[exact.vertices]
    inside = corners.mean(axis=0)
    while True:
        reach = (corners @ directions.T).max(axis=0)
        result = HalfspaceIntersection(
            np.hstack([directions, -reach[:, None]]), inside
        ).intersections
        standoff = result @ normals.T + offsets
        if len(directions) == WRAP_PLANES:
            break
        directions = np.vstack([directions, normals[standoff.max(axis=0).argmax()]])
    assert standoff.max() < WRAP_SLACK, f"wrap stands {standoff.max() * 1000:.1f} mm off"
    assert (corners @ directions.T - reach).max() <= 1e-12
    return result


def bounding_box(points):
    low, high = points.min(axis=0), points.max(axis=0)
    return [
        [x, y, z]
        for x in (low[0], high[0])
        for y in (low[1], high[1])
        for z in (low[2], high[2])
    ]


def is_servo(robot, name):
    return robot.model.servo is not None and name.startswith(robot.model.servo)


def build_shapes(robot):
    tip, gripper = robot.model.tip, robot.model.gripper
    shapes = []
    chain = [tip, *ancestors(robot, tip)]
    for name, points in robot.meshes.items():
        if is_servo(robot, name):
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
        moving = name != tip and tip in ancestors(robot, name)
        if moving:
            lower, upper = robot.limits(gripper)
            swept = np.vstack(
                [
                    apply(robot.relative(name, tip, {gripper: value}), points)
                    for value in np.linspace(lower, upper, SWEEP_STEPS + 1)
                ]
            )
            corners = bounding_box(swept) if name in robot.model.boxed else hull(swept)
            corners = np.round(corners, 6).tolist()
        else:
            corners = hull(points)
        shapes.append(
            {"part": name, "link": tip if moving else name, "vertices": corners}
        )
    return shapes


def neighbours(robot):
    """The hulled parts on either side of each moving joint from the base to the tip."""
    result = {}
    for link in reversed([robot.model.tip, *ancestors(robot, robot.model.tip)][:-1]):
        joint = robot.parent_joint[link]
        if joint.get("type") == "fixed" or link not in robot.meshes:
            continue
        parent = joint.find("parent").get("link")
        while parent not in robot.meshes or is_servo(robot, parent):
            if parent not in robot.parent_joint:
                break
            parent = robot.parent_joint[parent].find("parent").get("link")
        else:
            if not is_servo(robot, link):
                result[joint.get("name")] = (parent, link)
    return result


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


def clear_range(robot, joint, first, second):
    """Largest sampled interval around zero without contact, less a margin at each contact."""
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
        "--check", action="store_true", help="compare with the stored files"
    )
    parser.add_argument("models", nargs="*", choices=[[], *MODELS], default=[])
    args = parser.parse_args()
    for name in args.models or MODELS:
        build(name, MODELS[name], args.check)


def build(name, model, check):
    robot = Robot(model)
    shapes = build_shapes(robot)
    pairs = neighbours(robot)
    ignored = [list(pair) for pair in pairs.values()]
    ranges = {}
    for joint, (first, second) in pairs.items():
        if joint not in model.touching:
            allowed = clear_range(robot, joint, first, second)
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
    if check:
        if model.output.read_text() != text:
            raise SystemExit(f"{model.output.name} is stale; run this script without --check")
        print(f"{model.output.name} is current")
        return
    model.output.write_text(text)
    print(name)
    for shape in shapes:
        print(
            f"{shape['part']:22} on {shape['link']:18} {len(shape['vertices']):4} vertices"
        )
    print("joint ranges", ranges)


if __name__ == "__main__":
    main()
