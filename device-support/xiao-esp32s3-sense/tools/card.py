"""Puts the station viewer onto the microSD card in the board, over Wi-Fi: PUT /files/viewer/... on port 80. Files that are there already
are skipped (the list is in viewer/files.json, written last). Usage: card.py <address> <station-viewer/dist> [--all]"""
import gzip, hashlib, http.client, json, sys, time
from pathlib import Path
host, src = sys.argv[1], Path(sys.argv[2])
files = {}
for f in sorted(src.rglob("*")):
    if not f.is_file() or (f.suffix != ".gz" and f.with_name(f.name + ".gz").exists()): continue
    name, data = f.relative_to(src).as_posix(), f.read_bytes()
    if f.suffix != ".gz" and len(data) > 2000:
        z = gzip.compress(data, 9, mtime=0)
        if len(z) < len(data) * 0.9: name, data = name + ".gz", z
    files[name] = data
if not any(n.startswith("index.html") for n in files): sys.exit("no index.html there: is it the built viewer?")
new = {n: hashlib.sha256(d).hexdigest()[:16] for n, d in files.items()}
old = {}
if "--all" not in sys.argv:
    try:
        c = http.client.HTTPConnection(host, 8889, timeout=10); c.request("GET", "/files.json"); r = c.getresponse()
        if r.status == 200: old = json.loads(r.read())
    except (OSError, ValueError): pass
todo = sorted((n for n in files if old.get(n) != new[n]), key=lambda n: n.startswith("index.html"))      # the page that uses the others comes last
if todo: files["files.json"] = json.dumps(new).encode(); todo.append("files.json")
total = sum(len(files[n]) for n in todo); start = time.time(); done = 0; c = None
for i, n in enumerate(todo):
    for attempt in range(4):
        try:
            c = c or http.client.HTTPConnection(host, 80, timeout=30)
            c.request("PUT", "/files/viewer/" + n, files[n]); r = c.getresponse(); text = r.read()
            if r.status != 200: raise OSError(f"{r.status} {text!r}")
            break
        except (OSError, http.client.HTTPException) as e:
            print("again:", n, e); c = None; time.sleep(1)
    else: sys.exit("gave up at " + n)
    done += len(files[n])
    if i % 20 == 19: print(f"{i + 1} of {len(todo)}, {done >> 10} of {total >> 10} kB, {done / 1e6 / (time.time() - start):.2f} MB/s", flush=True)
print(f"{len(todo)} files, {done >> 10} kB in {time.time() - start:.0f} s; {len(new) - max(len(todo) - 1, 0)} were there already")
