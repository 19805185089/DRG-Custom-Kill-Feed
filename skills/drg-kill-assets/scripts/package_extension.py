"""Wrap a prepared style directory as a standalone MintCat extension."""
import argparse
import json
import os
from pathlib import Path
import re
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED

TEMPLATE = Path(__file__).resolve().parents[1] / "assets/mintcat/js"
SAFE_TIER = re.compile(r"[A-Za-z0-9_-]+[.]webpack")


def weakpoint_files(spec):
    files = set()
    fallback = spec.get("weakpoint")
    if fallback:
        if not isinstance(fallback, str) or not SAFE_TIER.fullmatch(fallback):
            raise ValueError("Invalid weakpoint pack filename")
        files.add(fallback)
    tiers = spec.get("weakpointTiers")
    if tiers is None:
        return files
    if not isinstance(tiers, list):
        raise ValueError("weakpointTiers must be an array")
    previous = 0
    for tier in tiers:
        if not isinstance(tier, dict):
            raise ValueError("List weakpoint tiers as {kills, file}")
        kills, file = tier.get("kills"), tier.get("file")
        if (type(kills) is not int or kills <= previous
                or not isinstance(file, str) or not SAFE_TIER.fullmatch(file)):
            raise ValueError("Weakpoint tiers require increasing positive thresholds and safe .webpack filenames")
        files.add(file)
        previous = kills
    return files


def package_extension(folder, output, style_id, credits=None):
    if (not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", style_id)
            or re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", style_id)):
        raise ValueError("Use a Windows-safe lowercase style ID (letters, digits, _ and -)")
    spec = json.loads((folder / "style.json").read_bytes())
    tiers = {tier["file"] for tier in spec["tiers"]}
    if not tiers or not all(isinstance(n, str) and SAFE_TIER.fullmatch(n) for n in tiers):
        raise ValueError("Expected local .webpack filenames in style.json")
    files = ["style.json", *sorted(tiers | weakpoint_files(spec))]
    if (folder / "counter.png").is_file():
        files.append("counter.png")
    marker = (TEMPLATE / "ckf-extension.json").read_text().replace("{{style_id}}", style_id)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        staged = Path(tmp) / "extension.zip"
        with ZipFile(staged, "w", ZIP_DEFLATED) as archive:
            archive.write(TEMPLATE / "main.js", "js/main.js")
            archive.writestr("js/ckf-extension.json", marker)
            for name in files:
                archive.write(folder / name, f"js/Styles/{style_id}/{name}")
            if credits:
                archive.write(credits, "credits.txt")
        os.replace(staged, output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--id", dest="style_id")
    parser.add_argument("--credits", type=Path)
    args = parser.parse_args()
    package_extension(args.folder, args.output, args.style_id or args.folder.resolve().name, args.credits)
