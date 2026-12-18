import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderInput, Timer } from 'claude-code'

import {
  AVATAR_MODES,
  avatarModeFor,
  decodeBase64,
  imageBox,
  parsePpm,
  pixelAvatar,
  pngSize,
  type AvatarMode,
  type AvatarVariant,
  type Pixels,
} from './avatar'
import { drawPanel, fillRefusalText, galleryStep, type PanelActions, type PanelAvatar, type PanelRow, type PanelView } from './panel'
import {
  BADGE_COLORS,
  appendSegment,
  buildPersona,
  cacheHitPercent,
  calendarDate,
  formatQuota,
  formatStatsLines,
  usageOf,
  joinPath,
  matchPersona,
  renderPersonaPrompt,
  resolveStatusBadge,
  shortBadge,
  tinted,
  type PersonaBadge,
  type Persona,
  type PersonaManifest,
  type UsageLike,
} from './personas'

type $ = EngineInterface

type Settings = {
  /** The persona id new conversations use, or 'none'. */
  active: string
  /** Where external `*-persona` packages live; '' means ~/.claude/personas. */
  externalDir: string
  /** Whether the status line shows the usage segment. */
  showQuota: boolean
  /** How the panel draws an avatar: by the surface (auto), as pixels, or as a picture. */
  avatarMode: AvatarMode
}

const DEFAULTS: Settings = { active: 'xiaoke-persona', externalDir: '', showQuota: true, avatarMode: 'auto' }
const SECTION_ID = 'persona-hub:persona'
const PICKER = 'persona-picker'
const PANEL = 'persona-panel'
const IMAGE_RE = /\.(?:png|jpe?g|webp|gif)$/i

const statusAtom = atom({ plugin: 'persona-hub', key: 'status' } as const, null)
const quotaAtom = atom({ plugin: 'persona-hub', key: 'quota' } as const, null)
const previewAtom = atom({ plugin: 'persona-hub', key: 'preview' } as const, null)
const variantAtom = atom({ plugin: 'persona-hub', key: 'variant' } as const, 'realistic')
const statsAtom = atom({ plugin: 'persona-hub', key: 'stats' } as const, null)
const revisionAtom = atom({ plugin: 'persona-hub', key: 'revision' } as const, 0)

let catalog: Persona[] | null = null
let rendered: { id: string; text: string } | null = null
/**
 * The persona the running conversation's system prompt carries: an id, '' for
 * none, undefined before its first message. A section is fixed for a whole
 * conversation, so a switch shows as pending until /clear or a compaction.
 */
let threadPersona: string | undefined
let lastUsage: UsageLike | null = null
let lastCacheHit: number | null = null
/** A whole PNG, as base64, with the size its IHDR gives. */
type PngFile = { base64: string; width: number; height: number }
/** Avatar files by path, read once: a PPM's pixels or a whole PNG; null for one missing or unusable. */
const ppmCache = new Map<string, Pixels | null>()
const pngCache = new Map<string, PngFile | null>()
/** The panel element the ring rests on, as the last move there left it. */
let panelRing: string | null = null
/** A fresh reading at the moment a warm cache would cool, which no measure announces. */
let cacheTimer: Timer | null = null
/** The variables that say whether this terminal draws pictures, read once a session. */
let terminalEnvCache: Record<string, string | undefined> | null = null

async function readSettings($: $): Promise<Settings> {
  const raw = (await $.store.get('settings')) as Partial<Settings> | undefined
  return {
    active: typeof raw?.active === 'string' && raw.active.trim() ? raw.active.trim() : DEFAULTS.active,
    externalDir: typeof raw?.externalDir === 'string' ? raw.externalDir.trim() : DEFAULTS.externalDir,
    showQuota: typeof raw?.showQuota === 'boolean' ? raw.showQuota : DEFAULTS.showQuota,
    avatarMode: AVATAR_MODES.includes(raw?.avatarMode as AvatarMode) ? (raw?.avatarMode as AvatarMode) : DEFAULTS.avatarMode,
  }
}

async function externalDirOf($: $, s: Settings): Promise<string> {
  if (s.externalDir) return s.externalDir
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? ''
  return home ? joinPath(home, '.claude', 'personas') : ''
}

async function listNames($: $, dir: string): Promise<string[]> {
  try {
    return (await $.fs.list(dir)).filter(entry => entry.kind === 'file').map(entry => entry.name)
  } catch {
    return []
  }
}

async function scanPackage($: $, dir: string, folderName: string, source: Persona['source']): Promise<Persona | null> {
  let manifest: PersonaManifest
  try {
    manifest = JSON.parse(String(await $.fs.read(joinPath(dir, 'plugin.json'))))
  } catch {
    return null
  }
  const flat = joinPath(dir, 'AGENTS.md')
  const nested = joinPath(dir, 'rules', 'AGENTS.md')
  const rulesPath = (await $.fs.exists(flat)) ? flat : (await $.fs.exists(nested)) ? nested : null
  if (!rulesPath) return null

  const images: Record<string, string> = {}
  for (const name of await listNames($, joinPath(dir, 'assets'))) if (IMAGE_RE.test(name)) images[name] = joinPath(dir, 'assets', name)
  for (const name of await listNames($, dir)) if (IMAGE_RE.test(name)) images[name] = joinPath(dir, name)
  const avatarFiles: Record<string, string> = {}
  for (const name of await listNames($, joinPath(dir, 'avatar'))) avatarFiles[name] = joinPath(dir, 'avatar', name)

  return buildPersona({ id: folderName, manifest, source, dir, rulesPath, images, avatarFiles })
}

async function scanFolder($: $, root: string, source: Persona['source']): Promise<Persona[]> {
  if (!root) return []
  let entries
  try {
    entries = await $.fs.list(root)
  } catch {
    return []
  }
  const found: Persona[] = []
  for (const entry of entries) {
    if ((entry.kind !== 'dir' && !entry.isLink) || !entry.name.endsWith('-persona')) continue
    const persona = await scanPackage($, joinPath(root, entry.name), entry.name, source)
    if (persona) found.push(persona)
  }
  return found
}

/** Built-in packages first; an external package with the same id replaces the built-in one. */
async function discover($: $): Promise<Persona[]> {
  if (catalog) return catalog
  const s = await readSettings($)
  const builtin = await scanFolder($, joinPath($.plugin.root, 'personas'), 'builtin')
  const external = await scanFolder($, await externalDirOf($, s), 'external')
  const byId = new Map<string, Persona>()
  for (const persona of [...builtin, ...external]) byId.set(persona.id, persona)
  catalog = [...byId.values()]
  return catalog
}

async function activePersona($: $): Promise<Persona | null> {
  const s = await readSettings($)
  if (s.active === 'none') return null
  return (await discover($)).find(p => p.id === s.active) ?? null
}

async function personaPrompt($: $): Promise<{ id: string; text: string } | null> {
  const persona = await activePersona($)
  if (!persona) return null
  if (rendered?.id === persona.id) return rendered
  try {
    rendered = { id: persona.id, text: renderPersonaPrompt(persona, String(await $.fs.read(persona.rulesPath))) }
  } catch {
    rendered = null
  }
  return rendered
}

const label = (p: Persona | null | undefined) => (p ? `${p.emoji} ${p.shortName}` : '无人设')
const isPending = (activeId: string) => threadPersona !== undefined && threadPersona !== activeId

/** The badge a persona shows today, by this machine's calendar (the mod's clock is local). */
function badgeOf(p: Persona | null | undefined, nowMs: number): PersonaBadge | null {
  return p ? resolveStatusBadge(p.badgeConfig, calendarDate(nowMs, -new Date(nowMs).getTimezoneOffset())) : null
}

async function refreshStatus($: $): Promise<void> {
  const active = await activePersona($)
  const list = await discover($)
  const badge = badgeOf(active, await $.clock.now())
  let text: string | null = active ? label(active) : null
  if (active && badge) text = `${label(active)} · ${tinted(shortBadge(badge.text), badge.tone)}`
  if (isPending(active?.id ?? '')) text = `${label(list.find(p => p.id === threadPersona))} → ${label(active)}（/clear 后生效）`
  await update($, statusAtom, () => text)
  await update($, revisionAtom, n => n + 1)
}

async function refreshQuota($: $): Promise<void> {
  const s = await readSettings($)
  const text = s.showQuota ? formatQuota(lastUsage, lastCacheHit) : null
  await update($, quotaAtom, () => text)
  await refreshStats($)
}

/** The panel's figures follow every reading, whether the status line shows them or not. */
async function refreshStats($: $): Promise<void> {
  const stats = { usage: lastUsage, cacheHit: lastCacheHit }
  await update($, statsAtom, () => stats)
  cacheTimer?.cancel()
  cacheTimer = null
  const cache = lastUsage?.promptCache
  if (cache?.isWarm && typeof cache.expiresAt === 'number') {
    const wait = cache.expiresAt - (await $.clock.now())
    if (wait > 0) cacheTimer = $.clock.after(wait + 1_000, () => void rereadUsage($))
  }
}

/** Each request moves a cache's expiry, so the timer reads the usage again rather than trusting the last measure. */
async function rereadUsage($: $): Promise<void> {
  lastUsage = await $.session.usage().then(usageOf, () => lastUsage)
  await refreshQuota($)
}

/**
 * The main conversation was replaced (a load) or rewritten (its own
 * compaction): its system prompt is composed afresh, and its figures are
 * read again rather than carried over from what it was.
 */
async function conversationReplaced($: $, isNew: boolean): Promise<void> {
  threadPersona = undefined
  if (isNew) lastCacheHit = null
  lastUsage = await $.session.usage().then(usageOf, () => null)
  await refreshStatus($)
  await refreshQuota($)
}

/** The panel's session lines: the model and turn count read now, the usage as last measured. */
async function sessionFigures($: $): Promise<string[]> {
  const model = await $.session.model().catch(() => null)
  const turns = await $.session.turns().catch(() => null)
  const now = await $.clock.now()
  return formatStatsLines({ model, turns, usage: lastUsage, cacheHit: lastCacheHit }, now, -new Date(now).getTimezoneOffset())
}

/** Sets the persona new conversations use; the status line and an open panel follow. */
async function switchTo($: $, id: string): Promise<Persona | null> {
  const s = await readSettings($)
  await $.store.set('settings', { ...s, active: id })
  rendered = null
  // An open panel's card follows the new setting, wherever its ring rests.
  await update($, previewAtom, () => null)
  await refreshStatus($)
  return (await discover($)).find(p => p.id === id) ?? null
}

function switchMessage(target: Persona | null): string {
  const now = target ? `已切换为 ${label(target)}。` : '已停用人设。'
  const when = isPending(target?.id ?? '') ? '当前对话的系统提示保持不变；输入 /clear 开始新对话后生效。' : '从下一条消息起生效。'
  return `${now}${when}`
}

/** The picker's last row: the console opens in its place, as `/persona panel` opens it. */
async function panelFromPicker($: $): Promise<void> {
  await $.ui.close({ id: PICKER })
  await showPanel($)
}

/** A pick in the picker: store it, close the dialog, say when it applies. */
async function choose($: $, id: string): Promise<void> {
  const target = await switchTo($, id)
  await $.ui.close({ id: PICKER })
  $.ui.toast(switchMessage(target))
}

/** A row pressed in the panel: the setting switches and the card follows; the set persona again changes nothing. */
async function pickInPanel($: $, id: string): Promise<void> {
  if (id === (await readSettings($)).active) return
  await switchTo($, id)
}

/** A suggested prompt: into the input box, and the panel closes; refused, the panel stays and says why. */
async function fillPrompt($: $, text: string): Promise<void> {
  const filled = await $.prompt.fill({ text })
  if (filled.isFilled) await $.ui.close({ id: PANEL })
  else $.ui.toast(fillRefusalText(filled.refusal))
}

/** `/persona panel`: the console, its preview following the set persona and its avatar on the main image. */
async function showPanel($: $): Promise<string> {
  panelRing = null
  await update($, previewAtom, () => null)
  await update($, variantAtom, () => 'realistic' as const)
  const opened = await $.ui.open({ id: PANEL, title: '人设控制台', focus: true, closeOnEscape: true, columns: 60, rows: 32 })
  if (opened.isPlaced) return '人设控制台：↑↓ 移动，Enter 选择，Esc 关闭。'
  return `${await listText($)}\n\n${(await sessionFigures($)).join('\n')}`
}

async function listText($: $): Promise<string> {
  const s = await readSettings($)
  const list = await discover($)
  const active = list.find(p => p.id === s.active) ?? null
  const now = await $.clock.now()
  const lines: string[] = []
  if (s.active !== 'none' && !active) lines.push(`当前设置的人设“${s.active}”没有找到，暂不注入。`)
  else lines.push(`新对话使用：${active ? `${label(active)}（${active.id}）` : '无人设'}`)
  if (isPending(active?.id ?? '')) lines.push(`本对话仍在使用：${label(list.find(p => p.id === threadPersona))}，输入 /clear 后切换。`)
  lines.push('', '可用人设：')
  for (const p of list) {
    const mark = p.id === active?.id ? '●' : '○'
    lines.push(`  ${mark} ${p.emoji} ${p.shortName}  ${p.id}  ${p.source === 'builtin' ? '内置' : '外部'}${p.description ? `  ${p.description.slice(0, 40)}${p.description.length > 40 ? '…' : ''}` : ''}`)
    const badge = badgeOf(p, now)
    if (badge) lines.push(`      ${badge.text}`)
  }
  if (!list.length) lines.push('  （没有找到人设包）')
  lines.push(
    '',
    `外部人设目录：${(await externalDirOf($, s)) || '（未知）'}`,
    '用法：/persona 打开选择框 · /persona <名字> 切换 · /persona off 停用 · /persona list 列表 · /persona preview 预览注入内容',
    '　　　/persona reload 重新扫描 · /persona dir [路径] 外部目录 · /persona quota on|off 状态栏额度 · /persona panel 控制台 · /persona avatar auto|pixel|image 头像',
  )
  return lines.join('\n')
}

// ---- The panel -------------------------------------------------------------

const NONE_ID = 'none'
/** Past this the PNG would crowd the 2 MiB a drawing's pictures share. */
const MAX_PNG_BASE64 = 2_000_000

/** TERMINAL_ENV_KEYS, each named literally: the engine lists the variables a module reads. */
async function terminalEnv($: $): Promise<Record<string, string | undefined>> {
  terminalEnvCache ??= {
    TERM: await $.env.get('TERM'),
    TERM_PROGRAM: await $.env.get('TERM_PROGRAM'),
    KITTY_WINDOW_ID: await $.env.get('KITTY_WINDOW_ID'),
    LC_TERMINAL: await $.env.get('LC_TERMINAL'),
    TMUX: await $.env.get('TMUX'),
  }
  return terminalEnvCache
}

/** A PPM avatar's pixels, read once; null when missing or unusable. */
async function readPpm($: $, path: string): Promise<Pixels | null> {
  if (!ppmCache.has(path)) {
    const pixels = await $.fs.read(path, { as: 'bytes' }).then(({ base64 }) => parsePpm(decodeBase64(base64)), () => null)
    ppmCache.set(path, pixels)
  }
  return ppmCache.get(path) ?? null
}

/** A PNG avatar, read and checked whole once; null when missing, cut short or too large. */
async function readPng($: $, path: string): Promise<PngFile | null> {
  if (!pngCache.has(path)) {
    const png = await $.fs.read(path, { as: 'bytes' }).then(({ base64 }) => {
      if (base64.length > MAX_PNG_BASE64) return null
      const size = pngSize(decodeBase64(base64))
      return size ? { base64, ...size } : null
    }, () => null)
    pngCache.set(path, png)
  }
  return pngCache.get(path) ?? null
}

async function avatarFor($: $, p: Persona, variant: AvatarVariant, surface: string, maxColumns: number): Promise<PanelAvatar> {
  const s = await readSettings($)
  const placeholder: PanelAvatar = { kind: 'placeholder', text: `${p.emoji} 没有可用的头像文件，可运行 scripts/make_avatars.py 生成` }
  const files = p.avatar[variant]
  if (avatarModeFor(surface, s.avatarMode, await terminalEnv($)) === 'pixel') {
    const pixels = files.ppm ? await readPpm($, files.ppm) : null
    const raster = pixels ? pixelAvatar(pixels, maxColumns) : null
    return raster ? { kind: 'raster', ...raster } : placeholder
  }
  const png = files.png ? await readPng($, files.png) : null
  if (!png) return placeholder
  const cell = await read($, { plugin: 'engine', key: 'cellPixels' })
  return { kind: 'image', png: png.base64, ...imageBox(png, maxColumns, cell ?? undefined), alt: `${p.displayName} 的头像` }
}

/** Everything the panel shows, from the settings, the catalog and the panel's own state. */
async function buildPanelView($: $, e: RenderInput<'Pane'>): Promise<PanelView> {
  const s = await readSettings($)
  const list = await discover($)
  const previewId = await read($, previewAtom)
  const variant = await read($, variantAtom)
  // Read to be drawn again when they change: the figures, and a switch made anywhere.
  await read($, statsAtom)
  await read($, revisionAtom)
  const now = await $.clock.now()

  const setId = setIdOf(s.active, list)
  const shownId = previewId !== null && (previewId === NONE_ID || list.some(p => p.id === previewId)) ? previewId : setId
  const shown = list.find(p => p.id === shownId) ?? null
  const pendingFor = (id: string) => isPending(id === NONE_ID ? '' : id)
  const status = shownId !== setId ? '○ 预览中（未启用）' : pendingFor(setId) ? '已选定 · /clear 后生效' : '● 使用中'
  const suffixFor = (id: string) => (id !== setId ? '' : pendingFor(id) ? '  /clear 后生效' : '  使用中')
  const rows: PanelRow[] = [
    ...list.map(p => ({ id: p.id, label: `${p.emoji} ${p.shortName}`, suffix: suffixFor(p.id), badge: badgeOf(p, now), isSet: p.id === setId })),
    { id: NONE_ID, label: '🚫 不使用人设', suffix: suffixFor(NONE_ID), badge: null, isSet: setId === NONE_ID },
  ]
  const wide = e.props.bodyColumns >= 60
  const maxColumns = wide ? Math.min(32, Math.floor(e.props.bodyColumns * 0.4)) : e.props.bodyColumns - 2
  const stats = await sessionFigures($)

  if (!shown) {
    return { title: '🚫 不使用人设', status, badge: null, description: '恢复 Claude Code 默认风格', avatar: null, toggle: null, prompts: [], rows, stats, wide, avatarWidth: maxColumns }
  }
  const hasTwo = Boolean(shown.realisticPath && shown.secondaryPath)
  const shownVariant: AvatarVariant = hasTwo ? variant : 'realistic'
  return {
    title: `${shown.emoji} ${shown.displayName}`,
    status,
    badge: badgeOf(shown, now),
    description: shown.description,
    avatar: await avatarFor($, shown, shownVariant, e.surface, maxColumns),
    toggle: hasTwo ? (shownVariant === 'realistic' ? `[写实]  ${shown.secondaryLabel}` : `写实  [${shown.secondaryLabel}]`) : null,
    prompts: shown.suggestedPrompts,
    rows,
    stats,
    wide,
    avatarWidth: maxColumns,
  }
}

/** The gallery row of the set persona: its id, or the no-persona row when it is none or gone. */
function setIdOf(active: string, list: readonly Persona[]): string {
  return list.some(p => p.id === active) ? active : NONE_ID
}

const brief = (text: string, max = 28) => (text.length > max ? `${text.slice(0, max)}…` : text)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    catalog = null
    rendered = null
    ppmCache.clear()
    pngCache.clear()
    terminalEnvCache = null
    // Earlier versions pinned a notice (drawn with a warning mark); the status line replaces it.
    $.ui.status(undefined)
    await $.command.register({
      name: 'persona',
      description: '人设：选择、切换或停用当前人设',
      argumentHint: '[名字|panel|off|list|avatar|preview|reload|quota on|off|dir <路径>]',
    })
    await refreshStatus($)
    lastUsage = usageOf(await $.session.usage())
    await refreshQuota($)
    return started
  })

  // The persona joins the system prompt as one session-scoped section. The
  // engine keeps a conversation's recorded prompt, so a switch applies from
  // the next conversation (/clear) or compaction on.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (e.traits.includes('bare') || e.traits.includes('teammate')) return composed
    const prompt = await personaPrompt($)
    if (!prompt) return composed
    return { sections: [...composed.sections.filter(s => s.id !== SECTION_ID), { id: SECTION_ID, text: prompt.text, scope: 'session' as const }] }
  })

  // A prompt composed before the conversation's first request may still
  // change; the first message the person sends is what fixes it.
  // Each one also redraws the status line, so a badge follows the date.
  on('prompt.submit', async ($, e, next) => {
    if (!e.command) {
      if (threadPersona === undefined) threadPersona = (await activePersona($))?.id ?? ''
      await refreshStatus($)
    }
    return next(e)
  })

  // A vetoed load leaves the conversation as it was.
  on('session.load', async ($, e, next) => {
    const loaded = await next(e)
    if (loaded.skip === undefined) await conversationReplaced($, true)
    return loaded
  })

  // Only the main conversation's own compaction rewrites it: not a subagent's,
  // not a precompute (which installs nothing), not one vetoed.
  on('session.compact', async ($, e, next) => {
    const compacted = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && compacted.skip === undefined) await conversationReplaced($, false)
    return compacted
  })

  // Usage figures are pushed after each turn and whenever a rate-limit window moves a point.
  on('session.measure', async ($, e, next) => {
    lastUsage = usageOf(e)
    await refreshQuota($)
    return next(e)
  })

  // The cache figure is the main loop's last turn: every request it made, summed.
  on('turn.complete', async ($, e, next) => {
    const hit = e.agentId === undefined ? cacheHitPercent(e.usage) : null
    if (hit !== null) {
      lastCacheHit = hit
      await refreshQuota($)
    }
    return next(e)
  })

  // Drawn into the status line under the prompt: dim text, no warning mark.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    let text = e.props.text
    for (const part of [await read($, statusAtom), await read($, quotaAtom)]) if (part) text = appendSegment(text, part, e.props.columns)
    return text === e.props.text ? next(e) : next({ ...e, props: { ...e.props, text } })
  })

  // `/persona panel`: the console, drawn from a view register.tsx gathers.
  on('ui.render', { component: 'Pane', requestId: PANEL }, async ($, e) => {
    const actions: PanelActions = {
      pick: id => pickInPanel($, id),
      prompt: text => fillPrompt($, text),
      toggle: () => update($, variantAtom, v => (v === 'realistic' ? 'secondary' : 'realistic')),
    }
    return drawPanel($, e, await buildPanelView($, e), actions)
  })

  // The ring moving through the gallery previews the row it lands on; the setting stays.
  // On the set row, as autoFocus puts it there, the card follows the setting
  // itself, so a switch made elsewhere still moves it.
  on('ui.focus', { requestId: PANEL }, async ($, e, next) => {
    const moved = await next(e)
    if (moved.deny) return moved
    panelRing = e.element ?? null
    if (e.element?.startsWith('persona:')) {
      const id = e.element.slice('persona:'.length)
      const setId = setIdOf((await readSettings($)).active, await discover($))
      await update($, previewAtom, () => (id === setId ? null : id))
    }
    return moved
  })

  // ↑ and ↓ walk the gallery while the ring is on it: in a pane taller than its
  // body the engine would scroll with them instead. Past either end the key goes on.
  on('ui.key', { component: 'Pane', requestId: PANEL }, async ($, e, next) => {
    const at = panelRing?.startsWith('persona:') ? panelRing.slice('persona:'.length) : null
    if (at === null || e.ctrl || e.shift || e.meta) return next(e)
    const target = galleryStep([...(await discover($)).map(p => p.id), NONE_ID], at, e.key)
    if (target === null) return next(e)
    await $.ui.focus({ requestId: PANEL, key: `persona:${target}` })
    return {}
  })

  // `/persona` with no arguments: a dialog to walk with the arrows, as /model has.
  on('ui.render', { component: 'Pane', requestId: PICKER }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const s = await readSettings($)
    const list = await discover($)
    // Read to be drawn again on a reload or a switch: the catalog is a module variable.
    await read($, revisionAtom)
    const current = s.active
    const now = await $.clock.now()
    const rows = [
      ...list.map(p => {
        const badge = badgeOf(p, now)
        const source = p.source === 'builtin' ? '内置' : '外部'
        return { id: p.id, title: `${p.emoji} ${p.shortName}`, badge, note: badge ? source : `${source} · ${brief(p.description)}` }
      }),
      { id: 'none', title: '🚫 不使用人设', badge: null, note: '恢复 Claude Code 默认风格' },
    ]
    // The chosen persona's badge in full above the list; each row carries its lead.
    const chosen = list.find(p => p.id === current)
    const chosenBadge = badgeOf(chosen, now)
    const footer = threadPersona !== undefined
      ? '↑↓ 选择 · Enter 确认 · P 控制台 · Esc 取消 · 本对话已开始，切换后输入 /clear 生效'
      : '↑↓ 选择 · Enter 确认 · P 控制台 · Esc 取消'
    return (
      <Box flexDirection="column">
        {chosen && chosenBadge ? <Text color={BADGE_COLORS[chosenBadge.tone]}>{`${label(chosen)}：${chosenBadge.text}`}</Text> : null}
        {rows.map((row, i) => (
          <Button
            key={row.id}
            plain
            hotkey={i < 9 ? String(i + 1) : undefined}
            autoFocus={row.id === current ? true : undefined}
            onPress={() => choose($, row.id)}
          >
            {row.id === current ? '● ' : '○ '}
            {row.title}
            {row.badge ? <Text color={BADGE_COLORS[row.badge.tone]}>{`  ${shortBadge(row.badge.text)}`}</Text> : null}
            <Text dimColor>{`  ${row.note}`}</Text>
          </Button>
        ))}
        <Button key="open:panel" plain hotkey="p" onPress={() => panelFromPicker($)}>
          📋 打开人设控制台
        </Button>
        <Text dimColor>{footer}</Text>
      </Box>
    )
  })

  on('command.run', { command: 'persona' }, async ($, e) => {
    const [verb = '', ...rest] = e.args.trim().split(/\s+/).filter(Boolean)
    const arg = rest.join(' ')
    const s = await readSettings($)

    if (!verb) {
      const list = await discover($)
      const opened = await $.ui.open({ id: PICKER, title: '选择人设', focus: true, closeOnEscape: true, holdToasts: true, rows: list.length + 5 })
      if (opened.isPlaced) return { text: '选择人设：↑↓ 移动，Enter 确认，Esc 取消。' }
      return { text: await listText($) }
    }

    if (verb === 'list' || verb === '列表') return { text: await listText($) }

    if (verb === 'reload' || verb === '刷新') {
      catalog = null
      rendered = null
      ppmCache.clear()
      pngCache.clear()
      terminalEnvCache = null
      await refreshStatus($)
      return { text: `已重新扫描。\n\n${await listText($)}` }
    }

    if (verb === 'dir' || verb === '目录') {
      await $.store.set('settings', { ...s, externalDir: arg })
      catalog = null
      rendered = null
      await refreshStatus($)
      return { text: `外部人设目录：${(await externalDirOf($, { ...s, externalDir: arg })) || '（未知）'}\n\n${await listText($)}` }
    }

    if (verb === 'quota' || verb === '额度') {
      const flag = arg.toLowerCase()
      if (!['on', 'off', '开', '关'].includes(flag)) return { text: `状态栏额度：${s.showQuota ? '开启' : '关闭'}。用 /persona quota on 或 off 切换。` }
      await $.store.set('settings', { ...s, showQuota: flag === 'on' || flag === '开' })
      await refreshQuota($)
      return { text: `状态栏额度：${flag === 'on' || flag === '开' ? '开启' : '关闭'}。` }
    }

    if (verb === 'panel' || verb === '面板') return { text: await showPanel($) }

    if (verb === 'avatar' || verb === '头像') {
      const mode = arg.toLowerCase() as AvatarMode
      if (!AVATAR_MODES.includes(mode)) {
        return { text: `头像显示方式：${s.avatarMode}（auto 自动判断 · pixel 像素画 · image 真实图片）。用 /persona avatar auto|pixel|image 修改。` }
      }
      await $.store.set('settings', { ...s, avatarMode: mode })
      await update($, revisionAtom, n => n + 1)
      return { text: `头像显示方式已设为 ${mode}。` }
    }

    if (verb === 'preview' || verb === '预览') {
      const prompt = await personaPrompt($)
      return { text: prompt ? `注入系统提示的人设段（${prompt.text.length} 字）：\n\n${prompt.text}` : '当前没有激活的人设，不注入任何内容。' }
    }

    let target: Persona | null = null
    if (!['off', 'none', '关闭', '停用'].includes(verb)) {
      const found = matchPersona(await discover($), e.args)
      if (!found) return { text: `没有找到“${e.args.trim()}”。\n\n${await listText($)}` }
      if (Array.isArray(found)) return { text: `“${e.args.trim()}”匹配到多个人设：${found.map(p => p.shortName).join('、')}，请写得更具体一些。` }
      target = found
    }

    await switchTo($, target?.id ?? 'none')
    return { text: switchMessage(target) }
  })
}
