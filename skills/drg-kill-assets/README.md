# drg-kill-assets

为深岩银河 Custom Kill Feed 制作一套可以单独安装的击杀反馈。一个风格目录保存一份档位清单，每档的透明图标、动画帧和 WAV 音效打进同一个 `.webpack`。完整规格见 [SKILL.md](SKILL.md)。

## 在 Codex 中使用

打开项目根目录后输入：

> 用 drg-kill-assets 做一套六档风格，每次击杀点亮一个星角，每档使用对应 WAV。连杀窗口 3.5 秒，第七杀开始复用六杀动效和音效，累加模式显示真实连杀数。

项目的 `.agents/skills/drg-kill-assets` 入口指向本目录。也可以在请求中直接引用 `skills/drg-kill-assets/SKILL.md`。

## 从仓库根目录打包

1. 准备 `style.json`，每档提供同名透明 PNG 或动画 WebP 与 PCM16 WAV。自定义数字时再加 `counter.png`。可直接参考 [大狗叫源目录](../../styles/big-dog/)。
2. 安装 Pillow，运行 `python3 skills/drg-kill-assets/scripts/build_style.py styles/big-dog dist/CKF-Style-big-dog.zip`。省略输出路径时，ZIP 默认写到源目录旁边。
3. 把生成的 ZIP 拖进离线试玩页试听。退出游戏后，在 MintCat 将它与1.0.5 或更高版本主包一起启用，应用后重启，用 H 页选择风格。
4. 旧主包可以将 ZIP 中的 `js/Styles/` 手动合并到存档。已有的 `Styles/<ID>/` 包仍可手动安装。

完整 Mod 构建和试玩页入口见 [项目 README](../../README.md)。
