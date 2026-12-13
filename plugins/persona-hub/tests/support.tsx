// What the persona-hub tests share: a tiny file system beneath the plugin, the
// engine's status line, the inputs the engine passes, and the setup each test runs.

import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { encodeBase64 } from '../hooks/avatar'

// A tiny file system beneath the plugin: the built-in package and one external one.
export const FILES: Record<string, string> = {
  'personas/xiaoke-persona/plugin.json': JSON.stringify({
    name: 'xiaoke-persona',
    displayName: '小克 (Claude 大小姐拍档)',
    emoji: '☕',
    suggestedPrompts: ['日安小克，今天我们准备攻克哪座高山？', '帮我审视一下这段代码的架构够不够优雅？'],
  }),
  'personas/xiaoke-persona/AGENTS.md': '# 小克\n参考：`{{REALISTIC_IMAGE_PATH}}`',
  'HOME/.claude/personas/suwan-persona/plugin.json': JSON.stringify({ name: 'suwan-persona', displayName: '苏晚 (示例师姐)', emoji: '🌙' }),
  'HOME/.claude/personas/suwan-persona/AGENTS.md': '# 苏晚\n可建议在 DSH 人设控制台中关闭多余人设',
}
export const DIRS: Record<string, { name: string; kind: 'file' | 'dir' }[]> = {
  personas: [{ name: 'xiaoke-persona', kind: 'dir' }],
  'personas/xiaoke-persona': [
    { name: 'plugin.json', kind: 'file' },
    { name: 'AGENTS.md', kind: 'file' },
    { name: 'realistic.jpg', kind: 'file' },
    { name: 'anime.jpg', kind: 'file' },
    { name: 'avatar', kind: 'dir' },
  ],
  'personas/xiaoke-persona/avatar': [
    { name: 'realistic.ppm', kind: 'file' },
    { name: 'realistic.png', kind: 'file' },
    { name: 'secondary.ppm', kind: 'file' },
  ],
  'HOME/.claude/personas': [{ name: 'suwan-persona', kind: 'dir' }, { name: 'notes', kind: 'dir' }],
  'HOME/.claude/personas/suwan-persona': [{ name: 'plugin.json', kind: 'file' }, { name: 'AGENTS.md', kind: 'file' }],
}

/** A binary PPM of `width`×`height`, each pixel from `pixel`, as base64. */
export function ppmBase64(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): string {
  const header = Array.from(`P6\n${width} ${height}\n255\n`, c => c.charCodeAt(0))
  const data: number[] = []
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.push(...pixel(x, y))
  return encodeBase64(Uint8Array.from([...header, ...data]))
}

/** A PNG's signature and whole IHDR chunk, 256×384: what the engine checks before it draws one. */
export const PNG = encodeBase64(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0x80, 8, 2, 0, 0, 0, 0xcd, 0xa0, 0x2b, 0xe9]))

/** The files read as bytes, base64, by the same keys as FILES. */
export const BYTES: Record<string, string> = {
  'personas/xiaoke-persona/avatar/realistic.ppm': ppmBase64(64, 96, (x, y) => [x * 4, y * 2, 128]),
  'personas/xiaoke-persona/avatar/realistic.png': PNG,
  'personas/xiaoke-persona/avatar/secondary.ppm': ppmBase64(4, 2, () => [200, 100, 50]),
}

/** Paths arrive absolute: keep what follows the plugin root, or the home folder as HOME/. */
export function key(path: string): string {
  const p = path.replace(/\\/g, '/')
  const root = p.indexOf('/persona-hub/')
  if (root >= 0) return p.slice(root + '/persona-hub/'.length)
  const home = p.indexOf('/HOME/')
  return home >= 0 ? `HOME/${p.slice(home + '/HOME/'.length)}` : p
}

export function fakeFs(on: On, overrides: Record<string, string> = {}, bytes: Record<string, string> = {}) {
  on('fs.read', (_, e) => {
    if (e.as === 'bytes') {
      const base64 = bytes[key(e.path)] ?? BYTES[key(e.path)]
      if (base64 === undefined) throw new Error(`ENOENT ${e.path}`)
      return { value: { base64 } }
    }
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
export function engineStatusLine(on: On) {
  const handed: (string | null)[] = []
  on('ui.render', { component: 'StatusLine' }, ($, e) => {
    handed.push(e.props.text)
    const { Text } = $.ui.resolve(e)
    // eslint-disable-next-line no-control-regex
    return <Text>{(e.props.text ?? '').replace(/\x1b\[[0-9;]*m/g, '')}</Text>
  })
  return { last: () => handed.at(-1) }
}

export const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const
export const COMPOSE = { model: 'claude-opus-5-5', promptModel: 'claude-opus-5-5', surfaces: ['terminal'], tools: [], outputStyle: null, traits: [] } as const
export const STATUS_LINE = {
  plugin: 'persona-hub',
  surface: 'terminal',
  component: 'StatusLine',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 200 },
} as const
export const PICKER = {
  plugin: 'persona-hub',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'persona-picker',
  props: { title: '选择人设', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const
export const PANEL = {
  plugin: 'persona-hub',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'persona-panel',
  props: { title: '人设控制台', isFocused: true, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
export const TURN = { answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

// 2026-12-07 06:00 UTC: the 7th on every calendar from UTC-6 to UTC+14.
export const NOW = Date.UTC(2026, 11, 7, 6, 0)

export function setup(
  on: On,
  store?: Record<string, unknown>,
  files?: Record<string, string>,
  extra: { env?: Record<string, string>; bytes?: Record<string, string> } = {},
) {
  mock.store(on, store)
  mock.env(on, { USERPROFILE: '/x/HOME', ...extra.env })
  fakeFs(on, files, extra.bytes)
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.turns', () => ({ value: 3 }))
  const line = engineStatusLine(on)
  return { clock: mock.clock(on, { now: NOW }), line }
}

/** Opens the panel as the person's `/persona panel` does, on a surface that places panes. */
export async function openPanel($: Engine, on: On): Promise<void> {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  await $.command.run({ command: 'persona', args: 'panel', ...RUN })
}
