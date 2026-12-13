# 环境上下文 · environment-context

每次发送消息时，把当前时间、星期、天气（手动城市）与电量附在消息后面交给模型；时区、地点与设备信息也可以加上，默认关闭。系统提示保持不变，不影响提示缓存。过期的天气或电量读数不会冒充当前值。状态栏末尾显示当前地点的天气。

移植自 DSH 插件 `dsh-environment-context`：天气源按 Open-Meteo → MET Norway → wttr.in 依次容错，电量与设备信息在 Windows 上通过 PowerShell 从 CIM 读取，在 macOS 上通过 `pmset`、`scutil` 与 `sysctl` 读取，只保存在当前进程内存里；Linux 上暂不读取电量。

输入 `/env` 打开设置面板：方向键移动，回车切换开关或轮换取值，地点栏输入城市名后回车保存，Esc 关闭。`/env status` 查看设置与注入预览，`/env help` 查看全部文字命令。完整说明见仓库根目录的 README。

## 安装

在 Claude Code 终端会话的输入框里输入：

```text
/plugin install environment-context --marketplace liqiming-whu/claude-code-plugins
```
