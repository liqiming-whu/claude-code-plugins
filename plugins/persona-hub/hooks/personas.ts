// Persona packages and the system prompt section built from them. The package
// layout is dsh-persona-hub's: plugin.json + AGENTS.md (or rules/AGENTS.md) and
// reference images beside them or under assets/. Pure functions only; the
// hooks module reads the files through `$.fs` and hands them here.

export type PersonaManifest = {
  name?: unknown
  displayName?: unknown
  description?: unknown
  emoji?: unknown
}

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

export function buildPersona(input: {
  id: string
  manifest: PersonaManifest
  source: 'builtin' | 'external'
  dir: string
  rulesPath: string
  /** Image file name → absolute path, from the package folder and its assets/. */
  images: Readonly<Record<string, string>>
}): Persona {
  const id = text(input.manifest.name, 80) || input.id
  const displayName = text(input.manifest.displayName, 80) || id
  const picked = pickImages(Object.keys(input.images))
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

export type UsageLike = {
  context?: { percent?: number }
  rateLimits?: readonly { kind: string; percentUsed: number }[]
  cost?: { usd: number }
}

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

export function formatQuota(usage: UsageLike | null, cacheHit: number | null): string | null {
  const parts: string[] = []
  const windows = [...(usage?.rateLimits ?? [])]
    .filter(w => Number.isFinite(w.percentUsed))
    .sort((a, b) => {
      const ia = WINDOW_ORDER.indexOf(a.kind), ib = WINDOW_ORDER.indexOf(b.kind)
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
    })
  for (const w of windows) parts.push(`${WINDOW_LABELS[w.kind] ?? w.kind} ${percent(w.percentUsed)}`)
  // Off a subscription there are no windows: the cost is a local estimate, labelled so.
  if (!windows.length && usage?.cost && Number.isFinite(usage.cost.usd)) parts.push(`费用≈$${usage.cost.usd.toFixed(2)}（估算）`)
  const fill = usage?.context?.percent
  if (typeof fill === 'number' && Number.isFinite(fill)) parts.push(`上下文 ${Math.round(fill)}%`)
  if (cacheHit !== null) parts.push(`缓存 ${cacheHit}%`)
  return parts.length ? `📊 ${parts.join(' · ')}` : null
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
