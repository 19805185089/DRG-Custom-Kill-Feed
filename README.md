# Custom Kill Feed

[简体中文](README.zh-CN.md)

Client-side kill icons and sounds for Deep Rock Galactic. Choose a style, show recent kills in a row or display a single icon with the live streak count, and adjust icon size, position, and volume.

## Install

1. Close the game. Enable **UE4SS** in MintCat and install [Mod Hub](https://mod.io/g/drg/m/mod-hub).
2. Add one localized MintCat ZIP from `dist/en/` or `dist/zh-CN/` and apply changes. **Base** includes five styles. The standard **Full** build adds [17 extensions](extensions/README.md), including 12 CrossFire styles. The Chinese Full build contains 22 styles in total.
3. In the Space Rig or a mission, press **H → Custom Kill Feed → Style and Audio**. Select **Simulate kill +1** to test the feedback.

Each style saves its own **Enable** checkbox, display settings and audio preferences. The short cue and optional music track can play together. Each has a volume, a 1–20 second limit and a finish-or-interrupt policy. Every style restarts the short cue on each kill by default. Music finishes its current clip. Both tracks default to a 3-second limit, except for Overwatch music (15 seconds). Kills still update the HUD. Music controls appear only for styles with music.

Enable the extension ZIPs alongside Custom Kill Feed 1.0.5 or later in MintCat, apply, then restart. For manual installation, merge the new ZIP’s `js/Styles/` (or the legacy ZIP’s `Styles/`) into `FSD/Saved/SaveGames/Mods/Custom Kill Feed/Styles/`. See the [style format and packaging guide](skills/drg-kill-assets/SKILL.md).

## Build

Requires Go 1.22+, Python 3.9+, and Pillow with animated WebP support.

```sh
python -m pip install Pillow
python tools/build.py
```

The default build creates the **English Base** installer, a standalone style ZIP, and an offline preview in `dist/en/`.

| Command | Output |
| --- | --- |
| `python tools/build_release.py` | English Base and Simplified Chinese Full installers for the current version, with SHA-256 for each ZIP |
| `python tools/build.py --lang zh-CN` | Simplified Chinese Base in `dist/zh-CN/` |
| `python tools/build.py --lang all --variant both` | Base and Full for both languages |
| `python tools/build.py --lang zh-CN --variant full --extra-extension path/to/style.zip` | Chinese Full with a local style. Repeat `--extra-extension` for more ZIPs. |

Open `dist/en/Kill-Feed-Preview.html` to test styles in a browser. Each click counts as one kill. A gap of 3.5 seconds resets the streak.

## mod.io

Use the **English Base** ZIP as the release candidate and list MintCat, UE4SS, and Mod Hub in the installation instructions. Confirm public redistribution rights for the [bundled assets](ASSET-CREDITS.en.md) before publishing.
