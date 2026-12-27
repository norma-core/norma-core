# Station Python client

Run Python 3.10 or later from the repository root so the generated Gremlin
readers are importable. TCP works with the standard library. For Mesh,
install the pinned [ncmesh Python package](https://github.com/norma-core/ncmesh/tree/main/src/bindings/python)
in a virtual environment. Building it requires Git, Rust 1.99 or later, a
C11 compiler and CMake.

```sh
python3 -m pip install -r software/station/shared/station_py/requirements-mesh.txt
```

Use the same queue methods with a TCP address or a permanent `ncmesh://`
invite from **Connections → Invite** in Station Viewer. Set `STATION_ADDRESS`
privately before running this example. Anyone with the invite can pair
while Mesh is enabled. Keep it out of logs and source files.

```python
import asyncio
import logging
import os

from software.station.shared.station_py import new_station_client


async def main():
    address = os.environ["STATION_ADDRESS"]
    async with await new_station_client(address, logging.getLogger("station")) as client:
        print(client.mesh_peer_id)
        if route := await client.mesh_status():
            print(route.transport)
        await client.enqueue("example/messages", b"hello")


asyncio.run(main())
```

The default TCP port is 8888. Mesh uses virtual port 1 for framed NormFS
and verifies Station's setup ID against the authenticated peer. Each call
without a shared client needs the invite because it creates a temporary
identity. It discovers Station through `mesh.normacore.dev:443`
over UDP or TCP and asks the configured relay for verified public volunteers.
A volunteer can see the connecting IP and traffic timing. A shared client
controls discovery with `community_relays`.

Both peers can upgrade to direct UDP. For direct-only
access without relay discovery, pass `direct_addrs=["192.0.2.1:47621"]`
to `new_station_client`.

Call `await client.mesh_status()` again to observe a route change. A Mesh
connection reports `direct`, `relay-udp` or `relay-tcp` in `transport` and
the next hop in `endpoint`. TCP and disconnected clients return `None`.

## Keep an identity or choose relays

For a restricted Station, start a persistent client first and use its
`mesh_id` as Station's `--mesh-allow-peer` value. Protect the client state
directory. Without an allow list, every authenticated peer can read all
queues, including connection history with peer IDs and network addresses.
Peers can write to application queues, including command queues.

```python
from ncmesh import MeshClient

async def connect(address, logger):
    relay = "mesh.normacore.dev:443"
    async with await MeshClient.start(
        "./python-client-state", relays=[relay], tcp_relays=[relay],
        community_relays=True,
    ) as mesh:
        print(mesh.mesh_id)
        async with await new_station_client(address, logger, mesh=mesh) as station:
            await station.enqueue("example/messages", b"hello")
```

For the first connection pass the permanent invite as `address`. After
pairing, `station.addr` holds the short public `ncmesh://<mesh-id>`. Use
that address for later connections with the same client state directory.

A supplied client can serve multiple Stations. Closing one Station connection
leaves the shared Mesh client running. Use the async context managers or
`await client.aclose()` to stop reconnects. A connection loss fails pending
requests. The client never resends commands from a previous connection.

## Live tests

Build Station and run the tests from the repository root. They use local
sockets, temporary state and a loopback relay. Without the optional package,
the TCP and missing-dependency tests still run.

```sh
cargo build --locked -p station
# The Mesh tests request the invite over the Viewer WebSocket.
python3 -m pip install 'websockets>=13,<17'
STATION_PY_BINARY=target/debug/station python3 -m unittest -v software.station.shared.station_py.test_connections
```

## Kinematics with `station_py`

A guide for AI agents, and people, that ask a running Station for joint positions
that put a robot's tool at a target, or for where the tool is at given joint positions.
Read it before sending the first command.

**The solver answers questions. It never moves a robot.** A result is a list of
joint values. Turning them into motor commands is a separate step that you perform
and are responsible for.

### What you need

- A Station running with `--tcp` (port 8888) or `--mesh`. Both transports
  expose the same kinematics queues. For Mesh, replace `"localhost"` below
  with the permanent invite from Station Viewer.
- This repository on `sys.path` so the client can import its message types
  from `target/gen_python`. See [example_kinematics.py](example_kinematics.py).

```python
from software.station.shared.station_py import new_kinematics, new_station_client, read_models
from target.gen_python.protobuf.station import kinematics

client = await new_station_client("localhost", logger)
models = await read_models(client)        # {"elrobot-follower": Model, ...}
ik = await new_kinematics(client)         # ready when this returns

result = await ik.solve("nc-lamp", [0.29909, 0.0, 0.23013])
if result.get_status() == kinematics.Status.S_CONVERGED:
    joints = result.get_joints()
```

Create one `Kinematics` helper per client and reuse it. Several `solve` calls may
wait at the same time; each gets its own result.

### Models

`read_models` replays the catalogue through the latest entry at the time of
the call. After a memory-only restart or a cloud-only run without a bucket,
it finds the first available entry even when queue IDs continue from a
previous run. The optional `idle` argument limits how long the client waits
for each entry in seconds.

| Model ID | Joints | Tip link (the solved frame) | Collision check |
| --- | --- | --- | --- |
| `elrobot-follower` | 7 | `Gripper_Base_v1_1` | Yes |
| `elrobot-leader` | 7 | `Wrist_Roll_SO101_1` | Yes, without its handle |
| `nc-lamp` | 5 | `head`, at the centre of the light | Yes |
| `so101-follower` | 5 | `gripperframe` | Yes |
| `so101-leader` | 5 | `gripperframe` | Yes |
| `so101-pgripper-follower` | 5 | `gripperframe` | Yes |

Each model says what its target point is: `get_comment()` in words, and
`get_tip_point_m()` as a point in the tip link's frame. For the lamp it is the centre of
the light, which shines along the head's -z; for the others it is the tip link's origin.

`get_web_path()` is where Station's web interface (`--web`) serves that same URDF, with
its meshes beside it, for example `/devices/lamp/nc_lamp.urdf`. A viewer can use it to
draw the model the solver solves for. `get_collision_web_path()` is the file of
shapes the check uses, beside it: each shape names its part, the URDF link it is fixed
to, and the corners of its hull in that link's frame.

For each model, `get_joints()` lists the joints in the order every joint array
uses, with `get_name()`, `get_lower()` and `get_upper()`. `get_urdf()` is the URDF
the model was built from. Do not hard-code joint counts or limits; read them.

### Frames and units

- **Positions are metres, angles are radians**, in the model's base link frame as
  the URDF defines it.
- **The target is the model's point**, the tip link's origin for most models, unless
  you pass `tool_offset_m`, which is measured from that point.
- **Orientation is a unit quaternion `[x, y, z, w]`** of the tip link. Leave it
  out to solve for position only, which reaches more targets.

For `elrobot-follower`:

- The table is the plane `z = 0`. The arm faces `+Y` at its zero pose, and the
  base yaw axis passes through `x = 0, y = 0.0425`.
- The gripper's approach axis is the tip link's `+Y`.
- To aim the centre of the closed jaw tips, pass
  `tool_offset_m=[0.0018, 0.104, 0.0003]`.
- The seven joints end at the wrist. The gripper's opening is an eighth motor
  that the solver does not know about.

### `solve` arguments

| Argument | Meaning |
| --- | --- |
| `model_id` | An ID from the catalogue |
| `position_m` | Three metres |
| `quaternion_xyzw` | Optional orientation of the tip link |
| `seed` | Optional starting guess, one value per joint. Pass the current joints to get a nearby solution |
| `start` | The robot's current joints. Asks for a check of the whole motion from here, and replaces the default seed |
| `avoid` | `A_SELF_AND_TABLE`, `A_SELF` or `A_NONE`. Leave it out for the model's default |
| `tool_offset_m` | A point in the tip link's frame to use as the target point |
| `timeout` | Seconds to wait for the result (default 10) |

With a `seed` or a `start`, the solution found from that configuration is returned
whenever it passes the checks, so the answer stays close to where the arm is. Only if it
does not pass does Station search from other configurations, and the answer may then be
a very different arm shape. Compare the returned joints with `start` before moving.

`seed` and `start` must lie within the joint limits. `start` may pass a limit by
0.1 rad, because measured positions do.

### Reading the result

Every command gets exactly one result. Always check `get_status()` first.

| Status | Meaning | What to do |
| --- | --- | --- |
| `S_CONVERGED` | `get_joints()` reaches the target within 3 mm, and within 2° if an orientation was given | Use the joints |
| `S_COLLISION` | Solutions exist, but none passed the collision check. `get_collision()` names the two parts that blocked the best one | Choose another target, orientation or approach. Do not retry unchanged |
| `S_NO_CONVERGENCE` | No accepted solution was found. This does not prove the target is unreachable | Try position only, a different seed, or a closer target |
| `S_NUMERIC_FAILURE` | The solver could not compute | Report it; do not retry in a loop |
| `S_REJECTED` | The command was invalid. `get_error()` says why | Fix the request |
| `S_BUSY` | More than 32 commands were waiting | Wait briefly and send it again |

`get_joints()` is empty for every status except `S_CONVERGED` and `S_POSE`. With
`S_CONVERGED`, `get_position_m()` and `get_quaternion_xyzw()` give the pose those
joints reach, which is within the tolerances above of the target.
`get_collision_checked()` and `get_path_checked()` say which checks actually ran.
A `KinematicsTimeout` means no result arrived; Station may be down.

### From joints to a pose: `forward`

`forward` is the opposite question: where is the tool when the joints stand at given
values? Use it to find where a robot is from its measured joints, for example to
record points while calibrating a workspace.

```python
result = await ik.forward("so101-follower", [0.1, -0.2, 0.3, 0.2, -0.1])
if result.get_status() == kinematics.Status.S_POSE:
    position = result.get_position_m()         # three metres, base frame
    orientation = result.get_quaternion_xyzw() # unit quaternion, w >= 0
```

| Argument | Meaning |
| --- | --- |
| `model_id` | An ID from the catalogue |
| `joints` | One value per joint in the model's order, radians or metres |
| `tool_offset_m` | A point in the tip link's frame to report instead of the model's point |
| `timeout` | Seconds to wait for the result (default 10) |

- The status is `S_POSE`, or `S_REJECTED` with `get_error()`.
- The position is that of the model's point (`get_tip_point_m()` in the catalogue). The
  orientation is that of the tip link; the model's `get_comment()` says how its axes lie.
- Each joint may pass its limit by 0.1 rad, because measured positions do.
- Nothing is solved and no collision is checked: both check flags are false.
- The joints are URDF values, not motor steps; see
  [From joints to the robot](#from-joints-to-the-robot).

### Collision checks

Every built-in model has collision shapes, one convex hull for each link. The
default is to return only solutions where the robot touches neither itself nor the
table, the plane z = 0 of its base frame.

- The ElRobot leader's handle and trigger have no collision meshes in its URDF and
  are not covered.
- The lamp's base and a robot's base link stand on the table and are not checked
  against it.

- **Without `start`, only the final configuration is checked.** The way there is
  not.
- **With `start`, the whole straight joint-space motion is checked**, and
  `get_path_checked()` is true. When that motion is blocked, `get_collision_at()`
  says where, from 0 at the start to 1 at the solution.
- **The checked motion is the one where all joints move in proportion**, each
  covering the same fraction of its travel at every moment. Sending every motor
  its goal at one common speed is a different motion and is not covered.
- **The check knows the arm and the table. Nothing else.** Objects on the table, a
  held load and cables are invisible to it. Plan around them yourself.
- An arm resting on the table may start in contact of up to 5 mm. It must then
  move away on the side it started.
- Motions that pass within 0.1 mm of contact may be refused.
- With the check on, three joints of each ElRobot arm use slightly narrower ranges
  than the catalogue lists, to keep neighbouring parts apart.

### From joints to the robot

The joint values are URDF angles. Motors take calibrated steps, and the mapping
between the two differs per arm. Neither this client's kinematics helpers nor
Station's solver do that conversion.

### Rules for agents

1. **Solve first, move later, and only move when the user asked for motion.**
2. **Pass `start` whenever a real arm will move**, with joints read from the arm
   just before. A solution found without `start` says nothing about the way there.
3. **Read the current joints before every move.** A stale `start` checks a motion
   the arm will not make.
4. **Treat `S_COLLISION` and `S_NO_CONVERGENCE` as answers**, not as errors to
   retry. Change the request.
5. **Do not disable the check to get a solution.** `A_NONE` is for models without
   shapes and for analysis, not for a way around `S_COLLISION`.
6. **Approach objects in two moves**: a pose a few centimetres short along the
   approach axis, then a short straight move in. The solver cannot see the object.
7. **One command at a time per arm.** Wait for the result before deciding the next
   step.

### Known limits

- A `seed`, `start`, `position_m` or `tool_offset_m` list with exactly one value
  cannot be sent: the generated encoder fails on it. No built-in model has fewer
  than five joints.
- If Station runs with `--normfs-persistence-mode memory-only`, `read_models`
  misses the first model, because the first entry of a queue cannot be read back
  in that mode.
- Collision checking in the C core is only partly proved. See the
  [kinematics README](../kinematics/README.md#verification-status).
