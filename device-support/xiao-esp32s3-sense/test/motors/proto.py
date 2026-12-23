"""Reads .proto files far enough to decode and encode their messages, so that the test needs nothing but Python."""
import re, struct
import pb
class Proto:
    def __init__(s, *files):
        s.msg, s.enum = {}, {}
        for f in files:
            t = re.sub(r"//[^\n]*", "", open(f, encoding="utf8").read()); stack = []
            for tok in re.finditer(r"(message|enum)\s+(\w+)\s*\{|(\})|(repeated\s+)?([\w.]+)\s+(\w+)\s*=\s*(\d+)[^;]*;|(\w+)\s*=\s*(\d+)\s*;", t):
                k, name, close, rep, typ, field, no, ev, en = tok.groups()
                if k: stack.append((k, ".".join([x[1] for x in stack[-1:] if x[0] == "message"] + [name]))); (s.msg if k == "message" else s.enum)[stack[-1][1]] = {}
                elif close: stack and stack.pop()
                elif field and stack and stack[-1][0] == "message": s.msg[stack[-1][1]][int(no)] = (field, typ.split(".")[-1], bool(rep))
                elif ev and stack: s.enum[stack[-1][1]][int(en)] = ev
    def find(s, table, scope, typ): return next((x for x in (f"{scope}.{typ}", f"{scope.split('.')[0]}.{typ}", typ) if x in table), None)
    def dec(s, m, b):
        out = {}
        for no, v in pb.fields(b):
            name, typ, rep = s.msg[m][no]; sub, en = s.find(s.msg, m, typ), s.find(s.enum, m, typ)
            if sub: v = s.dec(sub, v)
            elif en: v = [s.enum[en].get(x, x) for x in v] if isinstance(v, bytes) else s.enum[en].get(v, v)
            elif typ == "string": v = v.decode()
            elif typ == "double": v = [x[0] for x in struct.iter_unpack("<d", v)] if rep else struct.unpack("<d", v)[0]
            elif typ == "float": v = [x[0] for x in struct.iter_unpack("<f", v)] if rep else struct.unpack("<f", v)[0]
            elif typ == "sint32": v = v >> 1 ^ -(v & 1)
            if rep and not isinstance(v, list): out.setdefault(name, []).append(v)
            else: out[name] = v
        return out
    def enc(s, m, d):
        b = b""
        for no, (name, typ, rep) in s.msg[m].items():
            if name not in d: continue
            sub = s.find(s.msg, m, typ)
            if typ == "float": b += pb.vi(no << 3 | 5) + struct.pack("<f", d[name]); continue
            for v in d[name] if rep else [d[name]]: b += pb.ln(no, s.enc(sub, v)) if sub else pb.ln(no, v.encode() if isinstance(v, str) else v) if isinstance(v, (str, bytes)) else pb.num(no, int(v))
        return b
