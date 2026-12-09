# Custom Kill Feed

[简体中文](README.zh-CN.md)

Client-side kill icons and sounds for Deep Rock Galactic. Choose a style, show recent kills in a row or display a single icon with the live streak count, and adjust icon size, position, and volume.

## Install

1. Close the game and enable **UE4SS** in MintCat. Install [Mod Hub](https://mod.io/g/drg/m/mod-hub) to open the settings page with H.
2. Add one localized MintCat ZIP from `dist/en/` or `dist/zh-CN/` and apply changes. **Base** includes seven styles, including Battlefield and GTA VI · Crime Profile. **Full** adds [18 repository extensions](extensions/README.md) and any local style ZIPs specified with `--extra-extension`.
3. In the Space Rig or a mission, press **H → Custom Kill Feed → Style and Audio**. Select **Simulate kill +1** to test the feedback.

With [Unified UI](https://github.com/trumank/drg-unified-ui), open the page from its menu (B by default). With no settings menu installed, kill feedback uses your saved settings or the defaults.

Each style saves its own **Enable** checkbox, display settings and audio preferences. The short cue and optional music track can play together. Each has a volume, a 1–20 second limit and an interrupt, finish-current, or queue policy. Every style restarts the short cue on each kill by default. Music finishes its current clip. Both tracks default to a 3-second limit, except for Overwatch music (15 seconds). Kills still update the HUD. Music controls appear only for styles with music.

Enable the extension ZIPs alongside Custom Kill Feed 1.0.5 or later in MintCat, apply, then restart. For manual installation, merge the new ZIP’s `js/Styles/` (or the legacy ZIP’s `Styles/`) into `FSD/Saved/SaveGames/Mods/Custom Kill Feed/Styles/`. See the [style format and packaging guide](skills/drg-kill-assets/SKILL.md).

In 1.1.0, styles can use a shared weakpoint effect, effects by streak tier, or both. Enable weakpoint feedback in the style’s settings. Styles using the shared Battlefield cue can select Battlefield 1, Battlefield V, or Off.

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
| `python tools/build_release.py --extra-extension path/to/style.zip` | Include a local style ZIP in Chinese Full |
| `python tools/build.py --lang zh-CN` | Simplified Chinese Base in `dist/zh-CN/` |
| `python tools/build.py --lang all --variant both` | Base and Full for both languages |
| `python tools/build.py --lang zh-CN --variant full --extra-extension path/to/style.zip` | Chinese Full with a local style. Repeat `--extra-extension` for more ZIPs. |

Open `dist/en/Kill-Feed-Preview.html` to test styles in a browser. Each click counts as one kill. A gap of 3.5 seconds resets the streak.

## mod.io

Use the **English Base** ZIP as the release candidate and list MintCat, UE4SS, and the optional Mod Hub settings menu in the installation instructions. Confirm public redistribution rights for the [bundled assets](ASSET-CREDITS.en.md) before publishing.
