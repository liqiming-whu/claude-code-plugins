# 插件图标 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 environment-context 和 persona-hub 各画一张原创图标，清掉 validate 的 `ICON_MISSING` 警告。

**Architecture:** 新增脚本 `scripts/make_icons.py`，用 Pillow 按 4 倍尺寸绘制后缩到 512×512，写到各插件的 `.claude-plugin/icon.png`（validator 自动识别，`plugin.json` 不用改）。脚本自带 `--self-test`，检查尺寸、透明圆角、文件大小和配色禁区。

**Tech Stack:** Python 3 + Pillow（仓库里 `make_avatars.py` 已经在用）。

**Spec:** `docs/superpowers/specs/2026-12-13-plugin-icons-design.md`

## Global Constraints

- 图标：正方形 PNG，512×512，小于 2 MB。
- 不使用任何参考图或 `logo.jpg`；只用代码画的原创图形。
- 不画放射状星芒；不用 Claude 陶土橙（约 `#D97757`，即 RGB 217,119,87）。
- 两个插件都升补丁版本到 `0.2.1`。
- 生成图标后先把完整路径交给用户过目，确认后再提交图标。

## Review Focus

1. 图标缩小到 64 px（列表页常见尺寸）还能认出图案。由 Task 2 Step 2 的人工预览覆盖。
2. 抗锯齿后，边缘混出接近陶土橙的颜色。由自测的配色检查覆盖，检查对象是成品像素。
3. 重复运行脚本得到的图标一样，不会让 git 平白出现差异。由自测里"两次绘制像素相同"的检查覆盖。
4. 从任意目录运行脚本，都写到仓库里的插件目录。路径相对脚本文件计算，Task 1 Step 5 从仓库外运行来验证。
5. 圆角外是透明的，在深色和浅色背景上都没有白边。由自测的四角透明检查覆盖。

---

### Task 1: `scripts/make_icons.py`

**Files:**
- Create: `scripts/make_icons.py`

**Interfaces:**
- Produces:
  - `SIDE = 512`，`SCALE = 4`，`MAX_BYTES = 2 * 1024 * 1024`，`CLAUDE_TERRACOTTA = (217, 119, 87)`
  - `draw_environment_icon() -> Image.Image`：RGBA，`SIDE`×`SIDE`
  - `draw_persona_icon() -> Image.Image`：RGBA，`SIDE`×`SIDE`
  - `ICONS: dict[str, Callable[[], Image.Image]]`，键 `'environment-context'`、`'persona-hub'`
  - `write_icons(repo_root: str) -> list[str]`：写 `plugins/<键>/.claude-plugin/icon.png`，返回写出的路径
  - 用法：`python scripts/make_icons.py` 生成；`python scripts/make_icons.py --self-test` 自测

- [ ] **Step 1: 先写 `self_test()` 和入口，此时还没有绘制函数**

```python
def self_test() -> None:
    for name, draw in ICONS.items():
        img = draw()
        assert img.size == (SIDE, SIDE) and img.mode == 'RGBA', name
        for corner in [(0, 0), (SIDE - 1, 0), (0, SIDE - 1), (SIDE - 1, SIDE - 1)]:
            assert img.getpixel(corner)[3] == 0, (name, corner)          # 圆角外透明
        assert img.getpixel((SIDE // 2, SIDE // 2))[3] == 255, name       # 中心不透明
        buf = io.BytesIO(); img.save(buf, 'PNG')
        assert len(buf.getvalue()) < MAX_BYTES, name
        assert draw().tobytes() == img.tobytes(), name                    # 重复绘制结果相同
        near = sum(1 for r, g, b, a in img.getdata()
                   if a > 0 and abs(r - 217) + abs(g - 119) + abs(b - 87) < 60)
        assert near < SIDE * SIDE // 1000, (name, near)                   # 几乎没有陶土橙
    assert ICONS['environment-context']().tobytes() != ICONS['persona-hub']().tobytes()
```

`ICONS` 先指向抛出 `NotImplementedError` 的两个占位函数。

- [ ] **Step 2: 运行自测，确认失败**

Run: `python scripts/make_icons.py --self-test`
Expected: `NotImplementedError` 退出，非 0

- [ ] **Step 3: 实现两个绘制函数和 `write_icons`**

都在 `SIDE * SCALE` 画布上画，最后用 `Image.LANCZOS` 缩到 `SIDE`。圆角方底的圆角半径约为边长的 22%，画布四周留出约 4% 透明边。
- environment-context：浅蓝竖向渐变底，暖黄太阳圆盘（不画光芒），放在右上方；白云由几个圆和一个圆角矩形拼成，挡住太阳的左下部分。
- persona-hub：深紫灰底，三张米白色圆角卡片，分别转 −12°、0°、+12°，呈扇形；最前面一张卡片上画金色头肩剪影（一个圆形头加一个半椭圆肩），右上角一颗小四角星。

- [ ] **Step 4: 运行自测，确认通过**

Run: `python scripts/make_icons.py --self-test`
Expected: 无输出，退出码 0

- [ ] **Step 5: 从仓库外运行生成，确认写入位置**

Run: `cd /tmp && python <仓库>/scripts/make_icons.py`
Expected: 打印两行，分别是 `plugins/environment-context/.claude-plugin/icon.png` 和 `plugins/persona-hub/.claude-plugin/icon.png`，带尺寸和 KB 数；文件出现在仓库里

- [ ] **Step 6: 只提交脚本**

```bash
git add -- scripts/make_icons.py
git commit -m "feat: script that draws the plugin icons" -- scripts/make_icons.py
```

### Task 2: 图标入库、文档与版本

**Files:**
- Create: `plugins/environment-context/.claude-plugin/icon.png`、`plugins/persona-hub/.claude-plugin/icon.png`（由 Task 1 生成）
- Modify: `plugins/environment-context/.claude-plugin/plugin.json`、`plugins/persona-hub/.claude-plugin/plugin.json`（`version` 改为 `0.2.1`）
- Modify: `plugins/environment-context/hooks/register.tsx`（`USER_AGENT` 改为 `claude-code-environment-context/0.2.1`）
- Modify: `README.md`（「开发与验证」代码块加一行 `python scripts/make_icons.py --self-test`，代码块下面加一句：插件图标由 `python scripts/make_icons.py` 生成）

**Interfaces:**
- Consumes: Task 1 生成的两个 `icon.png`

- [ ] **Step 1: 确认警告已消失**

修改前两者都报 `ICON_MISSING`（2026-12-13 已确认）。
Run: `claude plugin validate plugins/environment-context` 和 `claude plugin validate plugins/persona-hub`
Expected: 两者都不含 `ICON_MISSING`，并以 `✔ Validation passed` 结尾

- [ ] **Step 2: 交给用户过目**

把两个图标的完整绝对路径给用户，另外附上一张 64 px 的缩小预览（放在 scratchpad，同样给完整路径）。等用户确认；用户要求修改时，回到 Task 1 改绘制函数，并重跑 Task 1 Step 4–5。

- [ ] **Step 3: 版本号与 README**

按上面 Files 列表修改。

- [ ] **Step 4: 全部验证**

Run: `claude plugin test plugins/environment-context`、`claude plugin test plugins/persona-hub`、两个 `claude plugin validate`、`python scripts/make_icons.py --self-test`、`python scripts/make_avatars.py --self-test`
Expected: 测试 `0 fail`；validate 不含 `ICON_MISSING` 且通过；两个自测退出码都是 0

- [ ] **Step 5: 提交**

```bash
git add -- plugins/environment-context plugins/persona-hub README.md
git commit -m "feat: icons for both plugins; 0.2.1"
```

### Task 3: 推送并更新已安装的插件

- [ ] **Step 1: 推送**

Run: `git fetch && git status -sb && git push`
Expected: `main` 只领先 `origin/main`，不落后；推送成功

- [ ] **Step 2: 更新 marketplace 和两个插件**

Run: `claude plugin marketplace update xiaoke-plugins`，然后执行 `claude plugin update environment-context@xiaoke-plugins` 和 `claude plugin update persona-hub@xiaoke-plugins`
Expected: 两个插件都显示从 `0.2.0` 更新到 `0.2.1`

- [ ] **Step 3: 确认安装内容**

Run: `ls ~/.claude/plugins/cache/xiaoke-plugins/*/0.2.1/.claude-plugin/icon.png`
Expected: 两个文件都在
