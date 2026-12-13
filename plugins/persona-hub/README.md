# 人设控制台 · persona-hub

把当前人设的角色指令写入 Claude Code 的系统提示（会话级段落）。输入 `/persona` 会弹出和 `/model` 一样的选择框，用方向键选择、回车确认；也可以用 `/persona <名字>`、`/persona off` 等文字命令。内置人设：小克（Claude 大小姐拍档）。外部人设从 `~/.claude/personas/<name>-persona/` 自动扫描，包格式与 DSH 版 `dsh-persona-hub` 相同。

人设包可以在 `plugin.json` 里声明按日期变化的状态徽标（`statusBadge`，写法与 DSH 版相同），显示在选择框、列表和状态栏上，不会注入给模型。

输入 `/persona panel`（或在 `/persona` 选择框里按 `P`）打开人设控制台面板：头像、人设卡片、建议提问、人设画廊和会话统计。`↑` `↓` 预览，`Enter` 或 `1`–`9` 切换，`a`–`c` 把建议提问填进输入框，`v` 切换形象，`Esc` 关闭。kitty、Ghostty、iTerm2 和桌面版显示真实图片，其他终端显示像素头像（`/persona avatar auto|pixel|image` 可以指定）。头像文件用仓库根目录的 `scripts/make_avatars.py` 生成（需要 Pillow），生成后输入 `/persona reload` 让面板读到新文件；没有头像文件时显示占位文字。

状态栏末尾会显示当前人设，以及一段简短的用量：订阅的 5 小时与 7 天额度窗口、上下文占用、主对话上一轮的提示缓存命中率（`/persona quota off` 可隐藏）。

切换人设后，输入 `/clear` 开始新对话即生效（同一对话内系统提示保持不变，以免整段缓存失效）。完整说明见仓库根目录的 README。

## 安装

在 Claude Code 终端会话的输入框里输入：

```text
/plugin install persona-hub --marketplace liqiming-whu/claude-code-plugins
```
