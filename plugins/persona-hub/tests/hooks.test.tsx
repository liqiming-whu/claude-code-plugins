import { expect, mock, test } from 'claude-code/testing'
import { tinted } from '../hooks/personas'
import type { On } from 'claude-code'

// A tiny file system beneath the plugin: the built-in package and one external one.
const FILES: Record<string, string> = {
  'personas/xiaoke-persona/plugin.json': JSON.stringify({ name: 'xiaoke-persona', displayName: '小克 (Claude 大小姐拍档)', emoji: '☕' }),
  'personas/xiaoke-persona/AGENTS.md': '# 小克\n参考：`{{REALISTIC_IMAGE_PATH}}`',
  'HOME/.claude/personas/suwan-persona/plugin.json': JSON.stringify({ name: 'suwan-persona', displayName: '苏晚 (示例师姐)', emoji: '🌙' }),
  'HOME/.claude/personas/suwan-persona/AGENTS.md': '# 苏晚\n可建议在 DSH 人设控制台中关闭多余人设',
}
const DIRS: Record<string, { name: string; kind: 'file' | 'dir' }[]> = {
  personas: [{ name: 'xiaoke-persona', kind: 'dir' }],
  'personas/xiaoke-persona': [{ name: 'plugin.json', kind: 'file' }, { name: 'AGENTS.md', kind: 'file' }, { name: 'realistic.jpg', kind: 'file' }],
  'HOME/.claude/personas': [{ name: 'suwan-persona', kind: 'dir' }, { name: 'notes', kind: 'dir' }],
  'HOME/.claude/personas/suwan-persona': [{ name: 'plugin.json', kind: 'file' }, { name: 'AGENTS.md', kind: 'file' }],
}

/** Paths arrive absolute: keep what follows the plugin root, or the home folder as HOME/. */
function key(path: string): string {
  const p = path.replace(/\\/g, '/')
  const root = p.indexOf('/persona-hub/')
  if (root >= 0) return p.slice(root + '/persona-hub/'.length)
  const home = p.indexOf('/HOME/')
  return home >= 0 ? `HOME/${p.slice(home + '/HOME/'.length)}` : p
}

function fakeFs(on: On, overrides: Record<string, string> = {}) {
  on('fs.read', (_, e) => {
    const text = overrides[key(e.path)] ?? FILES[key(e.path)]
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text }
  })
  on('fs.exists', (_, e) => ({ value: key(e.path) in FILES }))
  on('fs.list', (_, e) => {
    const entries = DIRS[key(e.path ?? '')]
    if (!entries) throw new Error(`ENOENT ${e.path}`)
    return { value: entries.map(entry => ({ ...entry, size: 0, mtimeMs: 0, isLink: false })) }
  })
}

/**
 * Stands for the engine beneath the status line: it keeps the text it is
 * handed, colour escapes and all, and draws it without them.
 */
function engineStatusLine(on: On) {
  const handed: (string | null)[] = []
  on('ui.render', { component: 'StatusLine' }, ($, e) => {
    handed.push(e.props.text)
    const { Text } = $.ui.resolve(e)
    // eslint-disable-next-line no-control-regex
    return <Text>{(e.props.text ?? '').replace(/\x1b\[[0-9;]*m/g, '')}</Text>
  })
  return { last: () => handed.at(-1) }
}

const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const
const COMPOSE = { model: 'claude-opus-5-5', promptModel: 'claude-opus-5-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] } as const
const STATUS_LINE = {
  plugin: 'persona-hub',
  surface: 'terminal',
  component: 'StatusLine',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 200 },
} as const
const PICKER = {
  plugin: 'persona-hub',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'persona-picker',
  props: { title: '选择人设', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const
const TURN = { answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

// 2026-12-07 06:00 UTC: the 7th on every calendar from UTC-6 to UTC+14.
const NOW = Date.UTC(2026, 11, 7, 6, 0)

function setup(on: On, store?: Record<string, unknown>, files?: Record<string, string>) {
  mock.store(on, store)
  mock.env(on, { USERPROFILE: '/x/HOME' })
  fakeFs(on, files)
  const line = engineStatusLine(on)
  return { clock: mock.clock(on, { now: NOW }), line }
}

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
  expect(await ui.findAll({ type: 'Button' })).toHaveLength(3)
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
