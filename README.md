# Custom Kill Feed

深岩银河的本地击杀反馈 Mod。1.0 内置七套风格。大肥鱼娘、格蕾、利姆露、芙莉莲和大狗叫在 1、5、10、15、20、25 杀升级。穿越火线按 1～6 杀、瓦罗兰特外服原皮按 1～5 杀播放各档动画和音效。超过最高档复用该档反馈，实际连杀数继续累计。两击间隔达到 3.5 秒后重新计数。

![五套风格的六档动作](docs/styles.jpg)

## 项目目录

| 路径 | 用途 |
| --- | --- |
| [skills/drg-kill-assets/](skills/drg-kill-assets/README.md) | 随仓库提供的素材制作 skill，含规则、单套打包示例和脚本。 |
| [styles/](styles/) · [artwork/](artwork/) | 七套内置风格的可编辑素材，以及角色分镜和参考图。 |
| [runtime/](runtime/) · [packhost/](packhost/) | 游戏内 HUD、Mod Hub 设置页、启动器与素材加载程序。 |
| [preview/](preview/) · [tools/](tools/) | 连杀试玩页源码、构建和测试工具。 |
| `dist/` | 本机构建输出。运行下方构建命令即可生成 1.0 安装包和离线试玩页。 |

## 用 MintCat 安装

1. 退出游戏，在 MintCat 当前配置中停用先前版本的 Custom Kill Feed 或 CrystalStreak，保留 Mod Hub 并启用 UE4SS。
2. 在 MintCat 添加本地文件，选择 dist/Custom-Kill-Feed-MintCat-1.0.zip，勾选后整合到游戏。
3. 到太空钻台按 H，打开 **Custom Kill Feed → 风格与音量**。页面顶部显示当前风格的击杀预览，调整风格、布局或大小时会就地更新。
4. 点 **模拟击杀 +1** 可看动画、听音效。使用默认风格时连续点五次会升到第二档，两次点击相隔 3.5 秒会从第一档重新开始。关闭 Mod Hub，预览随页面收起。进矿洞后，真实击杀使用所选设置，也可按 H 再次打开配置页。

| Mod Hub 设置 | 游戏内效果 |
| --- | --- |
| 风格下拉框 | 列出内置及玩家导入的风格。替换当前风格的图标、数字和音效。大狗叫使用自己的语音，四套角色使用战地 5 普通击杀音；CF 与瓦罗兰特分别使用各自的击杀音。 |
| 击杀条展示 | 「平铺」按宽度保留最近 1–6 枚图标。「累加」显示一枚图标。 |
| 累加计数 | 在累加模式可选「显示」或「隐藏」图标下方的 ×N，默认显示。隐藏时连杀照常累计、升档和播放音效。 |
| 图标大小 | 两种模式使用相同尺寸。默认 150%，即 216 个界面单位，每次调 25%，可选 50%–250%。四套角色的运行帧为 512 × 512，大狗叫沿用原图。 |
| 击杀音量 | 每次调 10%，从 0% 静音到 100%。「试听」可以直接检查当前音量。 |

当前存档目录为 `FSD/Saved/SaveGames/Mods/Custom Kill Feed/`。首次升级会从旧的 CrystalStreak 目录迁移设置和自定义 Styles。selected.json 保存风格，size.json 保存图标尺寸，display.json 保存展示模式，show-count.json 保存累加计数可见性，volume.json 保存音量，Styles/ 保存玩家的覆盖素材。旧选择已经移出安装包时会选中首个可用风格。

## 换素材与验收

**安装额外风格。** 退出游戏，将风格包里的 `Styles/<风格目录>/` 合并到 `FSD/Saved/SaveGames/Mods/Custom Kill Feed/Styles/`。确认 `style.json` 直接位于该风格目录下，重启后在 H 菜单的「风格」下拉框选择。已安装的同 ID 风格仍优先使用存档中的覆盖素材。

**制作新风格。** 从仓库根目录使用 `drg-kill-assets`，例如：「用 drg-kill-assets 做一套六档风格，1～6 杀逐档升级，第七杀起沿用第六档，六档各配一段音效。」手动打包步骤见 [skill 使用说明](skills/drg-kill-assets/README.md)。

每个 styles/ 子目录含 style.json、各档同名 WebP/PNG 和 PCM16 WAV。可选的 counter.png 独立替换 HUD 数字，每套一张 352 × 48 的透明 PNG，按 0123456789× 横排。默认数字为带深色描边的暖金色。制作约定和独立打包命令见 [素材技能](skills/drg-kill-assets/SKILL.md)。

用 Chrome 或 Edge 打开 dist/连杀验收台.html。点靶场一次算一杀。连杀期间可以换风格对照同一档的画面，下一次点击会按新风格继续计数，停满 3.5 秒会重新计数。新素材可直接拖入整套目录、ZIP 或单个 .webpack。也可以运行 python tools/serve_preview.py，在浏览器打开 http://127.0.0.1:43781/play。网页的音量只作用于浏览器。游戏设置在 Mod Hub 调整。

## 本地构建

需要 Go 1.22+、Python 3.9+ 和带动画 WebP 支持的 Pillow。从项目根目录运行：

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install Pillow
python tools/build.py
```

命令从 styles/ 构建所有档位、交叉编译 Windows AssetPrep、生成完整 MintCat ZIP、独立风格 ZIP 和离线页。安装包以无损 WebP 保存运行帧，共享相同的帧和 WAV；AssetPrep 在本地准备游戏使用的 PNG 和各档音量文件。独立风格 ZIP 继续使用完整的 v1 .webpack。dist/ 已加入 Git 忽略列表。packhost/ 可运行 go test ./...。素材均随仓库提供。首次编译 AssetPrep 时 Go 会获取 WebP 解码依赖。artwork/ 保存最终分镜和原始动作参考，tools/render_story.py 可从分镜重绘四套角色动图。可选的 tools/render_audio.py 需要 numpy、soundfile 以及大狗 Tap 三个原声 WAV，四套内置角色使用工程内的 BFV 普通击杀 WAV。

runtime/ 附经过打包的 Mod Hub 蓝图、启动 DLL 及其构建源码。可用 zig cc -target x86_64-windows-gnu -O2 -s -shared runtime/prepare/start.c -o runtime/main.dll 重建启动器。重建蓝图使用 .NET 8、UAssetAPI 1.1.0，运行 dotnet run --project runtime/bridge -- SOURCE STAGE，然后执行 repak pack STAGE runtime/CustomKillFeedHub_P.pak。SOURCE 为 [Mod Hub 接口参考工程](https://github.com/muzhouyi/drg-chat-translator/tree/1dfc7c954bf1dd8fe23990b12041ecd77363ea4a/bridge/generated) 的两份 verified JSON 所在目录。

## 素材来源

[素材来源及署名](ASSET-CREDITS.md)。BFV 音效、B 站语音、表情截图和角色同人图的公开再分发授权尚未确认。
