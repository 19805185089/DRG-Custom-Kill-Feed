"""Build the English Base and Simplified Chinese Full MintCat ZIPs locally."""
import argparse
import hashlib
import json
import tempfile
import zipfile
from pathlib import Path

import build


def installer(js, lang, filename, scratch, expected_styles, credits=""):
    labels = json.loads((build.root / "locales" / f"{lang}.json").read_text(encoding="utf-8"))
    build.localize_package(js, lang, labels, credits)
    target = scratch / filename
    build.write_installer(js.parent, target)
    with zipfile.ZipFile(target) as archive:
        corrupt = archive.testzip()
        if corrupt:
            raise ValueError(f"{filename}: corrupt member {corrupt}")
        roster = json.loads(archive.read("js/bundled-styles.json"))
        if roster != sorted(expected_styles):
            raise ValueError(f"{filename}: unexpected style roster")
        if archive.read("js/locale.js").decode() != build.locale_script(labels):
            raise ValueError(f"{filename}: unexpected UI language")
        for style_id in roster:
            manifest = json.loads(archive.read(f"js/Styles/{style_id}/style.json"))
            if style_id in labels["styleNames"] and manifest["name"] != labels["styleNames"][style_id]:
                raise ValueError(f"{filename}: incorrect localized name for {style_id}")
    digest = hashlib.sha256()
    with target.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    print(f"{lang}: {len(roster)} styles, SHA-256 {digest.hexdigest()}", flush=True)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--extra-extension", type=Path, action="append", default=[],
                        help="Add a local style ZIP to the Chinese Full installer. Repeat for more ZIPs.")
    args = parser.parse_args()
    for package in args.extra_extension:
        if not package.is_file():
            parser.error(f"Extension ZIP not found: {package}")

    with tempfile.TemporaryDirectory(dir=build.dist) as scratch:
        tmp = Path(scratch)
        print("Preparing runtime and built-in styles...", flush=True)
        js, styles, encoded = build.prepare_base(tmp)
        base_ids = {p.name for p in styles.iterdir()}
        english = installer(js, "en", build.release, tmp, base_ids)

        print("Preparing repository extensions...", flush=True)
        extensions = tmp / "extensions"
        credits = build.unpack_extensions(extensions, args.extra_extension)
        build.compact_styles(extensions, js, encoded)
        full_ids = base_ids.union(p.name for p in extensions.iterdir())
        chinese = installer(js, "zh-CN", build.extended_release, tmp, full_ids, credits)

        build.publish(english, "en")
        build.publish(chinese, "zh-CN")


if __name__ == "__main__":
    main()
