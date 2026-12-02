#!/usr/bin/env python3
"""Regenerate src/assets.json from assets/sprites.png and assets/office.png.

Optional tooling: the committed src/assets.json is what scripts/build.mjs consumes,
so a normal build only needs Node.js. Run this only when the artwork changes.
Requires Pillow (pip install pillow).

    python3 scripts/build-assets.py
"""

from base64 import b64encode
from io import BytesIO
import json
from pathlib import Path

from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent
assets = root / "assets"


def image_data(image, fmt="PNG", **options):
    out = BytesIO()
    image.save(out, format=fmt, **options)
    mime = {"PNG": "png", "WEBP": "webp"}[fmt]
    return "data:image/" + mime + ";base64," + b64encode(out.getvalue()).decode()


sheet = Image.open(assets / "sprites.png").convert("RGBA")
width, height = sheet.size
sprites = {}
for i, name in enumerate(("mint", "violet", "amber", "ice")):
    x, y = i % 2, i // 2
    cell = sheet.crop((x * width // 2, y * height // 2, (x + 1) * width // 2, (y + 1) * height // 2))
    cell = cell.crop(cell.getbbox())
    cell.thumbnail((64, 96), Image.Resampling.NEAREST)
    sprites[name] = image_data(cell, optimize=True)

mark = Image.new("RGBA", (38, 25))
draw = ImageDraw.Draw(mark)
draw.line(((19, 12), (11, 4), (9, 4), (2, 11), (2, 14), (9, 21), (11, 21), (19, 13)), fill="#92dfb3", width=4)
draw.line(((19, 12), (27, 4), (29, 4), (36, 11), (36, 14), (29, 21), (27, 21), (19, 13)), fill="#f3ecdd", width=4)

office = Image.open(assets / "office.png").convert("RGB")
data = {
    "office": image_data(office, "WEBP", quality=93, method=6),
    "sprites": sprites,
    "mark": image_data(mark),
}
(root / "src" / "assets.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
