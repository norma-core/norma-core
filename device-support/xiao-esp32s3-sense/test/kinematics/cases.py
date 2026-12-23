"""Commands for the arm calculation: places the light can reach, places it cannot, and commands that are wrong."""
import math, os, random, struct, sys
LOW, HIGH = zip(*[(-1.570796, 1.570796), (0.610865, 1.832596), (-1.396263, 0.698132), (-0.523599, 1.745329), (-1.396263, 1.396263)])      # the lamp's limits
def vi(n):
    b = b""
    while n > 127: b += bytes([n & 127 | 128]); n >>= 7
    return b + bytes([n])
def dbl(f, v, packed=True): return vi(f << 3 | 2) + vi(8 * len(v)) + struct.pack(f"<{len(v)}d", *v) if packed else b"".join(vi(f << 3 | 1) + struct.pack("<d", x) for x in v)
def cmd(model="nc-lamp", avoid=0, packed=True, **k):
    m = model if isinstance(model, bytes) else model.encode(); b = vi(10) + vi(len(m)) + m if m else b""
    for f, n in ((2, "position"), (3, "quaternion"), (4, "seed"), (5, "start"), (7, "tool"), (8, "joints")):
        if n in k: b += dbl(f, k[n], packed)
    return b + (vi(6 << 3) + vi(avoid & (1 << 64) - 1) if avoid else b"")
def joints(r, more=0): return [r.uniform(a - more, b + more) for a, b in zip(LOW, HIGH)]
def wrong(r):
    g = dict(position=[0.2, 0, 0.3]); j = [0.1, 1.2, -0.5, 0.2, 0]; q = [0, 0, 0, 1]
    yield from (b"", b"\xff", b"\x0a\x01\xc3", b"\x10\x05", vi(18) + b"\x05abcde", vi(2 << 3 | 5) + b"abcd", b"\x32\x01a", cmd(model="other", **g), cmd(position=[0, 0]), cmd(position=[0.1] * 4), cmd(position=[]), cmd(**g, quaternion=[1, 0, 0]))
    yield from (cmd(**g, quaternion=[0] * 4), cmd(**g, quaternion=[0, 0, 0, 1.00001]), cmd(**g, quaternion=[math.nan] * 4), cmd(position=[math.nan, 0, 0]), cmd(position=[math.inf, 0, 0]), cmd(position=[1e9, 0, 0]), cmd(**g, avoid=4), cmd(**g, avoid=-1), cmd(**g, avoid=99))
    yield from (cmd(**g, seed=[0]), cmd(**g, seed=[0] * 17), cmd(**g, seed=[9] * 5), cmd(**g, seed=[math.nan] * 5), cmd(**g, start=[0] * 4), cmd(**g, start=[9] * 5), cmd(**g, start=j, avoid=1), cmd(**g, start=[math.nan] * 5), cmd(**g, tool=[0.1]), cmd(**g, tool=[0, 0, 1.01]), cmd(**g, tool=[math.nan, 0, 0]))
    yield from (cmd(joints=j, **g), cmd(joints=j, quaternion=q), cmd(joints=j, seed=j), cmd(joints=j, start=j), cmd(joints=j, avoid=1), cmd(joints=j[:4]), cmd(joints=j * 4), cmd(joints=[9] * 5), cmd(joints=j, tool=[0.1]), cmd(joints=j, tool=[2, 0, 0]), cmd(model="", joints=j), cmd(model=b"nc-lamp\0", joints=j), cmd(joints=[math.nan] * 5))
    good = cmd(**g, seed=j, avoid=1); yield good + vi(99 << 3) + b"\x07"; yield cmd(model="x") + good; yield good + dbl(2, [1.0])
    for _ in range(60): b = bytearray(cmd(position=[0.3, 0.1, 0.3], quaternion=q, seed=j, avoid=1)); b[r.randrange(len(b))] = r.randrange(256); yield bytes(b)
    for i in range(0, len(good), 5): yield good[:i]
def poses(r, n):
    for i in range(n): yield cmd(joints=joints(r, 0.05), packed=i % 2 == 0, **({"tool": [r.uniform(-0.3, 0.3) for _ in range(3)]} if i % 3 == 0 else {}))
def places(r, answers, n):                               # answers: (position, quaternion, joints) of poses
    for i in range(n):
        p, q, _ = answers[i % len(answers)]; k = dict(position=[x + r.gauss(0, (0, 0.002, 0.05)[i % 3]) for x in p]); low = i % 7 == 0; s = i % 10
        if s < 4: k["quaternion"] = q
        if s in (1, 5, 7, 8): k["start"] = joints(r, 0.04)
        if s in (2, 5, 6): k["seed"] = joints(r, -0.02)
        if s in (3, 6): k["tool"] = [r.uniform(-0.05, 0.05) for _ in range(3)]
        if low: k["position"][2] = r.uniform(-0.02, 0.06)                   # close to the table
        if s == 9: k["position"] = [r.uniform(-0.6, 0.6), r.uniform(-0.6, 0.6), r.uniform(-0.1, 0.8)]
        yield cmd(avoid=(0, 0, 2, 3, 0, 0, 1, 2, 0, 0)[s] if i % 4 else (0 if "start" in k else 1), **k)
