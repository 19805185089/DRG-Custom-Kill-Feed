# 从 H 页预览到矿洞真实击杀

先确定复现位置和时间。H 在太空钻台和矿洞打开 Mod Hub；「模拟击杀 +1」使用独立的预览计数。验证真实反馈需要在同一局亲手击杀，再读取当前存档目录 `FSD/Saved/SaveGames/Mods/Custom Kill Feed/` 的诊断。记录所选风格、布局、音量和刚才那一击，核对 `runtime.json` 的 `time`、`active` 与 `stages.lastKill.time`，避免引用旧地图的快照。

| 复现现象 | 先看什么 | 如何缩小范围 |
| --- | --- | --- |
| 能开 H，找不到 Custom Kill Feed 或新风格 | 整个条目缺失时看 `runtime.json` 的 `message`、`stages.hub`；只有某套风格缺失时看 `catalog.json` 的 `styles[].id`、`tiers` 和 `warnings`。 | 条目缺失时核对 MintCat 当前配置是否整合基础 ZIP、启用 UE4SS 和 Mod Hub，并在钻台、矿洞分别打开 H。单套缺失时查 ZIP 层级、目录 ID 和清单引用。对 MintCat 追加包，检查主包是否为支持扩展发现的 1.0.5 或更高版本，以及 `ue4ss/mods/<扩展名>/js/ckf-extension.json` 和对应 `Styles/<ID>/style.json` 是否同时存在。若禁用后仍显示，排查 MintCat 是否留下了扩展目录或存档中是否还有同 ID 手动包。新版安装包的内置档位通过 .ckf 引用共享 Media，加载后与外部 .webpack 生成相同的运行资源。没有诊断文件时先查启动及存档路径；读取旧 CrystalStreak 目录容易误判。 |
| 钻台预览正常，进洞后图和声都没有 | 对照 `stages.source` 的组件和基线、`stages.stats`、`stages.lastKill` 的 total、delta、count 和 tier。 | 进洞首次读到的 TotalKills 只建立基线。等本地玩家就绪，再亲手击杀。分别走「钻台切风格后进洞」与「全程不按 H 直接进洞」。若报对象查找函数未定义，按 `runtime/js/unreal.js` 核对宿主可用的 `FindAllInstancesOfClass`、`FindAllOf`、`FindFirstOf` 名称和大小写。 |
| 有声无图，或图正常却没声 | 先用 `lastKill.tier` 锁定档位。分别读 `stages.audio`、`stages.hud` 和 `stages.numbers`；H 页的 `previewSound` 是另一条记录。 | 有声无图时按 `catalog.json` 对应档的 `folder` 查 `000.png`、后续帧与末帧透明度；若各风格只在进洞后同时失图，查当前控制器、HUD 挂载和纹理导入。无声时先看静音和所选音量，再查该档 `sound.wav` 与相应的 `sound-50.wav` 等音量文件。仅 ×N 缺失时查布局、计数开关及数字图集。 |
| 配置切换后不生效、预览遮挡 H 页或重进游戏丢设置 | H 页依次调整风格、平铺／累加、大小、音量和累加计数。在 `selected.json` 查当前风格 ID，再查 `style-<ID>.json`（ID 经 `encodeURIComponent` 编码）里的展示和双轨音频设置。旧版的布局、尺寸、Y 偏移、音量和计数设置用于补齐缺失字段。 | 已加载风格的选择应当热生效；新增磁盘素材按安装流程重启后再选。模拟击杀应画在 H 页上方的预览区，关闭 H 后随页面收起。保持一次真实连杀时切换显示，确认没有重播击杀声音、延长原显示时间或产生额外击杀。退出再进，检查选择是否保留。 |

## 修改运行时才需要的回归

处理素材问题时优先修正源素材并重新打包。证据指向运行时，而且任务包含该修复时，保留以下已验证的行为：

1. 换图时释放旧世界的 HUD 和页面状态，在当前世界重新查找本地玩家、注册对应的钻台或矿洞 actor。UObject 仍然有效时也要核对控制器和视口。真实击杀采样独立于 H 页注册，首次基线以及远端玩家的统计都不产生本地反馈。
2. 在同一条现有轮询上处理延后的 UMG 更新。委托中先保存用户选择，用页面代次丢弃过期预览。钻台与矿洞分别验证「不按 H 也有真实反馈」和「按 H 后能打开当前地图的配置页」。菜单变长时，所有已加载的风格共用一个下拉框，选项映射到目录 ID；重名时附上 ID。项目使用 UE4SSL 的 `OnSelectionChanged` 回调，选中项在第二个参数的 `params[0]`。用钻台切完立即进洞的路径检查保存时机。
3. 图像失败重试只重绘图像，沿用原连杀数和显示截止时间。缺数字图集时检查文本回退。试听、模拟击杀、真实 HUD 分别计数或播放，检查模拟按钮不会改变真实击杀统计。

从项目根目录运行以下回归。`js_dir` 指成品 ZIP 部署后的 js 目录，`save_dir` 指已运行素材准备程序的存档目录，其中要有本版本全部内置风格的 `catalog.json` 和对应媒体文件。两处路径换成本次验收的实际目录。

```sh
js_dir="部署后的/js"
save_dir="测试存档/Custom Kill Feed"
node --experimental-vm-modules tools/test_mission.cjs "$js_dir"
node --experimental-vm-modules tools/test_mintcat.cjs "$js_dir" "$save_dir"
node --experimental-vm-modules tools/test_mintcat.cjs "$js_dir" "$save_dir" --audio-check
node --experimental-vm-modules tools/test_mintcat.cjs "$js_dir" "$save_dir" --layer-check
node --experimental-vm-modules tools/test_mintcat.cjs "$js_dir" "$save_dir" --timer-check
node --experimental-vm-modules tools/test_mintcat.cjs "$js_dir" "$save_dir" --hub-check
```

这些测试模拟 UE 边界。实机验收时从钻台切换风格后进洞，分别观察第一次真实击杀、跨档、H 页设置与返回钻台后的表现。报告写明实际走过的路径。
