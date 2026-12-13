import { expect, test } from 'claude-code/testing'
import { openPanel, PANEL, PNG, ppmBase64, RUN, setup } from './support'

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
