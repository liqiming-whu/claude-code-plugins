# 插件图标 · 设计

日期：2026-12-13 · 状态：已确认

## 目的

`claude plugin validate` 对两个插件都报 `ICON_MISSING`。这是插件目录（developer portal）的上架检查，不影响校验结果，也不影响从 GitHub marketplace 安装。补上图标是为了清掉警告；以后要上架时，图标也可以直接用。

## 目标与边界

- 目标：environment-context 和 persona-hub 各有一张原创图标，validate 不再报 `ICON_MISSING`。
- 非目标：改动插件功能；为私有人设做图标。
- 反目标（技术上能用也算失败）：
  - 用小克的参考图。写实图仅供个人使用，二次元立绘要求署名且限非商业，而目录图标是公开展示的。
  - 用 `logo.jpg`，它带 Claude 的文字标志和星芒。
  - 画出像 Claude 星芒的图形，或者用 Claude 那种陶土橙，免得看起来像官方插件。

## 约束

validator 的要求：正方形 PNG 或 JPEG，边长 512–2048 px，小于 2 MB，不接受 SVG 和 WebP。放在 `.claude-plugin/icon.png` 会被自动找到，`plugin.json` 不用改。目录图标只在第一次保存或提交到 developer portal 时被采用。

## 方案

persona-hub 图标考虑过三种：
- 叠放的人设卡片：能看出"在几个人设之间切换"，缩小后也清楚。**已选。**
- 浮雕胸针（椭圆框加侧脸剪影）：有格调，但用代码画侧脸很难画好。
- 对话气泡加蝴蝶结：只对应小克，而 persona-hub 支持多个人设。

environment-context 只有一个合适的方向：天气图案。太阳不画光芒，以避开星芒的样子。

## 设计

- **environment-context**：浅蓝渐变的圆角方底，一个暖黄色太阳圆盘（不画光芒）半掩在一朵白云后面。
- **persona-hub**：深紫灰的圆角方底，三张米白色卡片呈扇形叠放；最前面的卡片上是金色的人像剪影（头和肩），角上点一颗小星（四角星，不是放射状星芒）。
- **生成方式**：新增 `scripts/make_icons.py`，和 `make_avatars.py` 一样用 Pillow，按 4 倍尺寸绘制后缩到 512×512 抗锯齿，写到 `plugins/<插件>/.claude-plugin/icon.png`。图标可随时重新生成。
- **收尾**：两个插件各升补丁版本到 0.2.1，README 的「开发与验证」里加上生成命令。validate 不再报 `ICON_MISSING` 后，推送仓库，执行 `claude plugin marketplace update xiaoke-plugins` 并更新两个插件。
- **审阅**：图画好后先把完整路径交给用户过目，确认后再提交。

## 留给实现者决定

具体色值、圆角半径、卡片角度和剪影比例，按上面的描述和反目标自行把握。
