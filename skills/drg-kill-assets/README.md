# drg-kill-assets

为深岩银河 Custom Kill Feed 制作一套可以单独安装的击杀反馈。一个风格目录保存一份档位清单，每档的透明图标、动画帧和 WAV 音效打进同一个 `.webpack`。完整规格见 [SKILL.md](SKILL.md)。

## 在 Codex 中使用

打开项目根目录后输入：

> 用 drg-kill-assets 做一套六档风格，每次击杀点亮一个星角，每档使用对应 WAV。连杀窗口 3.5 秒，第七杀开始复用六杀动效和音效，累加模式显示真实连杀数。

项目的 `.agents/skills/drg-kill-assets` 入口指向本目录。也可以在请求中直接引用 `skills/drg-kill-assets/SKILL.md`。

## 从仓库根目录打包

1. 准备 `style.json`，每档提供同名透明 PNG 或动画 WebP 与 PCM16 WAV。自定义数字时再加 `counter.png`。可直接参考 [大狗叫源目录](../../styles/big-dog/)。
2. 安装带动画 WebP 支持的 Pillow，在仓库根目录运行以下示例。打包脚本要求输出目录尚未存在。

   ```sh
   python3 skills/drg-kill-assets/scripts/build_style.py styles/big-dog dist/Styles/big-dog
   ```

3. 将生成的 `dist/Styles/big-dog` 目录拖入离线连杀验收台。每点一次算一次击杀，测试相邻档位的动画和音效，停满窗口后再点一次应回到一杀。
4. 关闭游戏，将成品风格目录放进 `FSD/Saved/SaveGames/Mods/Custom Kill Feed/Styles/`，重启后按 **H → Custom Kill Feed → 风格与音量** 选择它。

打包后可运行 `python3 skills/drg-kill-assets/scripts/inspect_tiers.py dist/Styles/big-dog`，检查每档运行帧、末帧可见范围和音效。试听按[成品验收步骤](references/acceptance.md)操作；如果游戏内出现有声无图、H 页缺失或进洞后失效，查[游戏内排查与回归](references/runtime.md)。

完整 Mod 构建和试玩页入口见 [项目 README](../../README.md)。
