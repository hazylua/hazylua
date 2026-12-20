"""Generate smoke.webp, the animated ground behind the page.

The page plays it with CSS only (steps() over a sprite sheet), so it also runs with JavaScript off.
One pixel is one cell of the page's 6 px dot grid; alpha is how lit that dot is.

Shape: three big smoke clouds. Each is a soft blob on a closed path, textured by noise that moves
through slow currents, and every dot rises fast and fades slowly (afterglow), so the smoke seems to
move through the grid rather than slide across it.

Looping and tiling: the noise is filtered in 3D Fourier space (t, y, x), so it is periodic on every
axis; blob paths make whole turns per loop and use torus distance; the afterglow is run to its
periodic steady state. So the last frame flows into the first and the frame tiles edge to edge.

Usage: python3 tools/smoke/gen.py [out.webp] [preview.gif]   (needs numpy and Pillow)
"""
import sys
import numpy as np
from PIL import Image

T, H, W, COLS = 144, 152, 240, 12          # frames; frame is 1440 x 912 px on the page
SEED = 11
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16
LEVELS = np.linspace(0, 0.85, 6)           # alpha steps the dots can take
COLOR = (240, 234, 227)

rng = np.random.default_rng(SEED)
kt = np.fft.fftfreq(T)[:, None, None]
ky = np.fft.fftfreq(H)[None, :, None]
kx = np.fft.fftfreq(W)[None, None, :]


def periodic_noise(power, time_scale, cut):
    """Unit-variance noise, periodic in t, y and x; `cut` removes features larger than ~1/cut cells."""
    k = np.sqrt(kx ** 2 + ky ** 2 + (kt * time_scale) ** 2)
    k[0, 0, 0] = 1
    amp = (1 / k ** power) * (1 - np.exp(-(k / cut) ** 2))
    amp[0, 0, 0] = 0
    z = rng.standard_normal((T, H, W)) + 1j * rng.standard_normal((T, H, W))
    f = np.real(np.fft.ifftn(z * amp))
    return (f - f.mean()) / f.std()


def warp(f, dx, dy):
    """Sample f at (x + dx, y + dy), bilinear, wrapping at the edges."""
    yy, xx = np.meshgrid(np.arange(H), np.arange(W), indexing="ij")
    out = np.empty_like(f)
    for t in range(T):
        x = (xx + dx[t]) % W
        y = (yy + dy[t]) % H
        x0 = np.floor(x).astype(int)
        y0 = np.floor(y).astype(int)
        fx, fy = x - x0, y - y0
        x1, y1, g = (x0 + 1) % W, (y0 + 1) % H, f[t]
        out[t] = (g[y0, x0] * (1 - fx) * (1 - fy) + g[y0, x1] * fx * (1 - fy)
                  + g[y1, x0] * (1 - fx) * fy + g[y1, x1] * fx * fy)
    return out


def currents(limit=0.45):
    """Broad, slow displacement fields, scaled so neighbouring dots never cross (crossing folds the smoke into creases)."""
    u = periodic_noise(4.0, 3.0, 0.012)
    v = periodic_noise(4.0, 3.0, 0.012)
    g = max(np.abs(np.gradient(f, axis=a)).max() for f in (u, v) for a in (1, 2))
    return u * limit / g, v * limit / g


def blobs():
    """Three soft envelopes on closed paths: whole turns per loop, torus distance, breathing radius."""
    t = np.arange(T)[:, None, None] / T * 2 * np.pi
    yy, xx = np.meshgrid(np.arange(H), np.arange(W), indexing="ij")
    env = np.zeros((T, H, W))
    #        x0    y0   wraps-x  wobble-y  radius  breathe-phase
    for cx, cy, laps, wy, r, ph in [(40, 40, 1, 14, 34, 0.0), (150, 100, 1, 18, 40, 2.1), (210, 30, 0, 10, 28, 4.2)]:
        px = cx + W * laps * t[..., 0, 0] / (2 * np.pi) + 10 * np.sin(t[..., 0, 0] + ph)
        py = cy + wy * np.sin(t[..., 0, 0] * 2 + ph)
        dx = np.abs(xx[None] - px[:, None, None]) % W
        dy = np.abs(yy[None] - py[:, None, None]) % H
        dx, dy = np.minimum(dx, W - dx), np.minimum(dy, H - dy)
        rr = r * (1 + 0.18 * np.sin(t * 3 + ph))
        env = np.maximum(env, np.exp(-((dx / (rr * 1.5)) ** 2 + (dy / rr) ** 2)))
    return env


def afterglow(light, rise=0.6, fall=0.82, floor=0.08):
    g = np.zeros((H, W))
    out = np.empty_like(light)
    for _ in range(3):                      # reach the periodic steady state; keep the last lap
        for t in range(T):
            g = np.where(light[t] > g, g + (light[t] - g) * rise, g * fall + light[t] * (1 - fall))
            out[t] = np.where(g < floor, 0, g)
    return out


def dither(light):
    th = np.tile(BAYER, (H // 4, W // 4))
    steps = len(LEVELS) - 1
    v = light * steps
    lo = np.floor(v).clip(0, steps - 1)
    return np.take(LEVELS, (lo + ((v - lo) > th)).astype(int))


def build():
    texture = periodic_noise(2.4, 1.4, 0.035)
    env = blobs()
    density = env * (0.55 + 0.45 * np.tanh(texture))           # smoke only inside the blobs, textured
    dx, dy = currents()
    density = warp(density, dx, dy)
    light = np.clip((density - 0.38) / 0.45, 0, 1) ** 1.15        # soft, wide edges
    return dither(afterglow(light))


def save_sheet(a, path):
    rows = T // COLS
    img = np.zeros((rows * H, COLS * W, 4), np.uint8)
    for t in range(T):
        r, c = divmod(t, COLS)
        tile = img[r * H:(r + 1) * H, c * W:(c + 1) * W]
        tile[..., :3] = COLOR
        tile[..., 3] = (a[t] * 255).astype(np.uint8)
        tile[a[t] == 0] = 0
    Image.fromarray(img, "RGBA").save(path, "WEBP", lossless=True, method=6)


def save_preview(a, path, px=6):
    """GIF as the page draws it: dim ground dots, lit dots where the smoke is."""
    ground, lit = np.array([52, 48, 44.0]), np.array(COLOR, float)
    mask = np.zeros((H * px, W * px), bool)
    for oy in (1, 2):
        for ox in (1, 2):
            mask[oy::px, ox::px] = True
    frames = []
    for t in range(T):
        img = np.full((H * px, W * px, 3), (22, 20, 18), np.uint8)
        col = ground + (lit - ground) * a[t][..., None]
        dots = np.repeat(np.repeat(col, px, 0), px, 1).astype(np.uint8)
        img[mask] = dots[mask]
        frames.append(Image.fromarray(img).resize((W * px // 2, H * px // 2), Image.NEAREST)
                      .convert("P", palette=Image.ADAPTIVE, colors=32))
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=150, loop=0)


if __name__ == "__main__":
    a = build()
    save_sheet(a, sys.argv[1] if len(sys.argv) > 1 else "smoke.webp")
    if len(sys.argv) > 2:
        save_preview(a, sys.argv[2])
    print("lit %.2f, loop seam %.3f vs frame step %.3f"
          % ((a > 0).mean(), np.abs(a[0] - a[-1]).mean(), np.abs(np.diff(a, axis=0)).mean()))
