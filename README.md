<div align="center">

# ✨ Claude Code Plugins

**个人定制的 Claude Code 插件合集：环境上下文、人设控制台与控制台面板**

[![Platform](https://img.shields.io/badge/Platform-Claude%20Code-D97757?style=flat-square)](#)
[![Personas](https://img.shields.io/badge/Built--in%20Persona-XiaoKe-EC4899?style=flat-square)](#)

</div>

本仓库是 [`dsh-environment-context`](https://github.com/liqiming-whu/dsh-environment-context) 与 [`dsh-persona-hub`](https://github.com/liqiming-whu/dsh-persona-hub) 在 Claude Code 上的移植版，以 Claude Code 插件（mod）的形式实现。

## 📦 插件一览

| 目录 | 插件 | 命令 | 作用 |
| :--- | :--- | :--- | :--- |
| [`plugins/environment-context`](./plugins/environment-context) | **环境上下文** | `/env` | 每条消息后附加当前时间、时区、星期、天气、电量与设备信息；`/env` 打开设置面板，状态栏显示天气 |
| [`plugins/persona-hub`](./plugins/persona-hub) | **人设控制台** | `/persona` | 把人设写入系统提示，`/persona` 上下选择切换；`/persona panel` 控制台面板显示头像、人设画廊与会话统计；状态栏显示当前人设、额度、上下文与缓存命中。内置 **小克**，并自动扫描 `~/.claude/personas/` 下的外部人设 |

两个插件互相独立，可以单独安装。依赖日期的人设设定（例如纪念日）需要模型看到真实日期，建议两个一起装。

## 🚀 安装

在 Claude Code 终端会话的输入框里输入（按提示输入 `y` 添加插件市场，再选择安装范围）：

```text
/plugin install environment-context --marketplace liqiming-whu/claude-code-plugins
/plugin install persona-hub --marketplace liqiming-whu/claude-code-plugins
```

也可以在命令行里安装：

```bash
claude plugin install environment-context --marketplace liqiming-whu/claude-code-plugins
claude plugin install persona-hub --marketplace liqiming-whu/claude-code-plugins
```

桌面应用里不能运行 `/plugin`：点输入框旁的 **+** → **Plugins** → **Add marketplace**，填 `liqiming-whu/claude-code-plugins`，再 **Add plugin**。

### 本地开发

克隆本仓库后，在仓库目录添加本地插件市场，再安装插件：

```bash
claude plugin marketplace add <本仓库所在目录>
claude plugin install environment-context@xiaoke-plugins
claude plugin install persona-hub@xiaoke-plugins
```

本地文件夹市场直接读取仓库里的文件：改完代码后在会话里输入 `/reload-plugins` 即可生效，不需要重新安装。

开发时也可以只在单次会话里加载：

```bash
claude --plugin-dir plugins/environment-context --plugin-dir plugins/persona-hub
```

## 🌤️ 环境上下文（`/env`）

每次发送消息时，插件把下面这样的一段内容附在消息后面交给模型。你在界面上看不到它，系统提示也不变，所以不会影响提示缓存的命中率：

```text
【现实环境信息】
当前时间：2026年12月9日 17:36:49
时区：UTC+08:00（China Standard Time）
星期：星期三
地点：武汉 / 湖北 / 中国
天气：小雨
温度：18.2°C（体感：17°C）
湿度：80%
风速：9 km/h 东
电量：77%
充电状态：未充电
设备信息：
设备名称：<设备名称>
设备型号：<设备型号>
平台：Microsoft Windows 11
```

上面是全部打开时的样子。**时区、地点和设备信息默认关闭**：时间本身已经按本机时区显示，而地点和设备往往比回答需要的更私人；要用时在 `/env` 面板里打开，或者用 `/env show 时区 on` 这类命令。

读数过期时不会冒充当前值：天气超过刷新间隔 10 分钟仍未更新、或电量超过 15 分钟没有读到，就不再注入这一项，改为在末尾加一行“数据状态”说明（例如“天气数据已过期，未注入（采集于 …）”）；天气刷新失败但还没过期时，照常注入并注明“使用旧缓存”。

直接输入 `/env` 会打开设置面板：`↑` `↓` 移动，`Enter` 切换开关或轮换取值（语言、天气源、刷新间隔），地点一栏直接输入城市名后回车保存，`Esc` 关闭。关掉“天气”“电量”“设备”这类大项时，它下面的细项会一起收起。面板底部会提示刚才的操作结果，例如“已刷新：☁️ 武汉 · 阴 2.7°C”。

不方便打开面板的场合（例如 `claude -p`）以及习惯敲命令时，下面的文字命令都可以用：

| 命令 | 作用 |
| :--- | :--- |
| `/env` | 打开设置面板（无法打开面板时显示设置与注入预览） |
| `/env status` | 查看当前设置和注入内容预览 |
| `/env on` / `/env off` | 开启或关闭注入 |
| `/env city 武汉` | 设置手动地点（默认武汉） |
| `/env lang zh` / `/env lang en` | 注入语言 |
| `/env provider auto` | 天气源：`auto`（Open-Meteo → MET Norway → wttr.in 依次容错）或指定其中之一 |
| `/env refresh 30` | 天气刷新间隔（5–180 分钟） |
| `/env show 电量 off` | 单项开关：时间、时区、星期、天气、地点、天气状况、温度、体感、湿度、风速、电量、充电状态、设备、设备名称、设备型号、平台、状态栏 |
| `/env device-name 我的笔记本` | 自定义设备名称，不带参数恢复系统名称 |
| `/env test` | 立即刷新并预览 |
| `/env reset` | 恢复默认设置 |

设置保存在插件自己的存储里，跨会话有效，修改后下一条消息起生效。

## 🎭 人设控制台（`/persona`）

直接输入 `/persona` 会弹出和 `/model` 一样的选择框：`↑` `↓` 选择，`Enter` 确认，`Esc` 取消，也可以按数字键 `1`–`9` 直接选中。最后两项是“不使用人设”和“📋 打开人设控制台”（也可以按 `P`）。

| 命令 | 作用 |
| :--- | :--- |
| `/persona` | 打开人设选择框（无法打开时列出可用人设） |
| `/persona list` | 列出可用人设和当前状态 |
| `/persona 小克` | 切换人设（名字、id 或 id 去掉 `-persona` 都可以） |
| `/persona off` | 停用人设 |
| `/persona preview` | 预览注入系统提示的完整内容 |
| `/persona reload` | 重新扫描人设目录 |
| `/persona dir <路径>` | 设置外部人设目录，不带参数恢复默认的 `~/.claude/personas` |
| `/persona quota on` / `off` | 显示或隐藏状态栏里的额度段 |
| `/persona panel` | 打开人设控制台面板（无法打开时列出可用人设和会话统计） |
| `/persona avatar auto` / `pixel` / `image` | 面板头像的显示方式：自动判断、像素头像或真实图片；不带参数时显示当前方式 |

**生效时机**：人设写在系统提示里，而 Claude Code 在一个对话里会保持已发送的系统提示不变（否则整段缓存失效）。所以切换后要输入 `/clear` 开始新对话，或等到上下文压缩后才生效。切换后、生效前，状态栏会显示 `☕ 小克 → 🌙 苏晚（/clear 后生效）`。

**状态徽标**：人设包的 `plugin.json` 可以声明 `statusBadge`，写法与 DSH 版 1.11.2 相同。`default` 是平时显示的一行；`schedules` 按每月的日期范围显示，可以用 `{day}`/`{totalDays}`/`{startDay}`/`{endDay}`/`{month}`/`{dayOfMonth}` 占位，`startDay > endDay` 表示跨到下个月，结束日超出月末时截到月末：

```json
"statusBadge": {
  "default": { "tone": "sky", "text": "常态在线 · 适合喝口热茶慢慢写代码" },
  "schedules": [{ "startDay": 5, "endDay": 11, "tone": "rose", "text": "休整第 {day}/{totalDays} 天（每月 {startDay}–{endDay} 日）· 少派重活" }]
}
```

`/persona` 选择框顶部显示当前人设的完整徽标，每一行显示徽标的前半句；状态栏在人设名后面显示前半句，按 `tone`（`indigo`/`amber`/`rose`/`sky`/`emerald`）着色；`/persona list` 显示完整内容。日期按本机日历计算，跨日后发下一条消息时自动更新。和 DSH 版一样，徽标只给你看，不会注入给模型。

### 人设控制台面板

输入 `/persona panel`（或 `/persona 面板`）打开控制台面板，也可以在 `/persona` 选择框里按 `P` 打开；需要时打开，`Esc` 关闭。面板里有：

- **人设卡片**：头像、名字、状态（`● 使用中`、`已选定 · /clear 后生效` 或 `○ 预览中（未启用）`）、徽标和简介。有第二张参考图的人设，按 `v` 在写实形象和第二形象之间切换。
- **建议提问**：人设包 `plugin.json` 里 `suggestedPrompts` 的前 3 条。按 `a`–`c` 把提问填进输入框，面板随之关闭；不会自动发送。
- **人设画廊**：`↑` `↓` 移动时卡片跟着预览，设定不变；`Enter` 或数字键 `1`–`9` 切换，面板保持打开。最后一行是“不使用人设”。
- **会话统计**：模型与轮数、上下文占用、缓存命中率与预热状态、额度窗口与重置时间（使用 API Key 时显示估算费用）。

在全屏布局下、终端不少于 110 列时，面板停靠在对话右侧；其他情况下显示在输入框上方。

**头像**：kitty 0.28 及以上、Ghostty、iTerm2 3.5 及以上和桌面版显示真实图片；其他终端（例如 Windows Terminal）显示用半块字符 `▀` 画的像素头像。`/persona avatar auto|pixel|image` 可以指定方式，默认 `auto` 按终端自动判断。头像文件要先用仓库里的脚本生成（需要 Pillow）：

```bash
pip install pillow
python scripts/make_avatars.py <人设文件夹>...
```

脚本为每个人设文件夹生成 `avatar/realistic.ppm`、`avatar/realistic.png`，有第二张参考图时再生成 `avatar/secondary.ppm`、`avatar/secondary.png`，已有的直接覆盖。人设目录在会话开始时扫描一次，所以生成或更新头像后，输入 `/persona reload`（或开始新会话）面板才会读到新文件。没有头像文件的人设，面板上显示占位文字。

## 📊 状态栏

两个插件都把自己的内容接在 Claude Code 状态栏（输入框下方那一行）的末尾，暗色文字、不带图标；如果你在设置里配置了自己的 `statusLine` 命令，它们会接在那条命令的输出后面：

```text
☕ 小克 · 红茶已备好  │  📊 5h 23% · 7d 41% · 上下文 18% · 缓存 97%  │  ☁️ 武汉 · 阴 2.7°C
```

| 片段 | 含义 |
| :--- | :--- |
| `5h` / `7d` | 订阅账号 5 小时与 7 天用量窗口已用的百分比（来自最近一次响应；使用 API Key 时没有窗口，改为显示 `费用≈$0.42（估算）`，是本地按 token 估算的数，不是账单） |
| `上下文` | 当前上下文窗口已用的比例 |
| `缓存` | 主对话上一轮的提示缓存命中率：缓存读取 ÷（缓存读取 + 缓存写入 + 未缓存输入），子智能体的轮次不计入 |

终端太窄、一行放不下时，额度段会自动换到下一行，不会被截掉。只在终端界面显示（桌面端与 IDE 暂不绘制这一行）。

### 添加外部人设

人设包格式与 DSH 版相同，放到 `~/.claude/personas/<name>-persona/` 即可：

```text
<name>-persona/
├── plugin.json     # name / displayName / description / emoji（状态栏图标）/ statusBadge（状态徽标）/ suggestedPrompts
├── AGENTS.md       # 角色指令，也兼容 rules/AGENTS.md
├── logo.jpg        # 方形头像（DSH 版使用，面板不用）
├── realistic.jpg   # 主参考图
├── secondary.jpg   # 第二参考图（或 anime.jpg），图片也可以放在 assets/ 下
└── avatar/         # 面板头像，由 scripts/make_avatars.py 生成
```

`AGENTS.md` 用 `{{REALISTIC_IMAGE_PATH}}`、`{{SECONDARY_IMAGE_PATH}}` 引用参考图，注入时替换成本机绝对路径。DSH 版或 Antigravity 版的人设包也可以直接放进来：注入时会把“DSH 人设控制台”“DSH 全局系统指令”“image-generator”等平台用语换成 Claude Code 的说法，并修正写死的 `assets/` 路径。

## 🔁 与 DSH 版的差异

| DSH 版 | Claude Code 版 |
| :--- | :--- |
| 环境快照作为运行时上下文追加在输入末尾 | 作为附加上下文跟在每条用户消息之后，同样不改动系统提示 |
| 浏览器定位 + 反向地址解析 | 只支持手动城市（终端里没有浏览器） |
| 浏览器 Battery API | Windows 用 PowerShell 读取 `Win32_Battery`，macOS 用 `pmset -g batt`（台式机显示“暂不可用”；Linux 暂不读取电量） |
| 跟随浏览器语言 | `/env lang` 设置，默认中文 |
| 设置页（React 表单） | `/env` 设置面板、`/persona` 选择框，以及对应的文字命令 |
| 右侧栏面板、左侧栏角色卡 | `/persona panel` 面板（终端里是像素头像） |
| 人设状态徽标（面板角色卡上） | 显示在 `/persona` 选择框、`/persona panel` 面板、列表与状态栏 |
| 会话统计 | 状态栏显示额度窗口、上下文占用与缓存命中率；`/persona panel` 面板里另有模型、轮数与重置时间 |
| 会话级人设绑定 | 全局人设设置；切换后新对话生效 |
| 参考图模式切换、生图链路 | Claude Code 没有生图工具：注入时追加平台说明，生图条款按“没有可用生图工具”的分支执行；接入了生图类 MCP 工具时照常生效 |
| 兜底时间注入（`persona-hub-time`） | 不需要：时间由环境上下文提供，Claude Code 本身也会提供日期 |
| 裸模工具预设、dsh-go | 不适用 |

## 🧪 开发与验证

```bash
claude plugin validate plugins/environment-context
claude plugin test plugins/environment-context
claude plugin validate plugins/persona-hub
claude plugin test plugins/persona-hub
python scripts/make_avatars.py --self-test
python scripts/make_icons.py --self-test
```

插件图标由 `python scripts/make_icons.py` 生成，写到各插件的 `.claude-plugin/icon.png`（需要 Pillow）。只有不带参数时才写文件；`--self-test` 只做自测，其他参数只打印用法。

测试覆盖格式化输出、命令解析、PowerShell 编码与 `pmset` 解析，以及通过真实插件钩子的端到端流程：环境信息附加到消息后、先后返回的天气刷新不互相覆盖、人设段写入系统提示、外部人设扫描与平台用语转换。网络、PowerShell、macOS 命令与文件系统在测试中用桩替代。

## 📜 许可与图片来源

- 插件代码采用 [MIT](LICENSE)。天气与地理编码代码移植自 `dsh-environment-context`（MIT）。
- **小克**的参考图沿用 `dsh-persona-hub` / Antigravity Plugins 的同名人设。二次元立绘（`anime.jpg`）出自 ZipZipPipe 的《AI娘化》，由 [ai-girls](https://github.com/shuaizenge/ai-girls) 收录，使用时须署名，限非商业用途。写实参考图仅供个人使用。
- 两个插件的图标（各插件的 `.claude-plugin/icon.png`）由 `scripts/make_icons.py` 用代码绘制，是本仓库的原创图形，没有使用人设参考图或其他第三方图片。
- 天气数据来自 [Open-Meteo](https://open-meteo.com/)、[MET Norway](https://api.met.no/) 与 [wttr.in](https://wttr.in/)。
