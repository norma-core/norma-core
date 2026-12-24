#!/usr/bin/env python3
"""Camera commands and events of a board: python3 test/control/camera.py <norma-core folder> <ip>. The camera goes off and on and changes its size; at the end it is as station.yaml says."""
import json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + "/.."); from client import *
P = sys.argv[1] + "/protobufs/"; IP = sys.argv[2]; bad = 0
V, C, S = Proto(P + "drivers/usbvideo/usbvideo.proto", P + "drivers/usbvideo/frame.proto"), Proto(P + "station/commands.proto"), Proto(P + "station/inference.proto")
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
c = Client(IP); http = lambda p: json.loads(urllib.request.urlopen(f"http://{IP}{p}", timeout=9).read())
rx = lambda at: [V.dec("RxEnvelope", d) for _, d in c.after("usbvideo/rx", at)]; kind = lambda e: e.get("type", "ET_FRAMES").replace("ET_", "").replace("DEVICE_", "")
def wait(at, f, sec=8):
    end = time.time() + sec
    while time.time() < end:
        r = rx(at)
        if any(f(e) for e in r): return r
        time.sleep(0.1)
    return rx(at)
n = 0
def send(target=None, mode=0, fmt=None, body=None, **k):
    """Sends a command and gives its id"""
    global n; n += 1; cid = b"test" + n.to_bytes(4, "big") + os.urandom(4)
    if body is None:
        f = {"mode": mode, **k}
        if fmt: f["format"] = fmt
        body = V.enc("Command", {"target_camera_unique_id": target, "set_format": f})
    c.write("commands", [pb.ln(10, pb.ln(1, cid) + pb.num(2, 7) + pb.ln(3, body))]); return cid
def do(want, *a, **k):
    at = c.last("usbvideo/rx"); cid = send(*a, **k); r = wait(at, lambda e: e.get("command", {}).get("command_id") == cid); e = [x for x in r if x.get("command", {}).get("command_id") == cid]
    ok(len(e) == 1 and kind(e[0]) == want, f"{k.pop('say', '')}{want}", [kind(x) for x in r]); return (e or [{}])[0], r
import hashlib
def indexed():
    s = S.dec("InferenceRx", c.newest("inference-states", 1)[0][1]); return any(e["queue"] == Q for e in s["entries"])
def size(): j = urllib.request.urlopen(f"http://{IP}/jpg", timeout=9).read(); i = j.index(b"\xff\xc0"); return int.from_bytes(j[i + 7:i + 9], "big"), int.from_bytes(j[i + 5:i + 7], "big")

http("/api/cam?on=0"); http("/api/cam?on=1"); time.sleep(1)                  # automatic, whatever it did before
e = [V.dec("RxEnvelope", d) for _, d in c.newest("usbvideo/rx", 256)]; there = [x for x in e if kind(x) == "CONNECTED"][-1]; ME = there["camera"]["unique_id"]; F = there["formats"]; Q = there["queue_id"]
ok(len(F) == 2 and [(f["width"], f.get("index", 0)) for f in F] == [(640, 0), (320, 1)] and all(f["fourcc"] == 0x4D4A5047 for f in F), "the camera and its two formats", F[0]["frames_per_second"])
ok(Q.endswith("/usbvideo/" + hashlib.md5(ME.encode()).hexdigest()), "its queue has the name that the real station gives", c.read(Q, 0, 1)[:1] and c.last(Q))
fr = lambda k=1: [V.dec("RxEnvelope", d) for _, d in c.newest(Q, k)]
f = fr()[0]; ok(kind(f) == "FRAMES" and f["formats"][0]["fourcc"] == 0x4D4A5047, "pictures name the same format"); ok(indexed(), "the camera's queue is in the index")

# ---- another size, live
at = c.last("usbvideo/tx"); t = time.time(); a, r = do("COMMAND_SUCCESS", ME, 1, F[1], frame_skip=1); t = time.time() - t
ok([kind(x) for x in r] == ["RECORDING_END", "RECORDING_START", "COMMAND_SUCCESS"] and r[0]["formats"] == [F[0]] and r[1]["formats"] == a.get("formats") == [F[1]] and all(x["queue_id"] == Q for x in r), "end, start, success, with the formats", f"{t:.1f} s")
tx = c.after("usbvideo/tx", at); x = V.dec("TxEnvelope", tx[-1][1]); ok(len(tx) == 1 and x == a["command"] and x["target_camera_unique_id"] == ME and x["command"]["set_format"]["format"] == F[1], "the command stands in usbvideo/tx and in the answer")
time.sleep(2.5); f = fr()[0]; ok((f["frames"]["format"]["width"], f["frames"]["format"]["height"]) == (320, 240) == size() and f["formats"] == [F[1]], "pictures are small now"); s = http("/api/status")["cam"]; ok(s["w"] == 320 and s["frameSkip"] == 1, "every second picture", s["fps"])
v = [kind(x) for x in fr(120)]; v = [x for x in v if x != "FRAMES"]; ok(v[-4:] == ["RECORDING_END", "DISCONNECTED", "CONNECTED", "RECORDING_START"], "the video queue says it too", v)

# ---- off and automatic
a, r = do("COMMAND_SUCCESS", ME, 2); ok([kind(x) for x in r] == ["RECORDING_END", "DISABLED", "COMMAND_SUCCESS"] and r[1]["formats"] == F, "off: with what the camera could do")
s = http("/api/status")["cam"]; last = c.last(Q); time.sleep(1.2); ok(not s["on"] and s["present"] and c.last(Q) == last, "no more pictures"); ok(not indexed(), "its queue has left the index")
a, r = do("COMMAND_SUCCESS", ME, 0); ok([kind(x) for x in r] == ["RECORDING_START", "COMMAND_SUCCESS"] and r[0]["formats"] == [F[0]], "automatic: as station.yaml says"); time.sleep(0.5); ok(size() == (640, 480) and indexed() and http("/api/status")["cam"]["frameSkip"] == 0, "large again")

# ---- what is refused
e, _ = do("COMMAND_REJECTED", "", 0); ok(e.get("error") == "empty target_camera_unique_id" and "camera" not in e, e.get("error"))
e, _ = do("COMMAND_REJECTED", "xiao-nobody", 0); ok(e.get("error") == "camera xiao-nobody is not connected", e.get("error"))
e, _ = do("COMMAND_REJECTED", body=V.enc("Command", {"target_camera_unique_id": ME})); ok(e.get("error") == "missing set_format", e.get("error"))
e, _ = do("COMMAND_REJECTED", ME, 1); ok(e.get("error") == "missing format for manual mode", e.get("error"))
e, _ = do("COMMAND_REJECTED", ME, 1, {**F[0], "fourcc": 0x41424344}); ok(e.get("error") == "unsupported fourcc 0x41424344", e.get("error"))
ok(http("/api/status")["cam"]["on"], "none of these stopped the camera")
e, r = do("COMMAND_REJECTED", ME, 1, {**F[0], "width": 1920, "height": 1080}); ok(e.get("error") == "requested format is not available for this camera" and e["formats"] == F and kind(r[0]) == "RECORDING_END", "a format it does not have: the camera waits for another one")
ok(not http("/api/status")["cam"]["on"], "it waits")
at = c.last("usbvideo/rx"); one = send(ME, 1, F[1]); two = send(ME, 0); r = wait(at, lambda e: e.get("command", {}).get("command_id") == two and kind(e) == "COMMAND_SUCCESS"); got = {x["command"]["command_id"]: kind(x) for x in r if "command" in x}
ok(got == {one: "COMMAND_FAILED", two: "COMMAND_SUCCESS"} and any(x.get("error") == "superseded by a newer command" for x in r), "two at once: the older one gives way", list(got.values()))
at = c.last("usbvideo/tx"); send(body=b"\x0a\xff"); send(body=b"\x0a\x03ab"); time.sleep(0.5); ok(c.last("usbvideo/tx") == at, "a broken command leaves no trace")

# ---- REST and commands together, and the refresh
at = c.last("usbvideo/rx"); http("/api/cam?on=0"); http("/api/cam?on=1"); r = rx(at); ok([kind(x) for x in r] == ["RECORDING_END", "DISABLED", "RECORDING_START"], "REST off and on makes the same events", [kind(x) for x in r])
at = c.last("usbvideo/rx")
for _ in range(64): send("", 0)
r = wait(at, lambda e: kind(e) == "RECORDING_START", 15); k = [kind(x) for x in r]; ok(k.count("COMMAND_REJECTED") == 64 and "CONNECTED" in k and k.index("RECORDING_START") == k.index("CONNECTED") + 1, "after 64 other events it says again what it is doing", k.index("CONNECTED") if "CONNECTED" in k else k[-3:])
t0 = c.last(Q); time.sleep(3); s = http("/api/status"); ok(s["cam"]["on"] and c.last(Q) - t0 > 40, "it records", f"{(c.last(Q) - t0) / 3:.0f} per second; heap {s['heap']}, psram {s['psram']}")
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
