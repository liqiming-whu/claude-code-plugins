// Persona packages and the system prompt section built from them. The package
// layout is dsh-persona-hub's: plugin.json + AGENTS.md (or rules/AGENTS.md) and
// reference images beside them or under assets/. Pure functions only; the
// hooks module reads the files through `$.fs` and hands them here.

import type { PersonaHubUsage } from '../types'
import { secondaryLabelOf, type AvatarVariant } from './avatar'

export type PersonaManifest = {
  name?: unknown
  displayName?: unknown
  description?: unknown
  emoji?: unknown
  /** dsh-persona-hub 1.11's dated status line: `{ default, schedules }`, read by resolveStatusBadge. */
  statusBadge?: unknown
  /** Openers the panel offers to put in the input box. */
  suggestedPrompts?: unknown
}

/** A reference image's avatar files under the package's avatar/ (scripts/make_avatars.py). */
export type AvatarFiles = { ppm: string | null; png: string | null }

export type Persona = {
  id: string
  displayName: string
  /** What the status line and `/persona <name>` use: the display name up to its first space or bracket. */
  shortName: string
  description: string
  emoji: string
  source: 'builtin' | 'external'
  dir: string
  rulesPath: string
  realisticPath: string | null
  secondaryPath: string | null
  /** Every image file of the package by file name, for repairing stale paths in the rules. */
  images: Readonly<Record<string, string>>
  /** The manifest's `statusBadge`, as written; it is resolved for a date when shown. */
  badgeConfig: unknown
  suggestedPrompts: readonly string[]
  /** The avatar files of each reference image; null where the script has not made one. */
  avatar: Readonly<Record<AvatarVariant, AvatarFiles>>
  /** What the panel calls the second image ('' without one). */
  secondaryLabel: string
}

const IMAGE_RE = /\.(?:png|jpe?g|webp|gif)$/i
const text = (value: unknown, max = 200) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export function joinPath(base: string, ...parts: string[]): string {
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/'
  return [base.replace(/[\\/]+$/, ''), ...parts].join(sep)
}

export function shortNameOf(displayName: string, id: string): string {
  return displayName.split(/[\s(（]/)[0]?.trim() || id.replace(/-persona$/, '')
}

/** Choose the reference images from a package's file names (logo and *original* excluded, as DSH did). */
export function pickImages(files: readonly string[]): { realistic: string | null; secondary: string | null } {
  const images = files.filter(f => IMAGE_RE.test(f))
  const find = (stems: string[]) => images.find(f => stems.some(stem => f.toLowerCase().startsWith(`${stem}.`))) ?? null
  const others = images.filter(f => !/^logo\./i.test(f) && !/original/i.test(f))
  const realistic = find(['realistic']) ?? others[0] ?? null
  const secondary = find(['anime', 'secondary']) ?? others.find(f => f !== realistic) ?? null
  return { realistic, secondary }
}

/** A manifest's suggested prompts: strings only, spaces collapsed, at most three of 200 characters. */
export function cleanPrompts(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.replace(/\s+/g, ' ').trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 3)
}

export function buildPersona(input: {
  id: string
  manifest: PersonaManifest
  source: 'builtin' | 'external'
  dir: string
  rulesPath: string
  /** Image file name → absolute path, from the package folder and its assets/. */
  images: Readonly<Record<string, string>>
  /** File name → absolute path, from the package's avatar/ folder. */
  avatarFiles?: Readonly<Record<string, string>>
}): Persona {
  const id = text(input.manifest.name, 80) || input.id
  const displayName = text(input.manifest.displayName, 80) || id
  const picked = pickImages(Object.keys(input.images))
  const files = input.avatarFiles ?? {}
  const avatarOf = (variant: AvatarVariant): AvatarFiles => ({ ppm: files[`${variant}.ppm`] ?? null, png: files[`${variant}.png`] ?? null })
  return {
    id,
    displayName,
    shortName: shortNameOf(displayName, id),
    description: text(input.manifest.description, 400),
    emoji: text(input.manifest.emoji, 8) || '🎭',
    source: input.source,
    dir: input.dir,
    rulesPath: input.rulesPath,
    realisticPath: picked.realistic ? input.images[picked.realistic] ?? null : null,
    secondaryPath: picked.secondary ? input.images[picked.secondary] ?? null : null,
    images: input.images,
    badgeConfig: input.manifest.statusBadge ?? null,
    suggestedPrompts: cleanPrompts(input.manifest.suggestedPrompts),
    avatar: { realistic: avatarOf('realistic'), secondary: avatarOf('secondary') },
    secondaryLabel: secondaryLabelOf(picked.secondary),
  }
}

/** Exact id, id without `-persona`, short name, then a unique part of the display name. */
export function matchPersona(list: readonly Persona[], query: string): Persona | Persona[] | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const exact = list.find(p => p.id.toLowerCase() === q || p.id.toLowerCase() === `${q}-persona` || p.shortName.toLowerCase() === q)
  if (exact) return exact
  const partial = list.filter(p => p.displayName.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
  if (partial.length === 1) return partial[0]!
  return partial.length ? partial : null
}

/**
 * Platform words in rules written for DSH or Antigravity, said the Claude
 * Code way. Only names change; the author's behavioural sentences stay.
 */
export function localizeWording(markdown: string): string {
  return markdown
    .replace(/（如全局\s*DSH 全局系统指令\s*或默认系统指令）/g, '（即 Claude Code 的默认系统指令）')
    .replace(/DSH 全局系统指令|DSH 全局基础风格/g, 'Claude Code 默认系统指令与基础风格')
    .replace(/`GEMINI\.md`/g, 'Claude Code 默认系统指令')
    .replace(/在\s*(?:DSH\s*)?人设控制台\s*中?\s*(切换|关闭)/g, '用 `/persona` 命令$1')
    .replace(/(?:DSH\s*)?人设控制台|Customizations/g, '`/persona` 命令')
    .replace(/若控制台已选第二参考图，或/g, '若')
    .replace(/`?image-generator`?\s*(?:子智能体)?/g, '当前会话可用的生图能力')
}

/** An inline-code path into some machine's assets/ folder points at this package's copy instead. */
export function localizeAssetPathRefs(markdown: string, images: Readonly<Record<string, string>>): string {
  return markdown.replace(/`([^`\n]+)`/g, (whole, span: string) => {
    if (!/assets[\\/]/i.test(span)) return whole
    const base = span.trim().split(/[\\/]/).pop() ?? ''
    const local = images[base]
    return local ? `\`${local}\`` : whole
  })
}

export function renderPersonaPrompt(persona: Persona, rawMarkdown: string): string {
  let content = rawMarkdown
    .replace(/\{\{REALISTIC_IMAGE_PATH\}\}/g, persona.realisticPath ?? '（当前未内置写实参考图）')
    .replace(/\{\{SECONDARY_IMAGE_PATH\}\}/g, persona.secondaryPath ?? '（当前未内置第二参考图）')
  content = localizeWording(localizeAssetPathRefs(content, persona.images))

  const footer = [
    '',
    '## Claude Code 平台适配说明（persona-hub 插件追加）',
    `- **当前激活人设**：${persona.displayName}（\`${persona.id}\`）。用户用 \`/persona\` 命令切换或停用人设，新的对话（\`/clear\`）开始后生效。`,
  ]
  const refs = [
    persona.realisticPath && `主参考 \`${persona.realisticPath}\``,
    persona.secondaryPath && `第二参考 \`${persona.secondaryPath}\``,
  ].filter(Boolean)
  if (refs.length) {
    footer.push(`- **参考图本地路径**：${refs.join('；')}。需要核对外貌细节时，可以用读取文件的工具直接查看这些图片。`)
  }
  footer.push(
    '- **生图能力**：Claude Code 本身没有生图工具。只有当前会话确实提供了生图类工具（例如用户接入的 MCP 服务）时，才执行本人设中的自拍、生活照与插画条款；否则一律按“没有可用生图工具”的分支处理，不得声称已经生成或发送了图片。',
    '- **人设的范围**：人设只决定语气、称呼与互动方式。编写代码、运行命令、修改文件时，仍完整遵守 Claude Code 的工具使用、安全与确认规则；技术内容的准确与清晰优先于角色表现。',
  )
  return `${content.trimEnd()}\n${footer.join('\n')}`
}

// ---- Status line -----------------------------------------------------------
// The usage segment: the subscription's rate-limit windows (else the session's
// cost estimate), the context window's fill, and the last turn's cache hits.

export type UsageLike = PersonaHubUsage
type RateWindow = NonNullable<UsageLike['rateLimits']>[number]

export type TokenUsage = {
  input_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

const WINDOW_LABELS: Readonly<Record<string, string>> = { five_hour: '5h', seven_day: '7d', spend_limit: '限额' }
const WINDOW_ORDER = ['five_hour', 'seven_day']
const percent = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`

/** Share of a turn's input the prompt cache served; null when the turn read no input. */
export function cacheHitPercent(usage: TokenUsage | undefined): number | null {
  if (!usage) return null
  const read = usage.cache_read_input_tokens || 0
  const total = read + (usage.cache_creation_input_tokens || 0) + (usage.input_tokens || 0)
  return total > 0 ? Math.round((read / total) * 100) : null
}

/** The windows with a reading: 5h, then 7d, then the rest. */
function sortedWindows(usage: UsageLike | null): RateWindow[] {
  const rank = (kind: string) => {
    const i = WINDOW_ORDER.indexOf(kind)
    return i < 0 ? 99 : i
  }
  return [...(usage?.rateLimits ?? [])].filter(w => Number.isFinite(w.percentUsed)).sort((a, b) => rank(a.kind) - rank(b.kind))
}

const windowText = (w: RateWindow) => `${WINDOW_LABELS[w.kind] ?? w.kind} ${percent(w.percentUsed)}`

export function formatQuota(usage: UsageLike | null, cacheHit: number | null): string | null {
  const parts: string[] = []
  const windows = sortedWindows(usage)
  for (const w of windows) parts.push(windowText(w))
  // Off a subscription there are no windows: the cost is a local estimate, labelled so.
  if (!windows.length && usage?.cost && Number.isFinite(usage.cost.usd)) parts.push(`费用≈$${usage.cost.usd.toFixed(2)}（估算）`)
  const fill = usage?.context?.percent
  if (typeof fill === 'number' && Number.isFinite(fill)) parts.push(`上下文 ${Math.round(fill)}%`)
  if (cacheHit !== null) parts.push(`缓存 ${cacheHit}%`)
  return parts.length ? `📊 ${parts.join(' · ')}` : null
}

// ---- Panel figures ---------------------------------------------------------

/** The figures the panel draws, taken from a usage reading; the rest (a context breakdown) stays behind. */
export function usageOf(u: {
  context?: { percent?: number; tokens?: number; window?: number }
  rateLimits?: readonly { kind: string; percentUsed: number; resetsAt?: string }[]
  cost?: { usd: number }
  promptCache?: { isWarm: boolean; expiresAt?: number }
}): UsageLike {
  const out: UsageLike = {}
  if (u.context) {
    const { percent: share, tokens, window: size } = u.context
    out.context = {
      ...(share !== undefined ? { percent: share } : {}),
      ...(tokens !== undefined ? { tokens } : {}),
      ...(size !== undefined ? { window: size } : {}),
    }
  }
  if (u.rateLimits) out.rateLimits = u.rateLimits.map(w => ({ kind: w.kind, percentUsed: w.percentUsed, ...(w.resetsAt !== undefined ? { resetsAt: w.resetsAt } : {}) }))
  if (u.cost) out.cost = { usd: u.cost.usd }
  if (u.promptCache) out.promptCache = { isWarm: u.promptCache.isWarm, ...(u.promptCache.expiresAt !== undefined ? { expiresAt: u.promptCache.expiresAt } : {}) }
  return out
}

/** A bar of `width` cells for a share out of 100. */
export function meterBar(value: number, width = 10): string {
  const filled = Math.round((Math.min(100, Math.max(0, value)) / 100) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

export function compactTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`
  return `${(n / 1_000_000).toFixed(1)}M`
}

/** Parts joined by ` · `; after a closing full-width bracket the dot needs no space before it. */
const joinParts = (parts: readonly string[]) => parts.reduce((all, part) => (all ? `${all}${all.endsWith('）') ? '· ' : ' · '}${part}` : part), '')
const pad2 = (n: number) => String(n).padStart(2, '0')

/** When a window resets, on the local calendar: the time alone today, the date before it otherwise. */
function resetText(iso: string | undefined, nowMs: number, offsetMinutes: number): string {
  const at = iso === undefined ? NaN : Date.parse(iso)
  if (!Number.isFinite(at)) return ''
  const local = new Date(at + offsetMinutes * 60_000)
  const time = `${pad2(local.getUTCHours())}:${pad2(local.getUTCMinutes())}`
  const day = calendarDate(at, offsetMinutes)
  const today = calendarDate(nowMs, offsetMinutes)
  const isToday = day.year === today.year && day.month === today.month && day.day === today.day
  return `（${isToday ? time : `${day.month}月${day.day}日 ${time}`} 重置）`
}

/** The panel's session lines; a figure the engine has not given leaves its part, or its whole line, out. */
export function formatStatsLines(
  input: { model: string | null; turns: number | null; usage: UsageLike | null; cacheHit: number | null },
  nowMs: number,
  offsetMinutes: number,
): string[] {
  const lines: string[] = []
  const add = (label: string, parts: string[]) => {
    if (parts.length) lines.push(`${label}${joinParts(parts)}`)
  }
  add('会话   ', [input.model ?? '', input.turns !== null ? `第 ${input.turns} 轮` : ''].filter(Boolean))

  const context = input.usage?.context
  if (typeof context?.percent === 'number' && Number.isFinite(context.percent)) {
    const size = typeof context.tokens === 'number' && typeof context.window === 'number' ? `（${compactTokens(context.tokens)} / ${compactTokens(context.window)}）` : ''
    lines.push(`上下文 ${meterBar(context.percent)} ${Math.round(context.percent)}%${size}`)
  }

  const cache = input.usage?.promptCache
  const cacheParts: string[] = []
  if (input.cacheHit !== null) cacheParts.push(`${input.cacheHit}%`)
  // Warm is as measured; past its expiry the cache has cooled since.
  const expired = typeof cache?.expiresAt === 'number' && cache.expiresAt <= nowMs
  if (cache && (!cache.isWarm || expired)) cacheParts.push('已冷却')
  else if (cache && typeof cache.expiresAt === 'number') cacheParts.push(`预热中，约 ${Math.max(1, Math.round((cache.expiresAt - nowMs) / 60_000))} 分钟后过期`)
  else if (cache) cacheParts.push('预热中')
  add('缓存   ', cacheParts)

  const windows = sortedWindows(input.usage)
  if (windows.length) add('额度   ', windows.map(w => `${windowText(w)}${resetText(w.resetsAt, nowMs, offsetMinutes)}`))
  else if (input.usage?.cost && Number.isFinite(input.usage.cost.usd)) lines.push(`费用   ≈$${input.usage.cost.usd.toFixed(2)}（估算）`)
  return lines
}

const SEPARATOR = '  │  '

/** Terminal columns a string takes: CJK and emoji two, joiners and variation selectors none. */
export function displayWidth(text: string): number {
  let width = 0
  // eslint-disable-next-line no-control-regex
  for (const ch of text.replace(/\x1b\[[0-9;]*m/g, '')) {
    const cp = ch.codePointAt(0)!
    if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0x300 && cp <= 0x36f)) continue
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf)
    width += wide ? 2 : 1
  }
  return width
}

/**
 * Our segment after whatever the status line already holds: on its last line
 * while it fits in `columns`, else on a line of its own, so the row's edge
 * never cuts it.
 */
export function appendSegment(text: string | null | undefined, segment: string, columns = Infinity): string {
  if (!text) return segment
  const last = text.slice(text.lastIndexOf('\n') + 1)
  if (!last) return `${text}${segment}`
  const fits = displayWidth(last) + displayWidth(SEPARATOR) + displayWidth(segment) <= columns
  return fits ? `${text}${SEPARATOR}${segment}` : `${text}\n${segment}`
}

// ---- Status badges ---------------------------------------------------------
// A port of dsh-persona-hub 1.11.2's declarative badge: a default line and
// dated schedules in plugin.json. `startDay > endDay` runs into the next
// month, `month` names the starting month, a start the month lacks skips that
// month, and an end past the month's last day stops there.

export type BadgeTone = 'indigo' | 'amber' | 'rose' | 'sky' | 'emerald'
export type PersonaBadge = { tone: BadgeTone; text: string }
export type CalendarDate = { year: number; month: number; day: number }

/** The base colours of DSH's badge tones. */
export const BADGE_COLORS: Readonly<Record<BadgeTone, string>> = {
  indigo: '#6366f1', amber: '#f59e0b', rose: '#f43f5e', sky: '#0ea5e9', emerald: '#10b981',
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const toneOf = (value: unknown, fallback: BadgeTone): BadgeTone => (typeof value === 'string' && value in BADGE_COLORS ? (value as BadgeTone) : fallback)
/** Month 0 is the previous December and 13 the next January: Date.UTC carries the year. */
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate()
const dayOfMonth = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31 ? value : null)

/** The calendar date at `offsetMinutes` east of UTC. */
export function calendarDate(nowMs: number, offsetMinutes: number): CalendarDate {
  const d = new Date(nowMs + offsetMinutes * 60_000)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() }
}

/** Where `date` falls in a schedule, or null outside it. */
export function matchSchedule(rule: Record<string, unknown>, date: CalendarDate): { day: number; totalDays: number; startDay: number; endDay: number } | null {
  const startDay = dayOfMonth(rule.startDay)
  const endDay = dayOfMonth(rule.endDay)
  if (startDay === null || endDay === null) return null
  const ruleMonth = rule.month === undefined || rule.month === null ? null : rule.month
  if (ruleMonth !== null && !(typeof ruleMonth === 'number' && Number.isInteger(ruleMonth) && ruleMonth >= 1 && ruleMonth <= 12)) return null

  const wraps = startDay > endDay
  const inFollowingMonth = wraps && date.day <= endDay
  const startMonth = inFollowingMonth ? date.month - 1 : date.month
  if (ruleMonth !== null && ruleMonth !== (startMonth || 12)) return null
  const startLength = daysInMonth(date.year, startMonth)
  if (startDay > startLength) return null

  const lastDay = Math.min(endDay, wraps ? daysInMonth(date.year, startMonth + 1) : startLength)
  // Both halves count from the first of the starting month, whatever today's month.
  const position = inFollowingMonth ? startLength + date.day : date.day
  const lastPosition = wraps ? startLength + lastDay : lastDay
  if (position < startDay || position > lastPosition) return null
  return { day: position - startDay + 1, totalDays: lastPosition - startDay + 1, startDay, endDay: lastDay }
}

function fillTemplate(template: string, values: Readonly<Record<string, number | undefined>>): string {
  return template.replace(/\{(day|totalDays|startDay|endDay|dayOfMonth|month)\}/g, (whole, key: string) => {
    const value = values[key]
    return value === undefined ? whole : String(value)
  })
}

/**
 * The badge a manifest's `statusBadge` gives on `date`: the first schedule that
 * covers it, else the default, else none. Claude Code has no preferred image
 * mode, so `secondaryText` is never chosen over `text`.
 */
export function resolveStatusBadge(config: unknown, date: CalendarDate): PersonaBadge | null {
  if (!isRecord(config)) return null
  const fallback = isRecord(config.default) ? config.default : null
  const defaultTone = toneOf(fallback?.tone, 'emerald')
  const common = { dayOfMonth: date.day, month: date.month }
  for (const rule of Array.isArray(config.schedules) ? config.schedules : []) {
    if (!isRecord(rule) || typeof rule.text !== 'string' || !rule.text.trim()) continue
    const matched = matchSchedule(rule, date)
    if (matched) return { tone: toneOf(rule.tone, defaultTone), text: fillTemplate(rule.text.trim(), { ...common, ...matched }) }
  }
  if (fallback && typeof fallback.text === 'string' && fallback.text.trim()) {
    return { tone: defaultTone, text: fillTemplate(fallback.text.trim(), common) }
  }
  return null
}

/** The badge's lead for the status line: the part before its first ` · `, a closing （…） dropped. */
export function shortBadge(text: string): string {
  const lead = text.split(/\s*·\s*/)[0] ?? ''
  return lead.replace(/（[^（）]*）$/, '').trim() || lead.trim()
}

/** Text in a tone's colour for an SGR-capable status line; the line's width count skips the escapes. */
export function tinted(text: string, tone: BadgeTone): string {
  const hex = BADGE_COLORS[tone]
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  return `\x1b[38;2;${r};${g};${b}m${text}\x1b[39m`
}
