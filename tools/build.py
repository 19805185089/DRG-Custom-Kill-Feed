"""Build base and extended MintCat installers from this checkout."""
from pathlib import Path
import argparse
import base64
import json
import re
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/"skills/drg-kill-assets/scripts"))
from build_style import build
from compact_styles import compact_styles

dist = root/"dist"
dist.mkdir(exist_ok=True)
release = "Custom-Kill-Feed-MintCat-1.0.1.zip"
extended_release = "Custom-Kill-Feed-MintCat-Full-1.0.1.zip"
overlay = "Custom-Kill-Feed-Styles-1.0.1.zip"
page_name = "连杀验收台.html"

def write_installer(package, target):
    js = package / "js"
    bundled = sorted(p.name for p in (js / "Styles").iterdir() if p.is_dir())
    (js / "bundled-styles.json").write_text(json.dumps(bundled), encoding="utf-8")
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in sorted(package.rglob("*")):
            if file.is_file():
                archive.write(file, file.relative_to(package))


def unpack_extensions(destination, credits):
    destination.mkdir()
    for package in sorted((root / "extensions").glob("*.zip")):
        with zipfile.ZipFile(package) as archive:
            names = archive.namelist()
            manifests = [n for n in names if re.fullmatch(r"Styles/[^/]+/style[.]json", n)]
            if not manifests or len(names) != len(set(names)):
                raise ValueError(f"{package.name}: missing style manifest or duplicate entry")
            for manifest in manifests:
                _, style_id, _ = manifest.split("/")
                if style_id in (".", "..") or any(c in style_id for c in '\\:*?"<>|'):
                    raise ValueError(f"{package.name}: invalid style ID {style_id}")
                folder = destination / style_id
                folder.mkdir()
                data = archive.read(manifest)
                (folder / "style.json").write_bytes(data)
                prefix = f"Styles/{style_id}/"
                for tier in json.loads(data)["tiers"]:
                    filename = tier["file"]
                    if not re.fullmatch(r"[A-Za-z0-9_-]+[.]webpack", filename):
                        raise ValueError(f"{package.name}: invalid tier filename {filename}")
                    (folder / filename).write_bytes(archive.read(prefix + filename))
                if prefix + "counter.png" in names:
                    (folder / "counter.png").write_bytes(archive.read(prefix + "counter.png"))
            for name in names:
                if "/" not in name and name.lower().endswith((".txt", ".md")):
                    with credits.open("a", encoding="utf-8") as out:
                        out.write(f"\n\n## {package.stem}\n\n")
                        out.write(archive.read(name).decode("utf-8-sig"))


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--variant", choices=("base", "full", "both"), default="both")
variant = parser.parse_args().variant
outputs = []
with tempfile.TemporaryDirectory(dir=dist) as scratch:
    tmp = Path(scratch)
    js = tmp/"package/js"
    shutil.copytree(root/"runtime/js",js,ignore=shutil.ignore_patterns(".*","__pycache__"))
    for name in ("main.dll","CustomKillFeedHub_P.pak"):
        shutil.copyfile(root/"runtime"/name,js.parent/name)
    subprocess.run(["go","build","-trimpath","-ldflags","-s -w -H=windowsgui","-o",str(js/"AssetPrep.exe"),"."],
                   cwd=root/"packhost",env={**os.environ,"GOOS":"windows","GOARCH":"amd64","CGO_ENABLED":"0"},check=True)
    for source in sorted((root/"styles").iterdir()):
        if (source/"style.json").is_file():
            build(source,tmp/"Styles"/source.name)
    encoded = {}
    compact_styles(tmp/"Styles", js, encoded)
    credits = js/"ASSET-CREDITS.md"
    shutil.copyfile(root/"ASSET-CREDITS.md", credits)
    if variant in ("base", "both"):
        write_installer(js.parent, tmp/release)
        with zipfile.ZipFile(tmp/overlay,"w",zipfile.ZIP_DEFLATED) as z:
            for path in sorted((tmp/"Styles").rglob("*")):
                if path.is_file():z.write(path,path.relative_to(tmp))
            z.write(js/"ASSET-CREDITS.md","ASSET-CREDITS.md")
        preview=root/"preview"
        page=(preview/"index.template.html").read_text(encoding="utf-8")
        for token, value in {
            "@LICENSE@":(preview/"vendor/LICENSE-fflate.txt").read_text(encoding="utf-8"),
            "@FFLATE@":(preview/"vendor/fflate.js").read_text(encoding="utf-8"),
            "@COUNTER@":"\n".join((js/f).read_text(encoding="utf-8").removeprefix("export ").replace("\nexport ","\n") for f in ("streak.js","feedback.js")),
            "@APP@":(preview/"app.js").read_text(encoding="utf-8"),
            "@DIGITS@":base64.b64encode((js/"default-counter.png").read_bytes()).decode(),
            "@STYLES@":base64.b64encode((tmp/release).read_bytes()).decode()
        }.items():
            if page.count(token)!=1:raise ValueError("Missing or duplicate token "+token)
            page=page.replace(token,value)
        (tmp/page_name).write_text(page,encoding="utf-8")
        outputs.extend([release, overlay, page_name])
    if variant in ("full", "both"):
        extension_styles = tmp/"extensions"
        unpack_extensions(extension_styles, credits)
        compact_styles(extension_styles, js, encoded)
        write_installer(js.parent, tmp/extended_release)
        outputs.append(extended_release)
    for name in outputs:
        os.replace(tmp/name,dist/name)
        print(dist/name)
