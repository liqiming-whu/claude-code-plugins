# 人设控制台面板 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 persona-hub 加一个需要时打开的面板（`/persona panel`），内容包括人设卡片、头像、建议提问、人设图鉴和会话统计。

**Architecture:**
- 头像的像素在仓库里预先生成：`scripts/make_avatars.py` 输出 PPM 和 PNG，插件用纯函数（`hooks/avatar.ts`）把它们变成 `Raster` 字符格或 `Image`。
- `register.tsx` 负责组装面板的视图数据、处理命令和事件；`panel.tsx` 只负责把视图数据画成元素树。
- 预览、形象、统计和刷新计数都放在 `$.state` 的 atom 里，任何一处改动都会让打开着的面板重绘。

**Tech Stack:**
- Claude Code mod（TypeScript/TSX，ES2023 运行环境）
- `claude-code/testing`
- Python 3 + Pillow（只用于开发脚本）

**Spec:** `docs/superpowers/specs/2026-12-13-persona-panel-design.md`

## Global Constraints

**模块规则**
- 接收 `$` 的辅助函数必须写在模块顶层。
- 不要再声明名为 `on` 的参数或变量。
- import 路径不带 `.ts` 扩展名。
- `$.state` 的每个 key 都要在 `plugins/persona-hub/types/index.d.ts` 里声明。

**运行环境**
- 只有 ES2023，没有 Node，也没有解压缩接口。
- 不依赖 `Uint8Array.fromBase64` 或 `toBase64`，改用 Task 2 里的 `encodeBase64` 和 `decodeBase64`。

**不能变的东西**
- 面板的预览和形象切换不能改设置，也不能清空 `rendered`。系统提示里的人设段只在“切换人设”时改变。
- 原有的选择框、文字命令、状态栏和现有测试的行为保持不变。

**公开仓库的隐私**
- 代码、测试、文档里不能出现私人人设的名字或徽标内容，也不能出现本机路径或邮箱。
- 测试示例只用 `苏晚`、`沈清`。

**头像文件**
- 放在 `<人设>/avatar/` 下：`realistic.ppm`、`realistic.png`、`secondary.ppm`、`secondary.png`。
- PPM：P6、8 位，长边 96 像素。
- PNG：长边 384 像素。超过 300 KB 时，长边每次减 32 像素，直到不超过为止。

**显示限制**
- `Raster` 不超过 32 列，格数不超过 1024。
- PNG 的 base64 超过 2,000,000 个字符时视为不可用。

**命令和版本**
- 新命令：`/persona panel`（别名 `面板`），`/persona avatar auto|pixel|image`（别名 `头像`）。
- persona-hub 版本升到 `0.2.0`。

**验证命令**（在仓库根目录运行）
- `claude plugin test plugins/persona-hub`
- `npx -p typescript tsc -p plugins/persona-hub --noEmit`
- `claude plugin validate plugins/persona-hub`
- `claude plugin validate .`

## Review Focus

1. **人设包没有 `avatar/` 文件夹**：新复制进来的人设、还没跑脚本的私人人设都属于这种情况。面板照常画出，头像位置显示占位文字。由 Task 6 的测试覆盖。
2. **PPM 损坏或格式不对，PNG 读不出来**：显示占位文字，不能让整个面板画不出来。由 Task 6 的测试覆盖。
3. **很窄的停靠栏（正文 24 列）**：头像不能比正文宽。由 Task 6 的测试覆盖。
4. **填入输入框被拒绝**：比如有对话框挡着时，面板保持打开，并用提示说明原因。由 Task 7 的测试覆盖。
5. **面板开着时，别处改了设定**：比如用命令切换人设、上下文用量更新，面板要跟着重绘。由 Task 7 的测试覆盖。

---

## File Structure

**新建**
- `scripts/make_avatars.py`：从参考图生成 `avatar/` 下的文件。
- `plugins/persona-hub/hooks/avatar.ts`：纯函数，负责 base64、PPM、缩放、`Raster` 编码、PNG 尺寸、显示方式和形象名称。
- `plugins/persona-hub/hooks/panel.tsx`：把 `PanelView` 画成元素树，不读任何状态。
- `plugins/persona-hub/tests/avatar.test.ts`：上面那些纯函数的测试。
- `plugins/persona-hub/tests/panel.test.tsx`：面板的钩子测试。
- `plugins/persona-hub/tests/support.tsx`：从 `hooks.test.tsx` 移出来的共用测试工具，外加字节文件的夹具。
- `plugins/persona-hub/personas/xiaoke-persona/avatar/`：四个生成的文件（Task 1 生成三个，见下）。

**修改**
- `plugins/persona-hub/hooks/personas.ts`：加入 `suggestedPrompts`、头像文件、形象名称、会话统计文字和 `usageOf`。
- `plugins/persona-hub/hooks/register.tsx`：设置项、atom、命令、`switchTo`、面板视图组装和事件钩子。
- `plugins/persona-hub/types/index.d.ts`：新类型和新 atom 的声明。
- `plugins/persona-hub/tests/hooks.test.tsx`：改为从 `support.tsx` 导入工具。
- `plugins/persona-hub/tests/personas.test.ts`：补充新纯函数的测试。
- `README.md`、`plugins/persona-hub/README.md`、`plugins/persona-hub/.claude-plugin/plugin.json`。

---

### Task 1: 头像生成脚本与小克的头像文件

**Files:**
- Create: `scripts/make_avatars.py`
- Create: `plugins/persona-hub/personas/xiaoke-persona/avatar/realistic.ppm`、`realistic.png`、`secondary.ppm`、`secondary.png`

**Interfaces:**
- Produces（Task 3 和 Task 8 依赖这些）:
  - 文件路径：`<人设>/avatar/{realistic,secondary}.{ppm,png}`。
  - 命令行：`python scripts/make_avatars.py <人设文件夹> [...]`，以及 `--self-test`。

- [ ] **Step 1: 先写自检**

  在 `scripts/make_avatars.py` 里写 `self_test() -> None`，用 `--self-test` 运行。内容是对 `pick_images(names: list[str]) -> tuple[str | None, str | None]` 的断言：

```python
assert pick_images(['logo.jpg', 'realistic.jpg', 'anime.jpg']) == ('realistic.jpg', 'anime.jpg')
assert pick_images(['secondary.jpg', 'realistic.jpg']) == ('realistic.jpg', 'secondary.jpg')
assert pick_images(['a.png', 'logo.png', 'original-b.png', 'c.webp']) == ('a.png', 'c.webp')
assert pick_images(['logo.jpg']) == (None, None)
assert pick_images(['notes.txt', 'realistic.JPG']) == ('realistic.JPG', None)
```

- [ ] **Step 2: 确认它失败**

  运行：`python scripts/make_avatars.py --self-test`
  预期：`NameError` 或 `AssertionError`，说明 `pick_images` 还没写。

- [ ] **Step 3: 实现脚本**

  `pick_images` 的规则与 `personas.ts` 的 `pickImages` 一致：
  - 只看扩展名为 png、jpg、jpeg、webp、gif 的文件，不区分大小写。
  - 主图：第一个以 `realistic.` 开头的文件；没有的话，取第一个既不以 `logo.` 开头、文件名里也不含 `original` 的图片。
  - 第二张：第一个以 `anime.` 或 `secondary.` 开头的文件；没有的话，取另一张非 logo、非 original 的图片。

  `main(argv: list[str]) -> int` 对每个文件夹做下面这些事：
  1. 收集文件名：先是 `assets/` 下的文件名（按小写排序），再是根目录里 `assets/` 没有的文件名（按小写排序）。
  2. 主图生成 `avatar/realistic.*`，第二张生成 `avatar/secondary.*`。
  3. PPM：转成 RGB，用 `thumbnail((96, 96), Image.LANCZOS)` 缩小，写成 `b'P6\n%d %d\n255\n' % (w, h)` 加上像素字节。
  4. PNG：用 `thumbnail((384, 384), Image.LANCZOS)` 缩小，`save(..., 'PNG', optimize=True)`。超过 300 × 1024 字节时，长边每次减 32 后重新生成。
  5. 每写一个文件打印一行：`<文件夹名>/avatar/<文件名>  <宽>x<高>  <KB> KB`。
  6. 文件夹里没有图片时打印 `<文件夹名>: 没有参考图，跳过`，继续处理下一个文件夹。

  返回值：全部成功返回 0；有参数不是文件夹时返回 2。

- [ ] **Step 4: 自检通过，并生成小克的头像**

  运行：`python scripts/make_avatars.py --self-test && python scripts/make_avatars.py plugins/persona-hub/personas/xiaoke-persona`
  预期：自检不输出任何内容，随后打印 4 行。
  - `realistic.ppm  64x96`
  - `realistic.png  256x384`，约 206 KB
  - `secondary.ppm`：长边 96
  - `secondary.png`：长边 384，约 121 KB

- [ ] **Step 5: 检查文件头**

  运行：`python -I -c "print(open('plugins/persona-hub/personas/xiaoke-persona/avatar/realistic.ppm','rb').read(13))"`
  预期：`b'P6\n64 96\n255\n'`

- [ ] **Step 6: 提交**

```bash
git add scripts/make_avatars.py plugins/persona-hub/personas/xiaoke-persona/avatar
git commit -m "feat(persona-hub): generate avatar pixels and thumbnails from reference images"
```

---

### Task 2: 头像纯函数（`hooks/avatar.ts`）

**Files:**
- Create: `plugins/persona-hub/hooks/avatar.ts`
- Create: `plugins/persona-hub/tests/avatar.test.ts`
- Modify: `plugins/persona-hub/types/index.d.ts`：在顶层加 `export type PersonaHubAvatarVariant = 'realistic' | 'secondary'`

**Interfaces:**
- Produces:
```ts
export type AvatarVariant = PersonaHubAvatarVariant            // import type from '../types'
export type AvatarMode = 'auto' | 'pixel' | 'image'
export const AVATAR_MODES: readonly AvatarMode[]                // ['auto', 'pixel', 'image']
export const TERMINAL_ENV_KEYS: readonly string[]               // ['TERM', 'TERM_PROGRAM', 'KITTY_WINDOW_ID', 'LC_TERMINAL', 'TMUX']
export type Pixels = { width: number; height: number; rgb: Uint8Array }
export function encodeBase64(bytes: Uint8Array): string
export function decodeBase64(text: string): Uint8Array         // throws on a character outside the standard alphabet
export function parsePpm(bytes: Uint8Array): Pixels | null
export function scalePixels(src: Pixels, width: number, height: number): Pixels
export function rasterSize(src: { width: number; height: number }, maxColumns: number): { columns: number; rows: number }
export function rasterCells(px: Pixels): string                 // px.height = 2 × rows
export function pixelAvatar(src: Pixels, maxColumns: number): { columns: number; rows: number; cells: string }
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null
export function imageBox(size: { width: number; height: number }, maxColumns: number, cell?: { width: number; height: number }): { columns: number; rows: number }
export function avatarModeFor(surface: string, mode: AvatarMode, env: Readonly<Record<string, string | undefined>>): 'pixel' | 'image'
export function secondaryLabelOf(fileName: string | null): string
```

- [ ] **Step 1: 写失败的测试 `tests/avatar.test.ts`**

```ts
import { describe, expect, test } from 'claude-code/testing'
import { avatarModeFor, decodeBase64, encodeBase64, imageBox, parsePpm, pixelAvatar, pngSize, rasterCells, rasterSize, scalePixels, secondaryLabelOf } from '../hooks/avatar'

const ascii = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0))
const ppm = (header: string, data: number[]) => Uint8Array.from([...ascii(header), ...data])
// 2×4：红 绿 / 蓝 白 / 黑 黑 / (10,20,30) (40,50,60)
const DATA = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 10, 20, 30, 40, 50, 60]
const words = (cells: string) => {
  const bytes = decodeBase64(cells)
  const view = new DataView(bytes.buffer)
  return Array.from({ length: bytes.length / 4 }, (_, i) => view.getUint32(i * 4, true))
}

describe('base64', () => {
  test('encodes and decodes with padding', () => {
    expect(encodeBase64(ascii('Man'))).toBe('TWFu')
    expect(encodeBase64(ascii('Ma'))).toBe('TWE=')
    expect(encodeBase64(ascii('M'))).toBe('TQ==')
    expect(Array.from(decodeBase64('TWE='))).toEqual(Array.from(ascii('Ma')))
    expect(() => decodeBase64('T*E=')).toThrow()
  })
})

describe('ppm', () => {
  test('a P6 file with a comment parses', () => {
    const px = parsePpm(ppm('P6\n# make_avatars\n2 4\n255\n', DATA))
    expect(px?.width).toBe(2)
    expect(px?.height).toBe(4)
    expect(Array.from(px!.rgb)).toEqual(DATA)
  })
  test('other formats, depths and short data are refused', () => {
    expect(parsePpm(ppm('P5\n2 4\n255\n', DATA))).toBeNull()
    expect(parsePpm(ppm('P6\n2 4\n65535\n', DATA))).toBeNull()
    expect(parsePpm(ppm('P6\n2 4\n255\n', DATA.slice(0, 10)))).toBeNull()
    expect(parsePpm(ascii('hello'))).toBeNull()
  })
})

describe('pixel avatar', () => {
  test('scaling averages each block', () => {
    const src = { width: 4, height: 2, rgb: Uint8Array.from([0, 0, 0, 10, 10, 10, 100, 100, 100, 100, 100, 100, 20, 20, 20, 30, 30, 30, 100, 100, 100, 100, 100, 100]) }
    expect(Array.from(scalePixels(src, 2, 1).rgb)).toEqual([15, 15, 15, 100, 100, 100])
  })
  test('sizes keep the proportion, at most 32 columns and 1024 cells', () => {
    expect(rasterSize({ width: 64, height: 96 }, 40)).toEqual({ columns: 32, rows: 24 })
    expect(rasterSize({ width: 96, height: 64 }, 40)).toEqual({ columns: 32, rows: 11 })
    expect(rasterSize({ width: 64, height: 96 }, 10)).toEqual({ columns: 10, rows: 8 })
    expect(rasterSize({ width: 2, height: 4 }, 40)).toEqual({ columns: 2, rows: 2 })
    expect(rasterSize({ width: 40, height: 200 }, 40)).toEqual({ columns: 20, rows: 50 })
  })
  test('each cell is an upper half block over two pixels, little-endian', () => {
    expect(words(rasterCells({ width: 2, height: 4, rgb: Uint8Array.from(DATA) }))).toEqual([
      0x2580, 0xff0000, 0x0000ff, 0x2580, 0x00ff00, 0xffffff,
      0x2580, 0x000000, 0x0a141e, 0x2580, 0x000000, 0x28323c,
    ])
  })
  test('pixelAvatar sizes, scales and encodes', () => {
    const src = { width: 2, height: 4, rgb: Uint8Array.from(DATA) }
    expect(pixelAvatar(src, 40)).toEqual({ columns: 2, rows: 2, cells: rasterCells(src) })
  })
})

describe('picture', () => {
  test('a PNG header gives its size', () => {
    const header = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0x80])
    expect(pngSize(header)).toEqual({ width: 256, height: 384 })
    expect(pngSize(ascii('GIF89a'))).toBeNull()
  })
  test('the picture box follows the cell shape', () => {
    expect(imageBox({ width: 256, height: 384 }, 40)).toEqual({ columns: 32, rows: 24 })
    expect(imageBox({ width: 256, height: 384 }, 20)).toEqual({ columns: 20, rows: 15 })
    expect(imageBox({ width: 256, height: 384 }, 40, { width: 8, height: 20 })).toEqual({ columns: 32, rows: 19 })
  })
})

describe('display mode', () => {
  const kitty = { TERM: 'xterm-kitty' }
  test('the desktop and other surfaces always take the picture', () => {
    expect(avatarModeFor('desktop', 'auto', {})).toBe('image')
    expect(avatarModeFor('vscode', 'pixel', {})).toBe('image')
  })
  test('a terminal that draws pictures is recognised, tmux excepted', () => {
    expect(avatarModeFor('terminal', 'auto', { WT_SESSION: '1' })).toBe('pixel')
    expect(avatarModeFor('terminal', 'auto', kitty)).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { KITTY_WINDOW_ID: '3' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { TERM_PROGRAM: 'ghostty' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { TERM_PROGRAM: 'iTerm.app' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { LC_TERMINAL: 'iTerm2' })).toBe('image')
    expect(avatarModeFor('terminal', 'auto', { ...kitty, TMUX: '/tmp/tmux-1/default' })).toBe('pixel')
  })
  test('a forced mode wins on the terminal', () => {
    expect(avatarModeFor('terminal', 'pixel', kitty)).toBe('pixel')
    expect(avatarModeFor('terminal', 'image', {})).toBe('image')
  })
  test('the second image is named as DSH names it', () => {
    expect(secondaryLabelOf('anime.jpg')).toBe('二次元')
    expect(secondaryLabelOf('secondary.png')).toBe('第二形象')
    expect(secondaryLabelOf('maid-outfit.webp')).toBe('maid-outfit')
    expect(secondaryLabelOf(null)).toBe('')
  })
})
```

- [ ] **Step 2: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：`avatar.test.ts` 失败（找不到 `../hooks/avatar`），其他测试通过。

- [ ] **Step 3: 实现 `hooks/avatar.ts`**

  测试决定不了的算法细节，在这里定死：

  **`parsePpm`**
  - 文件头依次是四个标记：`P6`、宽、高、最大值。标记之间用空格、Tab、CR 或 LF 分隔；遇到 `#` 时，一直跳到行尾。
  - 最大值后面恰好有一个空白字节，之后就是像素数据。
  - 最大值必须是 255，宽和高都必须是正整数。
  - 数据长度不能少于 宽×高×3，只取前 宽×高×3 个字节。
  - 其他情况一律返回 `null`。

  **`scalePixels`**（按区域平均）
  - 目标像素 `(tx, ty)` 对应的源区域：
    - `x0 = floor(tx*sw/tw)`，`x1 = max(x0+1, floor((tx+1)*sw/tw))`
    - y 方向用同样的方法算出 `y0`、`y1`。
  - 每个通道取 `[x0,x1)×[y0,y1)` 内所有像素的平均值，再用 `Math.round` 取整。

  **`rasterSize`**
  - 列数初值 `c = max(1, min(32, maxColumns, src.width))`。
  - 行数 `rows(c) = max(1, Math.round(c * src.height / src.width / 2))`。
  - 当 `c > 1` 且 `c * rows(c) > 1024` 时，`c` 减 1 后重算行数。

  **`rasterCells`**
  - 按行优先的顺序，每格写三个 u32：`0x2580`、上方像素颜色、下方像素颜色。颜色的格式是 `(r<<16)|(g<<8)|b`。
  - 用 `DataView.setUint32(offset, value, true)`（小端）写入，最后用 `encodeBase64` 编码。

  **`pixelAvatar`**
  - 先用 `rasterSize` 算出尺寸，再 `scalePixels(src, columns, rows*2)`，最后 `rasterCells`。

  **`pngSize`**
  - 先核对 8 字节签名，并确认第 12–15 字节是 `IHDR`。
  - 宽、高分别是第 16 和第 20 字节起的大端 u32。

  **`imageBox`**
  - `columns = max(1, min(32, maxColumns))`。
  - 宽高比 `ratio = cell ? cell.width / cell.height : 0.5`。
  - `rows = clamp(Math.round(columns * ratio * h / w), 1, 255)`。

  **`avatarModeFor`**
  - `surface` 不是 `terminal` 时，一律返回 `'image'`。
  - `pixel` 返回 `'pixel'`，`image` 返回 `'image'`。
  - `auto` 的判断顺序：
    1. 有 `TMUX`，返回 `'pixel'`。
    2. 满足下列任一条件，返回 `'image'`：
       - `TERM === 'xterm-kitty'`
       - 有 `KITTY_WINDOW_ID`
       - `TERM_PROGRAM` 是 `'ghostty'` 或 `'iTerm.app'`
       - `LC_TERMINAL === 'iTerm2'`
    3. 其他情况返回 `'pixel'`。

  **`secondaryLabelOf`**
  - `null` 返回 `''`。
  - 文件名以 `anime.` 开头（不区分大小写）返回 `'二次元'`，以 `secondary.` 开头返回 `'第二形象'`。
  - 其他情况返回去掉最后一个扩展名后的文件名。

- [ ] **Step 4: 确认测试通过，类型检查也通过**

  运行：`claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit`
  预期：`0 fail`；tsc 没有输出。

- [ ] **Step 5: 提交**

```bash
git add plugins/persona-hub/hooks/avatar.ts plugins/persona-hub/tests/avatar.test.ts plugins/persona-hub/types/index.d.ts
git commit -m "feat(persona-hub): pure helpers for pixel avatars and picture boxes"
```

---

### Task 3: 人设数据：建议提问、头像文件、第二形象名称

**Files:**
- Modify: `plugins/persona-hub/hooks/personas.ts`（`PersonaManifest`、`Persona`、`buildPersona`）
- Modify: `plugins/persona-hub/hooks/register.tsx`（`scanPackage`，大约在 76–93 行）
- Test: `plugins/persona-hub/tests/personas.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `AvatarVariant` 和 `secondaryLabelOf`。
- Produces:
```ts
// personas.ts
PersonaManifest.suggestedPrompts?: unknown
export type AvatarFiles = { ppm: string | null; png: string | null }
Persona.suggestedPrompts: readonly string[]
Persona.avatar: Readonly<Record<AvatarVariant, AvatarFiles>>
Persona.secondaryLabel: string                    // secondaryLabelOf(第二张图的文件名)
buildPersona(input: { ...现有字段, avatarFiles?: Readonly<Record<string, string>> })   // avatar/ 里的文件名 → 绝对路径
export function cleanPrompts(value: unknown): string[]
```

- [ ] **Step 1: 在 `tests/personas.test.ts` 末尾加失败的测试**

```ts
describe('panel data', () => {
  test('suggested prompts are trimmed, capped at three and at 200 characters', () => {
    expect(cleanPrompts([' 日安 ', 3, '', '第二句', '第三句', '第四句'])).toEqual(['日安', '第二句', '第三句'])
    expect(cleanPrompts(['长'.repeat(250)])[0]).toHaveLength(200)
    expect(cleanPrompts('不是数组')).toEqual([])
  })
  test('avatar files are found by role, and a missing one is null', () => {
    const p = buildPersona({
      id: 'suwan-persona', manifest: { suggestedPrompts: ['师姐好'] }, source: 'external',
      dir: '/h/suwan-persona', rulesPath: '/h/suwan-persona/AGENTS.md', images: {},
      avatarFiles: { 'realistic.ppm': '/h/suwan-persona/avatar/realistic.ppm', 'realistic.png': '/h/suwan-persona/avatar/realistic.png', 'secondary.ppm': '/h/suwan-persona/avatar/secondary.ppm' },
    })
    expect(p.avatar.realistic).toEqual({ ppm: '/h/suwan-persona/avatar/realistic.ppm', png: '/h/suwan-persona/avatar/realistic.png' })
    expect(p.avatar.secondary).toEqual({ ppm: '/h/suwan-persona/avatar/secondary.ppm', png: null })
    expect(p.suggestedPrompts).toEqual(['师姐好'])
    expect(XIAOKE.avatar.realistic).toEqual({ ppm: null, png: null })
  })
  test('the second image keeps its DSH name', () => {
    expect(XIAOKE.secondaryLabel).toBe('二次元')
    expect(SHEN.secondaryLabel).toBe('第二形象')
  })
})
```

  同时把 `cleanPrompts` 加进文件顶部的 import。

- [ ] **Step 2: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：`panel data` 下的 3 个测试失败。

- [ ] **Step 3: 实现**

  **`cleanPrompts`**
  - 只保留字符串，把连续空白合并成一个空格并去掉首尾空白，丢弃空串。
  - 每条用 `slice(0, 200)` 截断，最多保留 3 条。

  **`buildPersona`**
  - `avatar[v] = { ppm: avatarFiles[`${v}.ppm`] ?? null, png: avatarFiles[`${v}.png`] ?? null }`
  - `secondaryLabel = secondaryLabelOf(picked.secondary)`
  - `suggestedPrompts = cleanPrompts(manifest.suggestedPrompts)`

  **`register.tsx` 的 `scanPackage`**
  - `avatarFiles` 来自 `listNames($, joinPath(dir, 'avatar'))`，每一项映射成 `joinPath(dir, 'avatar', name)`，再传给 `buildPersona`。

- [ ] **Step 4: 确认测试通过**

  运行：`claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit`
  预期：`0 fail`；tsc 没有输出。

- [ ] **Step 5: 提交**

```bash
git add plugins/persona-hub/hooks/personas.ts plugins/persona-hub/hooks/register.tsx plugins/persona-hub/tests/personas.test.ts
git commit -m "feat(persona-hub): read suggested prompts and avatar files from persona packages"
```

---

### Task 4: 面板用的会话统计文字

**Files:**
- Modify: `plugins/persona-hub/types/index.d.ts`
- Modify: `plugins/persona-hub/hooks/personas.ts`（状态栏一节）
- Test: `plugins/persona-hub/tests/personas.test.ts`

**Interfaces:**
- Produces:
```ts
// types/index.d.ts（顶层导出）
export type PersonaHubUsage = {
  context?: { percent?: number; tokens?: number; window?: number }
  rateLimits?: readonly { kind: string; percentUsed: number; resetsAt?: string }[]
  cost?: { usd: number }
  promptCache?: { isWarm: boolean; expiresAt?: number }
}
export type PersonaHubStats = { usage: PersonaHubUsage | null; cacheHit: number | null }
// personas.ts
export type UsageLike = PersonaHubUsage            // 替换原来的本地定义；import type from '../types'
export function usageOf(u: { context?: { percent?: number; tokens?: number; window?: number }; rateLimits?: readonly { kind: string; percentUsed: number; resetsAt?: string }[]; cost?: { usd: number }; promptCache?: { isWarm: boolean; expiresAt?: number } }): UsageLike
export function meterBar(percent: number, width?: number): string          // width 默认 10
export function compactTokens(n: number): string
export function formatStatsLines(input: { model: string | null; turns: number | null; usage: UsageLike | null; cacheHit: number | null }, nowMs: number, offsetMinutes: number): string[]
```

- [ ] **Step 1: 写失败的测试**

```ts
describe('panel figures', () => {
  const NOW = Date.UTC(2026, 11, 7, 6, 0) // UTC+8 下是 12 月 7 日 14:00
  test('a meter and compact token counts', () => {
    expect(meterBar(62.4)).toBe('██████░░░░')
    expect(meterBar(-5)).toBe('░░░░░░░░░░')
    expect(meterBar(140)).toBe('██████████')
    expect(compactTokens(950)).toBe('950')
    expect(compactTokens(124_000)).toBe('124k')
    expect(compactTokens(1_048_576)).toBe('1.0M')
  })
  test('every figure, with reset times on the local calendar', () => {
    expect(formatStatsLines({
      model: 'claude-opus-5-5', turns: 12, cacheHit: 97,
      usage: {
        context: { percent: 62.4, tokens: 124_000, window: 200_000 },
        rateLimits: [
          { kind: 'seven_day', percentUsed: 41, resetsAt: '2026-12-18T00:00:00Z' },
          { kind: 'five_hour', percentUsed: 23, resetsAt: '2026-12-07T09:00:00Z' },
        ],
        promptCache: { isWarm: true, expiresAt: NOW + 52 * 60_000 },
      },
    }, NOW, 480)).toEqual([
      '会话   claude-opus-5-5 · 第 12 轮',
      '上下文 ██████░░░░ 62%（124k / 200k）',
      '缓存   97% · 预热中，约 52 分钟后过期',
      '额度   5h 23%（17:00 重置）· 7d 41%（12月18日 08:00 重置）',
    ])
  })
  test('off a subscription the cost stands in; missing figures leave no line', () => {
    expect(formatStatsLines({ model: null, turns: null, cacheHit: null, usage: { cost: { usd: 1.234 } } }, NOW, 480)).toEqual(['费用   ≈$1.23（估算）'])
    expect(formatStatsLines({ model: null, turns: null, cacheHit: 40, usage: { promptCache: { isWarm: false } } }, NOW, 480)).toEqual(['缓存   40% · 已冷却'])
  })
  test('usage keeps only the figures the panel draws', () => {
    const kept = usageOf({ context: { percent: 5, tokens: 10, window: 20, breakdown: {} } as never, rateLimits: [] })
    expect(kept).toEqual({ context: { percent: 5, tokens: 10, window: 20 }, rateLimits: [] })
  })
})
```

  同时把 `compactTokens, formatStatsLines, meterBar, usageOf` 加进 import。

- [ ] **Step 2: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：`panel figures` 下的测试失败。

- [ ] **Step 3: 实现**

  **`meterBar`**
  - 填满的格数 `filled = Math.round(clamp(percent, 0, 100) / 100 * width)`。
  - 返回 `'█'.repeat(filled) + '░'.repeat(width - filled)`。

  **`compactTokens`**
  - 小于 1000：原样输出。
  - 小于 1e6：输出 `${Math.round(n/1000)}k`。
  - 其他：输出 `${(n/1e6).toFixed(1)}M`。

  **窗口排序**
  - 把 `formatQuota` 里的窗口排序抽成内部函数 `sortedWindows`，两处共用。
  - 窗口的标签和百分比沿用 `WINDOW_LABELS` 和 `percent()`。

  **`formatStatsLines` 的每一行**
  - 缺少数据的部分不出现；某一行的所有部分都缺失时，整行省略。
  - `会话   ` + 模型 和 `第 N 轮`，用 ` · ` 连接。
  - `上下文 ` + 进度条 + 百分比（取整）+ `%`。tokens 和 window 都有时，再附上 `（a / b）`。
  - `缓存   ` + 以下几部分，用 ` · ` 连接：
    - `N%`
    - `预热中，约 M 分钟后过期`：其中 M = `Math.max(0, Math.round((expiresAt-now)/60000))`；没有 `expiresAt` 时只写 `预热中`。
    - `已冷却`
  - `额度   ` + 每个窗口写成 `5h 23%`，用 ` · ` 连接。`resetsAt` 能解析时附上 `（HH:MM 重置）`；如果重置时间和 now 不在本地日历的同一天，写成 `（M月D日 HH:MM 重置）`。
  - 没有任何窗口、但有 `cost` 时，这一行改为 `费用   ≈$X.XX（估算）`。
  - 本地时间用 `calendarDate` 的偏移方式计算：`new Date(ms + offset*60000)` 再取 UTC 字段。

  **`usageOf`**
  - 只复制 `context` 的 `percent`/`tokens`/`window`，以及 `rateLimits`、`cost`、`promptCache` 中出现的字段，其余丢掉。

- [ ] **Step 4: 确认测试通过**

  运行：`claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit`
  预期：`0 fail`，原有的状态栏测试也通过；tsc 没有输出。

- [ ] **Step 5: 提交**

```bash
git add plugins/persona-hub/types/index.d.ts plugins/persona-hub/hooks/personas.ts plugins/persona-hub/tests/personas.test.ts
git commit -m "feat(persona-hub): session figures for the panel"
```

---

### Task 5: 命令、状态与共用的切换逻辑

**Files:**
- Modify: `plugins/persona-hub/types/index.d.ts`：在 `PluginState['persona-hub']` 里加 `preview: string | null`、`variant: PersonaHubAvatarVariant`、`stats: PersonaHubStats | null`、`revision: number`
- Modify: `plugins/persona-hub/hooks/register.tsx`
- Create: `plugins/persona-hub/tests/support.tsx`
- Modify: `plugins/persona-hub/tests/hooks.test.tsx`
- Create: `plugins/persona-hub/tests/panel.test.tsx`

**Interfaces:**
- Consumes: Task 2 的 `AvatarMode` 和 `AVATAR_MODES`；Task 4 的 `usageOf` 和 `formatStatsLines`。
- Produces（Task 6 和 Task 7 使用）:
```ts
// register.tsx
Settings.avatarMode: AvatarMode                       // 默认 'auto'，不在 AVATAR_MODES 里的值读作 'auto'
const PANEL = 'persona-panel'
const previewAtom  = atom({ plugin: 'persona-hub', key: 'preview' } as const, null)     // null：跟随当前设定的人设
const variantAtom  = atom({ plugin: 'persona-hub', key: 'variant' } as const, 'realistic')
const statsAtom    = atom({ plugin: 'persona-hub', key: 'stats' } as const, null)
const revisionAtom = atom({ plugin: 'persona-hub', key: 'revision' } as const, 0)
async function switchTo($: $, id: string): Promise<Persona | null>   // 保存 active、rendered = null、refreshStatus；返回目标人设，'none' 时返回 null
async function refreshStats($: $): Promise<void>                    // 写入 { usage: lastUsage, cacheHit: lastCacheHit }
async function sessionFigures($: $): Promise<string[]>              // formatStatsLines：模型和轮数用 try/catch 读取，失败时为 null
// tests/support.tsx 导出：FILES, DIRS, BYTES, PNG, key, fakeFs, engineStatusLine, RUN, COMPOSE, STATUS_LINE, PICKER, PANEL, TURN, NOW, setup, ppmBase64, openPanel
export async function openPanel($: Engine, on: On): Promise<void>   // Engine 来自 'claude-code/testing'，On 来自 'claude-code'
```

- [ ] **Step 1: 把测试工具移到 `tests/support.tsx`**

  `hooks.test.tsx` 第 5–83 行的常量和函数原样移过去并导出，`hooks.test.tsx` 改为从 `./support` 导入。然后做以下补充。

  **夹具**
  - 小克的 manifest 加上 `suggestedPrompts: ['日安小克，今天我们准备攻克哪座高山？', '帮我审视一下这段代码的架构够不够优雅？']`。
  - `DIRS['personas/xiaoke-persona']` 加上 `{ name: 'anime.jpg', kind: 'file' }` 和 `{ name: 'avatar', kind: 'dir' }`。
  - 新增 `DIRS['personas/xiaoke-persona/avatar']`，内容是 `realistic.ppm`、`realistic.png`、`secondary.ppm` 三个文件。

  **字节夹具**
  - `export function ppmBase64(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): string`：用 Task 2 的 `encodeBase64` 拼出 P6 文件。
  - `export const PNG`：Task 2 测试里那 24 个字节的 PNG 文件头，转成 base64。
  - `export const BYTES`，键是相对路径：
    - `'personas/xiaoke-persona/avatar/realistic.ppm'`：64×96 的渐变，`(x, y) => [x * 4, y * 2, 128]`。
    - `'personas/xiaoke-persona/avatar/realistic.png'`：`PNG`。
    - `'personas/xiaoke-persona/avatar/secondary.ppm'`：4×2 的纯色，`() => [200, 100, 50]`。

  **`fakeFs(on, overrides, bytes = {})`**
  - `e.as === 'bytes'` 时，返回 `{ value: { base64 } }`；base64 先查 `bytes`，再查 `BYTES`。
  - 两处都没有时，抛出 `ENOENT`。

  **`setup(on, store?, files?, extra: { env?: Record<string, string>; bytes?: Record<string, string> } = {})`**
  - 环境变量是 `{ USERPROFILE: '/x/HOME', ...extra.env }`。
  - 另外挂上 `on('session.model', () => ({ value: 'claude-opus-5-5' }))` 和 `on('session.turns', () => ({ value: 3 }))`。

  **`PANEL` 常量**
  - 和 `PICKER` 一样，只是 `requestId: 'persona-panel'`、`props.title: '人设控制台'`、`bodyColumns: 50`、`scroll.bodyRows: 40`。

  **`openPanel($, on)`**
  - 挂上 `on('ui.open', () => ({ value: { isPlaced: true } }))`，然后执行 `await $.command.run({ command: 'persona', args: 'panel', ...RUN })`。
  - Task 6 和 Task 7 的测试都用它打开面板。

  运行：`claude plugin test plugins/persona-hub`
  预期：`0 fail`（这一步只是挪代码）。

- [ ] **Step 2: 在 `tests/panel.test.tsx` 写失败的测试**

```ts
import { expect, test } from 'claude-code/testing'
import { RUN, setup } from './support'

test('/persona panel opens the console pane', async ($, on) => {
  setup(on)
  const opened: unknown[] = []
  on('ui.open', (_, e) => { opened.push(e); return { value: { isPlaced: true } } })
  const run = await $.command.run({ command: 'persona', args: 'panel', ...RUN })
  expect(opened[0]).toMatchObject({ id: 'persona-panel', title: '人设控制台', focus: true, closeOnEscape: true })
  expect(run.text).toBe('人设控制台：↑↓ 移动，Enter 选择，Esc 关闭。')
})

test('where no pane can open, /persona panel answers in text', async ($, on) => {
  setup(on)
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'headless' } }))
  const run = await $.command.run({ command: 'persona', args: '面板', ...RUN })
  expect(run.text).toContain('可用人设：')
  expect(run.text).toContain('会话   claude-opus-5-5 · 第 3 轮')
})

test('/persona avatar shows and stores the display mode', async ($, on) => {
  setup(on)
  expect((await $.command.run({ command: 'persona', args: 'avatar', ...RUN })).text).toBe('头像显示方式：auto（auto 自动判断 · pixel 像素画 · image 真实图片）。用 /persona avatar auto|pixel|image 修改。')
  expect((await $.command.run({ command: 'persona', args: 'avatar pixel', ...RUN })).text).toBe('头像显示方式已设为 pixel。')
  expect((await $.command.run({ command: 'persona', args: '头像', ...RUN })).text).toContain('头像显示方式：pixel')
  expect((await $.command.run({ command: 'persona', args: 'avatar 彩色', ...RUN })).text).toContain('头像显示方式：pixel')
})
```

- [ ] **Step 3: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：`panel.test.tsx` 的 3 个测试失败，其他测试通过。

- [ ] **Step 4: 在 `register.tsx` 里实现**

  **设置项**
  - `readSettings` 读取 `avatarMode`。

  **`switchTo`**
  - 把 `choose` 和 `command.run` 末尾的保存逻辑抽成 `switchTo`。
  - `choose` 改为 `switchTo` + 关闭 + 提示，原有行为不变。

  **刷新**
  - `refreshStatus` 末尾执行 `update($, revisionAtom, n => n + 1)`。
  - 凡是调用 `refreshQuota` 的地方，同时调用 `refreshStats`。
  - `lastUsage` 在 `session.start` 和 `session.measure` 里改用 `usageOf(...)` 赋值，这样 `tokens`、`window`、`resetsAt` 和 `promptCache` 都能保留。

  **`panel` 和 `面板` 子命令**
  1. 先把 `previewAtom` 设为 `null`、`variantAtom` 设为 `'realistic'`。
  2. 调用 `$.ui.open({ id: PANEL, title: '人设控制台', focus: true, closeOnEscape: true, columns: 60, rows: 32 })`。
  3. 打开成功时返回上面测试里的那句文字；打不开时返回 `${await listText($)}\n\n${(await sessionFigures($)).join('\n')}`。

  **`avatar` 和 `头像` 子命令**
  - 返回文字与测试一致。
  - 只有参数在 `AVATAR_MODES` 里时才保存。

  **`listText` 的用法行**
  - 第二行末尾追加 ` · /persona panel 控制台 · /persona avatar auto|pixel|image 头像`。

- [ ] **Step 5: 确认测试通过**

  运行：`claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit && claude plugin validate plugins/persona-hub`
  预期：`0 fail`；tsc 没有输出；validate 通过，并列出 `persona-hub` 新增的 state key。

- [ ] **Step 6: 提交**

```bash
git add plugins/persona-hub/types/index.d.ts plugins/persona-hub/hooks/register.tsx plugins/persona-hub/tests
git commit -m "feat(persona-hub): /persona panel and /persona avatar commands with shared switching"
```

---

### Task 6: 画出面板

**Files:**
- Create: `plugins/persona-hub/hooks/panel.tsx`
- Modify: `plugins/persona-hub/hooks/register.tsx`：加 `buildPanelView`、`avatarFor`、头像缓存、终端环境缓存，以及面板的 `ui.render` 钩子
- Test: `plugins/persona-hub/tests/panel.test.tsx`

**Interfaces:**
- Consumes: Task 2–5 的全部导出。
- Produces（Task 7 使用）:
```ts
// panel.tsx
export type PanelAvatar =
  | { kind: 'raster'; columns: number; rows: number; cells: string }
  | { kind: 'image'; png: string; columns: number; rows: number; alt: string }
  | { kind: 'placeholder'; text: string }
export type PanelRow = { id: string; label: string; suffix: string; badge: PersonaBadge | null; isSet: boolean }
export type PanelView = {
  title: string; status: string; badge: PersonaBadge | null; description: string
  avatar: PanelAvatar | null; toggle: string | null; prompts: readonly string[]
  rows: readonly PanelRow[]; stats: readonly string[]; wide: boolean
}
export type PanelActions = { pick: (id: string) => void; prompt: (text: string) => void; toggle: () => void }
export function drawPanel($: EngineInterface, e: RenderInput<'Pane'>, view: PanelView, actions: PanelActions): RenderElement
// register.tsx
async function buildPanelView($: $, e: RenderInput<'Pane'>): Promise<PanelView>
async function avatarFor($: $, p: Persona, variant: AvatarVariant, surface: string, maxColumns: number): Promise<PanelAvatar>
```

**元素的 key 和文字**（测试按这些查找元素）

- **头像**
  - `Raster` 和 `Image` 的 key 都是 `avatar`。
  - `Image` 的 `alt` 是 `${displayName} 的头像`。
  - 占位文字是 `${emoji} 没有可用的头像文件，可运行 scripts/make_avatars.py 生成`。
- **形象切换按钮**
  - key 为 `avatar:toggle`，快捷键 `v`。
  - 文字：当前是主图时为 `[写实]  ${secondaryLabel}`，当前是第二张时为 `写实  [${secondaryLabel}]`。
  - 只有 `realisticPath` 和 `secondaryPath` 都存在时才显示。
- **建议提问**
  - 标题 `建议提问`。
  - 每条一个按钮，key 为 `prompt:${i}`，快捷键依次是 `a`、`b`、`c`，按钮文字是 `› ${text}`。
- **人设图鉴**
  - 标题 `人设图鉴`。
  - 每个人设一个按钮，key 为 `persona:${id}`；“不使用人设”一行是 `persona:none`。
  - `PanelRow.label` 是 `${emoji} ${shortName}`；“不使用人设”一行是 `🚫 不使用人设`。
  - 前 9 行的快捷键是 `String(i + 1)`；当前设定的那一行带 `autoFocus`。
  - 按钮文字是 `${isSet ? '●' : '○'} ${label}${suffix}`，后面跟着色的 `  ${shortBadge}`。
  - `suffix`：设定的那一行，本对话还在用另一个人设时为 `  /clear 后生效`，否则为 `  使用中`；其他行为空。
- **卡片**
  - 标题是 `${emoji} ${displayName}`；“不使用人设”是 `🚫 不使用人设`，说明文字为 `恢复 Claude Code 默认风格`。
  - 状态文字只有三种：
    - `● 使用中`
    - `已选定 · /clear 后生效`
    - `○ 预览中（未启用）`
- **统计和页脚**
  - 统计部分的标题是 `会话`，每一行是一个 dim `Text`。
  - 页脚是 `↑↓ 移动 · Enter 选择 · 1–9 切换 · a–c 填入提问 · v 换形象 · Esc 关闭`。
- **布局**
  - `e.props.bodyColumns >= 60` 时，头像在左、卡片文字在右，头像最多 `min(32, floor(bodyColumns * 0.4))` 列。
  - 否则头像在上方，最多 `bodyColumns - 2` 列。
- **预览**
  - 预览的人设：`previewAtom` 不为 null 且能在目录里找到时，用它；否则用当前设定的人设；设定的人设也找不到时，用 `none`。

- [ ] **Step 1: 写失败的测试，追加到 `tests/panel.test.tsx`**

```ts
import { openPanel, PANEL, PNG, ppmBase64 } from './support'

test('the panel shows the set persona with a pixel avatar in a plain terminal', async ($, on) => {
  setup(on, undefined, undefined, { env: { WT_SESSION: '1' } })
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  expect(await ui.find({ type: 'Text', text: '☕ 小克 (Claude 大小姐拍档)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '● 使用中' })).toBeDefined()
  expect((await ui.find({ type: 'Raster', key: 'avatar' }))?.props).toMatchObject({ columns: 32, rows: 24 })
  expect((await ui.findAll({ type: 'Button' })).map(b => b.key)).toEqual(['avatar:toggle', 'prompt:0', 'prompt:1', 'persona:xiaoke-persona', 'persona:suwan-persona', 'persona:none'])
  expect((await ui.find({ type: 'Button', key: 'avatar:toggle' }))?.text).toBe('[写实]  二次元')
  expect(await ui.find({ type: 'Text', text: '会话   claude-opus-5-5 · 第 3 轮' })).toBeDefined()
  await ui.unmount()
})

test('an image-capable terminal, image mode and the desktop draw the picture', async ($, on) => {
  setup(on, { settings: { avatarMode: 'image' } })
  await openPanel($, on)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANEL, surface })
    const image = await ui.find({ type: 'Image', key: 'avatar' })
    expect(image?.props).toMatchObject({ source: { png: PNG }, alt: '小克 (Claude 大小姐拍档) 的头像', columns: 32, rows: 24 })
    expect(await ui.find({ type: 'Raster' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a persona without avatar files, or with a broken one, shows a placeholder', async ($, on) => {
  setup(on, undefined, undefined, { bytes: { 'personas/xiaoke-persona/avatar/realistic.ppm': ppmBase64(1, 1, () => [0, 0, 0]).slice(0, 8) } })
  await openPanel($, on)
  let ui = await $.ui.mount(PANEL)
  expect(await ui.find({ type: 'Text', text: '☕ 没有可用的头像文件，可运行 scripts/make_avatars.py 生成' })).toBeDefined()
  await ui.unmount()
  await $.command.run({ command: 'persona', args: '苏晚', ...RUN })
  ui = await $.ui.mount(PANEL)
  expect(await ui.find({ type: 'Text', text: /🌙 没有可用的头像文件/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'avatar:toggle' })).toBeUndefined()
  await ui.unmount()
})

test('a narrow dock never draws the avatar wider than its body; a wide one sets it beside the card', async ($, on) => {
  setup(on)
  await openPanel($, on)
  let ui = await $.ui.mount({ ...PANEL, props: { ...PANEL.props, bodyColumns: 24 } })
  expect((await ui.find({ type: 'Raster', key: 'avatar' }))?.props).toMatchObject({ columns: 22, rows: 17 })
  await ui.unmount()
  ui = await $.ui.mount({ ...PANEL, props: { ...PANEL.props, bodyColumns: 80 } })
  expect((await ui.find({ type: 'Raster', key: 'avatar' }))?.props).toMatchObject({ columns: 32 })
  await ui.unmount()
})
```

- [ ] **Step 2: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：新增的 4 个测试失败，因为还没有面板的 `ui.render`。

- [ ] **Step 3: 实现 `panel.tsx` 和 `register.tsx` 里的组装**

  **`drawPanel`**
  - 只负责把视图数据画出来：用 `$.ui.resolve(e)` 取到元素。
  - `Raster` 只在 `e.surface === 'terminal'` 分支里取用；头像为 `raster`、但界面不是终端时，改画占位文字。
  - 徽标颜色用 `BADGE_COLORS[tone]`。
  - 按钮的 `onPress` 调用 `actions`。

  **`buildPanelView`**
  - 读取以下数据：
    - 设置（`readSettings`）
    - 人设目录（`discover`）
    - 四个 atom（`read($, ...)`，读了就会订阅重绘）
    - `$.clock.now()`
    - `sessionFigures($)`（用于统计部分）
  - 徽标用 `badgeOf`；状态的判断沿用 `isPending`，“不使用人设”按 `''` 判断。

  **`avatarFor`**
  - 根据 `avatarModeFor(surface, settings.avatarMode, await terminalEnv($))` 的结果：
    - `pixel` 时读 PPM：`$.fs.read(path, { as: 'bytes' })` → `decodeBase64` → `parsePpm` → `pixelAvatar`。
    - `image` 时读 PNG：用 `pngSize` 和 `imageBox` 算出图片框。字符格的像素尺寸用 `await read($, { plugin: 'engine', key: 'cellPixels' })` 读取，读到了就作为 `cell` 传进去，读不到（`undefined`）时不传。
  - 下列情况都返回占位：缺文件、读取或解析失败、PNG 的 base64 超过 2,000,000 个字符。

  **缓存**
  - 模块级的 `avatarCache: Map<string, Pixels | string | null>` 以路径为键。
  - `terminalEnv` 只在第一次用到时，用 `$.env.get` 读取 `TERMINAL_ENV_KEYS`。
  - 两者都在 `session.start` 和 `/persona reload` 时清空。

  **钩子**
  - 注册 `on('ui.render', { component: 'Pane', requestId: PANEL }, ...)`，返回 `drawPanel(...)`。
  - 本任务里 `actions` 的三个函数先留空，Task 7 再实现。

- [ ] **Step 4: 确认测试通过**

  运行：`claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit && claude plugin validate plugins/persona-hub`
  预期：`0 fail`；tsc 没有输出；validate 通过。

- [ ] **Step 5: 提交**

```bash
git add plugins/persona-hub/hooks/panel.tsx plugins/persona-hub/hooks/register.tsx plugins/persona-hub/tests/panel.test.tsx
git commit -m "feat(persona-hub): draw the persona panel with pixel or picture avatars"
```

---

### Task 7: 预览、切换、建议提问与第二形象

**Files:**
- Modify: `plugins/persona-hub/hooks/register.tsx`：`ui.focus` 钩子、`actions`
- Test: `plugins/persona-hub/tests/panel.test.tsx`

**Interfaces:**
- Consumes: Task 5 的 `switchTo`、atom 和 `PANEL`；Task 6 的 `PanelActions`。
- Produces: 用户可见的交互行为，没有新的导出。

- [ ] **Step 1: 写失败的测试**

```ts
const FOCUS = { component: 'Pane', requestId: 'persona-panel', plugin: 'persona-hub', origin: { kind: 'person' } } as const

test('moving the focus previews another persona without touching the setting', async ($, on) => {
  setup(on)
  on('ui.focus', () => ({}))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await $.ui.focus({ ...FOCUS, element: 'persona:suwan-persona' })
  expect(await ui.find({ type: 'Text', text: '🌙 苏晚 (示例师姐)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '○ 预览中（未启用）' })).toBeDefined()
  // 建议提问跟着预览走：示例里的苏晚没有建议提问。
  expect(await ui.find({ type: 'Button', key: 'prompt:0' })).toBeUndefined()
  expect((await $.command.run({ command: 'persona', args: 'list', ...RUN })).text).toContain('新对话使用：☕ 小克')
  await ui.unmount()
})

test('pressing a row switches, keeps the panel open, and the card says when it applies', async ($, on) => {
  setup(on)
  const closed: string[] = []
  on('ui.close', (_, e) => { closed.push(e.id); return { value: undefined } })
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await ui.press({ key: 'persona:suwan-persona' })
  expect(await ui.find({ type: 'Text', text: '● 使用中' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'persona:suwan-persona' }))?.text).toMatch(/^● 🌙 苏晚  使用中/)
  await $.prompt.submit({ text: '师姐好', wait: false, origin: { kind: 'composer' } })
  await ui.press({ key: 'persona:xiaoke-persona' })
  expect(await ui.find({ type: 'Text', text: '已选定 · /clear 后生效' })).toBeDefined()
  expect((await ui.find({ type: 'Button', key: 'persona:xiaoke-persona' }))?.text).toMatch(/^● ☕ 小克  \/clear 后生效/)
  expect(closed).toEqual([])
  await ui.unmount()
})

test('a suggested prompt fills the input box and closes the panel', async ($, on) => {
  setup(on)
  const filled: string[] = []
  const closed: string[] = []
  on('prompt.fill', (_, e) => { filled.push(e.text); return { isFilled: true } })
  on('ui.close', (_, e) => { closed.push(e.id); return { value: undefined } })
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await ui.press({ key: 'prompt:0' })
  expect(filled).toEqual(['日安小克，今天我们准备攻克哪座高山？'])
  expect(closed).toEqual(['persona-panel'])
  await ui.unmount()
})

test('a refused fill keeps the panel open and says why', async ($, on) => {
  setup(on)
  const toasts: string[] = []
  const closed: string[] = []
  on('prompt.fill', () => ({ isFilled: false, refusal: 'dialog' as const }))
  on('ui.close', (_, e) => { closed.push(e.id); return { value: undefined } })
  on('ui.toast', (_, e) => { toasts.push(e.text ?? ''); return { value: undefined } })
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await ui.press({ key: 'prompt:1' })
  expect(closed).toEqual([])
  expect(toasts).toEqual(['输入框暂时不能填入（可能有对话框挡着），稍后再试。'])
  await ui.unmount()
})

test('the toggle swaps to the second image', async ($, on) => {
  setup(on)
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await ui.press({ key: 'avatar:toggle' })
  expect((await ui.find({ type: 'Raster', key: 'avatar' }))?.props).toMatchObject({ columns: 4, rows: 1 })
  expect((await ui.find({ type: 'Button', key: 'avatar:toggle' }))?.text).toBe('写实  [二次元]')
  await ui.unmount()
})

test('the no-persona row shows the default style without avatar or prompts', async ($, on) => {
  setup(on)
  on('ui.focus', () => ({}))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await $.ui.focus({ ...FOCUS, element: 'persona:none' })
  expect(await ui.find({ type: 'Text', text: '🚫 不使用人设' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '恢复 Claude Code 默认风格' })).toBeDefined()
  expect(await ui.find({ key: 'avatar' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'prompt:0' })).toBeUndefined()
  await ui.unmount()
})

test('the open panel follows a switch made by command and a new measure', async ($, on) => {
  setup(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await $.command.run({ command: 'persona', args: '苏晚', ...RUN })
  expect(await ui.find({ type: 'Text', text: '🌙 苏晚 (示例师姐)' })).toBeDefined()
  await $.session.measure({ context: { window: 200_000, tokens: 100_000, percent: 50 }, rateLimits: [{ kind: 'five_hour', percentUsed: 23 }], changed: ['context', 'rateLimits'] })
  expect(await ui.find({ type: 'Text', text: '上下文 █████░░░░░ 50%（100k / 200k）' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '额度   5h 23%' })).toBeDefined()
  await ui.unmount()
})

test('previewing and toggling leave the system prompt alone', async ($, on) => {
  setup(on)
  on('ui.focus', () => ({}))
  on('prompt.compose', () => ({ sections: [] }))
  const before = await $.prompt.compose(COMPOSE)
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await $.ui.focus({ ...FOCUS, element: 'persona:suwan-persona' })
  await ui.press({ key: 'avatar:toggle' })
  expect(await $.prompt.compose(COMPOSE)).toEqual(before)
  await ui.unmount()
})
```

  同时把 `COMPOSE` 加进 `./support` 的 import。

- [ ] **Step 2: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：这 8 个测试大多失败，因为 `actions` 还是空的，也还没有 `ui.focus` 钩子。

- [ ] **Step 3: 实现**

  **`ui.focus` 钩子**
  - 注册 `on('ui.focus', { requestId: PANEL }, async ($, e, next) => ...)`。
  - `e.element` 以 `persona:` 开头时，把去掉前缀后的部分写进 `previewAtom`，然后 `return next(e)`。

  **`pick(id)`**
  - `id` 等于当前设定时什么也不做。
  - 否则先 `await switchTo($, id)`，再把 `previewAtom` 设为 `id`。

  **`prompt(text)`**
  - 调用 `const r = await $.prompt.fill({ text })`。
  - `r.isFilled` 为真时 `await $.ui.close({ id: PANEL })`。
  - 否则 `$.ui.toast('输入框暂时不能填入（可能有对话框挡着），稍后再试。')`。

  **`toggle()`**
  - `update($, variantAtom, v => (v === 'realistic' ? 'secondary' : 'realistic'))`。

- [ ] **Step 4: 确认测试通过**

  运行：`claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit && claude plugin validate plugins/persona-hub`
  预期：`0 fail`；tsc 没有输出；validate 通过。

- [ ] **Step 5: 提交**

```bash
git add plugins/persona-hub/hooks/register.tsx plugins/persona-hub/tests/panel.test.tsx
git commit -m "feat(persona-hub): preview on focus, switch from the gallery, fill suggested prompts"
```

---

### Task 8: 文档、版本、私人人设头像与上线

**Files:**
- Modify: `README.md`、`plugins/persona-hub/README.md`、`plugins/persona-hub/.claude-plugin/plugin.json`
- 私有仓库：两个私人人设包下的 `avatar/`（路径见维护者的本机笔记），以及 `~/.claude/personas/<id>/avatar/`
- 本机项目级安装读取的那份副本

**Interfaces:**
- Consumes: 前面所有任务。

- [ ] **Step 1: 更新文档和版本**

  **根目录 README**
  - 插件一览表里 persona-hub 那一行，加上“`/persona panel` 控制台面板”。
  - 命令表加两行：`/persona panel`（打开人设控制台面板）、`/persona avatar auto|pixel|image`（头像显示方式）。
  - 在“人设控制台”一节后面新增 `### 人设控制台面板`，写清楚以下内容：
    - 面板有哪些内容，按键怎么用。
    - 停靠在右侧的条件（全屏布局，终端不少于 110 列）。
    - 哪些地方能显示真实图片：kitty 0.28+、Ghostty、iTerm2 3.5+ 和桌面版；其他终端显示像素头像。
    - 头像脚本的用法：先 `pip install pillow`，再 `python scripts/make_avatars.py <人设文件夹>...`。
    - 没有头像文件时显示占位。
  - “与 DSH 版的差异”表加一行：“右侧栏面板 → `/persona panel` 面板（终端里是像素头像）”。

  **persona-hub 的 README**
  - 加一段同样内容的简短说明。

  **plugin.json**
  - `version` 改为 `0.2.0`。
  - `description` 末尾加上“，/persona panel 打开控制台面板”。

- [ ] **Step 2: 完整验证**

  运行：
  ```bash
  claude plugin test plugins/persona-hub && npx -p typescript tsc -p plugins/persona-hub --noEmit && claude plugin validate plugins/persona-hub && claude plugin validate . && claude plugin test plugins/environment-context
  ```
  预期：两个插件都是 `0 fail`；tsc 没有输出；两次 validate 都通过。

- [ ] **Step 3: 隐私扫描**

  对 `git diff 81329bb -- .` 做 grep，关键词包括：
  - 私人人设的中文名和 id；
  - 它们徽标里的敏感词；
  - 维护者的邮箱；
  - 盘符路径（`[A-Z]:[\\/]`）。

  关键词清单只放在维护者本机，不写进仓库。
  预期：没有任何匹配。

- [ ] **Step 4: 提交公开仓库（不推送）**

```bash
git add README.md plugins/persona-hub/README.md plugins/persona-hub/.claude-plugin/plugin.json
git commit -m "docs(persona-hub): the persona panel and avatar script; 0.2.0"
```

- [ ] **Step 5: 生成私人人设的头像**

  1. 对私有仓库里的两个私人人设文件夹运行 `python scripts/make_avatars.py <文件夹1> <文件夹2>`。预期每个文件夹打印 4 行。
  2. 在私有仓库里提交：`git add */avatar && git commit -m "feat: avatar files for the persona panel"`。不推送。
  3. 把这两个 `avatar/` 文件夹复制到 `~/.claude/personas/<id>/avatar/`。

- [ ] **Step 6: 同步到项目级安装读取的副本**

  1. 把以下文件和文件夹复制到那份副本里：
     - `scripts/`
     - `docs/superpowers/`
     - `README.md`
     - `plugins/persona-hub/`（不含 `.claude-plugin/types/`）
  2. 运行 `diff -rq` 核对两边一致，`types` 目录除外。

- [ ] **Step 7: 请用户在真实终端里确认**

  让用户在 Windows Terminal 里运行 `/persona panel`，确认以下几点：
  - 像素头像能看出是谁。
  - ↑↓ 移动时卡片跟着预览。
  - 按 `v` 能切换形象。
  - 按 `a` 能把提问填进输入框。
  - 统计数字和状态栏一致。

  记录用户的反馈。推送两个仓库之前，都要先得到用户的同意。

---

### Task 9: 选择框里的控制台入口

规格见 §11。

**Files:**
- Modify: `plugins/persona-hub/hooks/register.tsx`：选择框的 `ui.render`、打开选择框时请求的行数、`command.register` 的 `argumentHint`
- Modify: `README.md`、`plugins/persona-hub/README.md`
- Test: `plugins/persona-hub/tests/hooks.test.tsx`

**Interfaces:**
- Consumes: Task 5 的 `showPanel($)`、`PICKER`、`PANEL`。
- Produces: 选择框里 key 为 `open:panel` 的按钮（key 带冒号，不会和人设 id 重名）。

- [ ] **Step 1: 写失败的测试**

  - 现有的 `'/persona alone opens a picker; …'`：按钮数从 3 改为 4。
  - 新增：

```ts
test('the picker’s last row opens the console in its place', async ($, on) => {
  setup(on)
  const opened: string[] = []
  const closed: string[] = []
  on('ui.open', (_, e) => { opened.push(e.id); return { value: { isPlaced: true } } })
  on('ui.close', (_, e) => { closed.push(e.id); return { value: undefined } })
  await $.command.run({ command: 'persona', args: '', ...RUN })
  const ui = await $.ui.mount(PICKER)
  const entry = await ui.find({ type: 'Button', key: 'open:panel' })
  expect(entry?.text).toBe('📋 打开人设控制台')
  expect(entry?.props).toMatchObject({ hotkey: 'p' })
  expect(await ui.find({ type: 'Text', text: /P 控制台/ })).toBeDefined()
  await ui.press({ key: 'open:panel' })
  await ui.unmount()
  expect(closed).toEqual(['persona-picker'])
  expect(opened).toEqual(['persona-picker', 'persona-panel'])
})

test('the slash menu’s hint names the panel and the avatar mode', async ($, on) => {
  setup(on)
  const hints: (string | undefined)[] = []
  on('command.register', (_, e) => { hints.push(e.argumentHint); return { value: { command: e.name } } })
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(hints[0]).toContain('panel')
  expect(hints[0]).toContain('avatar')
})
```

- [ ] **Step 2: 确认测试失败**

  运行：`claude plugin test plugins/persona-hub`
  预期：上面三个测试失败（按钮数、入口按钮、参数提示），其余通过。

- [ ] **Step 3: 实现**

  - 选择框：人设行和“不使用人设”之后加 `<Button key="open:panel" plain hotkey="p">📋 打开人设控制台</Button>`，按下时调用模块顶层的 `panelFromPicker($)`：先 `$.ui.close({ id: PICKER })`，再 `showPanel($)`。
  - 选择框页脚两种写法都加上 ` · P 控制台`（放在 `Enter 确认` 之后）。
  - 打开选择框时请求的 `rows` 从 `list.length + 4` 改为 `list.length + 5`。
  - `argumentHint` 改为 `'[名字|panel|off|list|avatar|preview|reload|quota on|off|dir <路径>]'`。
  - 根目录 README：选择框那段说明最后两项是“不使用人设”和“📋 打开人设控制台”（也可以按 `P`）；“人设控制台面板”一节开头加上“也可以在 `/persona` 选择框里按 `P` 打开”。persona-hub 的 README 同样补一句。

- [ ] **Step 4: 确认测试通过**

  运行：`claude plugin test plugins/persona-hub && node <tsc> -p plugins/persona-hub --noEmit && claude plugin validate plugins/persona-hub`
  预期：`0 fail`；tsc 没有输出；validate 通过。

- [ ] **Step 5: 提交**

```bash
git add plugins/persona-hub/hooks/register.tsx plugins/persona-hub/tests/hooks.test.tsx README.md plugins/persona-hub/README.md
git commit -m "feat(persona-hub): open the console from the /persona picker"
```
