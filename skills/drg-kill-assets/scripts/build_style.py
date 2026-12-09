"""Build a new, installable style directory from its editable manifest and media."""
import argparse
import json
import os
from pathlib import Path
import re
import tempfile
from pack import pack
from package_extension import package_extension, weakpoint_files
from PIL import Image


def build(source, target):
    manifest = (source / "style.json").read_bytes()
    style = json.loads(manifest)
    tiers = style.get("tiers")
    if (type(style.get("version")) is not int or style["version"] != 1
        or not isinstance(style.get("name"), str) or not style["name"].strip()
        or type(style.get("windowMs")) is not int or not 100 <= style["windowMs"] <= 600000
        or not isinstance(tiers, list) or not tiers or tiers[0].get("kills") != 1):
        raise ValueError("Expected v1 style with name, windowMs 100..600000 and first tier at 1")
    if target.exists():
        raise FileExistsError(f"Choose a new output directory: {target}")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        result = Path(temp) / "style"
        result.mkdir()
        previous = 0
        seen = set()
        for tier in tiers:
            n, file = tier["kills"], tier["file"]
            if (type(n) is not int or n <= previous or not isinstance(file, str)
                or not re.fullmatch(r"[a-zA-Z0-9_-]+\.webpack", file) or file.lower() in seen):
                raise ValueError("Use increasing integer thresholds and unique safe .webpack names")
            previous = n
            seen.add(file.lower())
            stem = source / Path(file).stem
            webp = stem.with_suffix(".webp")
            icon = webp if webp.is_file() else stem.with_suffix(".png")
            music = stem.with_suffix(".music.wav")
            pack(icon, stem.with_suffix(".wav"), result / file, music if music.is_file() else None)
        for weak in sorted(weakpoint_files(style)):
            bundle = result / weak
            if bundle.exists():
                continue
            if (source / weak).is_file():
                bundle.write_bytes((source / weak).read_bytes())
                continue
            stem = source / Path(weak).stem
            icon = next((stem.with_suffix(suffix) for suffix in (".webp", ".png")
                         if stem.with_suffix(suffix).is_file()), None)
            sound, music = stem.with_suffix(".wav"), stem.with_suffix(".music.wav")
            pack(icon, sound if sound.is_file() else None, bundle,
                 music if music.is_file() else None, optional=True)
        atlas = source / "counter.png"
        if atlas.exists():
            if atlas.stat().st_size > 1024 * 1024:
                raise ValueError("counter.png exceeds 1 MiB")
            with Image.open(atlas) as im:
                if im.format != "PNG" or im.size != (352, 48) or im.n_frames != 1:
                    raise ValueError("counter.png requires a single 352 × 48 PNG")
                im.load()
            (result / "counter.png").write_bytes(atlas.read_bytes())
        (result / "style.json").write_bytes(manifest)
        os.rename(result, target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path, nargs="?", help="MintCat ZIP (default) or a new style directory")
    parser.add_argument("--id", dest="style_id", help="Stable lowercase style ID for ZIP output")
    parser.add_argument("--credits", type=Path, help="Optional source credits for the ZIP")
    args = parser.parse_args()
    style_id = args.style_id or args.source.resolve().name
    output = args.output or args.source.resolve().with_name("CKF-Style-" + style_id + ".zip")
    if output.suffix.lower() == ".zip":
        with tempfile.TemporaryDirectory() as scratch:
            folder = Path(scratch) / "style"
            build(args.source, folder)
            package_extension(folder, output, style_id, args.credits)
    else:
        if args.style_id or args.credits:
            parser.error("--id and --credits apply to ZIP output")
        build(args.source, output)
    print(output)
