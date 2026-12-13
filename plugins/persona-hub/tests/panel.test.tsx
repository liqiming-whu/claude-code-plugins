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
