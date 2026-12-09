"""Inspect the rendered PNGs and PCM actually delivered in a built style."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import wave
from zipfile import BadZipFile, ZipFile

from PIL import Image

from package_extension import weakpoint_files


def inspect_audio(data):
    with wave.open(io.BytesIO(data)) as wav:
        channels, width, rate, samples, codec, _ = wav.getparams()
        if codec != "NONE" or width != 2 or channels not in (1, 2) or not 8000 <= rate <= 48000:
            raise ValueError("需要 8～48 kHz 单／双声道 PCM16 WAV")
        pcm = wav.readframes(samples)
        if not 0 < samples <= 20 * rate or len(pcm) != samples * channels * width:
            raise ValueError("WAV 时长或采样数据不完整")
    return rate, channels, samples, pcm


def inspect(pack, optional=False):
    with ZipFile(pack) as archive:
        if sum(entry.file_size for entry in archive.infolist()) > 32 * 1024**2:
            raise ValueError("档位解压后超过 32 MiB")
        manifest = json.loads(archive.read("tier.json"))
        durations = manifest.get("frameMs", [])
        if (not isinstance(durations, list) or len(durations) > 90
                or any(type(ms) is not int or not 10 <= ms <= 10000 for ms in durations)
                or bool(durations) != bool(manifest.get("icon"))):
            raise ValueError("图标需要 1～90 帧，每帧 10～10000 ms")
        details = []
        if durations:
            hashes = set()
            for index in range(len(durations)):
                data = archive.read(f"frames/{index:03}.png")
                with Image.open(io.BytesIO(data)) as image:
                    if image.format != "PNG" or image.size not in ((256, 256), (512, 512)):
                        raise ValueError(f"第 {index} 帧尺寸或格式错误")
                    frame = image.convert("RGBA")
                # Premultiplication keeps hidden RGB in transparent pixels out of the comparison.
                hashes.add(hashlib.sha256(frame.convert("RGBa").tobytes()).digest())
            bounds = frame.getchannel("A").getbbox()
            ending = "末帧全透明"
            if bounds:
                left, top, right, bottom = bounds
                ending = f"末帧可见外框 {right-left}×{bottom-top}/{frame.width}"
            details.append(f"{len(durations)} 帧／{len(hashes)} 种画面，{sum(durations)} ms，{ending}")
        elif not optional:
            raise ValueError("普通档位需要图标")
        names = set(archive.namelist())
        signature = None
        if "sound.wav" in names:
            rate, channels, samples, pcm = inspect_audio(archive.read("sound.wav"))
            signature = (rate, channels, hashlib.sha256(pcm).digest())
            silence = "" if any(pcm) else "（全段静音）"
            details.append(f"短提示音 {samples/rate:.2f} 秒{silence}")
        elif not optional:
            raise ValueError("普通档位需要短提示音")
        if "music.wav" in names:
            rate, _, samples, _ = inspect_audio(archive.read("music.wav"))
            details.append(f"背景音乐 {samples/rate:.2f} 秒")
        if not details:
            raise ValueError("弱点档位至少要提供图标、短提示音或背景音乐")
        return "，".join(details), signature


def inspect_style(folder):
    manifest = json.loads((folder / "style.json").read_text(encoding="utf-8"))
    weakpoint_files(manifest)
    print(f"{manifest['name']}  ·  连杀窗口 {manifest['windowMs']} ms")
    first_use = {}

    def show(label, name, optional=False):
        if not re.fullmatch(r"[a-zA-Z0-9_-]+\.webpack", name):
            raise ValueError(f"非法档位文件名 {name!r}")
        try:
            details, signature = inspect(folder / name, optional)
        except (OSError, BadZipFile, wave.Error, EOFError, KeyError, ValueError, TypeError) as error:
            raise ValueError(f"{name}：{error}") from error
        previous = first_use.setdefault(signature, name) if signature is not None else name
        shared = f"，与 {previous} 共用采样" if previous != name else ""
        print(f"{label}  {name}  {details}{shared}")

    for tier in manifest["tiers"]:
        show(f"{tier['kills']} 杀", tier["file"])
    if manifest.get("weakpoint"):
        show("弱点通用", manifest["weakpoint"], optional=True)
    for tier in manifest.get("weakpointTiers") or []:
        show(f"弱点 ≥{tier['kills']} 杀", tier["file"], optional=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("style", type=Path, help="含 style.json 和 .webpack 的成品目录")
    args = parser.parse_args()
    try:
        inspect_style(args.style)
    except (OSError, KeyError, ValueError, TypeError) as error:
        parser.exit(1, f"{args.style}：{error}\n")
