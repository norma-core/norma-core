"""Simulated ST3215 motors on a pseudo terminal: registers, movement, end stops, and troubles on request."""
import multiprocessing, os, pty, threading, time, tty
def ck(b): return ~sum(b) & 255
class Motor:
    def __init__(m, id, low, high, at, volt=120):
        m.id, m.low, m.high, m.raw, m.speed, m.wait, m.bits = id, low, high, float(at), 0, None, 0; m.t = time.monotonic(); m.r = r = bytearray(0x47)
        r[0:5] = bytes((9, 3, 3, 9, 0)); r[5] = id; r[7:0x28] = bytes((0, 1, 0, 0, 255, 15, 70, 140, 40, 232, 3, 44, 47, 0, 32, 32, 0, 16, 0, 1, 1, 244, 1, 1, 0, 0, 0, 20, 200, 80, 10, 200, 200)); m.ram(); r[0x3E] = volt; r[0x3F] = 31
    def ram(m): m.r[0x28:0x38] = bytes(16); m.r[0x30:0x32] = (1000).to_bytes(2, "little"); m.r[0x37] = 1
    def off(m): return int.from_bytes(m.r[0x1F:0x21], "little", signed=True)
    def shown(m): return round(m.raw - m.off()) % 4096
    def move(m, k):                                          # raw counts on without end; the stops are at low and high
        now = time.monotonic(); dt = now - m.t; m.t = now; m.speed = 0; r = m.r
        if not r[0x28]: return
        goal = int.from_bytes(r[0x2A:0x2C], "little") & 4095; want = goal - m.shown()
        if abs(want) < 1: return
        v = (int.from_bytes(r[0x2E:0x30], "little") or 3000) * k; step = min(abs(want), v * dt); to = m.raw + (step if want > 0 else -step); to = min(max(to, m.low), m.high)
        if abs(to - m.raw) > 0.01: m.speed = min(v, 3000) | (0 if want > 0 else 0x8000)
        m.raw = to
    def look(m, k):
        m.move(k); m.r[0x38:0x3A] = m.shown().to_bytes(2, "little"); m.r[0x3A:0x3C] = int(m.speed).to_bytes(2, "little"); m.r[0x41] = m.bits; m.r[0x42] = 1 if m.speed else 0
        m.r[0x45:0x47] = (20 if m.r[0x28] else 0).to_bytes(2, "little")
    def put(m, a, d, k):
        m.look(k); on = m.r[0x28]; m.r[a:a + len(d)] = d; del m.r[0x47:]
        if a <= 0x2A < a + len(d): m.r[0x28] = 1             # a goal turns the torque on
        elif m.r[0x28] and not on: m.r[0x2A:0x2C] = m.shown().to_bytes(2, "little")      # torque on: stays where it is
        if a <= 5 < a + len(d): m.id = m.r[5]
class Arm(threading.Thread):
    """k: how many times quicker than real motors. echo: the adapter sends back what it gets"""
    def __init__(s, motors, k=1, echo=False):
        super().__init__(daemon=True); s.m, s.k, s.echo = motors, k, echo; s.gone = set(); s.noise = s.damage = 0; s.count = 0; s.log = []; s.a, s.b = pty.openpty(); tty.setraw(s.a); tty.setraw(s.b); s.path = os.ttyname(s.b); s.start()
    def run(s):
        buf = b""
        while True:
            try: buf += os.read(s.a, 4096)
            except OSError: return
            while True:
                i = buf.find(b"\xff\xff")
                if i < 0 or len(buf) < i + 4 or len(buf) < i + 4 + buf[i + 3]: break
                p, buf = buf[i:i + 4 + buf[i + 3]], buf[i + 4 + buf[i + 3]:]
                if s.echo: os.write(s.a, p)
                if ck(p[2:-1]) == p[-1]: s.do(p[2], p[4], p[5:-1])
    def do(s, id, what, d):
        s.count += 1
        if what == 0x83:
            n = d[1]; v = d[2:]
            for i in range(0, len(v), n + 1):
                for m in s.m:
                    if m.id == v[i] and v[i] not in s.gone: m.put(d[0], v[i + 1:i + 1 + n], s.k)
            return
        for m in s.m:
            if m.id != id or id in s.gone: continue
            m.look(s.k); out = b""
            if what == 2: out = bytes(m.r[d[0]:d[0] + d[1]])
            elif what == 3: m.put(d[0], d[1:], s.k)
            elif what == 4: m.wait = (d[0], d[1:])
            elif what == 5 and m.wait: m.put(*m.wait, s.k); m.wait = None
            elif what == 6: m.ram()
            r = bytes((id, len(out) + 2, m.bits)) + out; r = b"\xff\xff" + r + bytes((ck(r),))
            if s.noise and s.count % s.noise == 0: r = b"\x55\xff\x00" + r
            if s.damage and s.count % s.damage == 0: r = r[:-1] + bytes((r[-1] ^ 1,))
            os.write(s.a, r); return
def so101(k=1, **a): return Arm([Motor(1, 900, 3300, 2000), Motor(2, 800, 3200, 850), Motor(3, 1100, 3400, 3300), Motor(4, 3000, 5400, 4200), Motor(5, 100, 3900, 2222), Motor(6, 2000, 3500, 2100)], k, **a)
def elrobot(k=1, **a): return Arm([Motor(i, *x, volt=50) for i, x in enumerate(((700, 3400, 1800), (900, 3150, 1000), (1000, 3300, 1100), (500, 2700, 2500), (100, 3900, 2000), (3500, 6100, 4500), (300, 3700, 1500), (1900, 3500, 2000)), 1)], k, **a)

class Remote:
    """An arm in a process of its own: it must answer within a few ms whatever the test is doing."""
    def __init__(s, make, *a, **k):
        s.pipe, end = multiprocessing.Pipe(); multiprocessing.get_context("fork").Process(target=Remote.serve, args=(end, make, a, k), daemon=True).start(); s.path = s.pipe.recv()
    @staticmethod
    def serve(pipe, make, a, k):
        arm = make(*a, **k); pipe.send(arm.path)
        while True:
            try: q = pipe.recv()
            except EOFError: return
            if q: [m.__setattr__("bits", q["bits"][m.id]) for m in arm.m if m.id in q.get("bits", {})]; [setattr(arm, n, v) for n, v in q.items() if n != "bits"]
            pipe.send(None if q else [Copy(m) for m in arm.m])
    def set(s, **q): s.pipe.send(q); s.pipe.recv()
    @property
    def m(s): s.pipe.send(None); return s.pipe.recv()
class Copy:
    def __init__(c, m): c.id, c.low, c.high, c.raw, c.r = m.id, m.low, m.high, m.raw, bytes(m.r)
    off = Motor.off
