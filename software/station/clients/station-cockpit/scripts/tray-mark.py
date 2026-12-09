"""
Cuts the tray's pictures from the app icon: the mark as a band 18 points high (the first
segment of the menu bar's bar, macOS) and the icon as a square (Windows and Linux), each at 1x and 2x.

    python3 scripts/tray-mark.py build/icon.png public/tray

Needs Pillow. Run it again only when the icon changes; the pictures are kept in public/tray.
"""
import os
import sys
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
icon = Image.open(src).convert('RGBA')
w, h = icon.size
px = icon.load()

def bbox(test):
    xs, ys = [], []
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            if test(px[x, y]):
                xs.append(x); ys.append(y)
    return min(xs), min(ys), max(xs), max(ys)

# The squircle: opaque pixels; the mark: light ones on it.
squircle = bbox(lambda p: p[3] > 240)
mark = bbox(lambda p: p[3] > 240 and min(p[:3]) > 150)
print('squircle', squircle, 'mark', mark)

# The band: the mark with room round it, the mark about 64% of its height, inside the squircle's straight sides.
mx0, my0, mx1, my1 = mark
mh = my1 - my0
band_h = round(mh / 0.64)
cy = (my0 + my1) / 2
pad_x = round(mh * 0.22)
band = (mx0 - pad_x, round(cy - band_h / 2), mx1 + pad_x, round(cy + band_h / 2))
band = (max(band[0], squircle[0] + 4), band[1], min(band[2], squircle[2] - 4), band[3])
print('band', band, 'aspect', round((band[2] - band[0]) / (band[3] - band[1]), 3))

cut = icon.crop(band)
square = icon.crop(squircle)
for scale in (1, 2):
    th = 18 * scale
    tw = round(cut.width * th / cut.height)
    cut.resize((tw, th), Image.LANCZOS).save(f'{out}/mark-band@{scale}x.png')
    square.resize((th, th), Image.LANCZOS).save(f'{out}/icon-square@{scale}x.png')
    print(f'@{scale}x band {tw}x{th}, square {th}x{th}')
