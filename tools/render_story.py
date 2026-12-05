"""Render native-resolution acting keyframes from each character's original 3×2 sheet."""
from math import cos, exp, pi, radians, sin
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
LEVELS = (1, 5, 10, 15, 20, 25)
PHASES = (0, .075, .16, .25, .37, .51, .68, .84, 1)
DURATIONS = (38, 38, 42, 47, 52, 57, 68, 83, 135)
TILT = {"00-ds-girl": -2.6, "fate-gray": 2.8, "rimuru-slime": 1.2, "frieren": -.8}
SIZE = 512


def animate_character(key, output, level):
    with Image.open(ROOT / "artwork" / (key + ".png")) as sheet:
        if sheet.size != (SIZE * 3, SIZE * 2):
            raise ValueError(f"{key}: expected six 512 × 512 cells")
        left, top = level % 3 * SIZE, level // 3 * SIZE
        sprite = sheet.crop((left, top, left + SIZE, top + SIZE)).convert("RGBa")

    frames = []
    # Preserve the previous poses and breathing room (242/256). Direct inverse
    # mapping samples the source only once, even for a tilted, squashed pose.
    for phase in PHASES:
        impulse = sin(pi * phase) * exp(-2.4 * phase)
        squash = impulse * .08 if key == "rimuru-slime" else 0
        zoom = (242 / 256) * (1 + .054 * impulse)
        angle = radians(TILT[key] * impulse)
        sx, sy = zoom * (1 + squash), zoom * (1 - squash)
        a, b = cos(angle) / sx, -sin(angle) / sx
        d, e = sin(angle) / sy, cos(angle) / sy
        cx, cy = SIZE / 2, SIZE / 2 - 6 * impulse
        affine = (a, b, SIZE / 2 - a * cx - b * cy,
                  d, e, SIZE / 2 - d * cx - e * cy)
        frame = sprite.transform((SIZE, SIZE), Image.Transform.AFFINE, affine,
                                 resample=Image.Resampling.BICUBIC)
        frames.append(frame.convert("RGBA"))
    frames[0].save(output, format="WEBP", save_all=True, append_images=frames[1:],
                   duration=DURATIONS, loop=1, lossless=True, method=3)


if __name__ == "__main__":
    for style in TILT:
        for level, kills in enumerate(LEVELS):
            animate_character(style, ROOT / "styles" / style / f"{kills:02}.webp", level)
