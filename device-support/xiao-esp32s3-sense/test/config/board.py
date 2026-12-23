#!/usr/bin/env python3
"""station.yaml on a board: board.py <ip>. Replaces the file, restarts the board 6 times and puts the defaults back. NOT for a board whose own file is still needed."""
import json, re, sys, time, urllib.error, urllib.request
IP = sys.argv[1]; bad = 0
def req(m, p, d=None):
    try: return 200, urllib.request.urlopen(urllib.request.Request(f"http://{IP}{p}", d, method=m), timeout=10).read()
    except urllib.error.HTTPError as e: return e.code, e.read()
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
status = lambda: json.loads(req("GET", "/api/status")[1])
D = "drivers:\n  system-info: true\n"; V = D + "  usb-video:\n    enabled: true\n    resize_target: 0\n    codec: jpeg\n"
def start(text=None):
    """Writes the file, restarts and gives the status some seconds after the start"""
    if text is not None: r = req("PUT", "/station.yaml", text.encode()); assert r[0] == 200, r
    r = req("POST", "/restart"); assert r[0] == 200, r
    time.sleep(6); end = time.time() + 60
    while time.time() < end:
        try:
            s = status()
            if s["up"] >= 14: return s
        except (OSError, ValueError): pass
        time.sleep(1)
    sys.exit("the board does not come back")
def size():
    code, j = req("GET", "/jpg"); i = 2
    if code != 200: return code
    while j[i + 1] not in (0xC0, 0xC1, 0xC2): i += 2 + int.from_bytes(j[i + 2:i + 4], "big")
    return int.from_bytes(j[i + 7:i + 9], "big"), int.from_bytes(j[i + 5:i + 7], "big")
log = lambda: req("GET", "/api/log")[1].decode("utf8", "replace")
while status()["up"] < 35: time.sleep(1)
for t, say in ((V + "    jpeg-quality: 99\n", "4 to 63"), ("nonsense", "name: value"), ("x" * 5000, "4096"), (V.replace("true\n    res", "maybe\n    res"), "true or false")):
    c, b = req("PUT", "/station.yaml", t.encode()); ok(c == 400 and say in b.decode(), "a wrong file is refused", b.decode()[:80])
s = start(); c = s["cam"]; rate = c["fps"]; ok(c["quality"] == 12 and c["w"] == 640 and size() == (640, 480) and s["config"] == "", "the old file is still there", c)
s = start(V + "    jpeg-quality: 25\n    frame-skip: 1\n"); c = s["cam"]; ok(c["quality"] == 25 and abs(c["fps"] * 2 - rate) < 2, "quality 25, every second picture", (c["quality"], c["fps"]))
s = start(V + "    formats:\n    - format: 1920x1080@30fps,mjpeg\n    - format: 320x240@maxfps,mjpeg\n"); c = s["cam"]; ok((c["w"], c["h"]) == (320, 240) == size() and c["fps"] > 15, "the second format of the list", (c["w"], c["fps"], size()))
s = start(V + "    formats:\n    - format: 1920x1080@30fps,mjpeg\n"); ok(not s["cam"]["present"] and "none of the formats" in log(), "no format fits: no camera, the rest runs", s["heap"])
s = start(D + "  usb-video:\n    enabled: false\n"); ok(not s["cam"]["present"] and "off in station.yaml" in log(), "switched off")
nc = sys.argv[2] if len(sys.argv) > 2 else None; text = open(nc + "/software/station/bin/station/station.yaml").read() if nc else D + "  usb-video:\n    enabled: true\n"
s = start(text); l = log(); ok(s["cam"]["quality"] == 12 and s["cam"]["w"] == 640 and "no vp8" in l and "no resizing" in l and s["config"] == "", "the real station's own file works, with two warnings")
d = re.search(r'config_default\[\] =\n(.*?);\n\n', open(__file__.replace("\\", "/").rsplit("/", 1)[0] + "/../../main/config.c", encoding="utf8").read(), re.S)[1]
req("PUT", "/station.yaml", "".join(json.loads(x) for x in re.findall(r'^\s*(".*")$', d, re.M)).encode()); s = start(); ok(s["cam"]["quality"] == 12 and s["config"] == "" and "no vp8" not in log(), "the defaults again")
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
