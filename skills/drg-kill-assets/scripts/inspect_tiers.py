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


def inspect_audio(data):
    with wave.open(io.BytesIO(data)) as wav:
        channels, width, rate, samples, codec, _ = wav.getparams()
        if codec != "NONE" or width != 2 or channels not in (1, 2) or not 8000 <= rate <= 48000:
            raise ValueError("需要 8～48 kHz 单／双声道 PCM16 WAV")
        pcm = wav.readframes(samples)
        if not 0 < samples <= 20 * rate or len(pcm) != samples * channels * width:
            raise ValueError("WAV 时长或采样数据不完整")
    return rate, channels, samples, pcm


def inspect(pack):
    with ZipFile(pack) as archive:
        if sum(entry.file_size for entry in archive.infolist()) > 32 * 1024**2:
            raise ValueError("档位解压后超过 32 MiB")
        durations = json.loads(archive.read("tier.json"))["frameMs"]
        if not 1 <= len(durations) <= 90:
            raise ValueError("档位需要 1～90 帧")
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
        if bounds:
            left, top, right, bottom = bounds
            ending = f"末帧可见外框 {right-left}×{bottom-top}/{frame.width}"
        else:
            ending = "末帧全透明"
        rate, channels, samples, pcm = inspect_audio(archive.read("sound.wav"))
        signature = (rate, channels, hashlib.sha256(pcm).digest())
        details = f"{len(durations)} 帧／{len(hashes)} 种画面，{sum(durations)} ms，{ending}，声音 {samples/rate:.2f} 秒"
        if not any(pcm):
            details += "（全段静音）"
        if "music.wav" in archive.namelist():
            music_rate, _, music_samples, _ = inspect_audio(archive.read("music.wav"))
            details += f"，背景音乐 {music_samples/music_rate:.2f} 秒"
        return details, signature


def inspect_style(folder):
    manifest = json.loads((folder / "style.json").read_text(encoding="utf-8"))
    print(f"{manifest['name']}  ·  连杀窗口 {manifest['windowMs']} ms")
    first_use = {}
    for tier in manifest["tiers"]:
        name = tier["file"]
        if not re.fullmatch(r"[a-zA-Z0-9_-]+\.webpack", name):
            raise ValueError(f"非法档位文件名 {name!r}")
        try:
            details, signature = inspect(folder / name)
        except (OSError, BadZipFile, wave.Error, EOFError, KeyError, ValueError, TypeError) as error:
            raise ValueError(f"{name}：{error}") from error
        previous = first_use.setdefault(signature, name)
        shared = f"，与 {previous} 共用采样" if previous != name else ""
        print(f"{tier['kills']} 杀  {name}  {details}{shared}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("style", type=Path, help="含 style.json 和 .webpack 的成品目录")
    args = parser.parse_args()
    try:
        inspect_style(args.style)
    except (OSError, KeyError, ValueError, TypeError) as error:
        parser.exit(1, f"{args.style}：{error}\n")
