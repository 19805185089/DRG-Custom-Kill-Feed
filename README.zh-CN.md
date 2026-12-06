# Custom Kill Feed

[English](README.md)

《深岩银河》的本地击杀提示。支持切换风格、平铺最近击杀或显示连杀计数，也能调整图标大小、位置和音量。

## 安装

1. 退出游戏。在 MintCat 启用 **UE4SS** 并安装 [Mod Hub](https://mod.io/g/drg/m/mod-hub)。
2. 从 `dist/zh-CN/` 或 `dist/en/` 选一个 MintCat ZIP，添加后应用更改。**基础版**含五套风格，**完整版**额外包含[六套扩展风格](extensions/README.md)。
3. 在太空钻台或任务中按 **H → Custom Kill Feed → 风格与音量**。点 **模拟击杀 +1** 验证效果。

安装独立风格时，先退出游戏，再把风格包里的 `Styles/` 合并到 `FSD/Saved/SaveGames/Mods/Custom Kill Feed/`。自制风格见[素材格式和打包指南](skills/drg-kill-assets/SKILL.md)。

## 本地构建

需要 Go 1.22+、Python 3.9+ 和支持 WebP 动图的 Pillow。

```sh
python -m pip install Pillow
python tools/build.py --lang zh-CN
```

中文基础版、独立风格 ZIP 和离线试玩页会输出到 `dist/zh-CN/`。

| 命令 | 输出 |
| --- | --- |
| `python tools/build.py` | 英文基础版，位于 `dist/en/` |
| `python tools/build.py --lang all --variant both` | 中英两种语言的基础版和完整版 |

打开 `dist/zh-CN/连杀验收台.html` 验证风格。每次点击算一杀，间隔达到 3.5 秒后重新计数。

## mod.io

发布候选包用**英文基础版**，页面注明依赖 MintCat、UE4SS 和 Mod Hub。发布前确认[内置素材](ASSET-CREDITS.md)的公开再分发授权。
