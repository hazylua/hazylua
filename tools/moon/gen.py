"""Usage: python3 tools/moon/gen.py <color map>   (needs numpy and Pillow)

The color map is an equirectangular image centered on longitude 0, such as lroc_color_2k.jpg from https://svs.gsfc.nasa.gov/4720
"""
import base64
import sys
from pathlib import Path

import numpy as np
from PIL import Image

SIZE = 96
WIDTH, HEIGHT = 1024, 512
DARKEST = 0.2
OUT = Path(__file__).resolve().parents[1] / "cloudflare" / "src" / "moon-map.js"


def blur(image, sigma):
    reach = int(np.ceil(sigma * 2.5))
    kernel = np.exp(-(np.arange(-reach, reach + 1) ** 2) / (2 * sigma ** 2))
    kernel /= kernel.sum()
    wrapped = np.pad(image, ((0, 0), (reach, reach)), mode="wrap")
    image = np.apply_along_axis(np.convolve, 1, wrapped, kernel, mode="valid")
    capped = np.pad(image, ((reach, reach), (0, 0)), mode="edge")
    return np.apply_along_axis(np.convolve, 0, capped, kernel, mode="valid")


def near_side(image):
    axis = (np.arange(SIZE) + 0.5) / SIZE * 2 - 1
    x, y = np.meshgrid(axis, axis)
    r = np.maximum(1, np.hypot(x, y) / 0.999)
    x, y = x / r, y / r
    z = np.sqrt(1 - x ** 2 - y ** 2)
    u = (np.arctan2(x, z) / (2 * np.pi) + 0.5) * WIDTH - 0.5
    v = (np.arcsin(y) / np.pi + 0.5) * HEIGHT - 0.5
    u0, v0 = np.floor(u).astype(int), np.clip(np.floor(v).astype(int), 0, HEIGHT - 2)
    fu, fv = u - u0, np.clip(v - v0, 0, 1)
    top = image[v0, u0] * (1 - fu) + image[v0, u0 + 1] * fu
    bottom = image[v0 + 1, u0] * (1 - fu) + image[v0 + 1, u0 + 1] * fu
    return top * (1 - fv) + bottom * fv


Image.MAX_IMAGE_PIXELS = None
color = np.asarray(Image.open(sys.argv[1]).convert("L").resize((WIDTH, HEIGHT), Image.LANCZOS)) / 255
surface = near_side(blur(color, 1.3))
contrast = surface + 0.35 * (surface - near_side(blur(color, 9)))
axis = (np.arange(SIZE) + 0.5) / SIZE * 2 - 1
face = np.hypot(*np.meshgrid(axis, axis)) < 1
dark, bright = np.percentile(contrast[face], [2, 99.5])
stretched = np.clip((contrast - dark) / (bright - dark), 0, 1)
tones = np.round((DARKEST + (1 - DARKEST) * stretched) * 255).astype(np.uint8)
OUT.write_text(
    "// Lunar color map: NASA's Scientific Visualization Studio, https://svs.gsfc.nasa.gov/4720\n"
    f'export const SIZE = {SIZE};\nexport const TONES = Uint8Array.from(atob("{base64.b64encode(tones.tobytes()).decode()}"), (c) => c.charCodeAt(0));\n'
)
print(f"{OUT}: {OUT.stat().st_size} bytes, stretched {dark:.3f} to {bright:.3f}")
