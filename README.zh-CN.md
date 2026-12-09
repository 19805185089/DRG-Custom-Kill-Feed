# Custom Kill Feed

[English](README.md)

《深岩银河》的本地击杀提示。支持切换风格、平铺最近击杀或显示连杀计数，也能调整图标大小、位置和音量。

## 安装

1. 退出游戏，在 MintCat 启用 **UE4SS**。需要按 H 打开设置页时，安装 [Mod Hub](https://mod.io/g/drg/m/mod-hub)。
2. 从 `dist/zh-CN/` 或 `dist/en/` 选一个 MintCat ZIP，添加后应用更改。**基础版**含七套风格，包含战地和 GTA 6 犯罪特写。**完整版**还包含[仓库里的 18 套扩展](extensions/README.md)，并可通过 `--extra-extension` 加入本地风格包。
3. 在太空钻台或任务中按 **H → Custom Kill Feed → 风格与音量**。点 **模拟击杀 +1** 验证效果。

使用 [Unified UI](https://github.com/trumank/drg-unified-ui) 时，在它的菜单中打开设置页（默认 B 键）。未安装设置菜单时，击杀反馈会沿用已保存的设置或默认值。

每套风格独立保存右上角的「开启」、展示和声音设置。短提示音和可选的背景音乐可以同时播放，各自设音量、1～20 秒上限，以及打断、播完当前或排队策略。所有风格的短提示音默认在新击杀时打断，立即从头播放本次提示音。背景音乐默认播完当前。两轨默认上限均为 3 秒，守望先锋的背景音乐为 15 秒。单轨风格只显示短提示音设置。

新版 MintCat 扩展 ZIP（含 `js/ckf-extension.json`）可与 1.0.5 或更新版本的主包一起启用，应用后重启。安装旧式独立风格时，先退出游戏，再把风格包里的 `Styles/` 合并到 `FSD/Saved/SaveGames/Mods/Custom Kill Feed/`。自制风格见[素材格式和打包指南](skills/drg-kill-assets/SKILL.md)。

1.1.0 支持通用和分档弱点击杀素材，两种可同时使用。在风格设置里开启弱点击杀。共用战地短音的风格可以选择战地 1、战地 5 或关闭。

## 本地构建

需要 Go 1.22+、Python 3.9+ 和支持 WebP 动图的 Pillow。

```sh
python -m pip install Pillow
python tools/build.py --lang zh-CN
```

中文基础版、独立风格 ZIP 和离线试玩页会输出到 `dist/zh-CN/`。

| 命令 | 输出 |
| --- | --- |
| `python tools/build_release.py` | 当前版本的英文基础版和中文完整版（含仓库扩展），并打印两个 ZIP 的 SHA-256 |
| `python tools/build_release.py --extra-extension 风格.zip` | 将本地风格 ZIP 一并装入中文完整版 |
| `python tools/build.py` | 英文基础版，位于 `dist/en/` |
| `python tools/build.py --lang all --variant both` | 中英两种语言的基础版和完整版 |
| `python tools/build.py --lang zh-CN --variant full --extra-extension 风格.zip` | 中文完整版加本地风格；多个 ZIP 可重复传入 `--extra-extension` |

打开 `dist/zh-CN/连杀验收台.html` 验证风格。每次点击算一杀，间隔达到 3.5 秒后重新计数。

## mod.io

发布候选包用**英文基础版**，页面注明依赖 MintCat 和 UE4SS，Mod Hub 用于打开设置页。发布前确认[内置素材](ASSET-CREDITS.md)的公开再分发授权。
