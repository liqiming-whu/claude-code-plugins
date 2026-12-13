import type { SessionMessage } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { fillRefusalText, galleryStep } from '../hooks/panel'
import { COMPOSE, NOW, openPanel, PANEL, PNG, ppmBase64, RUN, setup } from './support'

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

const FOCUS = { component: 'Pane', requestId: 'persona-panel', plugin: 'persona-hub', origin: { kind: 'person' } } as const

test('moving the focus previews another persona without touching the setting', async ($, on) => {
  setup(on)
  on('ui.focus', { plugin: '*' }, () => ({}))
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

test('a refused fill says why, and where no box exists it does not ask for a retry', () => {
  expect(fillRefusalText('no_composer')).toBe('这里的输入框不能由插件填入，请照着面板上的提问直接输入。')
  expect(fillRefusalText('dialog')).toBe('输入框暂时不能填入（可能有对话框挡着），稍后再试。')
  expect(fillRefusalText(undefined)).toBe('输入框暂时不能填入（可能有对话框挡着），稍后再试。')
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
  on('ui.focus', { plugin: '*' }, () => ({}))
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
  on('ui.focus', { plugin: '*' }, () => ({}))
  on('prompt.compose', () => ({ sections: [] }))
  await openPanel($, on)
  const before = await $.prompt.compose(COMPOSE)
  const ui = await $.ui.mount(PANEL)
  await ui.press({ key: 'avatar:toggle' })
  await $.ui.focus({ ...FOCUS, element: 'persona:suwan-persona' })
  expect(await $.prompt.compose(COMPOSE)).toEqual(before)
  await ui.unmount()
})

const AUTO = { origin: { kind: 'plugin', name: 'persona-hub' } } as const

test('a switch made elsewhere moves the card to the new setting, wherever the ring rests', async ($, on) => {
  setup(on)
  on('ui.focus', { plugin: '*' }, () => ({}))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  // The set row takes the ring as the pane takes the keyboard.
  await $.ui.focus({ ...FOCUS, ...AUTO, element: 'persona:xiaoke-persona' })
  await $.command.run({ command: 'persona', args: '苏晚', ...RUN })
  expect(await ui.find({ type: 'Text', text: '🌙 苏晚 (示例师姐)' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '○ 预览中（未启用）' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'prompt:0' })).toBeUndefined()
  // A preview, then a switch made elsewhere: the card shows what was set.
  await $.ui.focus({ ...FOCUS, element: 'persona:xiaoke-persona' })
  expect(await ui.find({ type: 'Text', text: '○ 预览中（未启用）' })).toBeDefined()
  await $.command.run({ command: 'persona', args: 'off', ...RUN })
  expect(await ui.find({ type: 'Text', text: '🚫 不使用人设' })).toBeDefined()
  await ui.unmount()
})

test('the arrows step through the gallery rows and hand the key on past its ends', () => {
  const ids = ['xiaoke-persona', 'suwan-persona', 'none']
  expect(galleryStep(ids, 'xiaoke-persona', 'down')).toBe('suwan-persona')
  expect(galleryStep(ids, 'none', 'up')).toBe('suwan-persona')
  expect(galleryStep(ids, 'xiaoke-persona', 'up')).toBeNull()
  expect(galleryStep(ids, 'none', 'down')).toBeNull()
  expect(galleryStep(ids, 'suwan-persona', 'left')).toBeNull()
  expect(galleryStep(ids, 'gone-persona', 'down')).toBeNull()
})

test('a wide panel holds an avatar placeholder to the avatar column, leaving the card its room', async ($, on) => {
  setup(on)
  await openPanel($, on)
  await $.command.run({ command: 'persona', args: '苏晚', ...RUN })
  const ui = await $.ui.mount({ ...PANEL, props: { ...PANEL.props, bodyColumns: 80 } })
  expect((await ui.find({ key: 'avatar:column' }))?.props).toMatchObject({ width: 32 })
  expect(await ui.find({ type: 'Text', text: /🌙 没有可用的头像文件/ })).toBeDefined()
  await ui.unmount()
})

test('a PPM too tall for any Raster shows the placeholder instead of breaking the panel', async ($, on) => {
  setup(on, undefined, undefined, { bytes: { 'personas/xiaoke-persona/avatar/realistic.ppm': ppmBase64(1, 513, () => [10, 20, 30]) } })
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  expect(await ui.find({ type: 'Text', text: /☕ 没有可用的头像文件/ })).toBeDefined()
  await ui.unmount()
})

test('a PNG cut short shows the placeholder, not a broken picture', async ($, on) => {
  setup(on, { settings: { avatarMode: 'image' } }, undefined, { bytes: { 'personas/xiaoke-persona/avatar/realistic.png': PNG.slice(0, 60) } })
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /☕ 没有可用的头像文件/ })).toBeDefined()
  await ui.unmount()
})

test('once the conversation is replaced, the panel reads its figures afresh', async ($, on) => {
  setup(on)
  const summary: SessionMessage[] = [{ role: 'user', text: '摘要', toolUses: [] }]
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 4_000, percent: 2 }, rateLimits: [] } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.compact', () => ({ messages: summary }))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await $.session.measure({ context: { window: 200_000, tokens: 152_000, percent: 76 }, rateLimits: [], changed: ['context'] })
  expect(await ui.find({ type: 'Text', text: /^上下文 .* 76%/ })).toBeDefined()
  await $.session.compact({ trigger: 'manual', messages: summary })
  expect(await ui.find({ type: 'Text', text: /^上下文 .* 2%/ })).toBeDefined()
  await ui.unmount()
})

test('an open panel says the cache went cold when it expires, with no new measure', async ($, on) => {
  const { clock } = setup(on)
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await openPanel($, on)
  const ui = await $.ui.mount(PANEL)
  await $.session.measure({ context: { window: 200_000, tokens: 4_000, percent: 2 }, rateLimits: [], promptCache: { isWarm: true, expiresAt: NOW + 5 * 60_000, ttl: '5m' }, changed: ['promptCache'] })
  expect(await ui.find({ type: 'Text', text: '缓存   预热中，约 5 分钟后过期' })).toBeDefined()
  await clock.advance(6 * 60_000)
  expect(await ui.find({ type: 'Text', text: '缓存   已冷却' })).toBeDefined()
  await ui.unmount()
})
