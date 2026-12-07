# Custom Kill Feed

[简体中文](README.zh-CN.md)

Client-side kill icons and sounds for Deep Rock Galactic. Choose a style, show recent kills in a row or display a single icon with the live streak count, and adjust icon size, position, and volume.

## Install

1. Close the game. Enable **UE4SS** in MintCat and install [Mod Hub](https://mod.io/g/drg/m/mod-hub).
2. Add one localized MintCat ZIP from `dist/en/` or `dist/zh-CN/` and apply changes. **Base** includes five styles. The standard **Full** build adds [seven extensions](extensions/README.md). The personal Chinese 1.0.3 build also includes Azukisan (13 styles total).
3. In the Space Rig or a mission, press **H → Custom Kill Feed → Style and Audio**. Select **Simulate kill +1** to test the feedback.

Each style saves its own **Enable** checkbox, display settings and audio preferences. The short cue and optional music track can play together. Each has a volume, a 1–20 second limit and a finish-or-interrupt policy. The five base styles restart the short cue on each kill. Other styles default to finishing the current cue. Both tracks default to a 3-second limit, and music finishes its current clip. Overwatch interrupts the short cue on each trigger and lets the music play for up to 15 seconds by default. Kills still update the HUD. Music controls appear only for styles with music.

To add a standalone style, merge its `Styles/` folder into `FSD/Saved/SaveGames/Mods/Custom Kill Feed/` while the game is closed. See the [style format and packaging guide](skills/drg-kill-assets/SKILL.md).

## Build

Requires Go 1.22+, Python 3.9+, and Pillow with animated WebP support.

```sh
python -m pip install Pillow
python tools/build.py
```

The default build creates the **English Base** installer, a standalone style ZIP, and an offline preview in `dist/en/`.

| Command | Output |
| --- | --- |
| `python tools/build.py --lang zh-CN` | Simplified Chinese Base in `dist/zh-CN/` |
| `python tools/build.py --lang all --variant both` | Base and Full for both languages |
| `python tools/build.py --lang zh-CN --variant full --extra-extension path/to/style.zip` | Chinese Full with a local style. Repeat `--extra-extension` for more ZIPs. |

Open `dist/en/Kill-Feed-Preview.html` to test styles in a browser. Each click counts as one kill. A gap of 3.5 seconds resets the streak.

## mod.io

Use the **English Base** ZIP as the release candidate and list MintCat, UE4SS, and Mod Hub in the installation instructions. Confirm public redistribution rights for the [bundled assets](ASSET-CREDITS.en.md) before publishing.
