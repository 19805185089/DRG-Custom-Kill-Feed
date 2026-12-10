"""Build base and extended MintCat installers from this checkout."""
from pathlib import Path
import argparse
import base64
import html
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
from package_extension import weakpoint_files
from compact_styles import compact_styles

dist = root/"dist"
dist.mkdir(exist_ok=True)
version = "1.1.1"
release = f"Custom-Kill-Feed-MintCat-{version}.zip"
extended_release = f"Custom-Kill-Feed-MintCat-Full-{version}.zip"
overlay = f"Custom-Kill-Feed-Styles-{version}.zip"
page_names = {"en": "Kill-Feed-Preview.html", "zh-CN": "连杀验收台.html"}

def write_installer(package, target):
    js = package / "js"
    bundled = sorted(p.name for p in (js / "Styles").iterdir() if p.is_dir())
    (js / "bundled-styles.json").write_text(json.dumps(bundled), encoding="utf-8")
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for file in sorted(package.rglob("*")):
            if file.is_file():
                archive.write(file, file.relative_to(package))


def unpack_extensions(destination, extra_packages=()):
    notes = []
    destination.mkdir()
    extensions = root / "extensions"
    for package in [*sorted(extensions.glob("*.zip")), *sorted((extensions / "CF").glob("*.zip")), *extra_packages]:
        with zipfile.ZipFile(package) as archive:
            names = archive.namelist()
            base = ""
            if "js/ckf-extension.json" in names:
                marker = json.loads(archive.read("js/ckf-extension.json"))
                style_id = marker.get("styleId", "")
                if (marker.get("version") != 1 or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,79}", style_id)
                        or "js/main.js" not in names):
                    raise ValueError(f"{package.name}: invalid MintCat extension")
                base = "js/"
                manifests = [f"js/Styles/{style_id}/style.json"]
            else:
                manifests = [n for n in names if re.fullmatch(r"Styles/[^/]+/style[.]json", n)]
            if not manifests or len(names) != len(set(names)):
                raise ValueError(f"{package.name}: missing style manifest or duplicate entry")
            for manifest in manifests:
                style_id = manifest.split("/")[-2]
                if style_id in (".", "..") or any(c in style_id for c in '\\:*?"<>|'):
                    raise ValueError(f"{package.name}: invalid style ID {style_id}")
                folder = destination / style_id
                folder.mkdir()
                data = archive.read(manifest)
                (folder / "style.json").write_bytes(data)
                prefix = f"{base}Styles/{style_id}/"
                spec = json.loads(data)
                files = {tier["file"] for tier in spec["tiers"]} | weakpoint_files(spec)
                for filename in sorted(files):
                    if not re.fullmatch(r"[A-Za-z0-9_-]+[.]webpack", filename):
                        raise ValueError(f"{package.name}: invalid tier filename {filename}")
                    (folder / filename).write_bytes(archive.read(prefix + filename))
                if prefix + "counter.png" in names:
                    (folder / "counter.png").write_bytes(archive.read(prefix + "counter.png"))
            for name in names:
                if "/" not in name and name.lower().endswith((".txt", ".md")):
                    notes.append(f"\n\n## {package.stem}\n\n" + archive.read(name).decode("utf-8-sig"))
    return "".join(notes)


def localized_manifest(data, style_id, locale):
    name = locale["styleNames"].get(style_id)
    if name is None:
        return data
    manifest = json.loads(data)
    manifest["name"] = name
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def locale_script(locale):
    messages = {key: value for key, value in locale["messages"].items() if not key.startswith("preview.")}
    return "const messages = " + json.dumps(messages, ensure_ascii=False) + r""";
export function tr(key, ...values) {
    if (!Object.hasOwn(messages, key)) throw Error("Missing translation: " + key);
    return messages[key].replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]));
}
export function verticalOffsetLabel(value, defaultOffset) {
    if (value === defaultOffset) return tr("defaultOffset");
    if (value === 0) return tr("zeroOffset");
    return tr(value < 0 ? "offsetUp" : "offsetDown", Math.abs(value));
}
"""


def localize_package(js, lang, locale, extra_credits=""):
    bridge = root / "runtime"
    if lang != "zh-CN":
        bridge = bridge / "locales" / lang
    shutil.copyfile(bridge / "CustomKillFeedHub_P.pak", js.parent / "CustomKillFeedHub_P.pak")
    (js / "locale.js").write_text(locale_script(locale), encoding="utf-8")
    for manifest in (js / "Styles").glob("*/style.json"):
        manifest.write_bytes(localized_manifest(manifest.read_bytes(), manifest.parent.name, locale))
    credits_file = root / ("ASSET-CREDITS.en.md" if lang == "en" else "ASSET-CREDITS.md")
    credits = credits_file.read_text(encoding="utf-8")
    if lang == "en" and extra_credits:
        credits += (root / "locales/extensions-credits.en.md").read_text(encoding="utf-8")
    elif extra_credits:
        credits += extra_credits
    (js / "ASSET-CREDITS.md").write_text(credits, encoding="utf-8")


def write_overlay(target, styles, credits, locale):
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(styles.rglob("*")):
            if path.name == "style.json":
                z.writestr(path.relative_to(styles.parent).as_posix(),
                           localized_manifest(path.read_bytes(), path.parent.name, locale))
            elif path.is_file():
                z.write(path, path.relative_to(styles.parent))
        z.write(credits, "ASSET-CREDITS.md")


def write_preview(target, package, js, lang, locale):
    preview = root / "preview"
    page = (preview / "index.template.html").read_text(encoding="utf-8")
    labels = {**locale["messages"], "language": lang}
    page = re.sub(r"\{\{([a-zA-Z.]+)\}\}", lambda match: html.escape(labels[match[1]]), page)
    for token, value in {
        "@LICENSE@": (preview / "vendor/LICENSE-fflate.txt").read_text(encoding="utf-8"),
        "@FFLATE@": (preview / "vendor/fflate.js").read_text(encoding="utf-8"),
        "@COUNTER@": "\n".join((js / f).read_text(encoding="utf-8") for f in ("streak.js", "feedback.js")).replace("export ", ""),
        "@LOCALE@": (js / "locale.js").read_text(encoding="utf-8").replace("export ", ""),
        "@APP@": (preview / "app.js").read_text(encoding="utf-8"),
        "@DIGITS@": base64.b64encode((js / "default-counter.png").read_bytes()).decode(),
        "@STYLES@": base64.b64encode(package.read_bytes()).decode(),
    }.items():
        if page.count(token) != 1:
            raise ValueError("Missing or duplicate token " + token)
        page = page.replace(token, value)
    target.write_text(page, encoding="utf-8")


def publish(staged, lang):
    output = dist / lang / staged.name
    output.parent.mkdir(parents=True, exist_ok=True)
    os.replace(staged, output)
    print(output, flush=True)


def prepare_base(tmp):
    js = tmp / "package/js"
    shutil.copytree(root / "runtime/js", js, ignore=shutil.ignore_patterns(".*", "__pycache__"))
    shutil.copyfile(root / "runtime/main.dll", js.parent / "main.dll")
    subprocess.run(["go", "build", "-trimpath", "-ldflags", "-s -w -H=windowsgui",
                    "-o", str(js / "AssetPrep.exe"), "."], cwd=root / "packhost",
                   env={**os.environ, "GOOS": "windows", "GOARCH": "amd64", "CGO_ENABLED": "0"},
                   check=True)
    styles = tmp / "Styles"
    for source in sorted((root / "styles").iterdir()):
        if (source / "style.json").is_file():
            build(source, styles / source.name)
    encoded = {}
    compact_styles(styles, js, encoded)
    return js, styles, encoded


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--variant", choices=("base", "full", "both"), default="base", help="installer edition (default: base)")
    parser.add_argument("--lang", choices=(*page_names, "all"), default="en", help="package language (default: en)")
    parser.add_argument("--extra-extension", action="append", type=Path, default=[], metavar="ZIP",
                        help="include an additional local style ZIP in the Full installer (repeatable)")
    args = parser.parse_args()
    if args.extra_extension and args.variant == "base":
        parser.error("--extra-extension requires --variant full or both")
    languages = list(page_names) if args.lang == "all" else [args.lang]
    locales = {lang: json.loads((root / "locales" / f"{lang}.json").read_text(encoding="utf-8"))
               for lang in languages}
    with tempfile.TemporaryDirectory(dir=dist) as scratch:
        tmp = Path(scratch)
        js, styles, encoded = prepare_base(tmp)
        if args.variant in ("base", "both"):
            for lang, locale in locales.items():
                localize_package(js, lang, locale)
                write_installer(js.parent, tmp / release)
                write_overlay(tmp / overlay, styles, js / "ASSET-CREDITS.md", locale)
                write_preview(tmp / page_names[lang], tmp / release, js, lang, locale)
                for name in (release, overlay, page_names[lang]):
                    publish(tmp / name, lang)

        if args.variant in ("full", "both"):
            extension_styles = tmp / "extensions"
            extra_credits = unpack_extensions(extension_styles, args.extra_extension)
            compact_styles(extension_styles, js, encoded)
            for lang, locale in locales.items():
                localize_package(js, lang, locale, extra_credits)
                write_installer(js.parent, tmp / extended_release)
                publish(tmp / extended_release, lang)


if __name__ == "__main__":
    main()
