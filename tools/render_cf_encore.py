"""Render the two high streaks from the settled frame of the six-kill badge."""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

style = Path(__file__).resolve().parents[1] / "extensions/sources/crossfire-classic"


def metal(badge, mask, shadows, middle, highlights):
    ramp = ImageOps.colorize(ImageOps.grayscale(badge), shadows, highlights, mid=middle)
    tinted = Image.composite(ramp, badge.convert("RGB"), mask).convert("RGBA")
    tinted.putalpha(badge.getchannel("A"))
    return tinted


def render():
    with Image.open(style / "06.webp") as source:
        source.seek(source.n_frames - 1)
        full_star = source.convert("RGBA")
    r, _, b, _ = full_star.split()
    # The silver rim is cool grey. The lit facets have much more red than blue.
    rim = ImageChops.subtract(b, r).point(lambda x: min(255, x * 18))
    facets = ImageChops.subtract(r, b).point(lambda x: min(255, x * 5))
    gold_rim = metal(full_star, rim, "#311b0e", "#d99333", "#fff1a6")
    amber = metal(gold_rim, facets, "#4a1e06", "#c65f10", "#ffc84a")
    size = full_star.width
    for rank, start, end in [(7, full_star, gold_rim), (8, gold_rim, amber)]:
        frames = []
        for step in range(13):
            progress = step / 12
            mask = Image.new("L", start.size)
            draw = ImageDraw.Draw(mask)
            if rank == 7:
                draw.pieslice((-size, -size, 2*size, 2*size), -90, -90 + 360*progress, fill=255)
            else:
                edge = int(2*size*progress)
                draw.polygon([(0, 0), (edge, 0), (0, edge)], fill=255)
            frame = Image.composite(end, start, mask.filter(ImageFilter.GaussianBlur(6)))
            frames.append(frame if 0 < step < 12 else (start if step == 0 else end))
        frames[0].save(style / f"{rank:02}.webp", save_all=True, append_images=frames[1:],
                       duration=[40]*12 + [480], loop=0, lossless=True, method=4)


if __name__ == "__main__":
    render()
