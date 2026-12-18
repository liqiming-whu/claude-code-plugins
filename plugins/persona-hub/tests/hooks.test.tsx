import type { SessionMessage } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import { tinted } from '../hooks/personas'
import { COMPOSE, PANEL, PICKER, RUN, STATUS_LINE, TURN, setup } from './support'

test('the active persona is appended to the system prompt', async ($, on) => {
  setup(on)
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'You are Claude Code.', scope: 'shared' as const }] }))

  const { sections } = await $.prompt.compose(COMPOSE)
  expect(sections.map(s => s.id)).toEqual(['intro', 'persona-hub:persona'])
  const persona = sections[1]!
  expect(persona.scope).toBe('session')
  expect(persona.text).toContain('# 小克')
  expect(persona.text).toMatch(/参考：`.*xiaoke-persona.realistic\.jpg`/)
  expect(persona.text).toContain('Claude Code 平台适配说明')
})

test('an external persona from ~/.claude/personas is found and localized', async ($, on) => {
  setup(on, { settings: { active: 'suwan-persona' } })
  on('prompt.compose', () => ({ sections: [] }))

  const { sections } = await $.prompt.compose(COMPOSE)
  expect(sections[0]?.text).toContain('# 苏晚')
  expect(sections[0]?.text).toContain('可建议用 `/persona` 命令关闭多余人设')
})

test('bare and teammate prompts stay untouched', async ($, on) => {
  setup(on)
  on('prompt.compose', () => ({ sections: [{ id: 'bare', text: 'x', scope: 'shared' as const }] }))
  const { sections } = await $.prompt.compose({ ...COMPOSE, traits: ['bare'] })
  expect(sections.map(s => s.id)).toEqual(['bare'])
})

test('a switch before the first message applies at once; after it, it waits for /clear', async ($, on) => {
  setup(on)
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))

  const before = await $.command.run({ command: 'persona', args: '苏晚', ...RUN })
  expect(before.text).toContain('从下一条消息起生效')

  await $.prompt.submit({ text: '师姐好', wait: false, origin: { kind: 'composer' } })
  let ui = await $.ui.mount(STATUS_LINE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('🌙 苏晚')
  await ui.unmount()

  const after = await $.command.run({ command: 'persona', args: '小克', ...RUN })
  expect(after.text).toContain('/clear 开始新对话后生效')
  ui = await $.ui.mount(STATUS_LINE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('🌙 苏晚 → ☕ 小克（/clear 后生效）')
  await ui.unmount()
})

test('the status line carries the usage windows, the context fill and the last turn’s cache hits', async ($, on) => {
  setup(on)
  const cleared: (string | undefined)[] = []
  on('command.register', () => ({ value: { command: 'persona' } }))
  on('ui.status', (_, e) => {
    cleared.push(e.text)
    return { value: undefined }
  })
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  // The pinned notice of earlier versions, drawn with a warning mark, is taken down.
  expect(cleared).toEqual([undefined])

  await $.session.measure({
    context: { window: 200_000, percent: 18.4 },
    rateLimits: [
      { kind: 'seven_day', percentUsed: 41 },
      { kind: 'five_hour', percentUsed: 23.5 },
    ],
    changed: ['context', 'rateLimits'],
  })
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 970, cache_creation_input_tokens: 20, model: 'claude-opus-5-5' }
  await $.turn.complete({ ...TURN, usage })
  // A subagent's turn leaves the main conversation's figure alone.
  await $.turn.complete({ ...TURN, turnId: 't2', agentId: 'a1', usage: { ...usage, input_tokens: 1000, cache_read_input_tokens: 0 } })

  let ui = await $.ui.mount(STATUS_LINE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('☕ 小克  │  📊 5h 23.5% · 7d 41% · 上下文 18% · 缓存 97%')
  await ui.unmount()

  // Narrow: the usage segment takes a line of its own instead of being cut.
  ui = await $.ui.mount({ ...STATUS_LINE, props: { ...STATUS_LINE.props, columns: 40 } })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('☕ 小克\n📊 5h 23.5% · 7d 41% · 上下文 18% · 缓存 97%')
  await ui.unmount()

  const off = await $.command.run({ command: 'persona', args: 'quota off', ...RUN })
  expect(off.text).toContain('关闭')
  ui = await $.ui.mount(STATUS_LINE)
  expect((await ui.find({ type: 'Text' }))?.text).toBe('☕ 小克')
  await ui.unmount()
})

test('/persona alone opens a picker; a press switches, closes it and says when it applies', async ($, on) => {
  setup(on)
  const opened: string[] = []
  const closed: string[] = []
  const toasts: string[] = []
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    closed.push(e.id)
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text ?? '')
    return { value: undefined }
  })

  const run = await $.command.run({ command: 'persona', args: '', ...RUN })
  expect(run.text).toContain('↑↓')
  expect(opened).toEqual(['persona-picker'])

  const ui = await $.ui.mount(PICKER)
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(4)
  await ui.press({ key: 'suwan-persona' })
  await ui.unmount()

  expect(closed).toEqual(['persona-picker'])
  expect(toasts.at(-1)).toBe('已切换为 🌙 苏晚。从下一条消息起生效。')
  const list = await $.command.run({ command: 'persona', args: 'list', ...RUN })
  expect(list.text).toContain('新对话使用：🌙 苏晚')
})

test('where no pane can open, /persona alone lists the personas', async ($, on) => {
  setup(on)
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'headless' } }))
  const run = await $.command.run({ command: 'persona', args: '', ...RUN })
  expect(run.text).toContain('可用人设：')
})

test('a dated status badge shows in the status line, the list and the picker, and follows the calendar', async ($, on) => {
  const badged = JSON.stringify({
    name: 'suwan-persona',
    displayName: '苏晚 (示例师姐)',
    emoji: '🌙',
    statusBadge: {
      default: { tone: 'sky', text: '常态在线 · 适合喝口热茶慢慢写代码' },
      schedules: [{ startDay: 5, endDay: 11, tone: 'rose', text: '休整第 {day}/{totalDays} 天（每月 {startDay}–{endDay} 日）· 少派重活' }],
    },
  })
  const { clock, line } = setup(on, { settings: { active: 'suwan-persona' } }, { 'HOME/.claude/personas/suwan-persona/plugin.json': badged })
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  await $.prompt.submit({ text: '师姐好', wait: false, origin: { kind: 'composer' } })
  const status = await $.ui.mount(STATUS_LINE)
  expect(line.last()).toBe(`🌙 苏晚 · ${tinted('休整第 3/7 天', 'rose')}`)
  await status.unmount()

  const list = await $.command.run({ command: 'persona', args: 'list', ...RUN })
  expect(list.text).toContain('      休整第 3/7 天（每月 5–11 日）· 少派重活')

  await $.command.run({ command: 'persona', args: '', ...RUN })
  const picker = await $.ui.mount(PICKER)
  expect((await picker.find({ type: 'Text', text: /^🌙 苏晚：/ }))?.text).toBe('🌙 苏晚：休整第 3/7 天（每月 5–11 日）· 少派重活')
  expect(await picker.find({ type: 'Text', text: /^ {2}休整第 3\/7 天$/ })).toBeDefined()
  await picker.unmount()

  // Past the 11th the default returns, at the next message.
  await clock.set(Date.UTC(2026, 11, 12, 6, 0))
  await $.prompt.submit({ text: '早', wait: false, origin: { kind: 'composer' } })
  const later = await $.ui.mount(STATUS_LINE)
  expect(line.last()).toBe(`🌙 苏晚 · ${tinted('常态在线', 'sky')}`)
  await later.unmount()
})

test('a reload redraws an open picker and console with the package as edited on disk', async ($, on) => {
  const badged = (startDay: number, endDay: number) =>
    JSON.stringify({
      name: 'suwan-persona',
      displayName: '苏晚 (示例师姐)',
      emoji: '🌙',
      statusBadge: {
        default: { tone: 'sky', text: '常态在线 · 适合喝口热茶慢慢写代码' },
        schedules: [{ startDay, endDay, tone: 'rose', text: '休整第 {day}/{totalDays} 天（每月 {startDay}–{endDay} 日）· 少派重活' }],
      },
    })
  const path = 'HOME/.claude/personas/suwan-persona/plugin.json'
  const files: Record<string, string> = { [path]: badged(5, 11) }
  setup(on, { settings: { active: 'suwan-persona' } }, files)
  on('ui.open', () => ({ value: { isPlaced: true } }))

  await $.command.run({ command: 'persona', args: '', ...RUN })
  const picker = await $.ui.mount(PICKER)
  await $.command.run({ command: 'persona', args: 'panel', ...RUN })
  const panel = await $.ui.mount(PANEL)
  const header = async () => (await picker.find({ type: 'Text', text: /^🌙 苏晚：/ }))?.text
  const consoleText = async () => (await panel.findAll({ type: 'Text' })).map(t => t.text ?? '').join('\n')
  expect(await header()).toBe('🌙 苏晚：休整第 3/7 天（每月 5–11 日）· 少派重活')
  expect(await consoleText()).toContain('休整第 3/7 天')

  // The schedule moves on disk while both stay open: the reload reads it again and both redraw.
  files[path] = badged(21, 27)
  await $.command.run({ command: 'persona', args: 'reload', ...RUN })
  expect(await header()).toBe('🌙 苏晚：常态在线 · 适合喝口热茶慢慢写代码')
  expect(await consoleText()).not.toContain('休整')
  await picker.unmount()
  await panel.unmount()
})

test('only a compaction or load that replaces the main conversation applies a waiting switch', async ($, on) => {
  setup(on)
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  const summary: SessionMessage[] = [{ role: 'user', text: '摘要', toolUses: [] }]
  let compacted: { messages: SessionMessage[] } | { skip: string } = { messages: summary }
  on('session.compact', () => compacted)
  // The kit answers a load only with a veto: `{ id }` is the engine's alone.
  on('session.load', () => ({ skip: 'kept' }))
  const status = async () => {
    const ui = await $.ui.mount(STATUS_LINE)
    const text = (await ui.find({ type: 'Text' }))?.text
    await ui.unmount()
    return text
  }

  await $.command.run({ command: 'persona', args: '苏晚', ...RUN })
  await $.prompt.submit({ text: '师姐好', wait: false, origin: { kind: 'composer' } })
  await $.command.run({ command: 'persona', args: '小克', ...RUN })
  const waiting = '🌙 苏晚 → ☕ 小克（/clear 后生效）'
  expect(await status()).toBe(waiting)

  // A subagent's compaction, a precompute, a vetoed compaction and a vetoed load leave the conversation as it was.
  await $.session.compact({ trigger: 'auto', agentId: 'a1', messages: summary })
  await $.session.compact({ trigger: 'precompute', messages: summary })
  compacted = { skip: 'a hook kept it' }
  await $.session.compact({ trigger: 'manual', messages: summary })
  await $.session.load({ id: 'other' })
  expect(await status()).toBe(waiting)

  // The main conversation's own compaction applies it.
  compacted = { messages: summary }
  await $.session.compact({ trigger: 'auto', messages: summary })
  expect(await status()).not.toContain('/clear 后生效')
})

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
