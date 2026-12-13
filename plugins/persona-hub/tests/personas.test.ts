import { describe, expect, test } from 'claude-code/testing'

import {
  appendSegment,
  buildPersona,
  calendarDate,
  cleanPrompts,
  compactTokens,
  formatStatsLines,
  meterBar,
  usageOf,
  matchSchedule,
  resolveStatusBadge,
  shortBadge,
  tinted,
  cacheHitPercent,
  displayWidth,
  formatQuota,
  localizeAssetPathRefs,
  localizeWording,
  matchPersona,
  pickImages,
  renderPersonaPrompt,
  shortNameOf,
} from '../hooks/personas'

const XIAOKE = buildPersona({
  id: 'xiaoke-persona',
  manifest: { name: 'xiaoke-persona', displayName: '小克 (Claude 大小姐拍档)', description: '大小姐', emoji: '☕' },
  source: 'builtin',
  dir: 'C:\\p\\xiaoke-persona',
  rulesPath: 'C:\\p\\xiaoke-persona\\AGENTS.md',
  images: {
    'logo.jpg': 'C:\\p\\xiaoke-persona\\logo.jpg',
    'realistic.jpg': 'C:\\p\\xiaoke-persona\\realistic.jpg',
    'anime.jpg': 'C:\\p\\xiaoke-persona\\anime.jpg',
  },
})
const SHEN = buildPersona({
  id: 'shenqing-persona',
  manifest: { displayName: '沈清 (Dusk 示例搭档)' },
  source: 'external',
  dir: '/h/shenqing-persona',
  rulesPath: '/h/shenqing-persona/AGENTS.md',
  images: { 'realistic.jpg': '/h/shenqing-persona/realistic.jpg', 'secondary.jpg': '/h/shenqing-persona/secondary.jpg' },
})
const SU = buildPersona({
  id: 'suwan-persona',
  manifest: { displayName: '苏晚 (示例 · 同门师姐)' },
  source: 'external',
  dir: '/h/suwan-persona',
  rulesPath: '/h/suwan-persona/AGENTS.md',
  images: {},
})

describe('packages', () => {
  test('short names, emoji and reference images', () => {
    expect(XIAOKE.shortName).toBe('小克')
    expect(SHEN.shortName).toBe('沈清')
    expect(SU.shortName).toBe('苏晚')
    expect(shortNameOf('', 'abc-persona')).toBe('abc')
    expect(XIAOKE.emoji).toBe('☕')
    expect(SHEN.emoji).toBe('🎭')
    expect(XIAOKE.realisticPath).toBe('C:\\p\\xiaoke-persona\\realistic.jpg')
    expect(XIAOKE.secondaryPath).toBe('C:\\p\\xiaoke-persona\\anime.jpg')
    expect(SHEN.secondaryPath).toBe('/h/shenqing-persona/secondary.jpg')
    expect(SU.realisticPath).toBeNull()
  })

  test('images fall back past logos and originals', () => {
    expect(pickImages(['logo.jpg', 'portrait-original.jpg', 'desk.jpg', 'gallery.jpg'])).toEqual({ realistic: 'desk.jpg', secondary: 'gallery.jpg' })
    expect(pickImages(['logo.png'])).toEqual({ realistic: null, secondary: null })
  })

  test('/persona matches ids, short names and unique parts', () => {
    const list = [XIAOKE, SHEN, SU]
    expect(matchPersona(list, '小克')).toBe(XIAOKE)
    expect(matchPersona(list, 'shenqing')).toBe(SHEN)
    expect(matchPersona(list, 'suwan-persona')).toBe(SU)
    expect(matchPersona(list, '师姐')).toBe(SU)
    expect(Array.isArray(matchPersona(list, 'persona'))).toBe(true)
    expect(matchPersona(list, '哈基米')).toBeNull()
  })
})

describe('rules for Claude Code', () => {
  test('DSH wording becomes Claude Code wording', () => {
    expect(localizeWording('若本插件中的角色语气设定与 DSH 全局系统指令冲突')).toBe('若本插件中的角色语气设定与 Claude Code 默认系统指令与基础风格冲突')
    expect(localizeWording('可建议在 DSH 人设控制台中关闭多余人设')).toBe('可建议用 `/persona` 命令关闭多余人设')
    expect(localizeWording('可建议在 DSH 人设控制台切换为单一人设')).toBe('可建议用 `/persona` 命令切换为单一人设')
    expect(localizeWording('与全局基础风格（如全局 DSH 全局系统指令 或默认系统指令）冲突')).toBe('与全局基础风格（即 Claude Code 的默认系统指令）冲突')
    expect(localizeWording('调用 `image-generator` 子智能体')).toBe('调用 当前会话可用的生图能力')
  })

  test('stale asset paths point at this package', () => {
    expect(localizeAssetPathRefs('看 `~/.gemini/config/plugins/x/assets/realistic.jpg`', XIAOKE.images))
      .toBe('看 `C:\\p\\xiaoke-persona\\realistic.jpg`')
    expect(localizeAssetPathRefs('`assets/missing.jpg`', XIAOKE.images)).toBe('`assets/missing.jpg`')
  })

  test('placeholders are filled and the platform note appended', () => {
    const text = renderPersonaPrompt(XIAOKE, '主参考：`{{REALISTIC_IMAGE_PATH}}`，二次元：`{{SECONDARY_IMAGE_PATH}}`')
    expect(text).toContain('主参考：`C:\\p\\xiaoke-persona\\realistic.jpg`')
    expect(text).toContain('二次元：`C:\\p\\xiaoke-persona\\anime.jpg`')
    expect(text).toContain('## Claude Code 平台适配说明')
    expect(text).toContain('Claude Code 本身没有生图工具')
    expect(text).not.toContain('{{')
    expect(renderPersonaPrompt(SU, '`{{REALISTIC_IMAGE_PATH}}`')).toContain('（当前未内置写实参考图）')
  })
})

describe('status line', () => {
  test('cache hits are the share of input the cache served', () => {
    expect(cacheHitPercent({ input_tokens: 10, cache_read_input_tokens: 970, cache_creation_input_tokens: 20 })).toBe(97)
    expect(cacheHitPercent({ input_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })).toBeNull()
    expect(cacheHitPercent(undefined)).toBeNull()
  })

  test('the usage segment orders the windows and labels a cost as an estimate', () => {
    const windows = [
      { kind: 'seven_day', percentUsed: 41 },
      { kind: 'five_hour', percentUsed: 23.5 },
    ]
    expect(formatQuota({ rateLimits: windows, context: { percent: 18.4 } }, 97)).toBe('📊 5h 23.5% · 7d 41% · 上下文 18% · 缓存 97%')
    expect(formatQuota({ rateLimits: [], cost: { usd: 0.4567 } }, null)).toBe('📊 费用≈$0.46（估算）')
    expect(formatQuota(null, null)).toBeNull()
  })

  test('a segment joins the last line while it fits, else takes its own', () => {
    expect(displayWidth('☕ 小克')).toBe(7)
    expect(displayWidth('🌧️ 武汉')).toBe(7)
    expect(appendSegment(null, 'b')).toBe('b')
    expect(appendSegment('a', 'b')).toBe('a  │  b')
    expect(appendSegment('first\n小克', '缓存', 13)).toBe('first\n小克  │  缓存')
    expect(appendSegment('first\n小克', '缓存', 12)).toBe('first\n小克\n缓存')
  })
})

describe('status badges', () => {
  const date = (year: number, month: number, day: number) => ({ year, month, day })
  const MONTHLY = {
    default: { tone: 'amber', text: '状态良好 · 今天 {month} 月 {dayOfMonth} 日' },
    schedules: [{ startDay: 14, endDay: 20, tone: 'rose', text: '休整第 {day}/{totalDays} 天（每月 {startDay}–{endDay} 日）· 记得歇会儿' }],
  }

  test('a schedule inside one month, and the default outside it', () => {
    expect(resolveStatusBadge(MONTHLY, date(2026, 12, 16))).toEqual({ tone: 'rose', text: '休整第 3/7 天（每月 14–20 日）· 记得歇会儿' })
    expect(resolveStatusBadge(MONTHLY, date(2026, 12, 21))).toEqual({ tone: 'amber', text: '状态良好 · 今天 12 月 21 日' })
  })

  test('a range that runs into the next month counts across the year boundary', () => {
    const rule = { startDay: 28, endDay: 3 }
    expect(matchSchedule(rule, date(2026, 12, 30))).toEqual({ day: 3, totalDays: 7, startDay: 28, endDay: 3 })
    expect(matchSchedule(rule, date(2027, 1, 2))).toEqual({ day: 6, totalDays: 7, startDay: 28, endDay: 3 })
    expect(matchSchedule(rule, date(2027, 1, 4))).toBeNull()
    // `month` names the month the range starts in.
    expect(matchSchedule({ ...rule, month: 12 }, date(2027, 1, 2))).not.toBeNull()
    expect(matchSchedule({ ...rule, month: 1 }, date(2027, 1, 2))).toBeNull()
  })

  test('an end past the month stops at its last day; a start it lacks skips it', () => {
    expect(matchSchedule({ startDay: 27, endDay: 31 }, date(2026, 2, 28))).toEqual({ day: 2, totalDays: 2, startDay: 27, endDay: 28 })
    expect(matchSchedule({ startDay: 27, endDay: 31 }, date(2028, 2, 29))).toEqual({ day: 3, totalDays: 3, startDay: 27, endDay: 29 })
    expect(matchSchedule({ startDay: 30, endDay: 2 }, date(2026, 2, 28))).toBeNull()
    expect(matchSchedule({ startDay: 30, endDay: 2 }, date(2026, 3, 1))).toBeNull()
  })

  test('nothing usable gives no badge; an unknown tone falls back', () => {
    expect(resolveStatusBadge(undefined, date(2026, 1, 1))).toBeNull()
    expect(resolveStatusBadge({ schedules: [{ startDay: 0, endDay: 3, text: 'x' }] }, date(2026, 1, 1))).toBeNull()
    expect(resolveStatusBadge({ default: { tone: 'plaid', text: '在线' } }, date(2026, 1, 1))).toEqual({ tone: 'emerald', text: '在线' })
  })

  test('the status line takes the lead, tinted, and its width skips the colour', () => {
    expect(shortBadge('休整第 3/7 天（每月 14–20 日）· 记得歇会儿')).toBe('休整第 3/7 天')
    expect(shortBadge('常态在线 · 适合慢慢写代码')).toBe('常态在线')
    expect(shortBadge('红茶已备好')).toBe('红茶已备好')
    expect(tinted('在线', 'rose')).toBe('\x1b[38;2;244;63;94m在线\x1b[39m')
    expect(displayWidth(tinted('在线', 'rose'))).toBe(4)
  })

  test('calendar dates follow the offset', () => {
    expect(calendarDate(Date.UTC(2026, 11, 31, 17, 0), 480)).toEqual({ year: 2027, month: 1, day: 1 })
    expect(calendarDate(Date.UTC(2026, 11, 31, 17, 0), 0)).toEqual({ year: 2026, month: 12, day: 31 })
  })
})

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
    // Warm when measured, past its expiry now.
    expect(formatStatsLines({ model: null, turns: null, cacheHit: 40, usage: { promptCache: { isWarm: true, expiresAt: NOW - 1 } } }, NOW, 480)).toEqual(['缓存   40% · 已冷却'])
  })
  test('usage keeps only the figures the panel draws', () => {
    const kept = usageOf({ context: { percent: 5, tokens: 10, window: 20, breakdown: {} } as never, rateLimits: [] })
    expect(kept).toEqual({ context: { percent: 5, tokens: 10, window: 20 }, rateLimits: [] })
  })
})
