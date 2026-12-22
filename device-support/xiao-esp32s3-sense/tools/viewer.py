"""Copies the built station-viewer into viewer/ for the flash image: the .gz of a file when there is one, no 3D models.
Usage: viewer.py <station-viewer/dist>"""
import shutil, sys, gzip
from pathlib import Path
src, dst = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "viewer"
if dst.exists(): shutil.rmtree(dst)
total = n = 0
for f in sorted(src.rglob("*")):
    rel = f.relative_to(src)
    if not f.is_file() or f.name.removesuffix(".gz").endswith((".stl", ".glb", ".gltf", ".dae", ".obj")): continue
    if f.suffix != ".gz" and f.with_name(f.name + ".gz").exists(): continue
    out = dst / rel; out.parent.mkdir(parents=True, exist_ok=True); data = f.read_bytes()
    if f.suffix != ".gz" and len(data) > 2000:
        z = gzip.compress(data, 9, mtime=0)
        if len(z) < len(data) * 0.9: data, out = z, out.with_name(out.name + ".gz")
    out.write_bytes(data); total += len(data); n += 1
print(n, "files,", total // 1024, "kB")
