"""Build the MintCat installer, optional style overlay and offline verifier from this checkout."""
from pathlib import Path
import base64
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
release = "Custom-Kill-Feed-MintCat-1.0.zip"
overlay = "Custom-Kill-Feed-Styles-1.0.zip"
page_name = "连杀验收台.html"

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
    compact_styles(tmp/"Styles",js)
    shutil.copyfile(root/"ASSET-CREDITS.md",js/"ASSET-CREDITS.md")
    with zipfile.ZipFile(tmp/release,"w",zipfile.ZIP_DEFLATED) as z:
        for path in sorted((tmp/"package").rglob("*")):
            if path.is_file():z.write(path,path.relative_to(tmp/"package"))
    with zipfile.ZipFile(tmp/overlay,"w",zipfile.ZIP_DEFLATED) as z:
        for path in sorted((tmp/"Styles").rglob("*")):
            if path.is_file():z.write(path,path.relative_to(tmp))
        z.write(js/"ASSET-CREDITS.md","ASSET-CREDITS.md")
    preview=root/"preview"
    page=(preview/"index.template.html").read_text(encoding="utf-8")
    for token, value in {
        "@LICENSE@":(preview/"vendor/LICENSE-fflate.txt").read_text(encoding="utf-8"),
        "@FFLATE@":(preview/"vendor/fflate.js").read_text(encoding="utf-8"),
        "@COUNTER@":"\n".join((js/f).read_text(encoding="utf-8").replace("export function","function") for f in ("streak.js","feedback.js")),
        "@APP@":(preview/"app.js").read_text(encoding="utf-8"),
        "@DIGITS@":base64.b64encode((js/"default-counter.png").read_bytes()).decode(),
        "@STYLES@":base64.b64encode((tmp/release).read_bytes()).decode()
    }.items():
        if page.count(token)!=1:raise ValueError("Missing or duplicate token "+token)
        page=page.replace(token,value)
    (tmp/page_name).write_text(page,encoding="utf-8")
    for name in (release,overlay,page_name):
        os.replace(tmp/name,dist/name)
        print(dist/name)
