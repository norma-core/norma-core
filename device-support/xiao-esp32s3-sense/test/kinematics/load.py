#!/usr/bin/env python3
"""What the arm calculation costs the camera: load.py <norma-core folder> <ip>. 40 s each: nothing, only the test's reading, calculations with that reading, calculations with little reading."""
import json, os, random, sys, time, urllib.request
sys.argv = [sys.argv[0], sys.argv[1], sys.argv[2], ""]; src = open(os.path.dirname(os.path.abspath(__file__)) + "/board.py", encoding="utf8").read(); exec(src[:src.index("a = status()")].replace("__file__", repr(os.path.abspath(__file__))))
j = [0.0, 1.9 - 0.2, -0.7, -0.5, 0.0]; p = cases.cmd(position=[0.29909, 0, 0.23013], start=[0.8, 1.1, 0.2, 0.9, 0.5]); body = lambda n: [P.enc("StationCommandsPack", {"pack_id": b"x", "commands": [{"command_id": os.urandom(8), "type": 9, "body": p}] * n})]
for name, calc, pause in (("nothing", 0, 0), ("reading", 0, 0.1), ("calculation + reading", 1, 0.1), ("calculation", 1, 0), ("nothing", 0, 0)):
    c = Client(); a = status(); t = time.time(); q = []; w = []; f = []; look = 0
    while time.time() - t < 40:
        s = status()
        if s["up"] and time.time() - look > 2: look = time.time(); q.append(s["cam"]["quality"]); w.append(s["cam"]["waiting"]); f.append(s["cam"]["fps"])
        if calc and s["arm"]["answers"] - a["arm"]["answers"] >= calc - 2: calc += 6; Client().write("commands", body(6))
        for _ in range(10 if pause else 1): c.read("kinematics/results", 0, 1, True) if pause else None; time.sleep(pause or 1)
    s = status(); n = s["arm"]["answers"] - a["arm"]["answers"]; m = lambda v: f"{sum(v) / len(v):.1f}"
    print(f"{name:22} fps {m(f)} quality {m(q)} (worst {max(q)}) waiting {m(w)} (worst {max(w)}) skipped {s['cam']['skipped'] - a['cam']['skipped']} answers {n} {'last %d ms' % s['arm']['lastMs'] if n else ''} psram {s['psram']} lost {s['card']['lost']}", flush=True)
    while calc and status()["arm"]["answers"] - a["arm"]["answers"] < calc - 1 - 6 * 0 and time.time() - t < 60: time.sleep(1)
