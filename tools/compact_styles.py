"""Build the installer's shared lossless media from the actual v1 runtime frames."""
from pathlib import Path
from zipfile import ZipFile
from PIL import Image
from package_extension import weakpoint_files
import hashlib
import io
import json
import shutil


def compact_styles(styles, js, encoded):
    library = js / "Media"
    library.mkdir(exist_ok=True)

    def store(data, suffix):
        key = hashlib.sha256(data).hexdigest()
        path = library / (key + suffix)
        if not path.exists():
            path.write_bytes(data)
        return key

    def frame_key(data):
        digest = hashlib.sha256(data).digest()
        if digest not in encoded:
            with Image.open(io.BytesIO(data)) as image:
                rgba = image.convert("RGBA")
            stream = io.BytesIO()
            rgba.save(stream, "WEBP", lossless=True, exact=True, method=5, quality=100)
            payload = stream.getvalue()
            with Image.open(io.BytesIO(payload)) as decoded:
                if decoded.convert("RGBA").tobytes() != rgba.tobytes():
                    raise ValueError("Lossless WebP round trip changed a runtime pixel")
            encoded[digest] = store(payload, ".webp")
        return encoded[digest]

    for folder in sorted(styles.iterdir()):
        dest = js / "Styles" / folder.name
        dest.mkdir(parents=True)
        for name in ("style.json", "counter.png"):
            if (folder / name).is_file():
                shutil.copyfile(folder / name, dest / name)
        manifest = json.loads((folder / "style.json").read_text())
        tier_files = {tier["file"] for tier in manifest["tiers"]}
        weak_files = weakpoint_files(manifest)
        for tier in sorted(folder.glob("*.webpack")):
            if tier.name in weak_files:
                shutil.copyfile(tier, dest / tier.name)
                if tier.name not in tier_files:
                    continue
            with ZipFile(tier) as archive:
                ms = json.loads(archive.read("tier.json"))["frameMs"]
                frames = [frame_key(archive.read(f"frames/{i:03}.png")) for i in range(len(ms))]
                sound = store(archive.read("sound.wav"), ".wav")
                extra = {"music": store(archive.read("music.wav"), ".wav")} if "music.wav" in archive.namelist() else {}
            (dest / tier.with_suffix(".ckf").name).write_text(
                json.dumps(dict(version=1, frames=frames, frameMs=ms, sound=sound, **extra)), encoding="utf-8")
