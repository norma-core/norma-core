"""A small NormFS client for the board tests: write, read, follow. Needs nothing but Python."""
import glob, os, socket, struct, sys, time
H = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [H + "/motors"] + glob.glob(H + "/../../normfs-lite/test") + glob.glob(H + "/../managed_components/*normfs-lite/test")
import pb; from proto import Proto
class Client:
    def __init__(s, ip): s.n = 0; s.s = socket.create_connection((ip, 8888), 5); s.s.settimeout(15); s.b = b""; s.sent = time.time(); s.me = s.s.getsockname()
    def get(s):
        while len(s.b) < 8 or len(s.b) < 8 + struct.unpack("<Q", s.b[:8])[0]:
            if time.time() - s.sent > 3: s.ask(b"")      # NormFS closes a client that says nothing for 10 s
            d = s.s.recv(1 << 20); assert d, "closed"; s.b += d
        n = struct.unpack("<Q", s.b[:8])[0]; m, s.b = s.b[8:8 + n], s.b[8 + n:]; return m
    def ask(s, m): s.sent = time.time(); s.s.sendall(struct.pack("<Q", len(m)) + m)
    def write(s, q, recs):
        """The result: None is fine, else the error's number"""
        s.n += 1; s.ask(pb.write(s.n, q, recs)); f = dict(pb.fields(pb.fields(s.get())[0][1])); return f.get(2)
    def read(s, q, at=0, limit=100000, tail=False):
        s.n += 1; s.ask(pb.read(s.n, q, offset=at.to_bytes(8, "little"), limit=limit, tail=tail, step=1)); out = []
        while True:
            f = dict(pb.fields(pb.fields(s.get())[0][1])); r = f.get(2, 0)
            if 10 in f: out.append((int.from_bytes(dict(pb.fields(f[10]))[1], "little"), f.get(11, b"")))
            elif r >= 2: return out
    def newest(s, q, n): return s.read(q, n - 1, n, True)
    def last(s, q): r = s.newest(q, 1); return r[-1][0] if r else -1
    def after(s, q, at, limit=1000): return s.read(q, at + 1, limit) if s.last(q) > at else []
    def close(s): s.s.close()
