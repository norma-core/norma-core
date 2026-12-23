#!/usr/bin/env python3
"""The switches of station.yaml on a board: switches.py <ip> <norma-core folder> [<this computer's ip> <folder with cert.pem and key.pem>]
Replaces the file, restarts the board 3 times and puts the defaults back. The last two are for a firmware built with -DS3_CA=<that folder>: S3 settings from the file, port 18443."""
import os, sys; from restart import *
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)) + "/.."); from client import *
S = Proto(sys.argv[2] + "/protobufs/station/inference.proto"); bad = 0
def ok(x, w, more=""):
    global bad; bad += not x; print("ok  " if x else "FAIL", w, more, flush=True)
def index(): return {e["queue"].split("/", 2)[2] for e in S.dec("InferenceRx", Client(IP).newest("inference-states", 1)[0][1])["entries"]}
while status()["up"] < 35: time.sleep(1)
CAM = "  usb-video:\n    enabled: true\n    resize_target: 0\n    codec: jpeg\n"
s = start("drivers:\n  system-info: false\n" + CAM); i = index(); l = log(); last = lambda: [Client(IP).last(x) for x in ("system/rx", "dmesg/rx", "st3215/rx")]; a = last(); time.sleep(3)      # a new client each time: one that is silent for 10 s is closed
ok(a == last() and not i & {"system/rx", "dmesg/rx", "st3215/rx", "st3215/meta"}, "system info, log and motors are off", sorted(i))
ok("mesh: off in station.yaml" in l and "motors: off in station.yaml" in l, "mesh and motors say so"); ok(s["temp"] > 20 and s["cam"]["on"] and len(l) > 500, "the temperature, the camera and /api/log still work", s["temp"])
heap = s["heap"]
if len(sys.argv) > 4:
    from s3mock import *
    ME, TLS = sys.argv[3:5]; safe = Bucket(18443, "0.0.0.0", tls=TLS); X = f"cloud-offload:\n  bucket: {BUCKET}\n  region: eu-test-1\n  access_key_id: {KEY}\n  secret_access_key: \"{SECRET}\"\n  endpoint: https://{ME}:18443/\n  exclude:\n  - \"*/inference-states\"\n"
    s = start(DEFAULT + X); end = time.time() + 45
    while time.time() < end and len(safe.files) < 5: time.sleep(1)
    j = json.loads(req("GET", "/api/s3")[1]); names = [k for k in safe.files if k.endswith(".store")]
    ok(j["on"] and j["file"] and len(names) > 2 and not j["problem"], "S3 with the settings of the file", (len(names), j["sent"], j["problem"])); ok(names and not any("/inference-states/" in k for k in names), "but not the queue that is left out", sorted({k.split("/", 1)[1].rsplit("/", 1)[0] for k in names}))
    ok(SECRET not in json.dumps(j) and SECRET not in log(), "the secret is not told")
    r = urllib.request.Request(f"http://{IP}/api/s3", b'{"forget":true}', {"Content-Type": "application/json"})
    try: code, b = 200, urllib.request.urlopen(r, timeout=9).read()
    except urllib.error.HTTPError as e: code, b = e.code, e.read()
    ok(code == 400 and b"station.yaml" in b, "the page cannot change them", b)
s = start(DEFAULT); i = index(); ok({"system/rx", "dmesg/rx", "st3215/rx", "commands", "normfs/connections", "usbvideo/rx"} <= i and s["config"] == "" and not s["s3"]["on"], "the defaults: everything is on again, S3 is not", f"{len(i)} queues, heap {heap} -> {s['heap']}, psram {s['psram']}")
print("ALL OK" if not bad else f"{bad} WRONG"); sys.exit(bad > 0)
