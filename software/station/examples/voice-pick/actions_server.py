"""Named robot actions for a voice agent, on top of the elrobot-ik API.

The voice agent (ElevenLabs server tools, n8n, anything that can POST JSON) only gets these
actions, never raw coordinates. Every target stays inside a workspace box that the arm can
reach with the gripper pointing down, and the API still checks reach and collisions.

    POST /actions/home                      ready pose, centre front
    POST /actions/open | /actions/close     gripper
    POST /actions/move   {"direction": "left|right|forward|back|up|down", "cm": 1-10}
    POST /actions/wave                      swing left-right twice, back to centre
    POST /actions/nod                       dip down and up twice
    POST /actions/stop                      stop any motion and hold where it is
    POST /actions/look                      say what the table camera sees
    POST /actions/pick   {"object": "red cup"}   find it with the camera, grab it, lift it
                         (a colour, a thing YOLO knows, or both; see table_vision.py)
    POST /actions/place                     put the held object down where the gripper is
    GET  /actions/status                    where the arm is, gripper opening
    GET  /actions                           this list
    POST /actions/do     {"action": ..., "direction"?: ..., "cm"?: ...}   any of the above in one call

Every reply is {"ok": bool, "say": "<short sentence the agent can speak>", ...}.
If ACTIONS_TOKEN is set, requests need "Authorization: Bearer <token>".

Run (from norma-core/software/station/examples/elrobot-ik-api, which has fastapi and uvicorn):
    uv run --with httpx --with opencv-python-headless python ../voice-pick/actions_server.py
(or simply ./run_real.sh)
Env: IK_API (default http://localhost:8020/api/v1), ACTIONS_PORT (default 8030), ACTIONS_TOKEN,
and for the camera TABLE_CAMERA / TABLE_CALIB (see table_vision.py).
"""
from __future__ import annotations

import asyncio
import os
from typing import Literal

import httpx
import table_vision
import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

IK_API = os.environ.get("IK_API", "http://localhost:8020/api/v1")
PORT = int(os.environ.get("ACTIONS_PORT", "8030"))
TOKEN = os.environ.get("ACTIONS_TOKEN", "")

# Reachable with the gripper pointing down (measured with solve-only requests), metres.
BOX = {"x": (0.12, 0.20), "y": (-0.12, 0.12), "z": (0.04, 0.09)}
HOME = (0.16, 0.0, 0.06)
DOWN = {"rpy": {"roll": -1.5708, "pitch": 0.0, "yaw": 0.0}}
# Out of the table camera's way while it looks (to the left and back; the arm at home hides the middle).
PARK = (0.06, 0.18, 0.08)
LIFT_Z = 0.09
STEP = {"left": ("y", 1), "right": ("y", -1), "forward": ("x", 1), "back": ("x", -1), "up": ("z", 1), "down": ("z", -1)}


def auth(authorization: str = Header(default="")) -> None:
    if TOKEN and authorization != f"Bearer {TOKEN}":
        raise HTTPException(401, "missing or wrong token")


app = FastAPI(title="Robot voice actions", dependencies=[Depends(auth)])
http = httpx.AsyncClient(timeout=30)
current: asyncio.Task | None = None  # the running action, so "stop" can cancel a sequence
holding: dict | None = None  # what the gripper holds after a pick: {"name", "grasp_z"}


class ActionError(Exception):
    def __init__(self, say: str):
        self.say = say


async def arm() -> dict:
    r = await http.get(f"{IK_API}/arms")
    r.raise_for_status()
    followers = [a for a in r.json() if a["role"] == "follower"]
    if not followers:
        raise ActionError("I can't find the robot arm. Is the station running?")
    return followers[0]


async def move_to(x: float, y: float, z: float, gripper: float | None = None) -> None:
    a = await arm()
    body = {"position": {"x": x, "y": y, "z": z}, "orientation": DOWN, "execute": True}
    if gripper is not None:
        body["gripper"] = gripper
    r = await http.post(f"{IK_API}/arms/{a['id']}/move-to", json=body)
    d = r.json()
    if r.status_code >= 400:
        err = d.get("error", "error")
        raise ActionError({"unreachable": "I can't reach that far.", "collision": "That move would hit something.",
                           "not_calibrated": "The arm isn't calibrated yet."}.get(err, f"The move failed: {err}."))
    if d["motion"]["status"] not in ("reached", "stalled"):
        raise ActionError(f"The move didn't finish ({d['motion']['status']}).")


async def grip(open_: float) -> bool:
    """Open/close the jaws. Returns True if closing stopped on something (= holding it)."""
    global holding
    a = await arm()
    r = await http.post(f"{IK_API}/arms/{a['id']}/gripper", json={"open": open_})
    if r.status_code >= 400:
        raise ActionError(f"The gripper failed: {r.json().get('error', 'error')}.")
    if open_ >= 0.5:
        holding = None
        return False
    if r.json()["motion"]["status"] == "stalled":
        # Holding something: back off a little so the servo doesn't strain (per the API guide).
        g = (await arm())["gripper"]
        await http.post(f"{IK_API}/arms/{a['id']}/gripper", json={"open": min(1.0, g + 0.05)})
        return True
    return False


async def set_gripper(open_: float) -> str:
    if await grip(open_):
        return "Got it, I'm holding something."
    return "Gripper closed." if open_ < 0.5 else "Gripper open."


def clamp(axis: str, v: float) -> float:
    lo, hi = BOX[axis]
    return min(hi, max(lo, v))


async def run(coro) -> dict:
    """Run one action; a new action (or stop) cancels the previous one."""
    global current
    if current and not current.done():
        current.cancel()
    current = asyncio.ensure_future(coro)
    try:
        say = await current
        return {"ok": True, "say": say}
    except asyncio.CancelledError:
        return {"ok": False, "say": "Stopped."}
    except ActionError as e:
        return {"ok": False, "say": e.say}
    except httpx.HTTPError:
        return {"ok": False, "say": "I can't reach the robot controller."}


# -- actions -----------------------------------------------------------------

async def do_home() -> str:
    await move_to(*HOME)
    return "I'm in the home position."


async def do_move(direction: str, cm: float) -> str:
    p = (await arm())["pose"]["position"]
    # Moves are small steps inside the work area; from anywhere else (e.g. the stretched-out
    # pose after power-up) a step would land somewhere unreachable, so ask for home first.
    if any(abs(p[k] - clamp(k, p[k])) > 0.01 for k in "xyz"):
        raise ActionError("I'm not in my work area yet. Say 'go home' first, then I can move.")
    pos = {k: clamp(k, p[k]) for k in "xyz"}
    axis, sign = STEP[direction]
    want = pos[axis] + sign * cm / 100
    pos[axis] = clamp(axis, want)
    moved = abs(pos[axis] - clamp(axis, p[axis])) * 100
    if moved < 0.5:
        return f"I can't go any further {direction}."
    # The reachable box narrows at its corners: if the full step is out of reach, try shorter ones.
    start, target = clamp(axis, p[axis]), pos[axis]
    for frac in (1.0, 0.5, 0.25):
        pos[axis] = start + (target - start) * frac
        try:
            await move_to(pos["x"], pos["y"], pos["z"])
            break
        except ActionError as e:
            if frac == 0.25 or "reach" not in e.say:
                raise
    done = abs(pos[axis] - start) * 100
    if abs(pos[axis] - want) > 0.001:
        return f"I moved {cms(done)} {direction}; that's as far as I can go."
    return f"Moved {cms(cm)} {direction}."


def cms(v: float) -> str:
    n = round(v)
    return f"{n} centimetre" if n == 1 else f"{n} centimetres"


async def do_wave() -> str:
    x, _, z = HOME
    for y in (0.08, -0.08, 0.08, -0.08):
        await move_to(x, y, z)
    await move_to(*HOME)
    return "Hello!"


async def do_nod() -> str:
    x, y, _ = HOME
    for z in (0.04, 0.08, 0.04, 0.06):
        await move_to(x, y, z)
    return "Yes!"


async def look(query: str | None = None) -> list[dict]:
    """Park the arm out of the camera's view, then find objects (optionally only matching ones)."""
    await move_to(*PARK)
    await asyncio.sleep(0.3)  # let the picture catch up with the arm
    try:
        return await asyncio.to_thread(table_vision.detect, query)
    except RuntimeError as e:
        raise ActionError("The camera isn't calibrated yet." if "calibrated" in str(e) else "I can't see: the camera isn't working.") from e
    except OSError as e:
        raise ActionError("I can't see: the camera isn't working.") from e


def listing(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def the(name: str) -> str:
    """'something red' -> 'the red one', 'red cup' -> 'the red cup'."""
    return f"the {name.removeprefix('something ')} one" if name.startswith("something ") else f"the {name}"


def a(name: str) -> str:
    return name if name.startswith("something ") else ("an " if name[0] in "aeiou" else "a ") + name


async def do_look() -> str:
    if holding:
        return f"I'm holding {holding['name']}."
    dets = await look()
    if not dets:
        return "I don't see anything on the table."
    names = list(dict.fromkeys(d["name"] for d in dets))
    return f"I see {listing([a(n) for n in names])}."


async def do_pick(query: str | None) -> str:
    global holding
    if not query:
        return "What should I pick up?"
    if holding:
        return f"I'm already holding {holding['name']}. Say 'put it down' first."
    dets = await look(query)
    if not dets:
        q = query.removeprefix("the ").removeprefix("a ").removeprefix("an ")
        return f"I can't see anything {q}." if q in table_vision.COLOUR_WORDS else f"I can't see {a(q)}."
    d = dets[0]
    name = the(d["name"])
    x, y, _ = d["center"]
    top = d["height"]
    if d["size"] > 0.045:
        return f"{name.capitalize()} is too wide for my gripper."
    if top > 0.08:
        return f"{name.capitalize()} is too tall for me to grab from above."
    # Tool point = tip of the jaws: grab a bit below the top, never into the table.
    hover = max(0.06, top + 0.04)
    grasp = max(0.005, top - min(0.03, 0.6 * top))
    try:
        await move_to(x, y, hover, gripper=1.0)
        await move_to(x, y, grasp)
    except ActionError as e:
        if "reach" in e.say:
            raise ActionError(f"{name.capitalize()} is too far away for me.") from e
        raise
    if not await grip(0.0):
        await grip(1.0)
        await move_to(x, y, hover)
        return f"I missed {name}."
    holding = {"name": name, "grasp_z": grasp}
    try:
        await move_to(x, y, max(LIFT_Z, hover))
    except ActionError:
        await move_to(x, y, hover)
    return f"Got {name}."


async def do_place() -> str:
    if not holding:
        return "I'm not holding anything."
    name, z = holding["name"], holding["grasp_z"]
    p = (await arm())["pose"]["position"]
    await move_to(p["x"], p["y"], z + 0.003)  # set it down: back to the height it was picked at
    await grip(1.0)
    await move_to(p["x"], p["y"], max(0.06, p["z"]))
    return f"I put {name} down."


class MoveRequest(BaseModel):
    direction: Literal["left", "right", "forward", "back", "up", "down"]
    cm: float = Field(5, ge=1, le=10, description="Distance in centimetres, 1 to 10")


@app.get("/actions")
async def list_actions() -> dict:
    return {"actions": ["home", "open", "close", "move", "wave", "nod", "stop", "status", "look", "pick", "place"]}


@app.post("/actions/home")
async def home() -> dict:
    return await run(do_home())


@app.post("/actions/open")
async def open_gripper() -> dict:
    return await run(set_gripper(1.0))


@app.post("/actions/close")
async def close_gripper() -> dict:
    return await run(set_gripper(0.0))


@app.post("/actions/move")
async def move(req: MoveRequest) -> dict:
    return await run(do_move(req.direction, req.cm))


@app.post("/actions/wave")
async def wave() -> dict:
    return await run(do_wave())


@app.post("/actions/nod")
async def nod() -> dict:
    return await run(do_nod())


@app.post("/actions/stop")
async def stop() -> dict:
    """Cancel any running sequence and hold: the API's newest command wins, so re-sending the
    current gripper opening stops the motion in flight without releasing torque."""
    global current
    if current and not current.done():
        current.cancel()
    try:
        a = await arm()
        await http.post(f"{IK_API}/arms/{a['id']}/gripper", json={"open": a["gripper"]})
    except (httpx.HTTPError, ActionError):
        return {"ok": False, "say": "I couldn't reach the robot to stop it. Use the power switch."}
    return {"ok": True, "say": "Stopped."}


@app.post("/actions/look")
async def look_action() -> dict:
    return await run(do_look())


class PickRequest(BaseModel):
    object: str = Field(description='what to pick, as said: "red", "cup", "the blue ball"')


@app.post("/actions/pick")
async def pick(req: PickRequest) -> dict:
    return await run(do_pick(req.object.strip().lower()))


@app.post("/actions/place")
async def place() -> dict:
    return await run(do_place())


class DoRequest(BaseModel):
    """One endpoint for every action, so a voice agent needs a single tool (and one URL to update)."""
    action: Literal["home", "open", "close", "move", "wave", "nod", "stop", "status", "look", "pick", "place"]
    direction: Literal["left", "right", "forward", "back", "up", "down"] | None = None
    cm: float = Field(5, ge=1, le=10)
    object: str | None = Field(None, description='for pick: what to pick, e.g. "red", "cup", "blue ball"')
    colour: str | None = Field(None, description="older name for object (a colour)")


@app.post("/actions/do")
async def do(req: DoRequest) -> dict:
    if req.action == "move":
        if req.direction is None:
            return {"ok": False, "say": "Which way should I move: left, right, forward, back, up or down?"}
        return await move(MoveRequest(direction=req.direction, cm=req.cm))
    if req.action == "pick":
        return await run(do_pick((req.object or req.colour or "").strip().lower() or None))
    handlers = {"home": home, "open": open_gripper, "close": close_gripper, "wave": wave, "nod": nod,
                "stop": stop, "status": status, "look": look_action, "place": place}
    return await handlers[req.action]()


@app.get("/actions/status")
async def status() -> dict:
    try:
        a = await arm()
    except (httpx.HTTPError, ActionError):
        return {"ok": False, "say": "I can't reach the robot controller."}
    p = a["pose"]["position"]
    g = "open" if a["gripper"] > 0.7 else "closed" if a["gripper"] < 0.1 else "partly open"
    y = round(p["y"] * 100)
    side = "centred" if y == 0 else f"{abs(y)} to the {'left' if y > 0 else 'right'}"
    if holding:
        g = f"holding {holding['name']}"
    else:
        g = f"the gripper is {g}"
    return {"ok": True, "say": f"I'm {p['x'] * 100:.0f} centimetres forward, {side}, "
                               f"{p['z'] * 100:.0f} up, and {g}.",
            "position_cm": {k: round(v * 100, 1) for k, v in p.items()}, "gripper": a["gripper"]}


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=PORT)
