"""Build a CrystalStreak v1 tier. Requires Pillow with animated WebP support."""
import argparse
import io
import json
import os
from pathlib import Path
import tempfile
import wave
from zipfile import ZipFile, ZIP_STORED
from PIL import Image


def validate_audio(sound):
    with wave.open(str(sound), "rb") as wav:
        if not (wav.getcomptype() == "NONE" and wav.getsampwidth() == 2
                and wav.getnchannels() in (1, 2) and 8000 <= wav.getframerate() <= 48000
                and 0 < wav.getnframes() <= 20 * wav.getframerate()):
            raise ValueError("Use PCM16 mono/stereo WAV, 8–48 kHz, up to 20 seconds")
        expected = wav.getnframes() * wav.getnchannels() * wav.getsampwidth()
        if len(wav.readframes(wav.getnframes())) != expected:
            raise ValueError("Incomplete WAV")


def add_icon(icon, items):
    durations = []
    with Image.open(icon) as src:
        if src.format not in ("PNG", "WEBP"):
            raise ValueError("Use PNG or WebP")
        if max(src.size) > 2048 or src.n_frames > 90:
            raise ValueError("Source limit: 2048 pixels per side and 90 frames")
        fmt = src.format.lower()
        side = 512 if max(src.size) >= 512 else 256
        for i in range(src.n_frames):
            src.seek(i)
            frame = src.convert("RGBA")
            duration = int(src.info.get("duration", 100) or 100)
            if not 10 <= duration <= 10000:
                raise ValueError("Frame duration must be 10–10000 ms")
            frame.thumbnail((side, side), Image.Resampling.LANCZOS)
            box = Image.new("RGBA", (side, side))
            box.alpha_composite(frame, ((side-frame.width)//2, (side-frame.height)//2))
            stream = io.BytesIO()
            box.save(stream, "PNG")
            items[f"frames/{i:03}.png"] = stream.getvalue()
            durations.append(duration)
    items["icon." + fmt] = icon.read_bytes()
    return {"icon": "icon." + fmt, "frameMs": durations}


def pack(icon, sound, target, music=None, *, optional=False):
    if not optional and (icon is None or sound is None):
        raise ValueError("Ordinary tiers need an icon and short cue")
    if icon is None and sound is None and music is None:
        raise ValueError("A weakpoint tier needs an icon, short cue, or background music")
    items = {}
    if sound is not None:
        validate_audio(sound)
    if music is not None:
        validate_audio(music)
        items["music.wav"] = music.read_bytes()
    manifest = {"version": 1, **(add_icon(icon, items) if icon is not None else {})}
    if sound is not None:
        items["sound.wav"] = sound.read_bytes()
    items["tier.json"] = json.dumps(manifest).encode()
    if sum(map(len, items.values())) > 32 * 1024 * 1024:
        raise ValueError("Tier exceeds 32 MiB")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
        name = tmp.name
    try:
        with ZipFile(name, "w", ZIP_STORED) as archive:
            for key, value in items.items():
                archive.writestr(key, value)
        os.replace(name, target)
    finally:
        Path(name).unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("icon", "sound", "output"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--music", type=Path)
    args = parser.parse_args()
    pack(args.icon, args.sound, args.output, args.music)
