#!/usr/bin/env python3
"""Checks the lamp part on a board with simulated motors: python3 test/lamp/board.py <norma-core folder> <ip>.
It moves the arm, so it refuses a lamp that is not called nc-lamp-test."""
import glob, json, math, os, socket, struct, sys, threading, time, urllib.error, urllib.request
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/../motors"] + glob.glob(H + "/../../../normfs-lite/test") + glob.glob(H + "/../../managed_components/*normfs-lite/test")
import pb; from proto import Proto
P = Proto(sys.argv[1] + "/protobufs/drivers/wifi-lamp/wifi_lamp.proto", sys.argv[1] + "/protobufs/station/commands.proto"); IP = sys.argv[2]; NAME = "nc-lamp-test"; RX = f"wifi-lamp/{NAME}/rx"
fails = []; count = 0
def ok(x, w):
    global count; count += 1
    if not x: fails.append(w)
    print("ok  " if x else "FAIL", w, flush=True)
class Client:
    def __init__(s): s.n = 0; s.used = 0
    def fresh(s):                                        # the station closes a quiet connection
        if time.time() - s.used > 4: s.s = socket.create_connection((IP, 8888), 5); s.s.settimeout(10); s.b = b""
        s.used = time.time(); s.n += 1
    def send(s, m): s.s.sendall(struct.pack("<Q", len(m)) + m)
    def get(s):
        while len(s.b) < 8 or len(s.b) < 8 + struct.unpack("<Q", s.b[:8])[0]:
            d = s.s.recv(1 << 20); assert d, "closed"; s.b += d
        n = struct.unpack("<Q", s.b[:8])[0]; m, s.b = s.b[8:8 + n], s.b[8 + n:]; return m
    def write(s, q, recs): s.fresh(); s.send(pb.write(s.n, q, recs)); s.get()
    def read(s, q, at=0, limit=100000, tail=False):
        s.fresh(); s.send(pb.read(s.n, q, offset=at.to_bytes(8, "little"), limit=limit, tail=tail, step=1)); out = []
        while True:
            f = dict(pb.fields(pb.fields(s.get())[0][1])); r = f.get(2, 0)
            if 10 in f: out.append((int.from_bytes(dict(pb.fields(f[10]))[1], "little"), f.get(11, b"")))
            elif r >= 2: return out
c = Client()
def last(): return P.dec("RxEnvelope", c.read(RX, 0, 1, True)[-1][1])
def http(path, body=None, method=None):
    r = urllib.request.Request(f"http://{IP}{path}", None if body is None else json.dumps(body).encode() if not isinstance(body, bytes) else body, method=method)
    try:
        with urllib.request.urlopen(r, timeout=25) as a: d = a.read(); return a.status, json.loads(d) if "json" in (a.headers["Content-Type"] or "") else d
    except urllib.error.HTTPError as e: return e.code, e.read().decode()
lamp = lambda: http("/api/lamp")[1]
deg = lambda s: {j["name"]: j["deg"] for j in s["joints"]}
def wait(f, sec=20):
    t = time.time()
    while time.time() - t < sec:
        s = lamp()
        if f(s): return s
        time.sleep(0.2)
    return None
near = lambda s, q, tol=1.5: all(abs(deg(s)[k] - v) < tol for k, v in q.items())
assert last()["address"] == NAME, "not the test lamp"
DESK = {"yaw": 0, "shoulder": 110, "elbow": -40, "wrist": -30, "roll": 0}

def cmd(**k):                                            # what the station's viewer sends
    cid = os.urandom(8); at = c.read(RX, 0, 1, True)[-1][0]; t = time.time(); seen = []
    c.write("commands", [P.enc("StationCommandsPack", {"pack_id": cid, "commands": [{"command_id": cid, "type": 8, "body": raw if (raw := k.pop("raw", None)) is not None else P.enc("Command", k)}]})])
    while time.time() - t < 5:
        for i, d in c.read(RX, at + 1):
            at = i; e = P.dec("RxEnvelope", d)
            if e.get("command", {}).get("command_id") == cid: seen.append((e["signal_type"], e.get("error", "")))
            if len(seen) == 2: assert "COMMAND" in seen[0][0]; return seen[1][0].split("_")[-1], seen[1][1]
    return "no answer", seen

s = last()["state"]
ok([j["name"] for j in s["joints"]] == list(DESK) and all(j["ok"] for j in s["joints"]), "a state record with five joints")
ok(len(s["light"]["pixels"]) == 144 and len(s["actions"]) == 19 and len(s["safe_poses"]) == 7, "48 pixels, 19 gestures, 7 safe poses")
# ---- motors off: nothing moves
http("/api/torque", {"on": False}); time.sleep(1); wait(lambda s: not s["torque"])
a = deg(lamp()); http("/api/pose", {"yaw": 30}); time.sleep(1); ok(deg(lamp()) == a, "motors off: a pose moves nothing")
ok(cmd(torque={"on": True})[0] == "SUCCESS" and lamp()["torque"], "motors on by the station's command")
time.sleep(0.5); ok(near(lamp(), a, 1), "switching on moves nothing")
ok(cmd(pose={"joints": [{"name": k, "deg": float(v)} for k, v in DESK.items()], "speed": 1500})[0] == "SUCCESS", "pose by command"); ok(wait(lambda s: near(s, DESK)), "it goes there")
# ---- checks of the real driver
nan = struct.pack("<f", math.nan)
for want, what, k in (("REJECTED", "empty command", {}), ("REJECTED", "two things at once", {"action": {"action": 0}, "torque": {"on": True}}), ("REJECTED", "unknown joint", {"pose": {"joints": [{"name": "nose", "deg": 1.0}]}}),
                      ("REJECTED", "joint twice", {"pose": {"joints": [{"name": "yaw", "deg": 1.0}] * 2}}), ("REJECTED", "200 degrees", {"pose": {"joints": [{"name": "yaw", "deg": 200.0}]}}), ("REJECTED", "no joint", {"pose": {"speed": 100}}),
                      ("REJECTED", "speed 5000", {"pose": {"joints": [{"name": "yaw", "deg": 1.0}], "speed": 5000}}), ("REJECTED", "brightness 300", {"light": {"set_bri": True, "bri": 300}}), ("REJECTED", "colour red", {"light": {"color": "red"}}),
                      ("REJECTED", "unknown light mode", {"light": {"mode": "disco"}}), ("REJECTED", "light without anything", {"light": {}}),
                      ("REJECTED", "NaN", {"raw": pb.ln(13, pb.ln(1, pb.ln(1, b"yaw") + b"\x15" + nan))}),
                      ("FAILED", "shade into the desk", {"pose": {"joints": [{"name": "shoulder", "deg": 35.0}, {"name": "elbow", "deg": -80.0}, {"name": "wrist", "deg": 0.0}]}})):
    r = cmd(**k); ok(r[0] == want, f"{what}: {r}")
ok(near(lamp(), DESK), "none of them moved the arm")
at = c.read(RX, 0, 1, True)[-1][0]; cid = os.urandom(8); c.write("commands", [P.enc("StationCommandsPack", {"commands": [{"command_id": cid, "type": 8, "body": P.enc("Command", {"target": "other", "torque": {"on": False}})}]})]); time.sleep(0.5)
ok(lamp()["torque"] and not any(P.dec("RxEnvelope", d).get("command") for _, d in c.read(RX, at + 1)), "a command for another lamp does nothing")
# ---- light
ok(cmd(light={"mode": "solid", "color": "#ff0000", "set_bri": True, "bri": 40})[0] == "SUCCESS", "light by command"); time.sleep(0.2); s = lamp()["led"]
ok(s["mode"] == "solid" and s["color"] == "#ff0000" and s["leds"] == s["leds"][:6] * 48 and s["leds"][2:6] == "0000" and s["leds"][:2] != "00", f"48 red pixels, {s['leds'][:6]}")
s = http("/api/led", {"mode": "comet", "color": "#00ff00", "spd": 500, "w": 0, "bri": -5, "color2": 7})[1]["led"]; ok((s["mode"], s["color"], s["spd"], s["w"], s["bri"], s["color2"]) == ("comet", "#00ff00", 100, 1, 0, "#000000"), "REST light: limits, wrong types stay")
http("/api/led", {"mode": "solid", "color": "#ffb15c", "bri": 100, "spd": 40, "w": 6})
# ---- gestures
for name in ("yes", "bounce"):
    t = time.time(); s = http("/api/action", {"name": name})[1]; ok(s["action"] == name, f"gesture {name} starts"); ok(wait(lambda s: s["action"] == "") and near(lamp(), DESK, 2), f"and ends at desk after {time.time() - t:.1f} s")
ok(lamp()["led"]["mode"] == "solid", "the light from before is back")
ok(http("/api/action", {"name": "dance"}) == (404, "no such action"), "an unknown gesture is 404")
ok(cmd(action={"action": 41})[0] == "SUCCESS" and lamp()["action"] == "scan", "scan by command"); time.sleep(1); n0 = c.read(RX, 0, 1, True)[-1][0]; time.sleep(2); r = (c.read(RX, 0, 1, True)[-1][0] - n0) / 2; ok(7 < r < 12, f"{r:.0f} states a second while it moves")
ok(cmd(action={"action": 0})[0] == "SUCCESS" and lamp()["action"] == "", "stop"); ok(cmd(action={"action": 99})[0] == "REJECTED", "action 99 is refused")
# ---- torque off goes to a safe pose first; hold test
http("/api/pose", {"yaw": 30, "shoulder": 90, "elbow": 0, "wrist": 0, "roll": 0}); wait(lambda s: near(s, {"shoulder": 90, "elbow": 0}))
s = http("/api/torque", {"on": False})[1]; ok(s["torque"], "motors off in an unsafe pose: still on"); s = wait(lambda s: not s["torque"]); ok(s and near(s, DESK, 3), f"off when it is at desk {s and deg(s)}")
c2, t2 = http("/api/hold", {"s": 1}); ok(c2 == 400 and "refused" in t2, "hold test with the motors off is refused")
http("/api/torque", {"on": True}); http("/api/action", {"name": "desk"}); time.sleep(0.5); wait(lambda s: s["action"] == ""); c2, s = http("/api/hold", {"s": 1, "maxDeg": 2}); ok(c2 == 200 and s["hold"]["result"] == "held" and s["torque"], f"hold test: {s['hold'] if c2 == 200 else s}")
# ---- raw motor commands must not go round the checks
SP = Proto(sys.argv[1] + "/protobufs/drivers/st3215/st3215.proto", sys.argv[1] + "/protobufs/station/commands.proto"); at = c.read("st3215/rx", 0, 1, True)[-1][0]; cid = os.urandom(8); a = deg(lamp())
c.write("commands", [SP.enc("StationCommandsPack", {"commands": [{"command_id": cid, "body": SP.enc("Command", {"target_bus_serial": "simulated-motors", "write": {"motor_id": 1, "address": 0x2A, "value": b"\0\0"}})}]})]); time.sleep(1.5)
ok(any(SP.dec("RxEnvelope", d).get("command", {}).get("command_id") == cid and "REJECTED" in SP.dec("RxEnvelope", d)["signal_type"] for _, d in c.read("st3215/rx", at + 1)) and deg(lamp()) == a, "a raw motor command is rejected and moves nothing")
# ---- MCP
def mcp(method, params=None, id=1, **k): return http("/mcp", {"jsonrpc": "2.0", "id": id, "method": method, **({"params": params} if params is not None else {}), **k})
def tool(tool_, **a): r = mcp("tools/call", {"name": tool_, "arguments": a})[1]["result"]; return r.get("isError", False), r["content"][0]
r = mcp("initialize", {"protocolVersion": "2025-03-26"}, id="x\"1")[1]; ok(r["id"] == "x\"1" and r["result"]["protocolVersion"] == "2025-03-26" and r["result"]["serverInfo"]["name"] == "nc-lamp", "MCP initialize")
ok([t["name"] for t in mcp("tools/list")[1]["result"]["tools"]] == ["lamp_status", "lamp_pose", "lamp_action", "lamp_light", "lamp_torque", "lamp_hold_test", "lamp_camera", "lamp_photo"], "MCP tools")
ok(http("/mcp", {"jsonrpc": "2.0", "method": "notifications/initialized"})[0] == 202, "MCP notification")
ok(mcp("nothing")[1]["error"]["code"] == -32601 and http("/mcp", b"{")[0] == 400 and http("/mcp")[0] == 405, "MCP errors")
e, t = tool("lamp_pose", shoulder=35, elbow=-80, wrist=0); ok(e and "refused" in json.loads(t["text"])["note"], "MCP pose into the desk is refused")
e, t = tool("lamp_pose", yaw=20, speed=2000); ok(not e and wait(lambda s: near(s, {"yaw": 20})), "MCP pose")
ok(tool("lamp_action", name="dance")[0] and not tool("lamp_action", name="stop")[0], "MCP gestures")
e, t = tool("lamp_photo"); import base64; j = base64.b64decode(t.get("data", "")); ok(j[:2] == b"\xff\xd8" and j[-2:] == b"\xff\xd9", f"MCP photo, {len(j)} bytes"); j = http("/jpg")[1]; ok(j[:2] == b"\xff\xd8", f"/jpg, {len(j)} bytes")
# ---- camera off and on
ok(not http("/api/cam?on=0")[1]["on"] and http("/jpg")[0] == 500, "camera off: no picture"); ok(http("/api/cam?on=1")[1]["on"] and http("/jpg")[0] == 200, "camera on again")
# ---- files
for bad in ("/files/normfs/x", "/files/viewer/../x", "/files/viewer/", "/files/mesh.bin", "/files/viewer/a%2e"): ok(http(bad, b"x", "PUT")[0] in (400, 404), "refused: PUT " + bad)
d = os.urandom(300000); ok(http("/files/viewer/test/a.bin", d, "PUT")[0] == 200 and urllib.request.urlopen(f"http://{IP}:8889/test/a.bin").read() == d, "300 kB to the card and back"); http("/files/viewer/test/a.bin", b"-", "PUT")
ok(http("/update", os.urandom(300000))[0] == 400 and lamp()["led"]["mode"] == "solid", "random bytes are not taken as firmware")
# ---- many at once
def hammer(n, bad):
    for _ in range(n):
        try: bad.append(http("/api/lamp")[0] != 200)
        except OSError: bad.append(True)
bad = []; T = [threading.Thread(target=hammer, args=(25, bad)) for _ in range(4)]; t = time.time(); [x.start() for x in T]; [x.join() for x in T]; ok(len(bad) == 100 and not any(bad), f"100 requests by 4 clients in {time.time() - t:.1f} s, {sum(bad)} bad")
http("/api/action", {"name": "desk"}); print(f"{count} checks, {len(fails)} wrong", fails); print(http("/api/status")[1]); sys.exit(bool(fails))
