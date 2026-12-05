"""Animate the original portraits and synthesize four short original PCM cues."""
from pathlib import Path
from array import array
from math import sin, pi, exp
from PIL import Image
import wave
import sys

def animate(source, output):
    sprite = Image.open(source).convert("RGBA")
    side = 512 if max(sprite.size) >= 512 else 256
    scales = [0.69, 0.85, 0.97, 0.92, 0.88, 0.86]
    frames = []
    for scale in scales:
        ratio = min(1.0, side * scale / max(sprite.size))
        size = tuple(max(1, round(side * ratio)) for side in sprite.size)
        face = sprite.resize(size, Image.Resampling.LANCZOS)
        frame = Image.new("RGBA", (side, side))
        frame.alpha_composite(face, ((side-face.width)//2, (side-face.height)//2))
        frames.append(frame)
    frames[0].save(output, save_all=True, append_images=frames[1:],
                   duration=[35,35,45,50,60,140], loop=1, method=6, quality=92)


def chime(output, notes):
    rate = 32000
    samples = array("h")
    length = 0.22 + 0.032*(len(notes)-1)
    for i in range(round(length*rate)):
        sample = 0.0
        for j, freq in enumerate(notes):
            t = i/rate-j*0.032
            if t >= 0:
                env = min(t/0.004, 1)*exp(-t*24)*min(1,(length-i/rate)/0.016)
                sample += env*(sin(2*pi*freq*t)+0.22*sin(2*pi*freq*2.003*t))
        samples.append(round(11000*sample/len(notes)))
    if sys.byteorder != "little":
        samples.byteswap()
    with wave.open(str(output), "wb") as f:
        f.setparams((1, 2, rate, 0, "NONE", "not compressed")); f.writeframes(samples.tobytes())


if __name__ == "__main__":
    import argparse
    cli = argparse.ArgumentParser(description="Create a transparent pulse animation or an original PCM chime")
    commands = cli.add_subparsers(dest="mode", required=True)
    a = commands.add_parser("animate")
    a.add_argument("png", type=Path)
    a.add_argument("webp", type=Path)
    c = commands.add_parser("chime")
    c.add_argument("wav", type=Path)
    c.add_argument("hz", nargs="+", type=int)
    args = cli.parse_args()
    if args.mode == "animate":
        animate(args.png, args.webp)
    else:
        if len(args.hz) > 16 or any(n < 40 or n > 10000 for n in args.hz):
            cli.error("Choose 1–16 tones between 40 and 10000 Hz")
        chime(args.wav, args.hz)
